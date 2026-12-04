"""
Seed a coherent DepEd Lucena City Division HRIS dataset.

Usage (from backend/):
    venv\\Scripts\\python.exe manage.py seed_data
    venv\\Scripts\\python.exe manage.py seed_data --months 4

The command wipes every table and the media files written by earlier seed runs,
then rebuilds the data so each record follows the same rules the API enforces:
leave routing and balances, DTR approval before payroll, payroll math from
PayrollCalculator, loan co-maker salary checks, and payroll loan deductions.
"""
import calendar
import hashlib
import random
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError as DRFValidationError

from core.models import (
    Attendance,
    AttendanceImportBatch,
    AuditLog,
    BiometricEmployeeMapping,
    DTRReport,
    Education,
    Eligibility,
    Employee,
    EmployeeLocationEvent,
    EmployeeLocationStatus,
    FamilyMember,
    LocationStatus,
    MatchMethod,
    Notification,
    Role,
    SalaryGrade,
    School,
    User,
    WorkExperience,
)
from core.services.leave_calendar import NON_WORKING, load_calendar
from core.utils.attendance import compute_dtr_metrics

from ._seed_catalog import (
    ACTIVE_PERSONNEL,
    DEFAULT_PASSWORD,
    LUCENA_ADDRESSES,
    QUEZON_BIRTHPLACES,
    REGISTRATION_QUEUE,
    SALARY_GRADES,
    SCHOOLS,
)
from ._seed_media import clear_seeded_media, make_signature_png
from ._seed_workflows import WorkflowSeedMixin

MALE_FIRST = ["Ernesto", "Rodolfo", "Antonio", "Manuel", "Romeo", "Leonardo", "Alfredo", "Renato", "Jose", "Felipe",
              "Gabriel", "Nathaniel", "Joaquin", "Miguel", "Rafael", "Lorenzo"]
FEMALE_FIRST = ["Lourdes", "Remedios", "Teresita", "Corazon", "Natividad", "Erlinda", "Rosario", "Leonora", "Felicidad",
                "Angela", "Sofia", "Isabel", "Andrea", "Patricia", "Bea", "Katrina"]
SURNAMES = ["Abrenica", "Aguilar", "Buenaventura", "Cabanela", "Dimaano", "Encarnacion", "Gonzales", "Lagdameo",
            "Macalintal", "Obnamia", "Perlas", "Quiambao", "Robles", "Saludares", "Tabernilla", "Umali", "Zamora"]
SPOUSE_JOBS = [
    ("Registered Nurse", "Quezon Medical Center"),
    ("Civil Engineer", "City Engineering Office, Lucena City"),
    ("Bank Officer", "Land Bank of the Philippines, Lucena Branch"),
    ("Police Officer", "Lucena City Police Station"),
    ("Businessman", "Self-employed"),
    ("Public School Teacher", "DepEd Quezon Province"),
    ("Pharmacist", "Mercury Drug, Pacific Mall Lucena"),
    ("Accounting Clerk", "Quezon Electric Cooperative I"),
]
ELEMENTARY_SCHOOLS = [
    "Lucena East I Elementary School", "Lucena West I Elementary School", "Lucena South I Elementary School",
    "Tayabas West Central School", "Sariaya East Central School", "Pagbilao Central Elementary School",
]
SECONDARY_SCHOOLS = [
    "Quezon National High School", "Lucena Dalahican National High School", "Tayabas Western Academy",
    "Sariaya Institute", "Sacred Heart College of Lucena (High School Department)",
]
MOBILE_PREFIXES = ["0917", "0918", "0919", "0927", "0939", "0945", "0956", "0966", "0995", "0998"]

# Past positions held before the current appointment, oldest first.
CAREER_LADDERS = {
    "Teacher II": [("Teacher I", 11)],
    "Teacher III": [("Teacher I", 11), ("Teacher II", 12)],
    "SPED Teacher I": [("Teacher I", 11)],
    "Master Teacher I": [("Teacher I", 11), ("Teacher III", 13)],
    "School Principal I": [("Teacher I", 11), ("Teacher III", 13), ("Head Teacher III", 16)],
    "School Principal II": [("Teacher I", 11), ("Master Teacher I", 18), ("School Principal I", 19)],
    "School Principal III": [("Teacher I", 11), ("Master Teacher II", 19), ("School Principal I", 19),
                             ("School Principal II", 20)],
    "Schools Division Superintendent": [("Teacher I", 11), ("Master Teacher I", 18), ("School Principal II", 20),
                                        ("Education Program Supervisor", 22),
                                        ("Assistant Schools Division Superintendent", 25)],
    "Administrative Officer V (HRMO)": [("Administrative Officer II", 11), ("Administrative Officer IV", 15)],
    "Accountant III": [("Accountant I", 12), ("Accountant II", 16)],
    "Administrative Officer II": [("Administrative Assistant II", 8)],
}
EXTRA_SG_AMOUNTS = {25: Decimal("111727.00")}

