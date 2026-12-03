"""Cutoff attendance summaries, pending DTR approval queues, and payroll lock checks."""
import calendar
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from rest_framework.exceptions import ValidationError

from ..models import Attendance, LeaveRequest, Payroll
from ..utils.attendance import FULL_DAY_STATUSES, HALF_DAY_STATUSES, day_credit
from ..utils.dates import parse_cutoff_dates

ZERO = Decimal('0.00')


def parse_year_month(month_str):
    if not month_str or '-' not in str(month_str):
        raise ValidationError({'detail': 'month (YYYY-MM) is required.'})
    try:
        year, month_num = map(int, str(month_str).strip().split('-', 1))
        if not (1900 <= year <= 2100 and 1 <= month_num <= 12):
            raise ValueError
    except ValueError:
        raise ValidationError({'detail': 'Invalid month format. Use YYYY-MM.'}) from None
    return year, month_num


def resolve_cutoff_period(month_str, cutoff='full'):
    year, month_num = parse_year_month(month_str)
    last_day = calendar.monthrange(year, month_num)[1]
    month_name = calendar.month_name[month_num]
    cutoff = (cutoff or 'full').strip().lower()
    if cutoff == '1':
        start_day, end_day = 1, 15
    elif cutoff == '2':
        start_day, end_day = 16, last_day
    elif cutoff in ('full', 'all', ''):
        cutoff = 'full'
        start_day, end_day = 1, last_day
    else:
        raise ValidationError({'detail': 'cutoff must be 1, 2, or full.'})
    start_date = date(year, month_num, start_day)
    end_date = date(year, month_num, end_day)
    cutoff_label = f"{month_name} {start_day}-{end_day}, {year}"
    return year, month_num, cutoff, start_date, end_date, cutoff_label


def paid_leave_dates_for(leaves, start_date, end_date):
    dates = set()
    for lv in leaves:
        paid_cap = lv.approved_days_with_pay or 0
        unpaid_days = lv.approved_days_without_pay or 0
        if unpaid_days > 0 and paid_cap <= 0:
            continue
        curr = max(lv.start_date, start_date)
        limit = min(lv.end_date, end_date)
        credited = 0
        while curr <= limit:
            if curr.weekday() < 5:
                if paid_cap > 0 and credited >= paid_cap:
                    break
                dates.add(curr)
                credited += 1
            curr += timedelta(days=1)
    return dates


def compute_employee_days_worked(records, leaves, start_date, end_date):
    """Exact mirror of PayrollCalculator.compute days_worked logic."""
    attendance_credit = {}
    for rec in records:
        if rec.status in FULL_DAY_STATUSES + HALF_DAY_STATUSES:
            credit = day_credit(rec.status, rec.date)
            if credit:
                attendance_credit[rec.date] = credit
    for day in paid_leave_dates_for(leaves, start_date, end_date):
        attendance_credit[day] = Decimal('1')
    return sum(attendance_credit.values(), Decimal('0')).quantize(Decimal('0.1'))


