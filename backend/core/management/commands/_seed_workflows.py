"""Leave, loan, payroll, recruitment, IPCRF, and 201-file seeding for seed_data."""
from datetime import timedelta
from decimal import Decimal

from core.models import (
    Applicant,
    ApplicantDocument,
    EmployeeDocument,
    LeaveAction,
    LeaveRequest,
    LoanDocument,
    LoanPayment,
    Payroll,
    PerformanceReview,
    ProvidentLoan,
    Role,
)
from core.services.payroll import PayrollCalculator
from core.services.performance import compute_rpms_score, is_promotion_eligible

from ._seed_catalog import ACTIVE_PERSONNEL, RECRUITMENT_APPLICANTS
from ._seed_media import make_official_pdf

LEAVE_STATUS_LABELS = dict(LeaveRequest.STATUS_CHOICES)
LEAVE_TYPE_LABELS = dict(LeaveRequest.TYPE_CHOICES)

# Past leaves sit inside the attendance window. `at` is the position (0-1) in the list of past workdays.
PAST_LEAVES = [
    {"who": "marites.cruz", "type": "sick", "at": 0.08, "days": 2, "status": "approved",
     "illness": "Acute gastroenteritis", "hospital": False},
    {"who": "roberto.navarro", "type": "vacation", "at": 0.20, "days": 3, "status": "approved",
     "place": "Baguio City, Benguet"},
    {"who": "clarissa.reyes", "type": "special_privilege", "at": 0.35, "days": 2, "status": "approved",
     "place": "Tagaytay City, Cavite (wedding anniversary)"},
    {"who": "ricardo.dalisay", "type": "special_privilege", "at": 0.45, "days": 2, "status": "rejected",
     "place": "Lucena City",
     "reason": "Requested dates fall on the scheduled release of learner records (SF10) for transferees. "
               "Please file for another date."},
    {"who": "patricia.lim", "type": "solo_parent", "at": 0.50, "days": 2, "status": "approved"},
    {"who": "angelo.aquino", "type": "vacation", "at": 0.55, "days": 3, "status": "rejected",
     "place": "Boracay, Aklan",
     "reason": "Requested dates fall within the quarterly examination week. Coordinate with your "
               "department head and refile after the examination schedule."},
    {"who": "principal_east1", "type": "vacation", "at": 0.62, "days": 2, "status": "approved",
     "place": "Naga City, Camarines Sur (family visit)"},
    {"who": "bianca.velasco", "type": "sick", "at": 0.75, "days": 1, "status": "approved",
     "illness": "Acute upper respiratory infection", "hospital": False},
    {"who": "paolo.mendoza", "type": "vacation", "at": 0.88, "days": 1, "status": "approved",
     "place": "Lucena City (LTO license renewal)"},
]

# Upcoming leaves. `at` is an index into the list of workdays starting two days from today.
UPCOMING_LEAVES = [
    {"who": "maria.santos", "type": "vacation", "at": 2, "days": 3, "status": "pending_supervisor",
     "place": "Puerto Galera, Oriental Mindoro"},
    {"who": "dennis.atienza", "type": "paternity", "at": 0, "days": 7, "status": "pending_supervisor"},
    {"who": "irene.manalo", "type": "forced", "at": 6, "days": 5, "status": "pending_supervisor"},
    {"who": "juandelacruz", "type": "sick", "at": 4, "days": 3, "status": "pending_hr",
     "illness": "Scheduled tonsillectomy, Quezon Medical Center", "hospital": True},
    {"who": "noel.macaraig", "type": "vacation", "at": 8, "days": 2, "status": "pending_hr",
     "place": "Tagaytay City, Cavite"},
    {"who": "jocelyn.dimaculangan", "type": "vacation", "at": 3, "days": 2, "status": "pending_hr",
     "place": "Lucban, Quezon"},
    {"who": "principal_lcnhs", "type": "vacation", "at": 10, "days": 3, "status": "pending_superintendent",
     "place": "Cebu City (family reunion)"},
    {"who": "sheila.capistrano", "type": "vacation", "at": 5, "days": 2, "status": "returned",
     "place": "Within the Philippines",
     "reason": "Indicate the specific destination in Item 6.B and attach your class coverage plan, then resubmit."},
]

