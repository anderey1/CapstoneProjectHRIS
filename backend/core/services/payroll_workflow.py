"""Shared atomic workflow operations for single and bulk payroll processing."""
from django.utils import timezone
from ..models import Attendance, AuditLog, LoanPayment, Payroll
from .notification_updates import notify_employee
from .payroll import PayrollCalculator


def generate_payroll_for_employee(employee, cutoff, start_date, end_date):
    """
    Validate and create/update a draft Payroll record for one employee.
    Returns (payroll, outcome, error_reason) where outcome is 'created', 'updated', or 'skipped'.
    Caller should wrap in transaction.atomic().
    """
    if employee.salary is None:
        return None, 'skipped', f"Employee {employee} has no salary set. Please set a salary in their profile before generating payroll."

    if start_date and end_date:
        unapproved_count = Attendance.objects.filter(
            employee=employee,
            date__range=(start_date, end_date),
            is_dtr_approved=False,
        ).count()
        if unapproved_count > 0:
            return None, 'skipped', f"Cannot generate payroll. {unapproved_count} attendance records in this cutoff are not yet approved by HR."

    calc = PayrollCalculator.compute(employee, cutoff, start_date, end_date)
    existing = Payroll.objects.select_for_update().filter(
        employee=employee,
        cutoff_period=cutoff,
    ).first()

    if existing:
        if existing.status != 'draft':
            return None, 'skipped', f"Cannot re-generate payroll in {existing.status} status."
        for field, val in calc.items():
            setattr(existing, field, val)
        existing.save()
        return existing, 'updated', None

    payroll = Payroll.objects.create(
        employee=employee,
        cutoff_period=cutoff,
        **calc,
    )
    return payroll, 'created', None


def release_payroll_record(payroll, actor):
    """
    Transition a locked, approved Payroll record to 'released', notify the employee,
    and allocate any payroll loan deductions. Must be called inside transaction.atomic()
    with a select_for_update()-locked payroll row.
    """
    payroll.status = 'released'
    payroll.date_released = timezone.now()
    payroll.save()
    notify_employee(payroll.employee, actor, 'Payslip available', 'payroll', payroll.pk)

    if payroll.loans > 0:
        payments = LoanPayment.allocate_payroll_deduction(
            payroll.employee,
            payroll.loans,
            posted_by=actor,
        )
        for payment in payments:
            AuditLog.objects.create(
                user=actor,
                action=f"Released payroll loan deduction: {payroll.employee} (₱{payment.amount_paid})",
            )