def build_cutoff_summary(employees_qs, month_str, cutoff='full', department=None):
    year, month_num, cutoff_key, start_date, end_date, cutoff_label = resolve_cutoff_period(month_str, cutoff)
    qs = employees_qs.select_related('user', 'school').exclude(
        registration_status__in=['pending', 'rejected']
    ).order_by('last_name', 'first_name', 'pk')
    if department and department not in ('all', 'All', 'ALL'):
        qs = qs.filter(department=department)
    employees = list(qs)
    emp_ids = [emp.pk for emp in employees]

    records_by_emp = defaultdict(list)
    for rec in Attendance.objects.filter(employee_id__in=emp_ids, date__range=(start_date, end_date)):
        records_by_emp[rec.employee_id].append(rec)

    leaves_by_emp = defaultdict(list)
    for lv in LeaveRequest.objects.filter(
        employee_id__in=emp_ids,
        status='approved',
        start_date__lte=end_date,
        end_date__gte=start_date,
    ):
        leaves_by_emp[lv.employee_id].append(lv)

    rows = []
    dept_rollup = defaultdict(lambda: {
        'department': '',
        'employees': 0,
        'approved': 0,
        'pending': 0,
        'no_records': 0,
        'late_hours': ZERO,
        'absent_days': 0,
        'incomplete_days': 0,
    })

    totals = {
        'employees': len(employees),
        'approved': 0,
        'pending': 0,
        'no_records': 0,
        'payroll_ready': 0,
        'late_hours': ZERO,
        'absent_days': 0,
        'incomplete_days': 0,
    }

    for emp in employees:
        emp_records = records_by_emp.get(emp.pk, [])
        emp_leaves = leaves_by_emp.get(emp.pk, [])
        days_worked = compute_employee_days_worked(emp_records, emp_leaves, start_date, end_date)
        late_count = sum(1 for r in emp_records if r.status == 'late' or (r.late and r.late > 0))
        late_hours = sum(((r.late or ZERO) for r in emp_records), ZERO)
        absent_days = sum(1 for r in emp_records if r.status == 'absent')
        incomplete_days = sum(1 for r in emp_records if r.status == 'incomplete')
        half_days = sum(1 for r in emp_records if r.status == 'half_day')
        ot_hours = sum(((r.hours_ot_ut or ZERO) for r in emp_records if (r.ot_ut or '').upper() == 'OT'), ZERO)
        ut_hours = sum(((r.hours_ot_ut or ZERO) for r in emp_records if (r.ot_ut or '').upper() == 'UT'), ZERO)
        approved_count = sum(1 for r in emp_records if r.is_dtr_approved)
        pending_count = len(emp_records) - approved_count

        if not emp_records:
            dtr_state = 'none'
            totals['no_records'] += 1
        elif pending_count == 0:
            dtr_state = 'approved'
            totals['approved'] += 1
        else:
            dtr_state = 'pending'
            totals['pending'] += 1

        has_salary = emp.salary is not None and emp.salary > 0
        payroll_ready = bool(has_salary and dtr_state == 'approved')
        if payroll_ready:
            totals['payroll_ready'] += 1

        totals['late_hours'] += late_hours
        totals['absent_days'] += absent_days
        totals['incomplete_days'] += incomplete_days

        dept_name = emp.department or (emp.school.name if emp.school_id else 'Unassigned')
        bucket = dept_rollup[dept_name]
        bucket['department'] = dept_name
        bucket['employees'] += 1
        if dtr_state == 'approved':
            bucket['approved'] += 1
        elif dtr_state == 'pending':
            bucket['pending'] += 1
        else:
            bucket['no_records'] += 1
        bucket['late_hours'] += late_hours
        bucket['absent_days'] += absent_days
        bucket['incomplete_days'] += incomplete_days

        rows.append({
            'employee_id': emp.pk,
            'agency_employee_no': emp.agency_employee_no or '',
            'employee_name': f"{emp.first_name} {emp.last_name}".strip(),
            'position': emp.position or '',
            'department': emp.department or '',
            'school_name': emp.school.name if emp.school_id else '',
            'has_salary': has_salary,
            'records_count': len(emp_records),
            'approved_count': approved_count,
            'pending_count': pending_count,
            'dtr_state': dtr_state,
            'payroll_ready': payroll_ready,
            'days_worked': str(days_worked),
            'late_count': late_count,
            'late_hours': str(late_hours.quantize(Decimal('0.01'))),
            'absent_days': absent_days,
            'incomplete_days': incomplete_days,
            'half_days': half_days,
            'ot_hours': str(ot_hours.quantize(Decimal('0.01'))),
            'ut_hours': str(ut_hours.quantize(Decimal('0.01'))),
        })

    departments = sorted(
        ({**item, 'late_hours': str(item['late_hours'].quantize(Decimal('0.01')))} for item in dept_rollup.values()),
        key=lambda item: (-item['pending'], item['department']),
    )

    return {
        'month': f"{year:04d}-{month_num:02d}",
        'cutoff': cutoff_key,
        'cutoff_label': cutoff_label,
        'start_date': start_date.isoformat(),
        'end_date': end_date.isoformat(),
        'totals': {**totals, 'late_hours': str(totals['late_hours'].quantize(Decimal('0.01')))},
        'departments': departments,
        'results': rows,
    }


def build_pending_queue(attendance_qs):
    pending = attendance_qs.filter(is_dtr_approved=False).select_related('employee', 'employee__school').order_by(
        '-date', 'employee__last_name', 'employee__first_name'
    )
    grouped = {}
    for rec in pending:
        month_key = f"{rec.date.year:04d}-{rec.date.month:02d}"
        key = (rec.employee_id, month_key)
        emp = rec.employee
        entry = grouped.setdefault(key, {
            'employee_id': emp.pk,
            'agency_employee_no': emp.agency_employee_no or '',
            'employee_name': f"{emp.first_name} {emp.last_name}".strip(),
            'department': emp.department or '',
            'school_name': emp.school.name if emp.school_id else '',
            'month': month_key,
            'pending_records': 0,
            'incomplete_records': 0,
            'late_hours': ZERO,
        })
        entry['pending_records'] += 1
        if rec.status == 'incomplete':
            entry['incomplete_records'] += 1
        entry['late_hours'] += rec.late or ZERO

    items = [
        {**item, 'late_hours': str(item['late_hours'].quantize(Decimal('0.01')))}
        for item in grouped.values()
    ]
    items.sort(key=lambda item: (item['month'], item['employee_name']), reverse=True)
    return items


def find_blocking_payroll(employee_id, year, month_num):
    """Return the first non-draft Payroll overlapping the given YYYY-MM, or None."""
    month_start = date(year, month_num, 1)
    month_end = date(year, month_num, calendar.monthrange(year, month_num)[1])
    for payroll in Payroll.objects.filter(employee_id=employee_id).exclude(status='draft'):
        p_start, p_end = parse_cutoff_dates(payroll.cutoff_period)
        if p_start and p_end and p_start <= month_end and p_end >= month_start:
            return payroll
    return None
