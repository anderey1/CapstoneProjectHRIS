import csv
from datetime import date, time
from decimal import Decimal
from io import BytesIO, StringIO
from pathlib import Path
from unittest.mock import patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from openpyxl import Workbook
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from core.models import (
    Attendance,
    AttendanceImportBatch,
    AuditLog,
    BiometricEmployeeMapping,
    DTRReport,
    Employee,
    User,
)
from core.services.attendance_files import FLAT_HEADERS, RECORD_HEADERS, read_upload
from core.services.payroll import PayrollCalculator

pytestmark = pytest.mark.django_db
MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'


def dtr_report_workbook(
    daily_rows,
    section_unit='Elementary Instruction',
    employee_id='000123',
    employee_name='Maria Santos',
    month='May',
    year=2026,
    report_filename='May 2026 DTR',
    include_header_block=True,
    include_cyan_band=True,
):
    book = Workbook()
    sheet = book.active
    sheet.title = 'DTR Report'
    if include_header_block:
        sheet.append(['Current Tab >> GENERATE REPORT'])
        sheet.append([
            'Section/Unit', section_unit, '',
            'Employee ID', employee_id, '',
            'Name', employee_name,
        ])
        sheet.append([
            'Month', month, '',
            'Year', year, '',
            'Filename', report_filename,
        ])
        sheet.append([])
    sheet.append(RECORD_HEADERS)
    if include_cyan_band:
        sheet.append([None] * len(RECORD_HEADERS))
    for row in daily_rows:
        sheet.append(row)
    sheet.append(['TOTAL', '', '', '', '', 0, 0, 0, '', 0, '', ''])
    out = BytesIO()
    book.save(out)
    return out.getvalue()


def day_row(
    day='2026-05-04',
    am_in='07:45',
    am_out='12:00',
    pm_in='13:00',
    pm_out='17:00',
    late=None,
    total_am=None,
    total_pm=None,
    ot_ut=None,
    hours_ot_ut=None,
    attendance=None,
    remarks='',
):
    return [day, am_in, am_out, pm_in, pm_out, late, total_am, total_pm, ot_ut, hours_ot_ut, attendance, remarks]


@pytest.fixture
def setup_import(hr_user, teacher_employee):
    teacher_employee.agency_employee_no = '000123'
    teacher_employee.department = 'Elementary Instruction'
    teacher_employee.save()
    client = APIClient()
    client.force_authenticate(hr_user)
    return client, teacher_employee


def send(client, endpoint, data, filename='May_2026_DTR.xlsx', content_type=MIME, **kwargs):
    return client.post(
        f'/api/attendance/{endpoint}/',
        {'file': SimpleUploadedFile(filename, data, content_type), **kwargs},
        format='multipart',
    )


def commit(client, data, **options):
    file_opts = {k: options.pop(k) for k in list(options) if k in ('filename', 'content_type')}
    preview = send(client, 'import_preview', data, **file_opts, **options)
    assert preview.status_code == 200, preview.data
    return send(
        client,
        'import_commit',
        data,
        preview_token=preview.data['preview_token'],
        **file_opts,
        **options,
    )


