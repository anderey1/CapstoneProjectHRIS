import calendar
import re
from django.core import signing
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from ..models import (
    Attendance,
    AttendanceImportBatch,
    AuditLog,
    BiometricEmployeeMapping,
    DTRReport,
    Employee,
    Role,
)
from ..permissions import IsHR, IsHROrSuperintendent, IsManagement
from ..serializers import AttendanceSerializer, DTRReportSerializer
from ..services.attendance_export import build_csv_template, build_dtr_workbook
from ..services.attendance_import import RECORD_FIELDS, preview_upload, read_upload
from ..services.attendance_summary import (
    build_cutoff_summary,
    build_pending_queue,
    find_blocking_payroll,
    parse_year_month,
)
from ..utils.pdf import generate_form_48
from .listing import PaginatedListMixin

XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'


def _parse_employee_pk(raw_value, required=True):
    if raw_value in (None, ''):
        if required:
            raise ValidationError({'detail': 'employee_id is required.'})
        return None
    try:
        return serializers.IntegerField(min_value=1).run_validation(raw_value)
    except ValidationError:
        raise ValidationError({'detail': 'Invalid employee_id.'}) from None


def _parse_fallback(data):
    emp_pk = _parse_employee_pk(data.get('employee_record') or data.get('fallback_employee_id'), required=False)
    return {
        'employee': emp_pk,
        'section_unit': str(data.get('section_unit', '') or '').strip()[:255],
        'month': str(data.get('month', '') or '').strip()[:20],
        'year': str(data.get('year', '') or '').strip()[:10],
    }


def _safe_filename(name, default):
    cleaned = re.sub(r'[^A-Za-z0-9._ -]+', '_', (name or '').strip()).strip(' .')
    return cleaned[:180] or default


