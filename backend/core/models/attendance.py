# pyrefly: ignore [missing-import]
from decimal import Decimal

from django.db import models
from django.utils import timezone
from .employee import Employee

ZERO = Decimal('0.00')


class AttendanceImportBatch(models.Model):
    checksum = models.CharField(max_length=64, unique=True)
    filename = models.CharField(max_length=255, blank=True, default='')
    uploaded_by = models.ForeignKey('User', on_delete=models.SET_NULL, null=True)
    imported_at = models.DateTimeField(auto_now_add=True)
    imported_rows = models.PositiveIntegerField(default=0)
    updated_rows = models.PositiveIntegerField(default=0)
    duplicate_rows = models.PositiveIntegerField(default=0)
    start_date = models.DateField()
    end_date = models.DateField()


class DTRReport(models.Model):
    """Report Information block of one employee's monthly DTR Excel report."""
    employee_record = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name='dtr_reports')
    batch = models.ForeignKey(AttendanceImportBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name='reports')
    section_unit = models.CharField(max_length=255, blank=True, default='')
    employee_id = models.CharField(max_length=50, db_index=True)
    employee_name = models.CharField(max_length=255)
    month = models.CharField(max_length=20)
    year = models.PositiveSmallIntegerField()
    filename = models.CharField(max_length=255)
    uploaded_by = models.ForeignKey('User', on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-year', '-id']

    def __str__(self):
        return f"{self.employee_name} - {self.month} {self.year}"


class Attendance(models.Model):
    STATUS_CHOICES = [
        ('present', 'Present'),
        ('late', 'Late'),
        ('half_day', 'Half Day'),
        ('official_business', 'Official Business'),
        ('on_leave', 'On Leave'),
        ('holiday', 'Holiday'),
        ('rest_day', 'Rest Day'),
        ('absent', 'Absent'),
        ('incomplete', 'Incomplete'),
    ]

    employee = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name='attendance_records')
    report = models.ForeignKey(DTRReport, on_delete=models.SET_NULL, null=True, blank=True, related_name='records')
    date = models.DateField(default=timezone.localdate)

    # DTR Time Slots (Civil Service Form 48)
    am_in = models.TimeField(null=True, blank=True)
    am_out = models.TimeField(null=True, blank=True)
    pm_in = models.TimeField(null=True, blank=True)
    pm_out = models.TimeField(null=True, blank=True)
    ot_in = models.TimeField(null=True, blank=True)
    ot_out = models.TimeField(null=True, blank=True)

    # DTR report summary columns. Durations are hours (0.25 = 15 minutes).
    late = models.DecimalField(max_digits=6, decimal_places=2, default=ZERO)
    total_am = models.DecimalField(max_digits=6, decimal_places=2, default=ZERO)
    total_pm = models.DecimalField(max_digits=6, decimal_places=2, default=ZERO)
    ot_ut = models.CharField(max_length=20, blank=True, default='')
    hours_ot_ut = models.DecimalField(max_digits=6, decimal_places=2, default=ZERO)
    attendance = models.CharField(max_length=50, blank=True, default='')
    remarks = models.TextField(blank=True, default='')

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='present', db_index=True)

    # DTR Approval (HR Gatekeeper)
    is_dtr_approved = models.BooleanField(default=False, db_index=True)
    dtr_approved_by = models.ForeignKey('User', on_delete=models.SET_NULL, null=True, blank=True, related_name='approved_dtrs')
    dtr_approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        unique_together = ('employee', 'date')

    def __str__(self):
        return f"{self.employee} - {self.date} ({self.status})"


class BiometricEmployeeMapping(models.Model):
    source_id = models.CharField(max_length=100)
    biometric_id = models.CharField(max_length=100)
    employee = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name='biometric_mappings')

    class Meta:
        constraints = [models.UniqueConstraint(fields=['source_id', 'biometric_id'], name='unique_biometric_source_identity')]