def test_dtr_report_import_stores_report_info_metrics_and_payroll(setup_import):
    accountant_user = User.objects.create_user(username='import_accountant', role='ACCOUNTANT')
    client, employee = setup_import

    data = dtr_report_workbook([
        day_row('2026-05-04', '08:15', '12:00', '13:00', '17:30', late='00:15', remarks='Traffic'),
        day_row('2026-05-05', '07:50', '12:00', None, None, attendance='Half Day', remarks='PM clinic'),
        day_row('2026-05-06', None, None, None, None, attendance='Official Business', remarks='Division seminar'),
        day_row('2026-05-09', None, None, None, None, attendance='Rest Day', remarks=''),  # blank weekend skipped
    ])
    response = commit(client, data)
    assert response.status_code == 200, response.data
    assert response.data['new_days'] == 3
    assert response.data['skipped_rows'] == 1

    # Verify all 6 Report Information fields
    report = DTRReport.objects.get(employee_record=employee)
    assert report.section_unit == 'Elementary Instruction'
    assert report.employee_id == '000123'
    assert report.employee_name == 'Maria Santos'
    assert report.month == 'May'
    assert report.year == 2026
    assert report.filename == 'May 2026 DTR'

    # Verify all 12 Attendance Record fields + auto-computation
    day1 = Attendance.objects.get(employee=employee, date=date(2026, 5, 4))
    assert day1.am_in == time(8, 15) and day1.pm_out == time(17, 30)
    assert day1.late == Decimal('0.25')
    assert day1.total_am == Decimal('3.75')
    assert day1.total_pm == Decimal('4.00')
    assert day1.ot_ut == 'OT' and day1.hours_ot_ut == Decimal('0.50')
    assert day1.attendance == 'Late' and day1.status == 'late'
    assert day1.remarks == 'Traffic'

    # Payroll blocked before HR DTR approval
    client.force_authenticate(accountant_user)
    payload = {'employee_id': employee.pk, 'cutoff_period': 'May 1-15, 2026'}
    assert client.post('/api/payroll/generate/', payload).status_code == 400

    # Approve DTR, export PDF & Excel, then generate payroll (1.0 late + 0.5 half day + 1.0 OB = 2.5 days)
    client.force_authenticate(User.objects.get(role='HR'))
    assert client.post('/api/attendance/approve_dtr/', {'employee_id': employee.pk, 'month': '2026-05'}).status_code == 200
    assert client.get(f'/api/attendance/dtr_pdf/?employee_id={employee.pk}&month=2026-05').status_code == 200
    excel_res = client.get(f'/api/attendance/export_excel/?employee_id={employee.pk}&month=2026-05')
    assert excel_res.status_code == 200
    assert excel_res['Content-Type'] == MIME

    client.force_authenticate(accountant_user)
    assert client.post('/api/payroll/generate/', payload).status_code == 201
    computed = PayrollCalculator.compute(employee, 'May 1-15, 2026', date(2026, 5, 1), date(2026, 5, 15))
    assert computed['days_worked'] == Decimal('2.5')


def test_reupload_updates_unapproved_and_locks_approved_dtr(setup_import):
    client, employee = setup_import
    initial = dtr_report_workbook([day_row('2026-05-04', '08:30', '12:00', '13:00', '17:00')])
    assert commit(client, initial).data['new_days'] == 1
    # Exact same file second time is skipped as already_imported
    assert commit(client, initial).data['already_imported'] is True
    assert AttendanceImportBatch.objects.count() == 1

    # Corrected upload overwrites unapproved record cleanly
    corrected = dtr_report_workbook([day_row('2026-05-04', '07:55', '12:00', '13:00', '17:00', remarks='Corrected log')])
    res = commit(client, corrected)
    assert res.status_code == 200, res.data
    assert res.data['updated_days'] == 1
    rec = Attendance.objects.get(employee=employee, date=date(2026, 5, 4))
    assert rec.am_in == time(7, 55) and rec.status == 'present' and rec.remarks == 'Corrected log'

    # Once approved, conflicting re-upload is blocked
    rec.is_dtr_approved = True
    rec.save()
    blocked = commit(client, dtr_report_workbook([day_row('2026-05-04', '09:00', '12:00', '13:00', '17:00')]))
    assert blocked.status_code == 400
    assert any('locked' in err['detail'].lower() for err in blocked.data['errors'])
    assert Attendance.objects.get(pk=rec.pk).am_in == time(7, 55)


