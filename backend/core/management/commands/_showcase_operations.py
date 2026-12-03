"""Operational seeding methods (loans, payroll, recruitment, IPCRF, files, audit) for seed_showcase_data."""
from datetime import timedelta
from decimal import Decimal

from core.models import (
    Applicant,
    ApplicantDocument,
    AuditLog,
    EmployeeDocument,
    LeaveRequest,
    LoanDocument,
    LoanPayment,
    Notification,
    NotificationTaskDismissal,
    PDSUpload,
    Payroll,
    PerformanceReview,
    ProvidentLoan,
    Role,
)
from core.services.payroll import PayrollCalculator
from core.services.performance import is_promotion_eligible

from ._showcase_data import (
    APPLICANT_STATUSES,
    FEMALE_NAMES,
    LAST_NAMES,
    LOAN_STATUSES,
    MALE_NAMES,
    MIDDLE_NAMES,
    POSITIONS_APPLIED,
)


class ShowcaseOperationsMixin:
    def _seed_loans(self):
        self._progress("Provident fund loans and documents")
        applicants = [
            employee
            for employee in self.employees
            if employee.user
            and employee.user.role in (Role.TEACHING, Role.NON_TEACHING, Role.PRINCIPAL)
            and employee.salary < self.salary_grades[26].amount
        ]
        co_maker_default = self.users["superintendent"].employee_profile
        status_plan = []
        for status in LOAN_STATUSES:
            status_plan.extend([status] * 8)

        for index, status in enumerate(status_plan):
            employee = applicants[index % len(applicants)]
            eligible_co_makers = [
                cand for cand in applicants
                if cand.pk != employee.pk and (cand.salary or 0) >= (employee.salary or 0)
            ]
            co_maker = self.rng.choice(eligible_co_makers) if eligible_co_makers else co_maker_default
            amount = Decimal(str(self.rng.choice([15000, 20000, 30000, 50000, 60000, 80000])))
            purpose = ["general", "medical", "calamity", "educational", "emergency"][index % 5]
            reviewed_by = None
            reviewed_at = None
            date_granted = None
            if status in ("verified", "approved", "released", "rejected", "paid"):
                reviewed_by = self.accountant_user if status in ("verified", "rejected") else self.superintendent_user
                reviewed_at = self._aware(self.today - timedelta(days=max(1, 50 - index)))
            if status in ("released", "paid"):
                date_granted = self.windows[0]["start"] + timedelta(days=5)

            loan = ProvidentLoan.objects.create(
                employee=employee,
                loan_amount=amount,
                interest_rate=Decimal("6.00"),
                term_months=self.rng.choice([12, 24, 36]),
                status=status,
                purpose=purpose,
                letter_request=f"Request for provident fund loan for {purpose}.",
                co_maker=co_maker,
                remarks=self.rng.choice([
                    "Verified complete documentation.",
                    "Approved by the Superintendent.",
                    "Released through payroll.",
                    "Application endorsed for review.",
                ]),
                reviewed_by=reviewed_by,
                reviewed_at=reviewed_at,
                date_granted=date_granted,
                station_code=self._slug(employee.school.name if employee.school else "division").upper()[:12],
            )
            ProvidentLoan.objects.filter(pk=loan.pk).update(
                date_applied=self.today - timedelta(days=max(2, 60 - index))
            )

            for doc_type in ("laf", "letter_request", "auth_deduct", "payslip"):
                if self.rng.random() < 0.65:
                    LoanDocument.objects.create(
                        loan=loan,
                        doc_type=doc_type,
                        file=self._pdf(f"loan_{loan.pk}_{doc_type}", [employee.first_name, employee.last_name, doc_type]),
                    )

            loan.refresh_from_db()
            if status == "paid":
                guard = 0
                while loan.current_balance > Decimal("0.00") and guard < 80:
                    payment_amount = min(loan.monthly_payment, loan.current_balance)
                    LoanPayment.objects.create(
                        loan=loan,
                        amount_paid=payment_amount.quantize(Decimal("0.01")),
                        posted_by=self.accountant_user,
                    )
                    loan.refresh_from_db()
                    guard += 1

    def _seed_payroll(self):
        self._progress("Payroll records")
        accountant = self.accountant_user
        for window_index, window in enumerate(self.windows):
            for half in ("first", "second"):
                if f"{half}_start" not in window:
                    continue
                label = window[f"{half}_label"]
                start = window[f"{half}_start"]
                end = window[f"{half}_end"]
                if start > min(end, self.today):
                    continue

                for employee_index, employee in enumerate(self.employees):
                    if employee.user is None:
                        continue
                    calc = PayrollCalculator.compute(employee, label, start, end)
                    if window_index <= len(self.windows) - 4:
                        status = "released" if employee_index % 9 != 0 else "approved"
                    elif window_index == len(self.windows) - 3:
                        status = "released" if employee_index % 4 == 0 else "approved"
                    elif window_index == len(self.windows) - 2:
                        status = "approved" if employee_index % 3 == 0 else "draft"
                    else:
                        status = "draft" if employee_index % 4 != 0 else "approved"

                    release_date = None
                    if status == "released":
                        release_date = self._aware(min(end + timedelta(days=5), self.today))

                    payroll = Payroll.objects.create(
                        employee=employee,
                        cutoff_period=label,
                        status=status,
                        date_released=release_date,
                        **calc,
                    )
                    if status == "released" and payroll.loans > 0:
                        LoanPayment.allocate_payroll_deduction(
                            employee,
                            payroll.loans,
                            posted_by=accountant,
                        )

    def _seed_recruitment(self):
        self._progress("Recruitment applicants")
        applicants = []
        for index, status in enumerate(APPLICANT_STATUSES):
            for _ in range(5 if status in ("applied", "comparative_assessment", "interview") else 4):
                sex = "Female" if self.rng.random() < 0.6 else "Male"
                first = self.rng.choice(FEMALE_NAMES if sex == "Female" else MALE_NAMES)
                last = self.rng.choice(LAST_NAMES)
                email = f"{self._slug(first)}.{self._slug(last)}.{len(applicants) + 1}@gmail.com"
                if status in ("applied", "initial_evaluation", "disqualified"):
                    scores = (self.rng.uniform(6, 10), self.rng.uniform(4, 8), self.rng.uniform(3, 8), 0, 0, 0)
                else:
                    scores = (
                        self.rng.uniform(8, 10),
                        self.rng.uniform(6, 10),
                        self.rng.uniform(6, 10),
                        self.rng.uniform(24, 35),
                        self.rng.uniform(17, 25),
                        self.rng.uniform(7, 10),
                    )
                applicant = Applicant.objects.create(
                    first_name=first,
                    middle_name=self.rng.choice(MIDDLE_NAMES),
                    last_name=last,
                    email=email,
                    phone=f"09{self.rng.randint(100000000, 999999999)}",
                    position_applied=POSITIONS_APPLIED[index % len(POSITIONS_APPLIED)],
                    status=status,
                    education_score=Decimal(str(round(scores[0], 2))),
                    training_score=Decimal(str(round(scores[1], 2))),
                    experience_score=Decimal(str(round(scores[2], 2))),
                    demo_teaching_score=Decimal(str(round(scores[3], 2))),
                    exam_score=Decimal(str(round(scores[4], 2))),
                    interview_score=Decimal(str(round(scores[5], 2))),
                    is_notified=self.rng.random() < 0.5,
                    notes=f"Processed under Lucena City division recruitment workflow ({status}).",
                )
                Applicant.objects.filter(pk=applicant.pk).update(
                    date_applied=self._aware(self.today - timedelta(days=self.rng.randint(5, 170)))
                )
                applicants.append(applicant)

                if self.rng.random() < 0.55:
                    ApplicantDocument.objects.create(
                        applicant=applicant,
                        document_type=self.rng.choice(["PDS", "Resume", "Transcript of Records", "Certificate"]),
                        file=self._pdf(f"applicant_{applicant.pk}_document", [first, last, status]),
                        filename=f"{self._slug(first)}_{self._slug(last)}_document.pdf",
                    )

    def _seed_performance(self):
        self._progress("IPCRF performance reviews")
        periods = ["SY 2024-2025 (Annual)", "SY 2025-2026 (Mid-year)"]
        for employee_index, employee in enumerate(self.employees):
            for period_index, period in enumerate(periods):
                incomplete = period_index == 1 and employee_index % 7 == 0
                punctuality = self.rng.randint(3, 5)
                quality = self.rng.randint(3, 5)
                behavior = self.rng.randint(3, 5)
                eligible = (
                    False
                    if incomplete
                    else is_promotion_eligible(punctuality, quality, behavior)
                )
                review = PerformanceReview.objects.create(
                    employee=employee,
                    period=period,
                    punctuality_score=None if incomplete else punctuality,
                    quality_score=None if incomplete else quality,
                    behavior_score=None if incomplete else behavior,
                    is_promotion_eligible=eligible,
                    ai_summary=(
                        "Meets expectations across the scored IPCRF dimensions."
                        if not incomplete
                        else "Scores pending completion for this review period."
                    ),
                    ipcrf_file=self._pdf(
                        f"ipcrf_{employee.pk}_{period_index}",
                        [employee.first_name, employee.last_name, period],
                    ),
                )
                PerformanceReview.objects.filter(pk=review.pk).update(
                    date_evaluated=self._aware(self.today - timedelta(days=45 + period_index * 120))
                )

    def _seed_files(self):
        self._progress("PDS uploads and employee documents")
        for index, employee in enumerate(self.employees[:12]):
            status = "SUCCESS" if index % 5 != 4 else "FAILED"
            education = list(employee.education.all())
            eligibility = list(employee.eligibilities.all())
            work = list(employee.work_experience.all())
            PDSUpload.objects.create(
                employee=employee,
                file=self._pdf(f"pds_upload_{employee.pk}", [employee.first_name, employee.last_name, "Personal Data Sheet"]),
                confidence_avg=round(self.rng.uniform(0.72, 0.99), 3),
                status=status,
                raw_response={"source": "pds-ocr-parser", "status": status},
                extracted_data={
                    "personal_information": {
                        "surname": employee.last_name,
                        "first_name": employee.first_name,
                        "middle_name": employee.middle_name,
                    },
                    "education": [row.degree_course for row in education if row.degree_course],
                    "eligibility": [row.service for row in eligibility if row.service],
                    "work_experience": [row.position_title for row in work if row.position_title],
                }
                if status == "SUCCESS"
                else None,
            )

        for employee in self.employees:
            for doc_type in ("PDS", "Appointment", "Service Record"):
                if self.rng.random() < 0.45:
                    is_verified = doc_type != "Service Record"
                    EmployeeDocument.objects.create(
                        employee=employee,
                        document_type=doc_type,
                        file=self._pdf(f"employee_{employee.pk}_{doc_type}", [employee.first_name, employee.last_name, doc_type]),
                        file_name=f"{self._slug(doc_type)}_{employee.pk}.pdf",
                        verified=is_verified,
                        verified_by=self.hr_user if is_verified else None,
                        verified_at=self._aware(self.today - timedelta(days=20)) if is_verified else None,
                    )

    def _seed_notifications_and_audit(self):
        self._progress("Notifications and audit activity")
        recipients = list(self.users.values())
        leave_ids = list(LeaveRequest.objects.values_list("pk", flat=True))
        loan_ids = list(ProvidentLoan.objects.values_list("pk", flat=True))
        payroll_ids = list(Payroll.objects.values_list("pk", flat=True))

        notifications = [
            Notification(
                recipient=self.rng.choice(recipients),
                title=title,
                source_type=source_type,
                source_id=source_id,
            )
            for title, source_type, source_id in (
                [("Leave application updated", "leave", self.rng.choice(leave_ids)) for _ in range(60)]
                + [("Provident loan updated", "loan", self.rng.choice(loan_ids)) for _ in range(45)]
                + [("Payslip available", "payroll", self.rng.choice(payroll_ids)) for _ in range(45)]
            )
            if source_id
        ]
        Notification.objects.bulk_create(notifications, batch_size=300)
        for notification in notifications:
            created = self._aware(self.today - timedelta(days=self.rng.randint(0, 150)))
            read_at = created + timedelta(days=1) if self.rng.random() < 0.55 else None
            dismissed_at = read_at + timedelta(days=1) if read_at and self.rng.random() < 0.25 else None
            Notification.objects.filter(pk=notification.pk).update(
                created_at=created,
                read_at=read_at,
                dismissed_at=dismissed_at,
            )

        task_keys = []
        if leave_ids:
            task_keys.append(f"leave:{leave_ids[0]}")
        if loan_ids:
            task_keys.append(f"loan:{loan_ids[0]}")
        if task_keys:
            for user in recipients[:20]:
                NotificationTaskDismissal.objects.create(
                    recipient=user,
                    task_key=self.rng.choice(task_keys),
                )

        audit_actors = [
            self.users["admin"],
            self.hr_user,
            self.superintendent_user,
            self.accountant_user,
            self.users["principal_lcnhs"],
        ]
        actions = []
        for index in range(220):
            actor = self.rng.choice(audit_actors)
            action = self.rng.choice(
                [
                    "Approved payroll",
                    "Released payroll",
                    "Processed leave application",
                    "Verified provident loan",
                    "Released provident loan funds",
                    "Updated employee record",
                    "Reviewed DTR submission",
                    "Created School record",
                ]
            )
            entry = AuditLog.objects.create(user=actor, action=f"{action} (Ref #{index + 1:03d})")
            actions.append((entry.pk, self._aware(self.today - timedelta(days=self.rng.randint(0, 180)))))
        for pk, timestamp in actions:
            AuditLog.objects.filter(pk=pk).update(timestamp=timestamp)