# Share of workdays an employee arrives after 08:00. Everyone else defaults to 4%.
LATE_RATES = {
    "paolo.mendoza": 0.20, "angelo.aquino": 0.16, "marco.evangelista": 0.14, "jerome.ilagan": 0.12,
    "ramon.catapang": 0.10, "superintendent": 0.0, "admin": 0.02, "hr_lucena": 0.01,
}
OB_REMARKS = {
    Role.TEACHING: ["Division Seminar-Workshop on MATATAG Curriculum, SDO Lucena",
                    "District Science and Technology Fair (coach)",
                    "Division Training on Inclusive Education, SDO Lucena"],
    Role.PRINCIPAL: ["Division Management Committee Meeting, SDO Lucena",
                     "Regional Conference of School Heads, DepEd RO IV-A Calamba"],
    Role.NON_TEACHING: ["Submission of school reports, SDO Lucena",
                        "COA Seminar on Property and Supply Management"],
    "SDO": ["Coordination meeting, DepEd Regional Office IV-A Calamba"],
}


def _rng(*parts):
    seed = int(hashlib.sha256("|".join(str(p) for p in parts).encode()).hexdigest()[:16], 16)
    return random.Random(seed)


def _money(value):
    return Decimal(value).quantize(Decimal("0.01"))