LOANS = [
    {"who": "marites.cruz", "purpose": "general", "amount": "60000.00", "term": 24, "status": "released",
     "comaker": "principal_lcnhs", "letter": "Provident loan for home roof repair after the typhoon season."},
    {"who": "dennis.atienza", "purpose": "calamity", "amount": "40000.00", "term": 12, "status": "released",
     "comaker": "principal_south1", "letter": "Calamity loan for flood damage to our house in Brgy. Cotta."},
    {"who": "patricia.lim", "purpose": "educational", "amount": "20000.00", "term": 12, "status": "paid",
     "comaker": "principal_south1", "letter": "Educational loan for my daughter's college enrollment."},
    {"who": "clarissa.reyes", "purpose": "educational", "amount": "80000.00", "term": 36, "status": "approved",
     "comaker": "principal_east1", "letter": "Educational loan for doctoral tuition and dissertation expenses.",
     "remarks": "Approved. Endorsed to the Accounting Section for fund release."},
    {"who": "roberto.navarro", "purpose": "medical", "amount": "50000.00", "term": 24, "status": "verified",
     "comaker": "hr_lucena", "letter": "Medical loan for my wife's hospitalization at Quezon Medical Center."},
    {"who": "juandelacruz", "purpose": "emergency", "amount": "30000.00", "term": 12, "status": "pending",
     "comaker": "principal_west1", "letter": "Emergency loan for electrical rewiring of our house."},
    {"who": "irene.manalo", "purpose": "medical", "amount": "45000.00", "term": 24, "status": "pending",
     "comaker": "principal_west1", "letter": "Medical loan for my mother's cataract operation."},
    {"who": "ramon.catapang", "purpose": "general", "amount": "70000.00", "term": 36, "status": "rejected",
     "comaker": "principal_lcnhs", "letter": "Provident loan for purchase of a motorcycle for daily commute.",
     "remarks": "Co-maker payslip and Authorization to Deduct were not attached. Re-apply with complete documents.",
     "skip_docs": {"comaker_payslip", "auth_deduct"}},
]

# Stations whose most recent completed cutoff the Superintendent has already approved.
APPROVED_REVIEW_STATIONS = {"sdo", "lcnhs", "ggnhs"}

TEACHING_APPLICANT_DOCS = ["letter_of_intent", "pds_file", "tor", "prc_documents", "checklist", "omnibus",
                           "privacy_consent"]
NON_TEACHING_APPLICANT_DOCS = ["letter_of_intent", "pds_file", "tor", "eligibility_certificate", "checklist",
                               "omnibus", "privacy_consent"]
APPLICANT_DOC_TITLES = {
    "letter_of_intent": "Letter of Intent", "pds_file": "Personal Data Sheet (CS Form 212)",
    "tor": "Transcript of Records", "prc_documents": "PRC License ID", "checklist": "Checklist of Requirements",
    "omnibus": "Omnibus Sworn Statement", "privacy_consent": "Data Privacy Consent Form",
    "eligibility_certificate": "Certificate of Eligibility",
}
APPLICANT_AGE_DAYS = {
    "applied": 4, "initial_evaluation": 12, "comparative_assessment": 26, "interview": 34,
    "background_investigation": 45, "appointment_proposed": 58, "rejected": 52, "disqualified": 16,
}

EMPLOYEE_DOC_TITLES = {
    "pds_file": "Personal Data Sheet (CS Form 212)", "latest_appointment": "Appointment (CS Form 33-A)",
    "employment_documents": "Service Record", "tor": "Transcript of Records", "prc_documents": "PRC License ID",
    "eligibility_certificate": "Certificate of Eligibility", "certificates_of_training": "Certificate of Training",
    "performance_rating": "IPCRF Rating Sheet",
}
# Recent uploads still waiting for HR verification.
UNVERIFIED_DOCS = {
    "maria.santos": ("certificates_of_training", "Division Training on MATATAG Curriculum, Grade 7 English"),
    "hannah.villareal": ("performance_rating", "IPCRF rating sheet, SY 2025-2026"),
    "analyn.cabrera": ("prc_documents", "Renewed PRC License ID"),
}


