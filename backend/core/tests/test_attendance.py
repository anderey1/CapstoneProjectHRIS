import pytest
from datetime import datetime, date, time
from decimal import Decimal
import zoneinfo
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import Attendance
from core.utils import (
    get_attendance_status,
    calculate_working_days,
    compute_dtr_metrics,
)


class TestAttendanceTimekeeping:
    def test_status_present_before_cutoff(self):
        """Check-in at or before 8:00 AM Manila time is 'present'."""
        pst = zoneinfo.ZoneInfo("Asia/Manila")
        early_time = datetime(2026, 5, 4, 7, 45, 0, tzinfo=pst)
        assert get_attendance_status(early_time) == 'present'

    def test_status_late_after_cutoff(self):
        """Check-in after 8:00 AM Manila time is 'late'."""
        pst = zoneinfo.ZoneInfo("Asia/Manila")
        late_time = datetime(2026, 5, 4, 8, 5, 0, tzinfo=pst)
        assert get_attendance_status(late_time) == 'late'

    def test_calculate_working_days_excludes_weekends(self):
        monday = date(2026, 5, 4)
        sunday = date(2026, 5, 10)
        assert calculate_working_days(monday, sunday) == 5

    def test_calculate_working_days_same_day_weekday(self):
        wednesday = date(2026, 5, 6)
        assert calculate_working_days(wednesday, wednesday) == 1

    def test_calculate_working_days_weekend_only(self):
        saturday = date(2026, 5, 9)
        sunday = date(2026, 5, 10)
        assert calculate_working_days(saturday, sunday) == 0

    def test_compute_dtr_metrics_undertime_and_late(self):
        metrics = compute_dtr_metrics(
            am_in=time(8, 30),
            am_out=time(12, 0),
            pm_in=time(13, 0),
            pm_out=time(16, 0),
            day=date(2026, 5, 4),
        )
        assert metrics['late'] == Decimal('0.50')
        assert metrics['total_am'] == Decimal('3.50')
        assert metrics['total_pm'] == Decimal('3.00')
        assert metrics['ot_ut'] == 'UT'
        assert metrics['hours_ot_ut'] == Decimal('1.00')
        assert metrics['status'] == 'late'


@pytest.mark.django_db
class TestAttendanceModelAndManualEdit:
    def test_attendance_creation_and_hr_edit(self, hr_user, teacher_employee):
        client = APIClient()
        client.force_authenticate(hr_user)
        create_res = client.post('/api/attendance/', {
            'employee': teacher_employee.pk,
            'date': '2026-05-11',
            'am_in': '08:15',
            'am_out': '12:00',
            'pm_in': '13:00',
            'pm_out': '17:00',
            'remarks': 'Manual entry by HR',
        }, format='json')
        assert create_res.status_code == 201, create_res.data
        rec_id = create_res.data['id']
        assert create_res.data['late'] == '0.25'
        assert create_res.data['total_am'] == '3.75'
        assert create_res.data['total_pm'] == '4.00'
        assert create_res.data['attendance'] == 'Late'

        # Edit before approval succeeds
        patch_res = client.patch(f'/api/attendance/{rec_id}/', {
            'am_in': '07:55',
            'attendance': '',
            'late': None,
            'total_am': None,
        }, format='json')
        assert patch_res.status_code == 200, patch_res.data
        assert patch_res.data['late'] == '0.00'
        assert patch_res.data['total_am'] == '4.00'
        assert patch_res.data['status'] == 'present'

        # Lock once approved
        Attendance.objects.filter(pk=rec_id).update(is_dtr_approved=True)
        assert client.patch(f'/api/attendance/{rec_id}/', {'remarks': 'Blocked'}, format='json').status_code == 400
        assert client.delete(f'/api/attendance/{rec_id}/').status_code == 400


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def teaching_user(teacher_employee):
    return teacher_employee.user


@pytest.fixture
def other_employee(non_teaching_employee):
    return non_teaching_employee


@pytest.mark.django_db
def test_unauthorized_employee_cannot_export_other_dtr(client, teaching_user, other_employee):
    client.force_authenticate(user=teaching_user)
    assert client.get(f'/api/attendance/dtr_pdf/?employee_id={other_employee.id}&month=2026-03').status_code == 403
    assert client.get(f'/api/attendance/export_excel/?employee_id={other_employee.id}&month=2026-03').status_code == 403


@pytest.mark.django_db
def test_management_user_can_export_pdf_with_cutoff_isolated_approver(client, admin_user, other_employee):
    other_employee.agency_employee_no = 'DEPED-7788'
    other_employee.save()
    # Approve 1st cutoff only; 2nd cutoff remains unapproved
    Attendance.objects.create(
        employee=other_employee,
        date=date(2026, 3, 5),
        am_in=time(8, 0),
        am_out=time(12, 0),
        pm_in=time(13, 0),
        pm_out=time(17, 0),
        total_am=Decimal('4.00'),
        total_pm=Decimal('4.00'),
        is_dtr_approved=True,
        dtr_approved_by=admin_user,
        dtr_approved_at=timezone.now(),
    )
    Attendance.objects.create(
        employee=other_employee,
        date=date(2026, 3, 20),
        am_in=time(8, 0),
        am_out=time(12, 0),
        pm_in=time(13, 0),
        pm_out=time(17, 0),
        total_am=Decimal('4.00'),
        total_pm=Decimal('4.00'),
        is_dtr_approved=False,
    )
    client.force_authenticate(user=admin_user)
    res1 = client.get(f'/api/attendance/dtr_pdf/?employee_id={other_employee.id}&month=2026-03&cutoff=1')
    res2 = client.get(f'/api/attendance/dtr_pdf/?employee_id={other_employee.id}&month=2026-03&cutoff=2')
    assert res1.status_code == 200 and res1['Content-Type'] == 'application/pdf'
    assert res2.status_code == 200 and res2['Content-Type'] == 'application/pdf'