class Command(WorkflowSeedMixin, BaseCommand):
    help = "Wipe the database and seed a coherent DepEd Lucena City Division HRIS dataset."

    def add_arguments(self, parser):
        parser.add_argument("--months", type=int, default=3,
                            help="Months of attendance and payroll history, including the current month. Default: 3.")
        parser.add_argument("--force", action="store_true",
                            help="Allow wiping the database when DEBUG is false.")

    # ------------------------------------------------------------------ entry
    def handle(self, *args, **options):
        if not settings.DEBUG and not options["force"]:
            raise CommandError("DEBUG is false. Refusing to wipe this database. Pass --force only when intentional.")
        months = options["months"]
        if not 1 <= months <= 11:
            raise CommandError("--months must be between 1 and 11.")

        self._log("Applying migrations")
        call_command("migrate", verbosity=0, interactive=False)
        self._log("Wiping database tables")
        call_command("flush", verbosity=0, interactive=False)
        removed = clear_seeded_media()
        self._log(f"Removed {removed} media files from earlier seed runs")

        self._setup(months)
        with transaction.atomic():
            self._seed_reference()
            self._seed_personnel()
            self._seed_registrations()
            self._seed_pds_details()
            self._seed_leaves()
            self._seed_attendance()
            self._seed_loans()
            self._seed_payroll()
            self._seed_recruitment()
            self._seed_performance()
            self._seed_documents()
            self._seed_locations()
        self._print_summary()

    def _log(self, message):
        self.stdout.write(self.style.SUCCESS(f"[seed_data] {message}"))

    # ------------------------------------------------------------- time setup
    def _setup(self, months):
        self.now = timezone.now()
        self.today = timezone.localdate()
        self.yesterday = self.today - timedelta(days=1)
        start = self.today.replace(day=1)
        for _ in range(months - 1):
            start = (start - timedelta(days=1)).replace(day=1)
        self.window_start = start
        self.holidays = self._load_holidays(range(start.year - 2, self.today.year + 2))
        self.cutoffs = self._build_cutoffs()
        self.hashed_password = make_password(DEFAULT_PASSWORD)

        self.schools = {}
        self.salary_grades = {}
        self.users = {}
        self.employees = {}
        self.roles = {}
        self.signatures = {}
        self.leave_dates = defaultdict(set)
        self.counts = defaultdict(int)

    def _load_holidays(self, years):
        holidays = {}
        for year in years:
            try:
                data = load_calendar(year)
            except DRFValidationError:
                continue
            for item in data["holidays"]:
                if item["category"] in NON_WORKING:
                    holidays[date.fromisoformat(item["date"])] = item["label"]
        return holidays

    def _build_cutoffs(self):
        cutoffs = []
        cursor = self.window_start
        while cursor <= self.today:
            year, month = cursor.year, cursor.month
            last = calendar.monthrange(year, month)[1]
            for first_day, last_day in ((1, 15), (16, last)):
                start, end = date(year, month, first_day), date(year, month, last_day)
                if start > self.yesterday:
                    continue
                cutoffs.append({
                    "label": f"{calendar.month_name[month]} {first_day}-{last_day}, {year}",
                    "start": start,
                    "end": end,
                    "completed": end < self.today,
                })
            cursor = date(year, month, last) + timedelta(days=1)
        completed = [c for c in cutoffs if c["completed"]]
        for cutoff in cutoffs:
            cutoff["stage"] = "open"
        for cutoff in completed[:-1]:
            cutoff["stage"] = "released"
        if completed:
            completed[-1]["stage"] = "review"
        return cutoffs

    def is_workday(self, day):
        return day.weekday() < 5 and day not in self.holidays

    def workdays_between(self, start, end):
        days, cursor = [], start
        while cursor <= end:
            if self.is_workday(cursor):
                days.append(cursor)
            cursor += timedelta(days=1)
        return days

    def at(self, day, hour=9, minute=0):
        """Aware datetime on `day`, never later than the moment the seed runs."""
        moment = timezone.make_aware(datetime.combine(day, time(hour, minute)))
        return min(moment, self.now - timedelta(minutes=5))

    def audit(self, user, action, when):
        entry = AuditLog.objects.create(user=user, action=action)
        AuditLog.objects.filter(pk=entry.pk).update(timestamp=when)
        self.counts["audit"] += 1

    def notify(self, user, title, source_type, source_id, when):
        if user is None or not user.is_active:
            return
        note = Notification.objects.create(recipient=user, title=title, source_type=source_type, source_id=source_id)
        read_at = when + timedelta(hours=3) if (self.now - when).days >= 3 else None
        Notification.objects.filter(pk=note.pk).update(created_at=when, read_at=read_at)
        self.counts["notifications"] += 1

    # -------------------------------------------------------------- reference
    def _seed_reference(self):
        self._log("Salary grades and schools")
        for grade, amount, label in SALARY_GRADES:
            self.salary_grades[grade] = SalaryGrade.objects.create(grade=grade, amount=amount, label=label)
        for spec in SCHOOLS:
            self.schools[spec["key"]] = School.objects.create(
                name=spec["name"], latitude=spec["latitude"], longitude=spec["longitude"],
                radius_meters=spec["radius_meters"],
                boundary_geojson=spec.get("boundary_geojson"),
            )
        self.school_tags = {spec["key"]: spec["tag"] for spec in SCHOOLS}

    # -------------------------------------------------------------- personnel
    @staticmethod
    def _email(first, last):
        clean = lambda value: "".join(ch for ch in value.lower() if ch.isalpha())
        return f"{clean(first)}.{clean(last)}@deped.gov.ph"

    def _leave_balances(self, role, hired):
        years = (self.today - hired).days / 365.25
        rng = _rng("balance", hired.isoformat(), role)
        if role == Role.TEACHING:
            vacation = min(max(4 + years * 1.1, 6), 40)
            sick = min(max(10 + years * 4.2, 15), 95)
        else:
            vacation = min(max(8 + years * 4.0, 12), 90)
            sick = min(max(10 + years * 4.8, 15), 95)
        vacation -= rng.uniform(0, 3)
        sick -= rng.uniform(0, 4)
        return Decimal(f"{vacation:.3f}"), Decimal(f"{sick:.3f}")

    def _seed_personnel(self):
        self._log(f"{len(ACTIVE_PERSONNEL)} active personnel with e-signatures")
        supervisors = {}
        for index, row in enumerate(ACTIVE_PERSONNEL):
            (username, first, middle, last, sex, civil, dob, hired, role, school_key, position, grade,
             department, supervisor, degree, college, grad_degree, flags) = row
            rng = _rng("person", username)
            email = self._email(first, last)
            user = User.objects.create(
                username=username, email=email, password=self.hashed_password, role=role,
                first_name=first, last_name=last, is_staff=flags.get("is_staff", False),
                is_superuser=flags.get("is_superuser", False), date_joined=self.at(self.window_start, 8),
            )
            vacation, sick = self._leave_balances(role, hired)
            address = LUCENA_ADDRESSES[index % len(LUCENA_ADDRESSES)]
            employee = Employee.objects.create(
                user=user, first_name=first, middle_name=middle, last_name=last, sex=sex, civil_status=civil,
                date_of_birth=dob, place_of_birth=QUEZON_BIRTHPLACES[rng.randrange(len(QUEZON_BIRTHPLACES))],
                umid_id=f"0111-{rng.randint(1000000, 9999999)}-{rng.randint(0, 9)}",
                pagibig_id=f"{rng.randint(1000, 1299)}-{rng.randint(1000, 9999)}-{rng.randint(1000, 9999)}",
                philhealth_no=f"{rng.choice(['02', '03', '19'])}-{rng.randint(100000000, 999999999)}-{rng.randint(0, 9)}",
                tin_no=f"{rng.randint(200, 499)}-{rng.randint(100, 999)}-{rng.randint(100, 999)}-000",
                agency_employee_no=str(4512000 + index * 173),
                mobile_no=f"{rng.choice(MOBILE_PREFIXES)}{rng.randint(1000000, 9999999)}",
                email=email, residential_address=address, permanent_address=address,
                position=position, department=department, school=self.schools[school_key],
                salary_grade=self.salary_grades[grade], date_hired=hired,
                account_number=f"{rng.randint(1000, 9999)}{rng.randint(100000, 999999)}",
                vacation_leave_balance=vacation, sick_leave_balance=sick,
                leave_duty=flags.get("leave_duty", ""),
            )
            signature = make_signature_png(username, f"{first} {last}")
            employee.e_signature.save(signature.name, signature, save=True)
            self.users[username] = user
            self.employees[username] = employee
            self.roles[username] = role
            self.signatures[username] = employee.e_signature.name
            supervisors[username] = supervisor

        for username, supervisor in supervisors.items():
            if supervisor:
                Employee.objects.filter(pk=self.employees[username].pk).update(
                    supervisor=self.employees[supervisor])
                self.employees[username].supervisor = self.employees[supervisor]

        mapping_counter = defaultdict(int)
        rows = []
        for username, employee in self.employees.items():
            school_key = next(row[9] for row in ACTIVE_PERSONNEL if row[0] == username)
            mapping_counter[school_key] += 1
            rows.append(BiometricEmployeeMapping(
                source_id=self.school_tags[school_key],
                biometric_id=f"{mapping_counter[school_key]:03d}",
                employee=employee,
            ))
        BiometricEmployeeMapping.objects.bulk_create(rows)

        self.hr = self.users["hr_lucena"]
        self.sds = self.users["superintendent"]
        self.accountant = self.users["accountant"]
        self.admin = self.users["admin"]
        self.audit(self.admin, f"Created {len(SCHOOLS)} school records and salary grade table", self.at(self.window_start, 8))

    def _seed_registrations(self):
        self._log("Account registration queue")
        hr_users = [self.hr]
        for index, spec in enumerate(REGISTRATION_QUEUE):
            rejected = spec["status"] == "rejected"
            filed = self.today - timedelta(days=(18 + index * 3) if rejected else (index + 1) * 2)
            user = User.objects.create(
                username=spec["username"], email=spec["email"], password=self.hashed_password, role=spec["role"],
                first_name=spec["first_name"], last_name=spec["last_name"], is_active=False,
                date_joined=self.at(filed, 10),
            )
            employee = Employee.objects.create(
                user=user, registration_status=spec["status"], first_name=spec["first_name"],
                middle_name=spec["middle_name"], last_name=spec["last_name"], sex=spec["sex"],
                department=spec["department"], position=spec["position"], email=spec["email"],
                rejection_reason=spec["rejection_reason"],
            )
            submitted = self.at(filed, 10, 15)
            self.audit(user, f"Registered pending user account '{user.username}' for new employee "
                             f"'{spec['first_name']} {spec['last_name']}'", submitted)
            for recipient in hr_users:
                self.notify(recipient, f"Review registration: {spec['first_name']} {spec['last_name']}",
                            "registration", employee.pk, submitted)
            if rejected:
                reviewed = self.at(filed + timedelta(days=2), 14)
                Employee.objects.filter(pk=employee.pk).update(reviewed_by=self.hr, reviewed_at=reviewed)
                self.audit(self.hr, f"Rejected registration for employee {employee.pk}", reviewed)

    # ------------------------------------------------------------ PDS details
    def _seed_pds_details(self):
        self._log("PDS family, education, eligibility, and service history")
        family, education, eligibility, work = [], [], [], []
        for row in ACTIVE_PERSONNEL:
            (username, first, middle, last, sex, civil, dob, hired, role, school_key, position, grade,
             department, supervisor, degree, college, grad_degree, flags) = row
            employee = self.employees[username]
            rng = _rng("pds", username)

            married_woman = sex == "Female" and civil in ("Married", "Widowed")
            father_surname = middle if married_woman else last
            mother_maiden = rng.choice(SURNAMES) if married_woman else middle
            family.append(FamilyMember(employee=employee, relationship="FATHER", surname=father_surname,
                                       first_name=rng.choice(MALE_FIRST), middle_name=rng.choice(SURNAMES)))
            family.append(FamilyMember(employee=employee, relationship="MOTHER", surname=mother_maiden,
                                       first_name=rng.choice(FEMALE_FIRST), middle_name=rng.choice(SURNAMES)))
            if civil == "Married":
                job, employer = rng.choice(SPOUSE_JOBS)
                spouse_maiden = rng.choice(SURNAMES)
                family.append(FamilyMember(
                    employee=employee, relationship="SPOUSE", surname=last,
                    first_name=rng.choice(MALE_FIRST if sex == "Female" else FEMALE_FIRST),
                    middle_name=spouse_maiden, occupation=job, employer=employer,
                ))
            if civil in ("Married", "Widowed"):
                child_middle = middle if sex == "Female" else rng.choice(SURNAMES)
                first_child = date(max(dob.year + 26, hired.year - 2), rng.randint(1, 12), rng.randint(1, 28))
                for child_index in range(rng.randint(1, 3)):
                    born = first_child.replace(year=first_child.year + child_index * rng.randint(2, 4))
                    if born >= self.today - timedelta(days=200):
                        break
                    child_sex_pool = FEMALE_FIRST if rng.random() < 0.5 else MALE_FIRST
                    family.append(FamilyMember(
                        employee=employee, relationship="CHILD", date_of_birth=born,
                        full_name=f"{rng.choice(child_sex_pool)} {child_middle} {last}",
                    ))

            elem_end, sec_end = dob.year + 12, dob.year + 16
            college_end = sec_end + 4
            education.extend([
                Education(employee=employee, level="ELEMENTARY", school_name=rng.choice(ELEMENTARY_SCHOOLS),
                          degree_course="Primary Education", period_from=str(dob.year + 6),
                          period_to=str(elem_end), year_graduated=str(elem_end), highest_level="Graduated"),
                Education(employee=employee, level="SECONDARY", school_name=rng.choice(SECONDARY_SCHOOLS),
                          degree_course="Secondary Education", period_from=str(elem_end),
                          period_to=str(sec_end), year_graduated=str(sec_end), highest_level="Graduated"),
                Education(employee=employee, level="COLLEGE", school_name=college, degree_course=degree,
                          period_from=str(sec_end), period_to=str(college_end), year_graduated=str(college_end),
                          highest_level="Graduated",
                          honors_received="Cum Laude" if rng.random() < 0.2 else ""),
            ])
            if grad_degree:
                grad_end = min(max(hired.year + 3, college_end + 4), self.today.year - 1)
                education.append(Education(
                    employee=employee, level="GRADUATE", school_name=rng.choice([
                        "Manuel S. Enverga University Foundation", "Philippine Normal University",
                        "Southern Luzon State University"]),
                    degree_course=grad_degree, period_from=str(grad_end - 3), period_to=str(grad_end),
                    year_graduated=str(grad_end), highest_level="Graduated"))

            exam_year = college_end
            if role in (Role.TEACHING, Role.PRINCIPAL, Role.SUPERINTENDENT):
                eligibility.append(Eligibility(
                    employee=employee, service="Licensure Examination for Professional Teachers (LEPT)",
                    rating=f"{rng.uniform(78, 90):.2f}", date_of_exam=date(exam_year, 9, rng.randint(20, 28)),
                    place_of_exam="Lucena City", license_number=f"{rng.randint(1000000, 1999999):07d}",
                    validity_date=date(self.today.year + rng.randint(1, 2), dob.month, min(dob.day, 28)),
                ))
                if role == Role.SUPERINTENDENT:
                    eligibility.append(Eligibility(
                        employee=employee, service="Career Executive Service Eligibility (CESE)", rating="Passed",
                        date_of_exam=date(hired.year + 12, 3, 15), place_of_exam="Quezon City"))
            elif flags.get("eligibility") == "CPA":
                eligibility.append(Eligibility(
                    employee=employee, service="Certified Public Accountant (CPA) Licensure Examination",
                    rating=f"{rng.uniform(76, 84):.2f}", date_of_exam=date(exam_year, 10, rng.randint(10, 20)),
                    place_of_exam="Manila", license_number=f"{rng.randint(100000, 199999):07d}",
                    validity_date=date(self.today.year + 1, dob.month, min(dob.day, 28))))
            else:
                sub = flags.get("eligibility") == "Subprofessional"
                eligibility.append(Eligibility(
                    employee=employee,
                    service="Career Service Subprofessional" if sub else "Career Service Professional",
                    rating=f"{rng.uniform(80, 88):.2f}", date_of_exam=date(exam_year + 1, 3, rng.randint(10, 25)),
                    place_of_exam="Lucena City"))

            work.extend(self._work_history(employee, row, rng, college_end))

        FamilyMember.objects.bulk_create(family)
        Education.objects.bulk_create(education)
        Eligibility.objects.bulk_create(eligibility)
        WorkExperience.objects.bulk_create(work)

    def _sg_amount(self, grade):
        if grade in self.salary_grades:
            return self.salary_grades[grade].amount
        return EXTRA_SG_AMOUNTS.get(grade, Decimal("30000.00"))

    def _work_history(self, employee, row, rng, college_end):
        username, position, grade, hired, role = row[0], row[10], row[11], row[7], row[8]
        ladder = CAREER_LADDERS.get(position, [])
        steps = ladder + [(position, grade)]
        latest_start = max(hired, self.today - timedelta(days=400))
        span = (latest_start - hired).days
        starts = [hired]
        for index in range(1, len(steps)):
            boundary = hired + timedelta(days=span * index // max(len(steps) - 1, 1))
            starts.append(max(date(boundary.year, boundary.month, 1), starts[-1] + timedelta(days=200)))

        rows = []
        if role == Role.TEACHING and hired.year - college_end >= 2:
            rows.append(WorkExperience(
                employee=employee, date_from=date(college_end, 6, 1), date_to=date(hired.year - 1, 3, 31),
                position_title="Teacher", agency="Sacred Heart College of Lucena (Basic Education Department)",
                monthly_salary=Decimal("14000.00"), salary_grade="", status_of_appointment="Contractual",
                is_gov_service=False))
        for index, (title, step_grade) in enumerate(steps):
            start = starts[index]
            is_current = index == len(steps) - 1
            end = None if is_current else starts[index + 1] - timedelta(days=1)
            if is_current:
                salary, sg_step = employee.salary, f"{step_grade}-1"
            else:
                years_ago = max((self.today - start).days / 365.25, 0)
                salary = _money(self._sg_amount(step_grade) * Decimal(str(round(0.965 ** years_ago, 4))))
                step = 1 + min(7, ((end - start).days // 365) // 3)
                sg_step = f"{step_grade}-{step}"
            rows.append(WorkExperience(
                employee=employee, date_from=start, date_to=end, is_present=is_current, position_title=title,
                agency="Department of Education - Schools Division of Lucena City",
                monthly_salary=salary, salary_grade=sg_step, status_of_appointment="Permanent",
                is_gov_service=True))
        return rows

    # ------------------------------------------------------------- attendance
    def _seed_attendance(self):
        self._log("Daily time records, monthly DTR reports, and approvals")
        if self.window_start > self.yesterday:
            return
        months = sorted({(c["start"].year, c["start"].month) for c in self.cutoffs})
        batches, reports = {}, {}
        for cutoff in self.cutoffs:
            imported = self.at(min(cutoff["end"], self.yesterday) + timedelta(days=1), 8, 30)
            batch = AttendanceImportBatch.objects.create(
                checksum=hashlib.sha256(f"seed-dtr-{cutoff['label']}".encode()).hexdigest(),
                filename=f"SDO-Lucena_DTR_{cutoff['start']:%B_%Y}_{cutoff['start'].day}-{min(cutoff['end'], self.yesterday).day}.xlsx",
                uploaded_by=self.hr, start_date=cutoff["start"], end_date=min(cutoff["end"], self.yesterday),
            )
            AttendanceImportBatch.objects.filter(pk=batch.pk).update(imported_at=imported)
            batches[cutoff["label"]] = batch
            self.audit(self.hr, f"Imported DTR file '{batch.filename}'", imported)

        cutoff_for = {}
        for cutoff in self.cutoffs:
            for offset in range((cutoff["end"] - cutoff["start"]).days + 1):
                cutoff_for[cutoff["start"] + timedelta(days=offset)] = cutoff

        records = []
        for username, employee in self.employees.items():
            role = self.roles[username]
            school_key = next(row[9] for row in ACTIVE_PERSONNEL if row[0] == username)
            for year, month in months:
                last_cutoff = [c for c in self.cutoffs if (c["start"].year, c["start"].month) == (year, month)][-1]
                report = DTRReport.objects.create(
                    employee_record=employee, batch=batches[last_cutoff["label"]],
                    section_unit=self.school_tags[school_key], employee_id=employee.agency_employee_no,
                    employee_name=f"{employee.last_name}, {employee.first_name}", month=calendar.month_name[month],
                    year=year, filename=batches[last_cutoff["label"]].filename, uploaded_by=self.hr,
                )
                reports[(username, year, month)] = report

            late_rate = LATE_RATES.get(username, 0.04)
            ob_pool = OB_REMARKS["SDO"] if school_key == "sdo" else OB_REMARKS.get(role, OB_REMARKS[Role.TEACHING])
            cursor = max(self.window_start, employee.date_hired)
            while cursor <= self.yesterday:
                day = cursor
                cursor += timedelta(days=1)
                if day.weekday() >= 5:
                    continue
                cutoff = cutoff_for[day]
                rng = _rng("dtr", username, day.isoformat())
                values, remarks = self._day_values(username, day, rng, late_rate, ob_pool, cutoff)
                approved = cutoff["stage"] != "open"
                records.append(Attendance(
                    employee=employee, report=reports[(username, day.year, day.month)], date=day,
                    remarks=remarks, is_dtr_approved=approved,
                    dtr_approved_by=self.hr if approved else None,
                    dtr_approved_at=self.at(cutoff["end"] + timedelta(days=2), 15) if approved else None,
                    **values,
                ))
        Attendance.objects.bulk_create(records, batch_size=500)
        self.counts["attendance"] = len(records)

        for cutoff in self.cutoffs:
            in_cutoff = [r for r in records if cutoff["start"] <= r.date <= cutoff["end"]]
            AttendanceImportBatch.objects.filter(pk=batches[cutoff["label"]].pk).update(imported_rows=len(in_cutoff))
            if cutoff["stage"] != "open" and in_cutoff:
                staff = len({r.employee_id for r in in_cutoff})
                self.audit(self.hr, f"Bulk approved DTR for {staff} employees ({len(in_cutoff)} records) for "
                                    f"{cutoff['start']:%Y-%m}", self.at(cutoff["end"] + timedelta(days=2), 15))

    def _day_values(self, username, day, rng, late_rate, ob_pool, cutoff):
        if day in self.leave_dates[username]:
            return compute_dtr_metrics(day=day, explicit={"attendance": "On Leave"}) | self._blank(), "Approved leave"
        if day in self.holidays:
            return compute_dtr_metrics(day=day, explicit={"attendance": "Holiday"}) | self._blank(), self.holidays[day]

        roll = rng.random()
        if roll < 0.012 and username not in ("superintendent", "admin"):
            return compute_dtr_metrics(day=day) | self._blank(), ""
        if roll < 0.030:
            return (compute_dtr_metrics(day=day, explicit={"attendance": "Official Business"}) | self._blank(),
                    rng.choice(ob_pool))

        if rng.random() < late_rate:
            am_in = time(8, rng.randint(3, 28))
        else:
            am_in = time(7, rng.randint(12, 58))
        am_out = time(12, rng.randint(0, 9))
        pm_in = time(12, rng.randint(40, 59))
        pm_out = time(17, rng.randint(0, 25))
        if rng.random() < 0.03:
            pm_out = time(16, rng.randint(15, 45))

        if cutoff["stage"] == "open" and rng.random() < 0.05:
            pm_out = None  # forgot to log out; HR sees it as incomplete before approval
        times = {"am_in": am_in, "am_out": am_out, "pm_in": pm_in, "pm_out": pm_out}
        metrics = compute_dtr_metrics(**times, day=day)
        return {**times, **metrics}, ""

    @staticmethod
    def _blank():
        return {"am_in": None, "am_out": None, "pm_in": None, "pm_out": None}

    # ------------------------------------------------------------ locations
    def _seed_locations(self):
        self._log("Facility geofence statuses and movement events")
        west1 = self.schools.get("west1")

        # (username, status, is_flagged, match_method, lat, lng, detected_school, error_code, minutes_ago, prior_events)
        samples = [
            (
                "principal_west1", LocationStatus.IN_FACILITY, False, MatchMethod.POLYGON,
                Decimal("13.934920"), Decimal("121.605280"), west1, "", 2,
                [(LocationStatus.IN_FACILITY, False, MatchMethod.POLYGON, Decimal("13.934910"), Decimal("121.605290"), west1, "", 180)],
            ),
            (
                "juandelacruz", LocationStatus.IN_FACILITY, False, MatchMethod.POLYGON,
                Decimal("13.935180"), Decimal("121.605420"), west1, "", 1,
                [(LocationStatus.IN_FACILITY, False, MatchMethod.POLYGON, Decimal("13.935150"), Decimal("121.605400"), west1, "", 170)],
            ),
            (
                "irene.manalo", LocationStatus.IN_FACILITY, False, MatchMethod.POLYGON,
                Decimal("13.934650"), Decimal("121.605150"), west1, "", 3,
                [(LocationStatus.IN_FACILITY, False, MatchMethod.POLYGON, Decimal("13.934650"), Decimal("121.605150"), west1, "", 165)],
            ),
            (
                "camille.enriquez", LocationStatus.OUTSIDE_FACILITY, True, MatchMethod.NONE,
                Decimal("13.935850"), Decimal("121.605300"), None, "", 4,
                [
                    (LocationStatus.IN_FACILITY, False, MatchMethod.POLYGON, Decimal("13.934700"), Decimal("121.605350"), west1, "", 160),
                    (LocationStatus.OUTSIDE_FACILITY, True, MatchMethod.NONE, Decimal("13.935850"), Decimal("121.605300"), None, "", 30),
                ],
            ),
            (
                "grace.villanueva", LocationStatus.LOCATION_OFF, True, MatchMethod.NONE,
                None, None, None, "permission_denied", 2,
                [(LocationStatus.LOCATION_OFF, True, MatchMethod.NONE, None, None, None, "permission_denied", 90)],
            ),
            # Visiting employee from another school detected inside Lucena West I's GeoJSON polygon
            (
                "maria.santos", LocationStatus.OTHER_SCHOOL, True, MatchMethod.POLYGON,
                Decimal("13.934810"), Decimal("121.605490"), west1, "", 2,
                [(LocationStatus.OTHER_SCHOOL, True, MatchMethod.POLYGON, Decimal("13.934810"), Decimal("121.605490"), west1, "", 40)],
            ),
        ]

        for username, status, is_flagged, method, lat, lng, detected, err, mins_ago, events in samples:
            emp = self.employees.get(username)
            if not emp:
                continue
            ping_at = self.now - timedelta(minutes=mins_ago)
            last_transition = self.now - timedelta(minutes=events[-1][7]) if events else ping_at
            EmployeeLocationStatus.objects.update_or_create(
                employee=emp,
                defaults={
                    "status": status,
                    "is_flagged": is_flagged,
                    "match_method": method,
                    "latitude": lat,
                    "longitude": lng,
                    "accuracy_meters": 12.0 if lat is not None else None,
                    "detected_school": detected,
                    "location_error": err,
                    "last_ping_at": ping_at,
                    "status_since": last_transition,
                },
            )
            prev_status = ""
            for ev_status, ev_flag, ev_method, ev_lat, ev_lng, ev_det, ev_err, ev_mins_ago in events:
                EmployeeLocationEvent.objects.create(
                    employee=emp,
                    status=ev_status,
                    previous_status=prev_status,
                    is_flagged=ev_flag,
                    match_method=ev_method,
                    latitude=ev_lat,
                    longitude=ev_lng,
                    accuracy_meters=12.0 if ev_lat is not None else None,
                    assigned_school=emp.school,
                    detected_school=ev_det,
                    location_error=ev_err,
                    recorded_at=self.now - timedelta(minutes=ev_mins_ago),
                )
                prev_status = ev_status

    # ---------------------------------------------------------------- summary
    def _print_summary(self):
        from core.models import (
            Applicant, LeaveRequest, LoanPayment, Payroll, PerformanceReview, ProvidentLoan,
        )
        lines = [
            ("Users", User.objects.count()),
            ("Employees", Employee.objects.count()),
            ("Attendance rows", Attendance.objects.count()),
            ("Leave applications", LeaveRequest.objects.count()),
            ("Provident loans", ProvidentLoan.objects.count()),
            ("Loan payments", LoanPayment.objects.count()),
            ("Payroll records", Payroll.objects.count()),
            ("Applicants", Applicant.objects.count()),
            ("IPCRF reviews", PerformanceReview.objects.count()),
            ("Notifications", Notification.objects.count()),
            ("Audit entries", AuditLog.objects.count()),
        ]
        self.stdout.write(self.style.SUCCESS("\nSeed complete."))
        for label, value in lines:
            self.stdout.write(f"  {label}: {value}")
        stages = ", ".join(f"{c['label']} ({c['stage']})" for c in self.cutoffs) or "none"
        self.stdout.write(f"  Payroll cutoffs: {stages}")
        self.stdout.write(f"\nPassword for every account: {DEFAULT_PASSWORD}")
        self.stdout.write("  admin             System administrator")
        self.stdout.write("  hr_lucena         HR (Administrative Officer V)")
        self.stdout.write("  superintendent    Schools Division Superintendent")
        self.stdout.write("  accountant        Accountant III")
        self.stdout.write("  principal_lcnhs   Principal, Lucena City NHS (also principal_ggnhs, _west1, _south1, _east1)")
        self.stdout.write("  maria.santos      Teacher I, Lucena City NHS")
        self.stdout.write("  roberto.navarro   Administrative Officer II, SDO")
