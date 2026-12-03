from datetime import date, time
from decimal import Decimal
from unittest.mock import patch

import pytest
from rest_framework.test import APIClient

from core.models import Attendance, AuditLog, Employee, Payroll, Role, School, User
from core.services.payroll import PayrollCalculator

pytestmark = pytest.mark.django_db


@pytest.fixture
def accountant_user(db):
    return User.objects.create_user(
        username='division_accountant',
        password='password123',
        role=Role.ACCOUNTANT,
        first_name='Ana',
        last_name='Accountant',
    )


@pytest.fixture
def other_school_employee(db):
    school2 = School.objects.create(name='Dalahican Elementary School')
    user = User.objects.create_user(
        username='other_teacher',
        password='password123',
        role=Role.TEACHING,
        first_name='Liza',
        last_name='Reyes',
    )
    return Employee.objects.create(
        user=user,
        first_name='Liza',
        last_name='Reyes',
        school=school2,
        department='Dalahican Dept',
        salary=Decimal('27000.00'),
    )


@pytest.fixture
def seeded_may_records(teacher_employee, other_school_employee):
    r1 = Attendance.objects.create(
        employee=teacher_employee,
        date=date(2026, 5, 4),
        am_in=time(8, 15),
        am_out=time(12, 0),
        pm_in=time(13, 0),
        pm_out=time(17, 0),
        late=Decimal('0.25'),
        total_am=Decimal('3.75'),
        total_pm=Decimal('4.00'),
        attendance='Late',
        status='late',
    )
    r2 = Attendance.objects.create(
        employee=teacher_employee,
        date=date(2026, 5, 5),
        am_in=time(7, 55),
        am_out=time(12, 0),
        pm_in=None,
        pm_out=None,
        total_am=Decimal('4.00'),
        attendance='Half Day',
        status='half_day',
    )
    r3 = Attendance.objects.create(
        employee=other_school_employee,
        date=date(2026, 5, 4),
        am_in=time(7, 50),
        am_out=time(12, 0),
        pm_in=time(13, 0),
        pm_out=time(17, 0),
        total_am=Decimal('4.00'),
        total_pm=Decimal('4.00'),
        attendance='Present',
        status='present',
    )
    return r1, r2, r3


def test_role_permission_matrix_on_summary_queue_and_approvals(
    hr_user,
    accountant_user,
    superintendent_user,
    supervisor_user,
    teacher_employee,
    seeded_may_records,
):
    client = APIClient()

    # Accountant: can view summary, cannot approve, bulk_approve, pending_queue, or unapprove
    client.force_authenticate(accountant_user)
    sum_res = client.get('/api/attendance/summary/?month=2026-05&cutoff=1')
    assert sum_res.status_code == 200
    assert client.get('/api/attendance/pending_queue/').status_code == 403
    assert client.post('/api/attendance/approve_dtr/', {'employee_id': teacher_employee.pk, 'month': '2026-05'}).status_code == 403
    assert client.post('/api/attendance/bulk_approve/', {'month': '2026-05'}).status_code == 403
    assert client.post('/api/attendance/unapprove_dtr/', {'employee_id': teacher_employee.pk, 'month': '2026-05', 'reason': 'x'}).status_code == 403

    # Superintendent: can view summary & pending_queue, can bulk_approve, cannot unapprove_dtr
    client.force_authenticate(superintendent_user)
    assert client.get('/api/attendance/summary/?month=2026-05&cutoff=1').status_code == 200
    queue_res = client.get('/api/attendance/pending_queue/')
    assert queue_res.status_code == 200 and len(queue_res.data) == 2
    assert client.post('/api/attendance/unapprove_dtr/', {'employee_id': teacher_employee.pk, 'month': '2026-05', 'reason': 'x'}).status_code == 403

    # Principal & Teaching: cannot access division summary or approve
    for restricted in (supervisor_user, teacher_employee.user):
        client.force_authenticate(restricted)
        assert client.get('/api/attendance/summary/?month=2026-05&cutoff=1').status_code == 403
        assert client.post('/api/attendance/bulk_approve/', {'month': '2026-05'}).status_code == 403

    # HR: full access
    client.force_authenticate(hr_user)
    assert client.get('/api/attendance/summary/?month=2026-05&cutoff=1').status_code == 200
    assert client.get('/api/attendance/pending_queue/').status_code == 200


