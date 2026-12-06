from django.db import models
from django.utils import timezone
from .employee import Employee, School


class LocationStatus(models.TextChoices):
    IN_FACILITY = 'in_facility', 'Inside Facility'
    OTHER_SCHOOL = 'other_school', 'At Another School'
    OUTSIDE_FACILITY = 'outside_facility', 'Outside Facility'
    LOCATION_OFF = 'location_off', 'Location Off'
    OFFLINE = 'offline', 'Offline'


class MatchMethod(models.TextChoices):
    POLYGON = 'polygon', 'GeoJSON Polygon'
    RADIUS = 'radius', 'Radius Fallback'
    NONE = 'none', 'None'


class EmployeeLocationStatus(models.Model):
    """Current live facility-tracking state for an employee (1 row per employee)."""
    employee = models.OneToOneField(
        Employee,
        on_delete=models.CASCADE,
        related_name='location_status',
    )
    status = models.CharField(
        max_length=24,
        choices=LocationStatus.choices,
        default=LocationStatus.LOCATION_OFF,
        db_index=True,
    )
    is_flagged = models.BooleanField(default=True, db_index=True)
    is_online = models.BooleanField(default=True, db_index=True)
    match_method = models.CharField(
        max_length=16,
        choices=MatchMethod.choices,
        default=MatchMethod.NONE,
    )
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    accuracy_meters = models.FloatField(null=True, blank=True)
    detected_school = models.ForeignKey(
        School,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='currently_detected_employees',
    )
    location_error = models.CharField(max_length=100, blank=True, default='')
    last_ping_at = models.DateTimeField(default=timezone.now, db_index=True)
    status_since = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Employee Location Status'
        verbose_name_plural = 'Employee Location Statuses'

    def __str__(self):
        return f"{self.employee} - {self.get_status_display()}"


class EmployeeLocationEvent(models.Model):
    """Zone-transition history log for employee facility tracking."""
    employee = models.ForeignKey(
        Employee,
        on_delete=models.CASCADE,
        related_name='location_events',
    )
    status = models.CharField(
        max_length=24,
        choices=LocationStatus.choices,
        db_index=True,
    )
    previous_status = models.CharField(max_length=24, blank=True, default='')
    is_flagged = models.BooleanField(default=False, db_index=True)
    match_method = models.CharField(
        max_length=16,
        choices=MatchMethod.choices,
        default=MatchMethod.NONE,
    )
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    accuracy_meters = models.FloatField(null=True, blank=True)
    assigned_school = models.ForeignKey(
        School,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_location_events',
    )
    detected_school = models.ForeignKey(
        School,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='detected_location_events',
    )
    location_error = models.CharField(max_length=100, blank=True, default='')
    recorded_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ['-recorded_at', '-id']
        indexes = [
            models.Index(fields=['employee', '-recorded_at']),
        ]

    def __str__(self):
        return f"{self.employee} -> {self.status} @ {self.recorded_at:%Y-%m-%d %H:%M}"