def _rating_label(score):
    if score >= 4.5:
        return "Outstanding"
    if score >= 3.5:
        return "Very Satisfactory"
    if score >= 2.5:
        return "Satisfactory"
    if score >= 1.5:
        return "Unsatisfactory"
    return "Poor"


class WorkflowSeedMixin:
    # ------------------------------------------------------------------ leave
    def _seed_leaves(self):
        self._log("Leave applications (CS Form 6) with routing history")
        past = self.workdays_between(self.window_start, self.yesterday)
        upcoming = self.workdays_between(self.today + timedelta(days=2), self.today + timedelta(days=90))
        self.username_by_pk = {emp.pk: username for username, emp in self.employees.items()}

        for spec in PAST_LEAVES:
            if len(past) < spec["days"] + 2:
                continue
            first = int(spec["at"] * (len(past) - spec["days"]))
            block = past[first:first + spec["days"]]
            self._create_leave(spec, block, filed_after=spec["type"] == "sick")
        for spec in UPCOMING_LEAVES:
            block = upcoming[spec["at"]:spec["at"] + spec["days"]]
            if len(block) == spec["days"]:
                self._create_leave(spec, block, filed_after=False, upcoming=True)

    def _leave_steps(self, teaching, status):
        if teaching:
            chain = {
                "pending_supervisor": [],
                "pending_hr": [("principal", "pending_hr")],
                "approved": [("principal", "pending_hr"), ("hr", "approved")],
                "rejected": [("principal", "rejected")],
                "returned": [("principal", "returned")],
            }
            return "pending_supervisor", chain[status]
        chain = {
            "pending_hr": [],
            "pending_superintendent": [("hr", "pending_superintendent")],
            "approved": [("hr", "pending_superintendent"), ("sds", "approved")],
            "rejected": [("hr", "rejected")],
        }
        return "pending_hr", chain[status]

    def _create_leave(self, spec, block, filed_after, upcoming=False):
        username = spec["who"]
        employee = self.employees[username]
        user = self.users[username]
        teaching = self.roles[username] == Role.TEACHING
        start, end = block[0], block[-1]
        days = Decimal(len(self.workdays_between(start, end)))
        principal = employee.supervisor if teaching else None
        principal_username = self.username_by_pk.get(principal.pk) if principal else None

        fields = {
            "employee": employee, "leave_type": spec["type"], "start_date": start, "end_date": end,
            "working_days_applied": days, "status": spec["status"],
            "workflow": "teaching" if teaching else "standard", "commutation": "not_requested",
        }
        if teaching:
            fields["assigned_principal"] = principal
        if spec["type"] in ("vacation", "special_privilege"):
            fields.update(is_within_philippines=True, location_details=spec.get("place", ""))
        if spec["type"] == "sick":
            fields.update(illness_details=spec["illness"], is_in_hospital=spec["hospital"])
        leave = LeaveRequest.objects.create(**fields)

        doc_title = {"sick": "Medical Certificate", "solo_parent": "Solo Parent Identification Card",
                     "paternity": "Certificate of Live Birth"}.get(spec["type"])
        if doc_title:
            pdf = make_official_pdf(f"leave_{leave.pk}_support", doc_title,
                                    [("Employee", f"{employee.first_name} {employee.last_name}"),
                                     ("Leave Type", LEAVE_TYPE_LABELS[spec["type"]]),
                                     ("Inclusive Dates", f"{start:%B %d, %Y} to {end:%B %d, %Y}")],
                                    [f"Supporting document for leave application #{leave.pk}."])
            leave.supporting_document.save(pdf.name, pdf, save=False)
        if spec["type"] == "paternity":
            contract = make_official_pdf(f"leave_{leave.pk}_marriage", "Certificate of Marriage (PSA)",
                                         [("Husband", f"{employee.first_name} {employee.last_name}")],
                                         ["Philippine Statistics Authority certified copy."])
            leave.paternity_marriage_contract.save(contract.name, contract, save=False)

        if upcoming:
            filed = self.today - timedelta(days=4)
        elif filed_after:
            filed = min(end + timedelta(days=1), self.yesterday)
        else:
            filed = start - timedelta(days=7)
        submitted_at = self.at(filed, 8, 30)
        LeaveRequest.objects.filter(pk=leave.pk).update(date_applied=submitted_at)

        initial, steps = self._leave_steps(teaching, spec["status"])
        self._leave_action(leave, user, "", initial, "Application submitted", submitted_at)

        previous = initial
        for offset, (actor_key, target) in enumerate(steps, start=1):
            when = self.at(filed + timedelta(days=offset), 10 + offset, 0)
            actor = {"principal": principal.user if principal else None, "hr": self.hr, "sds": self.sds}[actor_key]
            signature = None
            if target in ("rejected", "returned"):
                note = spec["reason"]
                if target == "rejected":
                    leave.rejection_stage = previous
                    leave.disapproval_reason = note
                else:
                    leave.correction_reason = note
            elif actor_key == "principal":
                note = "Approved and signed by principal; forwarded to HR"
                signature = self.signatures[principal_username]
                leave.principal_signature = signature
                leave.principal_signed_by = actor
                leave.principal_signed_at = when
            elif target == "pending_superintendent":
                note = "Leave request recommended and sent to Superintendent"
            elif actor_key == "hr":
                note = "Processing completed by HR"
            else:
                note = "Leave request approved"
            self._leave_action(leave, actor, previous, target, note, when, signature)
            previous = target

        if spec["status"] == "approved":
            employee.refresh_from_db()
            employee.deduct_leave(spec["type"], days)
            leave.approved_days_with_pay = days
            self.leave_dates[username].update(block)
        leave.save()
        self.counts["leaves"] += 1

    def _leave_action(self, leave, actor, old, new, note, when, signature=None):
        action = LeaveAction.objects.create(
            leave=leave, actor=actor, actor_name=actor.get_full_name() or actor.username,
            from_status=old, to_status=new, note=note, signature=signature,
        )
        LeaveAction.objects.filter(pk=action.pk).update(created_at=when)
        self.audit(actor, f"Leave #{leave.pk}: {note} ({old or 'new'} -> {new})", when)
        if old:
            self.notify(leave.employee.user, f"Leave application #{leave.pk}: {LEAVE_STATUS_LABELS[new]}",
                        "leave", leave.pk, when)

    # ------------------------------------------------------------------ loans
    def _seed_loans(self):
        self._log("Provident fund loans, documents, and payment ledgers")
        grant_day = self.window_start - timedelta(days=12)
        for spec in LOANS:
            employee = self.employees[spec["who"]]
            status = spec["status"]
            if status == "released":
                applied = grant_day - timedelta(days=20)
            elif status == "paid":
                grant_day_paid = (self.window_start - timedelta(days=430)).replace(day=5)
                applied = grant_day_paid - timedelta(days=20)
            else:
                applied = self.today - timedelta(days={"pending": 2, "verified": 9, "approved": 14,
                                                       "rejected": 20}[status])
            if spec["who"] == "irene.manalo":
                applied = self.today - timedelta(days=1)

            loan = ProvidentLoan.objects.create(
                employee=employee, loan_amount=Decimal(spec["amount"]), interest_rate=Decimal("6.00"),
                term_months=spec["term"], status="pending", purpose=spec["purpose"],
                letter_request=spec["letter"], co_maker=self.employees[spec["comaker"]],
                station_code=employee.school.name,
            )
            ProvidentLoan.objects.filter(pk=loan.pk).update(date_applied=applied)
            submitted = self.at(applied, 9, 30)
            self.audit(employee.user, f"Submitted provident loan application #{loan.pk}", submitted)
            self._loan_documents(loan, employee, spec, submitted)

            if status == "pending":
                continue
            verified_at = self.at(applied + timedelta(days=3), 10)
            if status == "rejected":
                loan.status, loan.remarks = "rejected", spec["remarks"]
                loan.reviewed_by, loan.reviewed_at = self.accountant, verified_at
                loan.save()
                self.audit(self.accountant, f"Rejected Loan #{loan.pk}: {employee}", verified_at)
                self.notify(employee.user, f"Loan #{loan.pk}: rejected", "loan", loan.pk, verified_at)
                continue
            loan.status = "verified"
            loan.save()
            self.audit(self.accountant, f"Verified loan documents for Loan #{loan.pk} ({employee})", verified_at)
            self.notify(employee.user, f"Loan #{loan.pk}: verified", "loan", loan.pk, verified_at)
            if status == "verified":
                continue

            approved_at = self.at(applied + timedelta(days=6), 11)
            loan.status = "approved"
            loan.remarks = spec.get("remarks", "Approved. Endorsed to the Accounting Section for fund release.")
            loan.reviewed_by, loan.reviewed_at = self.sds, approved_at
            loan.save()
            self.audit(self.sds, f"Approved Loan: {employee}", approved_at)
            self.notify(employee.user, f"Loan #{loan.pk}: approved", "loan", loan.pk, approved_at)
            if status == "approved":
                continue

            granted = grant_day if status == "released" else grant_day_paid
            released_at = self.at(granted, 14)
            loan.status, loan.date_granted = "released", granted
            loan.save()
            self.audit(self.accountant, f"Released Funds for Loan #{loan.pk} ({employee})", released_at)
            self.notify(employee.user, f"Loan #{loan.pk}: released", "loan", loan.pk, released_at)

            if status == "paid":
                self._pay_off(loan, granted)
            self.counts["loans"] += 1

    def _loan_documents(self, loan, employee, spec, uploaded):
        doc_types = ["laf", "letter_request", "auth_deduct", "payslip", "deped_id", "comaker_payslip"]
        doc_types += {"medical": ["medical_abstract"], "calamity": ["calamity_cert"]}.get(spec["purpose"], [])
        labels = dict(LoanDocument.DOC_TYPE_CHOICES)
        for doc_type in doc_types:
            if doc_type in spec.get("skip_docs", set()):
                continue
            pdf = make_official_pdf(
                f"loan_{loan.pk}_{doc_type}", labels[doc_type],
                [("Applicant", f"{employee.first_name} {employee.last_name}"), ("Station", employee.school.name),
                 ("Loan Amount", f"PHP {loan.loan_amount:,.2f}"), ("Term", f"{loan.term_months} months")],
                [f"Provident fund loan application #{loan.pk} ({loan.get_purpose_display()})."],
            )
            document = LoanDocument.objects.create(loan=loan, doc_type=doc_type, file=pdf)
            LoanDocument.objects.filter(pk=document.pk).update(uploaded_at=uploaded)

    def _pay_off(self, loan, granted):
        month = granted
        while True:
            loan.refresh_from_db()
            balance = loan.current_balance
            if balance <= Decimal("0.01") or loan.status == "paid":
                break
            month = (month.replace(day=1) + timedelta(days=32)).replace(day=20)
            payment = LoanPayment.objects.create(
                loan=loan, amount_paid=min(loan.monthly_payment, balance), posted_by=self.accountant)
            LoanPayment.objects.filter(pk=payment.pk).update(payment_date=month)

    # ---------------------------------------------------------------- payroll
    def _seed_payroll(self):
        self._log("Semi-monthly payroll from approved DTRs")
        station = {row[0]: row[9] for row in ACTIVE_PERSONNEL}
        for cutoff in self.cutoffs:
            if cutoff["stage"] == "open":
                continue
            label, start, end = cutoff["label"], cutoff["start"], cutoff["end"]
            generated = self.at(end + timedelta(days=3), 9)
            records = []
            for username, employee in self.employees.items():
                calc = PayrollCalculator.compute(employee, label, start, end)
                payroll = Payroll.objects.create(employee=employee, cutoff_period=label, status="draft", **calc)
                records.append((username, payroll))
            Payroll.objects.filter(cutoff_period=label).update(date_generated=generated)
            self.audit(self.accountant, f"Generated payroll for {label} ({len(records)} records)", generated)
            self.counts["payroll"] += len(records)

            if cutoff["stage"] == "released":
                approved_at = self.at(end + timedelta(days=4), 10)
                released_at = self.at(end + timedelta(days=5), 14)
                Payroll.objects.filter(cutoff_period=label).update(status="released", date_released=released_at)
                self.audit(self.sds, f"Bulk approved payroll for {label} ({len(records)} records)", approved_at)
                self.audit(self.accountant, f"Bulk released payroll for {label} ({len(records)} records)",
                           released_at)
                for username, payroll in records:
                    self.notify(payroll.employee.user, "Payslip available", "payroll", payroll.pk, released_at)
                    if payroll.loans > 0:
                        payments = LoanPayment.allocate_payroll_deduction(
                            payroll.employee, payroll.loans, posted_by=self.accountant)
                        for payment in payments:
                            LoanPayment.objects.filter(pk=payment.pk).update(payment_date=released_at.date())
                            self.audit(self.accountant, f"Released payroll loan deduction: {payroll.employee} "
                                                        f"(\u20b1{payment.amount_paid})", released_at)
            else:
                approved = [p.pk for u, p in records if station[u] in APPROVED_REVIEW_STATIONS]
                if approved:
                    approved_at = self.at(end + timedelta(days=4), 10)
                    Payroll.objects.filter(pk__in=approved).update(status="approved")
                    self.audit(self.sds, f"Approved payroll for {label}: {len(approved)} records "
                                         f"(SDO and secondary schools)", approved_at)

    # ------------------------------------------------------------ recruitment
    def _seed_recruitment(self):
        self._log("Recruitment applicants (DO 7, s. 2023 pipeline)")
        teaching_titles = {"Teacher I", "Teacher II", "Teacher III", "Master Teacher I", "Master Teacher II",
                           "SPED Teacher I"}
        for first, middle, last, email, phone, position, status, scores, notified, notes in RECRUITMENT_APPLICANTS:
            education, training, experience, demo, exam, interview = (Decimal(s) for s in scores)
            applicant = Applicant.objects.create(
                first_name=first, middle_name=middle, last_name=last, email=email, phone=phone,
                position_applied=position, status=status, education_score=education, training_score=training,
                experience_score=experience, demo_teaching_score=demo, exam_score=exam,
                interview_score=interview, is_notified=notified, notes=notes,
            )
            age = APPLICANT_AGE_DAYS[status]
            applied_at = self.at(self.today - timedelta(days=age), 13)
            moved_at = self.at(self.today - timedelta(days=max(age // 4, 1)), 15)
            Applicant.objects.filter(pk=applicant.pk).update(date_applied=applied_at, last_status_update=moved_at)
            if status != "applied":
                self.audit(self.hr, f"Updated applicant {first} {last} to "
                                    f"{dict(Applicant.STATUS_CHOICES)[status]}", moved_at)

            keys = TEACHING_APPLICANT_DOCS if position in teaching_titles else NON_TEACHING_APPLICANT_DOCS
            for key in keys:
                pdf = make_official_pdf(f"applicant_{applicant.pk}_{key}", APPLICANT_DOC_TITLES[key],
                                        [("Applicant", f"{first} {middle} {last}"), ("Position Applied", position),
                                         ("Email", email)],
                                        ["Submitted through the DepEd Lucena HRIS online application."])
                document = ApplicantDocument.objects.create(
                    applicant=applicant, document_type=key, file=pdf,
                    filename=f"{last}_{first}_{key}.pdf".replace(" ", "_"))
                ApplicantDocument.objects.filter(pk=document.pk).update(uploaded_at=applied_at)

    # ------------------------------------------------------------ performance
    def _seed_performance(self):
        self._log("IPCRF performance reviews")
        cur_start = self.today.year if self.today.month >= 6 else self.today.year - 1
        school_years = [(cur_start - 2, cur_start - 1), (cur_start - 1, cur_start)]
        late_prone = {"paolo.mendoza", "angelo.aquino", "marco.evangelista", "jerome.ilagan", "ramon.catapang"}
        strong = {"marites.cruz", "clarissa.reyes", "louise.deguzman", "irene.manalo", "noel.macaraig",
                  "principal_lcnhs", "principal_west1", "hr_lucena", "accountant"}

        from datetime import date as _date
        for username, employee in self.employees.items():
            if username in ("admin", "superintendent"):
                continue
            for index, (sy_from, sy_to) in enumerate(school_years):
                if employee.date_hired and employee.date_hired > _date(sy_from, 6, 1):
                    continue
                rng = __import__("random").Random(f"ipcrf|{username}|{sy_from}")
                quality = 5 if username in strong and rng.random() < 0.7 else rng.choice([4, 4, 4, 5, 3])
                behavior = rng.choice([4, 4, 5, 5])
                punctuality = rng.choice([3, 4]) if username in late_prone else rng.choice([4, 5, 5])
                score = compute_rpms_score(punctuality, quality, behavior)
                rating = _rating_label(score)
                summary = (f"Final rating {score:.2f} ({rating}). "
                           f"Quality {quality}, behavior {behavior}, punctuality {punctuality} on the 5-point scale.")
                if punctuality <= 3:
                    summary += " Punctuality needs improvement based on recorded tardiness."
                period = f"SY {sy_from}-{sy_to} (Annual)"
                pdf = make_official_pdf(
                    f"ipcrf_{username}_{sy_from}", "Individual Performance Commitment and Review Form (IPCRF)",
                    [("Ratee", f"{employee.first_name} {employee.last_name}"), ("Position", employee.position),
                     ("Station", employee.school.name), ("Rating Period", period),
                     ("Final Rating", f"{score:.2f} ({rating})")],
                    [f"Quality: {quality}", f"Behavior: {behavior}", f"Punctuality: {punctuality}"],
                )
                review = PerformanceReview.objects.create(
                    employee=employee, period=period, punctuality_score=punctuality, quality_score=quality,
                    behavior_score=behavior, ai_summary=summary, ipcrf_file=pdf,
                    is_promotion_eligible=is_promotion_eligible(punctuality, quality, behavior),
                )
                PerformanceReview.objects.filter(pk=review.pk).update(date_evaluated=self.at(_date(sy_to, 6, 20), 10))

    # -------------------------------------------------------------- 201 files
    def _seed_documents(self):
        self._log("201 file documents")
        for username, employee in self.employees.items():
            role = self.roles[username]
            keys = ["pds_file", "latest_appointment", "employment_documents", "tor"]
            if role in (Role.TEACHING, Role.PRINCIPAL, Role.SUPERINTENDENT, Role.ACCOUNTANT):
                keys.append("prc_documents")
            else:
                keys.append("eligibility_certificate")
            pending = UNVERIFIED_DOCS.get(username)
            if pending and pending[0] not in keys:
                keys.append(pending[0])
            for key in keys:
                unverified = bool(pending and pending[0] == key)
                title = pending[1] if unverified else EMPLOYEE_DOC_TITLES[key]
                uploaded = self.at(self.today - timedelta(days=2), 9) if unverified else self.at(self.window_start, 9)
                pdf = make_official_pdf(
                    f"employee_{username}_{key}", title,
                    [("Employee", f"{employee.first_name} {employee.last_name}"),
                     ("Employee No.", employee.agency_employee_no), ("Position", employee.position),
                     ("Station", employee.school.name)],
                    ["201 file record, Personnel Section, SDO Lucena City."],
                )
                document = EmployeeDocument.objects.create(
                    employee=employee, document_type=key, file=pdf, file_name=f"{key}_{username}.pdf",
                    verified=not unverified, verified_by=None if unverified else self.hr,
                    verified_at=None if unverified else self.at(self.window_start + timedelta(days=1), 10),
                )
                EmployeeDocument.objects.filter(pk=document.pk).update(uploaded_at=uploaded)
                self.audit(employee.user if unverified else self.hr,
                           f"Uploaded document '{key}' for {employee.first_name} {employee.last_name}", uploaded)
