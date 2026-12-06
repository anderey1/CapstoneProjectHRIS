from decimal import Decimal
from django.db import transaction
from django.utils import timezone

from core.models import (
    EmployeeLocationEvent,
    EmployeeLocationStatus,
    LocationStatus,
    MatchMethod,
    School,
)
from core.utils.geofence import evaluate_location


def _to_decimal_coord(value):
    if value is None:
        return None
    return Decimal(str(round(float(value), 6)))


@transaction.atomic
def record_location_ping(
    employee,
    *,
    location_enabled,
    latitude=None,
    longitude=None,
    accuracy_meters=None,
    error_code='',
):
    """Evaluate an employee's GPS ping against school boundaries and persist status + transition event."""
    now = timezone.now()
    today = timezone.localdate(now)

    if location_enabled and latitude is not None and longitude is not None:
        schools = list(School.objects.all())
        status, detected_school, is_flagged, match_method = evaluate_location(
            employee,
            float(latitude),
            float(longitude),
            schools,
        )
        lat_dec = _to_decimal_coord(latitude)
        lng_dec = _to_decimal_coord(longitude)
        acc = float(accuracy_meters) if accuracy_meters is not None else None
        clean_error = ''
    else:
        status = LocationStatus.LOCATION_OFF
        detected_school = None
        is_flagged = True
        match_method = MatchMethod.NONE
        lat_dec = None
        lng_dec = None
        acc = None
        clean_error = (error_code or 'location_disabled')[:100]

    existing = (
        EmployeeLocationStatus.objects
        .select_for_update()
        .filter(employee=employee)
        .first()
    )

    was_offline = existing is not None and not existing.is_online
    previous_status = LocationStatus.OFFLINE if was_offline else (existing.status if existing else '')
    prev_school_id = existing.detected_school_id if existing else None
    new_school_id = detected_school.pk if detected_school else None
    prev_date = timezone.localdate(existing.last_ping_at) if existing else None

    state_changed = (
        existing is None
        or was_offline
        or existing.status != status
        or prev_school_id != new_school_id
    )
    first_today = existing is None or prev_date != today

    if existing is None:
        status_obj = EmployeeLocationStatus.objects.create(
            employee=employee,
            status=status,
            is_flagged=is_flagged,
            is_online=True,
            match_method=match_method,
            latitude=lat_dec,
            longitude=lng_dec,
            accuracy_meters=acc,
            detected_school=detected_school,
            location_error=clean_error,
            last_ping_at=now,
            status_since=now,
        )
    else:
        existing.status = status
        existing.is_flagged = is_flagged
        existing.is_online = True
        existing.match_method = match_method
        existing.latitude = lat_dec
        existing.longitude = lng_dec
        existing.accuracy_meters = acc
        existing.detected_school = detected_school
        existing.location_error = clean_error
        existing.last_ping_at = now
        if state_changed:
            existing.status_since = now
        existing.save()
        status_obj = existing

    event_created = False
    if state_changed or first_today:
        EmployeeLocationEvent.objects.create(
            employee=employee,
            status=status,
            previous_status=previous_status,
            is_flagged=is_flagged,
            match_method=match_method,
            latitude=lat_dec,
            longitude=lng_dec,
            accuracy_meters=acc,
            assigned_school=employee.school,
            detected_school=detected_school,
            location_error=clean_error,
            recorded_at=now,
        )
        event_created = True

    return status_obj, event_created


@transaction.atomic
def mark_employee_offline(employee):
    """Mark an employee's live location status offline on logout and record an offline event."""
    now = timezone.now()
    existing = (
        EmployeeLocationStatus.objects
        .select_for_update()
        .filter(employee=employee)
        .first()
    )
    if existing is None or not existing.is_online:
        return existing, False

    previous_status = existing.status
    existing.is_online = False
    existing.save(update_fields=['is_online', 'updated_at'])

    EmployeeLocationEvent.objects.create(
        employee=employee,
        status=LocationStatus.OFFLINE,
        previous_status=previous_status,
        is_flagged=False,
        match_method=MatchMethod.NONE,
        latitude=existing.latitude,
        longitude=existing.longitude,
        accuracy_meters=existing.accuracy_meters,
        assigned_school=employee.school,
        detected_school=existing.detected_school,
        location_error='signed_out',
        recorded_at=now,
    )
    return existing, True