class AttendanceViewSet(PaginatedListMixin, viewsets.ModelViewSet):
    lookup_value_regex = r'\d+'
    queryset = Attendance.objects.all()
    serializer_class = AttendanceSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        if self.action in ('import_preview', 'import_commit', 'import_template', 'biometric_mappings', 'unapprove_dtr'):
            return [IsHR()]
        if self.action in ('approve_dtr', 'bulk_approve', 'pending_queue'):
            return [IsHROrSuperintendent()]
        if self.action == 'summary':
            return [IsManagement()]
        if self.request.method == 'GET':
            return [IsAuthenticated()]
        return [IsHR()]

    def _accessible_employee_q(self, user):
        profile = getattr(user, 'employee_profile', None)
        condition = Q(user=user)
        if profile:
            condition |= Q(supervisor_id=profile.pk)
            if user.role == Role.PRINCIPAL and profile.school_id:
                condition |= Q(school_id=profile.school_id)
        return condition

    def get_queryset(self):
        user = self.request.user
        base = Attendance.objects.select_related('employee', 'employee__user', 'employee__school', 'report').order_by('-date', '-pk')
        if self.request.query_params.get('scope') == 'mine':
            return base.filter(employee__user=user)
        if user.is_management:
            return base
        profile = getattr(user, 'employee_profile', None)
        condition = Q(employee__user=user)
        if profile:
            condition |= Q(employee__supervisor_id=profile.pk)
            if user.role == Role.PRINCIPAL and profile.school_id:
                condition |= Q(employee__school_id=profile.school_id)
        return base.filter(condition)

    def _resolve_target_employee(self, request, raw_employee_id):
        user = request.user
        if raw_employee_id not in (None, ''):
            emp_pk = _parse_employee_pk(raw_employee_id, required=True)
            target = get_object_or_404(Employee, pk=emp_pk)
            if user.is_management:
                return target
            allowed = Employee.objects.filter(pk=target.pk).filter(self._accessible_employee_q(user)).exists()
            if not allowed:
                raise PermissionDenied("You do not have permission to view this employee's DTR.")
            return target
        employee = getattr(user, 'employee_profile', None)
        if not employee:
            raise ValidationError({'detail': 'No employee profile is linked to this account.'})
        return employee

    def perform_create(self, serializer):
        with transaction.atomic():
            instance = serializer.save(is_dtr_approved=False, dtr_approved_by=None, dtr_approved_at=None)
            AuditLog.objects.create(
                user=self.request.user,
                action=f"Added DTR attendance record for {instance.employee} on {instance.date} ({instance.attendance})",
            )

    def perform_update(self, serializer):
        with transaction.atomic():
            instance = serializer.save()
            AuditLog.objects.create(
                user=self.request.user,
                action=f"Edited DTR attendance record #{instance.pk} for {instance.employee} on {instance.date} ({instance.attendance})",
            )

    def perform_destroy(self, instance):
        if instance.is_dtr_approved:
            raise ValidationError({'detail': 'Approved DTR is locked. Reopen it before deleting.'})
        with transaction.atomic():
            emp_label = str(instance.employee)
            day_label = instance.date.isoformat()
            instance.delete()
            AuditLog.objects.create(
                user=self.request.user,
                action=f"Deleted DTR attendance record for {emp_label} on {day_label}",
            )

    @action(detail=False, methods=['POST'], permission_classes=[IsHROrSuperintendent])
    def approve_dtr(self, request):
        """Approves all attendance records for an employee within a specific month."""
        emp_pk = _parse_employee_pk(request.data.get('employee_id'), required=True)
        month = request.data.get('month')
        year, month_num = parse_year_month(month)

        with transaction.atomic():
            records = Attendance.objects.select_for_update().filter(
                employee_id=emp_pk,
                date__year=year,
                date__month=month_num,
            )
            if not records.exists():
                return Response({'detail': 'No attendance records found for this month.'}, status=404)

            count = records.update(
                is_dtr_approved=True,
                dtr_approved_by=request.user,
                dtr_approved_at=timezone.now(),
            )
            AuditLog.objects.create(
                user=request.user,
                action=f"Approved DTR for employee #{emp_pk} for period {year:04d}-{month_num:02d} ({count} records)",
            )

        return Response({
            'message': f'Successfully approved {count} DTR records.',
            'employee_id': emp_pk,
            'month': f'{year:04d}-{month_num:02d}',
            'approved_records': count,
        })

    @action(detail=False, methods=['POST'], permission_classes=[IsHROrSuperintendent])
    def bulk_approve(self, request):
        """Approves all unapproved attendance records in a month (optionally scoped to a department)."""
        month = request.data.get('month')
        year, month_num = parse_year_month(month)
        department = str(request.data.get('department', '') or '').strip()

        with transaction.atomic():
            records = Attendance.objects.select_for_update().filter(
                date__year=year,
                date__month=month_num,
                is_dtr_approved=False,
            )
            if department and department not in ('all', 'All', 'ALL'):
                records = records.filter(employee__department=department)

            employee_ids = list(records.values_list('employee_id', flat=True).distinct())
            if not employee_ids:
                return Response({
                    'approved_employees': 0,
                    'approved_records': 0,
                    'month': f'{year:04d}-{month_num:02d}',
                    'message': 'No pending DTR records found for this selection.',
                })

            count = records.update(
                is_dtr_approved=True,
                dtr_approved_by=request.user,
                dtr_approved_at=timezone.now(),
            )
            dept_note = f" in {department}" if department and department not in ('all', 'All', 'ALL') else ""
            AuditLog.objects.create(
                user=request.user,
                action=f"Bulk approved DTR for {len(employee_ids)} employees ({count} records) for {year:04d}-{month_num:02d}{dept_note}",
            )

        return Response({
            'approved_employees': len(employee_ids),
            'approved_records': count,
            'month': f'{year:04d}-{month_num:02d}',
            'message': f'Approved {count} DTR records across {len(employee_ids)} employees.',
        })

    @action(detail=False, methods=['POST'], permission_classes=[IsHR])
    def unapprove_dtr(self, request):
        """Reopens an approved monthly DTR with a required reason unless non-draft payroll exists."""
        emp_pk = _parse_employee_pk(request.data.get('employee_id'), required=True)
        year, month_num = parse_year_month(request.data.get('month'))
        reason = str(request.data.get('reason', '') or '').strip()
        if not reason:
            raise ValidationError({'detail': 'A reason is required to reopen an approved DTR.'})

        with transaction.atomic():
            blocking = find_blocking_payroll(emp_pk, year, month_num)
            if blocking:
                raise ValidationError({
                    'detail': f'Cannot reopen DTR: payroll for "{blocking.cutoff_period}" is already {blocking.status}.',
                })

            records = Attendance.objects.select_for_update().filter(
                employee_id=emp_pk,
                date__year=year,
                date__month=month_num,
                is_dtr_approved=True,
            )
            if not records.exists():
                return Response({'detail': 'No approved DTR records found for this month.'}, status=404)

            count = records.update(
                is_dtr_approved=False,
                dtr_approved_by=None,
                dtr_approved_at=None,
            )
            AuditLog.objects.create(
                user=request.user,
                action=f"Reopened DTR for employee #{emp_pk} for {year:04d}-{month_num:02d} ({count} records). Reason: {reason[:300]}",
            )

        return Response({
            'reopened_records': count,
            'employee_id': emp_pk,
            'month': f'{year:04d}-{month_num:02d}',
            'message': f'Reopened {count} DTR records for editing.',
        })

    @action(detail=False, methods=['GET'], permission_classes=[IsManagement])
    def summary(self, request):
        """Per-employee cutoff attendance & payroll-readiness summary for HR, Accountant, and Superintendent."""
        default_month = timezone.localdate().strftime('%Y-%m')
        month = request.query_params.get('month') or default_month
        cutoff = request.query_params.get('cutoff', 'full')
        department = request.query_params.get('department')
        data = build_cutoff_summary(Employee.objects.all(), month, cutoff=cutoff, department=department)
        return Response(data)

    @action(detail=False, methods=['GET'], permission_classes=[IsHROrSuperintendent])
    def pending_queue(self, request):
        """Pending DTR approval queue grouped by employee and month."""
        return Response(build_pending_queue(Attendance.objects.all()))

    @action(detail=False, methods=['GET'], permission_classes=[IsAuthenticated])
    def reports(self, request):
        """Returns DTRReport metadata records visible to the caller."""
        user = request.user
        qs = DTRReport.objects.select_related('employee_record')
        if not user.is_management:
            qs = qs.filter(
                employee_record__in=Employee.objects.filter(self._accessible_employee_q(user))
            )
        raw_emp = request.query_params.get('employee_id')
        if raw_emp:
            qs = qs.filter(employee_record_id=_parse_employee_pk(raw_emp, required=True))
        month_param = request.query_params.get('month')
        if month_param:
            if '-' in month_param:
                year, month_num = parse_year_month(month_param)
                qs = qs.filter(year=year, month__iexact=calendar.month_name[month_num])
            else:
                qs = qs.filter(month__iexact=month_param.strip())
        year_param = request.query_params.get('year')
        if year_param:
            qs = qs.filter(year=serializers.IntegerField(min_value=1900, max_value=2100).run_validation(year_param))
        return Response(DTRReportSerializer(qs[:50], many=True).data)

    @action(detail=False, methods=['GET'], permission_classes=[IsAuthenticated])
    def dtr_pdf(self, request):
        """Generates a Form 48 compliant DTR PDF for a specific month."""
        month = request.query_params.get('month')
        year, month_num = parse_year_month(month)
        employee = self._resolve_target_employee(request, request.query_params.get('employee_id'))

        records = Attendance.objects.select_related('dtr_approved_by').filter(
            employee=employee,
            date__year=year,
            date__month=month_num,
        ).order_by('date')

        cutoff = request.query_params.get('cutoff')
        pdf_content = generate_form_48(employee, f'{year:04d}-{month_num:02d}', records, cutoff=cutoff)

        response = HttpResponse(pdf_content, content_type='application/pdf')
        filename = _safe_filename(f"DTR_{employee.last_name}_{year:04d}-{month_num:02d}.pdf", 'DTR.pdf')
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response

    @action(detail=False, methods=['GET'], permission_classes=[IsAuthenticated])
    def export_excel(self, request):
        """Exports a monthly DTR Excel report (.xlsx) matching the GENERATE REPORT layout."""
        month = request.query_params.get('month')
        year, month_num = parse_year_month(month)
        employee = self._resolve_target_employee(request, request.query_params.get('employee_id'))
        month_name = calendar.month_name[month_num]

        latest_report = DTRReport.objects.filter(
            employee_record=employee,
            year=year,
            month__iexact=month_name,
        ).first()
        records = list(Attendance.objects.filter(
            employee=employee,
            date__year=year,
            date__month=month_num,
        ).order_by('date'))

        requested_name = str(request.query_params.get('filename', '') or '').strip()
        default_stem = f"DTR_{employee.last_name}_{month_name}_{year}"
        stem = _safe_filename(requested_name.removesuffix('.xlsx'), default_stem)
        info = {
            'section_unit': (latest_report.section_unit if latest_report and latest_report.section_unit else (employee.department or (employee.school.name if employee.school_id else ''))),
            'employee_id': (latest_report.employee_id if latest_report and latest_report.employee_id else (employee.agency_employee_no or str(employee.pk))),
            'employee_name': (latest_report.employee_name if latest_report and latest_report.employee_name else f"{employee.first_name} {employee.last_name}".strip()),
            'month': month_name,
            'year': year,
            'filename': stem,
        }
        xlsx_bytes = build_dtr_workbook(info=info, records=records, month=month_num, year=year)
        response = HttpResponse(xlsx_bytes, content_type=XLSX_CONTENT_TYPE)
        response['Content-Disposition'] = f'attachment; filename="{stem}.xlsx"'
        return response

    @action(detail=False, methods=['get'])
    def import_template(self, request):
        file_type = request.query_params.get('file_type', 'xlsx')
        if file_type == 'csv':
            response = HttpResponse(build_csv_template(), content_type='text/csv; charset=utf-8')
            response['Content-Disposition'] = 'attachment; filename="dtr-report-template.csv"'
            return response
        if file_type != 'xlsx':
            return Response({'detail': 'Template type must be xlsx or csv.'}, status=400)
        response = HttpResponse(build_dtr_workbook(), content_type=XLSX_CONTENT_TYPE)
        response['Content-Disposition'] = 'attachment; filename="dtr-report-template.xlsx"'
        return response

    @action(detail=False, methods=['get', 'post'])
    def biometric_mappings(self, request):
        if request.method == 'GET':
            return Response(list(BiometricEmployeeMapping.objects.select_related('employee').order_by('source_id', 'biometric_id').values(
                'id', 'source_id', 'biometric_id', 'employee_id', 'employee__first_name', 'employee__last_name'
            )))
        source = str(request.data.get('source_id', '')).strip() or 'DEFAULT'
        external = str(request.data.get('biometric_id', '')).strip()
        if not external or len(source) > 100 or len(external) > 100:
            raise ValidationError({'detail': 'Biometric ID is required (maximum 100 characters).'})
        employee_id = _parse_employee_pk(request.data.get('employee_id'), required=True)
        employee = get_object_or_404(Employee, pk=employee_id)
        try:
            with transaction.atomic():
                mapping, created = BiometricEmployeeMapping.objects.get_or_create(
                    source_id=source, biometric_id=external, defaults={'employee': employee}
                )
                if mapping.employee_id != employee.pk:
                    raise ValidationError({'detail': 'This source/biometric ID already belongs to another employee.'})
                if created:
                    AuditLog.objects.create(
                        user=request.user,
                        action=f'Attendance biometric mapping {mapping.pk} linked to employee #{employee.pk}',
                    )
        except IntegrityError:
            raise ValidationError({'detail': 'Mapping changed concurrently. Refresh and retry.'}) from None
        return Response({'id': mapping.pk, 'created': created})

    @action(detail=False, methods=['post'])
    def import_preview(self, request):
        checksum, filename, sheets = read_upload(request.FILES.get('file'))
        fallback = _parse_fallback(request.data)
        result, _ = preview_upload(sheets, filename, fallback=fallback)
        result['checksum'] = checksum
        result['filename'] = filename
        result['new_punches'] = result['new_days'] + result['updated_days']
        result['preview_token'] = signing.dumps(
            {'checksum': checksum, 'user': request.user.pk, 'fallback': fallback},
            salt='attendance-import',
        )
        return Response(result)

    @action(detail=False, methods=['post'])
    def import_commit(self, request):
        checksum, filename, sheets = read_upload(request.FILES.get('file'))
        fallback = _parse_fallback(request.data)
        try:
            preview = signing.loads(request.data.get('preview_token', ''), salt='attendance-import', max_age=1800)
        except signing.BadSignature:
            raise ValidationError({'detail': 'Preview expired or invalid. Preview the file again.'}) from None
        if preview != {'checksum': checksum, 'user': request.user.pk, 'fallback': fallback}:
            raise ValidationError({'detail': 'The file or report options changed. Preview it again.'})
        try:
            with transaction.atomic():
                result, reports = preview_upload(sheets, filename, fallback=fallback, lock=True)
                if not result['can_import']:
                    return Response(result, status=400)
                changed_total = result['new_days'] + result['updated_days']
                if changed_total == 0 and AttendanceImportBatch.objects.filter(checksum=checksum).exists():
                    return Response({
                        'imported': 0,
                        'new_days': 0,
                        'updated_days': 0,
                        'duplicates': result['duplicates'],
                        'already_imported': True,
                    })

                all_dates = [day for report in reports for day in report['days']]
                batch, _ = AttendanceImportBatch.objects.update_or_create(
                    checksum=checksum,
                    defaults={
                        'filename': filename,
                        'uploaded_by': request.user,
                        'imported_rows': result['new_days'],
                        'updated_rows': result['updated_days'],
                        'duplicate_rows': result['duplicates'],
                        'start_date': min(all_dates),
                        'end_date': max(all_dates),
                    },
                )

                for report_data in reports:
                    dtr_report, _ = DTRReport.objects.update_or_create(
                        employee_record=report_data['employee'],
                        month=report_data['month'],
                        year=report_data['year'],
                        defaults={
                            'batch': batch,
                            'section_unit': report_data['section_unit'],
                            'employee_id': report_data['employee_id'],
                            'employee_name': report_data['employee_name'],
                            'filename': report_data['filename'],
                            'uploaded_by': request.user,
                        },
                    )
                    for day, entry in report_data['days'].items():
                        if entry['change'] == 'same':
                            if entry['current'] and entry['current'].report_id != dtr_report.pk:
                                entry['current'].report = dtr_report
                                entry['current'].save(update_fields=['report'])
                            continue
                        record = entry['current'] or Attendance(employee=report_data['employee'], date=day)
                        for field in RECORD_FIELDS:
                            setattr(record, field, entry['values'][field])
                        record.report = dtr_report
                        record.is_dtr_approved = False
                        record.dtr_approved_by = None
                        record.dtr_approved_at = None
                        record.save()

                AuditLog.objects.create(
                    user=request.user,
                    action=(
                        f"DTR import #{batch.pk} ({filename}): {batch.imported_rows} new days, "
                        f"{batch.updated_rows} updated, {batch.duplicate_rows} unchanged, "
                        f"period={batch.start_date}..{batch.end_date}, sha256={checksum}"
                    ),
                )
        except IntegrityError:
            raise ValidationError({'detail': 'Attendance changed concurrently. Preview again.'}) from None

        return Response({
            'imported': batch.imported_rows + batch.updated_rows,
            'new_days': batch.imported_rows,
            'updated_days': batch.updated_rows,
            'duplicates': batch.duplicate_rows,
            'skipped_rows': result['skipped_rows'],
            'reports': result['reports'],
            'warnings': result['warnings'],
        })