def test_multi_sheet_workbook_and_table_only_fallback(setup_import, non_teaching_employee):
    client, teacher = setup_import
    non_teaching_employee.agency_employee_no = 'EMP-2026-LONG-ID-000999'
    non_teaching_employee.save()

    book = Workbook()
    s1 = book.active
    s1.title = 'Maria'
    s1.append(['Section/Unit', 'Grade 6', 'Employee ID', '000123', 'Name', 'Maria Santos'])
    s1.append(['Month', 'May', 'Year', 2026, 'Filename', 'Multi Sheet'])
    s1.append(RECORD_HEADERS)
    s1.append(day_row(4, '7:45 AM', '12:00 PM', '1:00 PM', '5:00 PM'))

    s2 = book.create_sheet('Pedro')
    s2.append(['Section/Unit', 'Admin Unit', 'Employee ID', 'EMP-2026-LONG-ID-000999', 'Name', 'Pedro Clerk'])
    s2.append(['Month', 'May', 'Year', 2026, 'Filename', 'Multi Sheet'])
    s2.append(RECORD_HEADERS)
    s2.append(day_row(4, '08:00', '12:00', '13:00', '17:00'))

    buf = BytesIO()
    book.save(buf)
    res = commit(client, buf.getvalue())
    assert res.status_code == 200, res.data
    assert res.data['new_days'] == 2
    assert DTRReport.objects.count() == 2

    # Table-only sheet without header metadata uses fallback parameters
    table_only = dtr_report_workbook(
        [day_row(5, '08:00', '12:00', '13:00', '17:00')],
        include_header_block=False,
    )
    fallback_res = commit(
        client,
        table_only,
        employee_record=str(teacher.pk),
        section_unit='Fallback Section',
        month='May',
        year='2026',
    )
    assert fallback_res.status_code == 200, fallback_res.data
    assert Attendance.objects.filter(employee=teacher, date=date(2026, 5, 5)).exists()


def test_biometric_mapping_and_authorization(setup_import):
    client, employee = setup_import
    assert client.post(
        '/api/attendance/biometric_mappings/',
        {'employee_id': employee.pk, 'source_id': 'School-A', 'biometric_id': 'BIO-77'},
    ).status_code == 200

    mapped_wb = dtr_report_workbook(
        [day_row('2026-05-07', '08:20', '12:00', '13:00', '17:00')],
        section_unit='School-A',
        employee_id='BIO-77',
    )
    assert commit(client, mapped_wb).status_code == 200
    assert Attendance.objects.get(employee=employee, date=date(2026, 5, 7)).status == 'late'
    assert BiometricEmployeeMapping.objects.count() == 1

    # Regular staff forbidden from import & mappings
    client.force_authenticate(employee.user)
    for endpoint in ('import_preview', 'import_commit', 'biometric_mappings'):
        assert send(client, endpoint, mapped_wb).status_code == 403
    assert client.get('/api/attendance/import_template/').status_code == 403


def test_audit_failure_rolls_back_import_and_approve(setup_import):
    client, employee = setup_import
    data = dtr_report_workbook([day_row()])
    with patch.object(AuditLog.objects, 'create', side_effect=RuntimeError('audit unavailable')):
        with pytest.raises(RuntimeError):
            commit(client, data)
    assert not Attendance.objects.exists()
    assert not DTRReport.objects.exists()
    assert not AttendanceImportBatch.objects.exists()

    # Commit normally, then verify approve_dtr also rolls back when AuditLog fails
    assert commit(client, data).status_code == 200
    with patch.object(AuditLog.objects, 'create', side_effect=RuntimeError('audit unavailable')):
        with pytest.raises(RuntimeError):
            client.post('/api/attendance/approve_dtr/', {'employee_id': employee.pk, 'month': '2026-05'})
    assert Attendance.objects.get(employee=employee).is_dtr_approved is False