def test_principal_sees_only_own_school_records_and_exports(
    supervisor_user,
    teacher_employee,
    other_school_employee,
    seeded_may_records,
):
    client = APIClient()
    client.force_authenticate(supervisor_user)

    res = client.get('/api/attendance/')
    assert res.status_code == 200
    returned_emp_ids = {row['employee'] for row in res.data['results']}
    assert returned_emp_ids == {teacher_employee.pk}
    assert other_school_employee.pk not in returned_emp_ids

    # Can export own school teacher's PDF & Excel, blocked on other school
    assert client.get(f'/api/attendance/dtr_pdf/?employee_id={teacher_employee.pk}&month=2026-05').status_code == 200
    assert client.get(f'/api/attendance/export_excel/?employee_id={teacher_employee.pk}&month=2026-05').status_code == 200
    assert client.get(f'/api/attendance/dtr_pdf/?employee_id={other_school_employee.pk}&month=2026-05').status_code == 403
    assert client.get(f'/api/attendance/export_excel/?employee_id={other_school_employee.pk}&month=2026-05').status_code == 403


def test_bulk_approve_and_unapprove_atomicity_and_payroll_lock(
    hr_user,
    teacher_employee,
    other_school_employee,
    seeded_may_records,
):
    client = APIClient()
    client.force_authenticate(hr_user)

    # Bulk approve rolls back if AuditLog fails
    with patch.object(AuditLog.objects, 'create', side_effect=RuntimeError('audit down')):
        with pytest.raises(RuntimeError):
            client.post('/api/attendance/bulk_approve/', {'month': '2026-05'})
    assert Attendance.objects.filter(is_dtr_approved=True).count() == 0

    # Bulk approve succeeds
    bulk_res = client.post('/api/attendance/bulk_approve/', {'month': '2026-05'})
    assert bulk_res.status_code == 200
    assert bulk_res.data['approved_employees'] == 2
    assert bulk_res.data['approved_records'] == 3

    # Unapprove requires a non-empty reason
    assert client.post('/api/attendance/unapprove_dtr/', {'employee_id': teacher_employee.pk, 'month': '2026-05', 'reason': '   '}).status_code == 400

    # Draft payroll does NOT block reopening DTR
    payroll = Payroll.objects.create(
        employee=teacher_employee,
        cutoff_period='May 1-15, 2026',
        days_worked=Decimal('1.5'),
        basic_salary=Decimal('1840.91'),
        gross_salary=Decimal('2840.91'),
        net_salary=Decimal('1500.00'),
        status='draft',
    )
    reopen_res = client.post(
        '/api/attendance/unapprove_dtr/',
        {'employee_id': teacher_employee.pk, 'month': '2026-05', 'reason': 'Add travel order remark'},
    )
    assert reopen_res.status_code == 200
    assert reopen_res.data['reopened_records'] == 2
    assert Attendance.objects.filter(employee=teacher_employee, is_dtr_approved=True).count() == 0

    # Re-approve DTR, then mark payroll approved -> unapprove_dtr is now blocked
    assert client.post('/api/attendance/approve_dtr/', {'employee_id': teacher_employee.pk, 'month': '2026-05'}).status_code == 200
    payroll.status = 'approved'
    payroll.save()
    blocked_res = client.post(
        '/api/attendance/unapprove_dtr/',
        {'employee_id': teacher_employee.pk, 'month': '2026-05', 'reason': 'Late adjustment'},
    )
    assert blocked_res.status_code == 400
    assert 'already approved' in blocked_res.data['detail']
    assert Attendance.objects.filter(employee=teacher_employee, is_dtr_approved=True).count() == 2


def test_summary_days_worked_matches_payroll_calculator(hr_user, teacher_employee, seeded_may_records):
    client = APIClient()
    client.force_authenticate(hr_user)

    res = client.get('/api/attendance/summary/?month=2026-05&cutoff=1')
    assert res.status_code == 200
    teacher_row = next(row for row in res.data['results'] if row['employee_id'] == teacher_employee.pk)
    calc = PayrollCalculator.compute(teacher_employee, 'May 1-15, 2026', date(2026, 5, 1), date(2026, 5, 15))
    assert Decimal(teacher_row['days_worked']) == calc['days_worked'] == Decimal('1.5')
    assert teacher_row['late_hours'] == '0.25'
    assert teacher_row['dtr_state'] == 'pending'
    assert teacher_row['payroll_ready'] is False
