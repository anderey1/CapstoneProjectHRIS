from datetime import timedelta
import math
from django.utils import timezone
from rest_framework import serializers

from core.models import EmployeeLocationEvent, EmployeeLocationStatus, School

STALE_MINUTES = 3


class LocationPingInputSerializer(serializers.Serializer):
    location_enabled = serializers.BooleanField(default=True)
    latitude = serializers.FloatField(required=False, allow_null=True, min_value=-90.0, max_value=90.0)
    longitude = serializers.FloatField(required=False, allow_null=True, min_value=-180.0, max_value=180.0)
    accuracy_meters = serializers.FloatField(required=False, allow_null=True, min_value=0.0)
    error_code = serializers.CharField(required=False, allow_blank=True, max_length=100, default='')

    def validate(self, attrs):
        for field in ('latitude', 'longitude', 'accuracy_meters'):
            val = attrs.get(field)
            if val is not None and not math.isfinite(val):
                raise serializers.ValidationError({field: 'Must be a finite number.'})
        if attrs.get('location_enabled', True):
            if attrs.get('latitude') is None or attrs.get('longitude') is None:
                raise serializers.ValidationError(
                    'latitude and longitude are required when location_enabled is true.'
                )
        return attrs


class SchoolMapSerializer(serializers.ModelSerializer):
    has_polygon = serializers.SerializerMethodField()

    def get_has_polygon(self, obj):
        return bool(obj.boundary_geojson)

    class Meta:
        model = School
        fields = [
            'id',
            'name',
            'latitude',
            'longitude',
            'radius_meters',
            'boundary_geojson',
            'has_polygon',
        ]


class EmployeeLocationStatusSerializer(serializers.ModelSerializer):
    detected_school_name = serializers.CharField(source='detected_school.name', read_only=True, default=None)
    signal_state = serializers.SerializerMethodField()

    def get_signal_state(self, obj):
        if not obj.last_ping_at:
            return 'never'
        if not obj.is_online:
            return 'offline'
        if timezone.now() - obj.last_ping_at <= timedelta(minutes=STALE_MINUTES):
            return 'live'
        return 'stale'

    class Meta:
        model = EmployeeLocationStatus
        fields = [
            'status',
            'is_flagged',
            'is_online',
            'match_method',
            'latitude',
            'longitude',
            'accuracy_meters',
            'detected_school',
            'detected_school_name',
            'location_error',
            'last_ping_at',
            'status_since',
            'signal_state',
        ]


class EmployeeLocationEventSerializer(serializers.ModelSerializer):
    employee_name = serializers.SerializerMethodField()
    position = serializers.CharField(source='employee.position', read_only=True)
    assigned_school_name = serializers.CharField(source='assigned_school.name', read_only=True, default=None)
    detected_school_name = serializers.CharField(source='detected_school.name', read_only=True, default=None)

    def get_employee_name(self, obj):
        return f"{obj.employee.first_name} {obj.employee.last_name}".strip()

    class Meta:
        model = EmployeeLocationEvent
        fields = [
            'id',
            'employee',
            'employee_name',
            'position',
            'status',
            'previous_status',
            'is_flagged',
            'match_method',
            'latitude',
            'longitude',
            'accuracy_meters',
            'assigned_school',
            'assigned_school_name',
            'detected_school',
            'detected_school_name',
            'location_error',
            'recorded_at',
        ]


def serialize_monitor_employee(emp):
    """Serialize one employee + current location state for the Facility Map monitor."""
    loc = getattr(emp, 'location_status', None)
    if loc is not None:
        loc_data = EmployeeLocationStatusSerializer(loc).data
        loc_data['last_status'] = loc.status
        if loc_data['signal_state'] in ('offline', 'stale'):
            loc_data['status'] = 'offline'
            loc_data['is_flagged'] = False
    else:
        loc_data = {
            'status': 'no_record',
            'last_status': None,
            'is_flagged': False,
            'is_online': False,
            'match_method': 'none',
            'latitude': None,
            'longitude': None,
            'accuracy_meters': None,
            'detected_school': None,
            'detected_school_name': None,
            'location_error': 'no_ping_yet',
            'last_ping_at': None,
            'status_since': None,
            'signal_state': 'never',
        }

    return {
        'id': emp.id,
        'first_name': emp.first_name,
        'last_name': emp.last_name,
        'full_name': f"{emp.first_name} {emp.last_name}".strip(),
        'position': emp.position,
        'department': emp.department,
        'role': emp.user.role if emp.user_id else '',
        'school': emp.school_id,
        'school_name': emp.school.name if emp.school_id else None,
        'location': loc_data,
    }