def test_exit_only_is_incomplete_and_legacy_7col_rejected(setup_import):
    client, employee = setup_import
    res = send(client, 'import_preview', dtr_report_workbook([day_row('2026-05-04', None, None, None, '17:00')]))
    assert res.status_code == 200
    assert res.data['warnings']
    assert commit(client, dtr_report_workbook([day_row('2026-05-04', None, None, None, '17:00')])).status_code == 200
    assert Attendance.objects.get(employee=employee).status == 'incomplete'
    assert PayrollCalculator.compute(employee, 'May 1-15, 2026', date(2026, 5, 1), date(2026, 5, 15))['days_worked'] == Decimal('0.0')

    # Legacy 7-column punch template is rejected
    old_book = Workbook()
    old_book.active.append(['employee_identifier', 'identifier_type', 'source_id', 'date', 'time', 'punch_type', 'employee_name'])
    old_book.active.append(['000123', 'AGENCY_EMPLOYEE_NO', '', '2026-05-04', '07:45:00', 'AM_IN', 'Maria'])
    buf = BytesIO()
    old_book.save(buf)
    preview = send(client, 'import_preview', buf.getvalue())
    assert preview.data['can_import'] is False
    assert preview.data['errors']


@pytest.mark.parametrize('delimiter,encoding', [(',', 'utf-8-sig'), (';', 'cp1252'), ('\t', 'utf-16')])
def test_flat_csv_preview_and_commit(setup_import, delimiter, encoding):
    client, employee = setup_import
    output = StringIO(newline='')
    writer = csv.writer(output, delimiter=delimiter)
    writer.writerow(FLAT_HEADERS)
    writer.writerow([
        'Elementary Instruction', '000123', 'Pe\u00f1a, Maria', 'May', '2026', 'May_CSV',
        '2026-05-04', '07:45', '12:00', '13:00', '17:00', '0', '4.00', '4.00', '', '0', 'Present', 'CSV import',
    ])
    data = output.getvalue().encode(encoding)
    response = commit(client, data, filename='logs.CSV', content_type='text/csv')
    assert response.status_code == 200, response.data
    rec = Attendance.objects.get(employee=employee, date=date(2026, 5, 4))
    assert rec.am_in == time(7, 45) and rec.pm_out == time(17, 0)
    assert rec.remarks == 'CSV import'


def test_legacy_xls_native_dates_and_times(setup_import):
    client, employee = setup_import
    data = (Path(__file__).parent / 'fixtures' / 'attendance-legacy.xls').read_bytes()
    response = commit(client, data, filename='logs.xls', content_type='application/vnd.ms-excel')
    assert response.status_code == 200, response.data
    record = Attendance.objects.get(employee=employee, date=date(2026, 5, 4))
    assert record.am_in == time(7, 45) and record.am_out == time(12, 0)
    assert record.pm_in == time(13, 0) and record.pm_out == time(17, 0)
    assert record.total_am == Decimal('4.00') and record.total_pm == Decimal('4.00')


@pytest.mark.parametrize('filename,content_type,data', [
    ('logs.xls', 'application/vnd.ms-excel', b'not excel'),
    ('logs.csv', 'text/csv', b'\x00binary'),
    ('logs.csv', 'text/csv', b'wrong,headers\n1,2'),
    ('logs.csv', 'text/html', b'<html></html>'),
    ('logs.exe', 'application/octet-stream', b'not allowed'),
])
def test_invalid_file_formats_rejected(filename, content_type, data):
    with pytest.raises(ValidationError):
        read_upload(SimpleUploadedFile(filename, data, content_type))


def test_templates_and_invalid_employee_id_returns_400(setup_import):
    client, _ = setup_import
    assert client.get('/api/attendance/import_template/?file_type=xlsx').status_code == 200
    csv_res = client.get('/api/attendance/import_template/?file_type=csv')
    assert csv_res.status_code == 200
    assert next(csv.reader(csv_res.content.decode('utf-8-sig').splitlines())) == FLAT_HEADERS
    assert client.get('/api/attendance/import_template/?file_type=other').status_code == 400

    # Non-integer employee_id returns 400 instead of 500 ValueError
    assert client.post('/api/attendance/approve_dtr/', {'employee_id': 'abc', 'month': '2026-05'}).status_code == 400
    assert client.get('/api/attendance/dtr_pdf/?employee_id=abc&month=2026-05').status_code == 400
    assert client.get('/api/attendance/export_excel/?employee_id=abc&month=2026-05').status_code == 400
