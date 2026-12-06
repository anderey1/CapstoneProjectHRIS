from django.db.models import Q
from django.utils.dateparse import parse_date
from rest_framework import status as http_status, viewsets
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from core.models import Employee, EmployeeLocationEvent, Role, School
from core.permissions import BaseRolePermission
from core.serializers import (
    EmployeeLocationEventSerializer,
    EmployeeLocationStatusSerializer,
    LocationPingInputSerializer,
    SchoolMapSerializer,
    serialize_monitor_employee,
)
from core.services.location_tracking import mark_employee_offline, record_location_ping


class IsFacilityMonitorRole(BaseRolePermission):
    allowed_roles = [Role.HR, Role.SUPERINTENDENT, Role.PRINCIPAL]


class LocationEventPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 100


class FacilityLocationViewSet(viewsets.ViewSet):
    """Endpoints for employee GPS pings, self status, live facility monitor, and movement history."""

    permission_classes = [IsAuthenticated]

    def _get_scoped_employees(self, request):
        qs = (
            Employee.objects
            .filter(user__is_active=True)
            .exclude(registration_status__in=['pending', 'rejected'])
            .select_related(
                'user',
                'school',
                'location_status',
                'location_status__detected_school',
            )
            .order_by('last_name', 'first_name')
        )
        user = request.user
        if not user.is_superuser and user.role == Role.PRINCIPAL:
            principal_emp = getattr(user, 'employee_profile', None)
            if not principal_emp or not principal_emp.school_id:
                return qs.none(), None
            return qs.filter(school_id=principal_emp.school_id), principal_emp.school_id
        return qs, None

    @action(detail=False, methods=['post'], url_path='ping')
    def ping(self, request):
        employee = getattr(request.user, 'employee_profile', None)
        if employee is None:
            return Response(
                {'detail': 'No employee profile is linked to this account.'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        serializer = LocationPingInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        status_obj, event_created = record_location_ping(
            employee,
            location_enabled=data['location_enabled'],
            latitude=data.get('latitude'),
            longitude=data.get('longitude'),
            accuracy_meters=data.get('accuracy_meters'),
            error_code=data.get('error_code', ''),
        )

        return Response({
            'location': EmployeeLocationStatusSerializer(status_obj).data,
            'event_recorded': event_created,
            'assigned_school': SchoolMapSerializer(employee.school).data if employee.school_id else None,
        })

    @action(detail=False, methods=['post'], url_path='offline')
    def offline(self, request):
        employee = getattr(request.user, 'employee_profile', None)
        if employee is None:
            return Response({'status': 'offline', 'event_recorded': False})

        _, event_created = mark_employee_offline(employee)
        return Response({'status': 'offline', 'event_recorded': event_created})

    @action(detail=False, methods=['get'], url_path='me')
    def me(self, request):
        employee = getattr(request.user, 'employee_profile', None)
        if employee is None:
            return Response({
                'has_employee_profile': False,
                'location': None,
                'assigned_school': None,
            })

        loc = getattr(employee, 'location_status', None)
        return Response({
            'has_employee_profile': True,
            'location': EmployeeLocationStatusSerializer(loc).data if loc else None,
            'assigned_school': SchoolMapSerializer(employee.school).data if employee.school_id else None,
        })

    @action(detail=False, methods=['get'], url_path='monitor', permission_classes=[IsFacilityMonitorRole])
    def monitor(self, request):
        base_qs, locked_school_id = self._get_scoped_employees(request)

        # School filter (only applies to division-wide roles; principals stay locked to their school)
        school_param = request.query_params.get('school')
        if locked_school_id is None and school_param and school_param.isdigit():
            base_qs = base_qs.filter(school_id=int(school_param))

        all_scoped = list(base_qs)
        serialized_all = [serialize_monitor_employee(emp) for emp in all_scoped]

        # Summary counts across scoped employees before status/search filters
        summary = {
            'total': len(serialized_all),
            'in_facility': 0,
            'other_school': 0,
            'outside_facility': 0,
            'location_off': 0,
            'offline': 0,
            'no_record': 0,
            'flagged': 0,
        }
        for row in serialized_all:
            st = row['location']['status']
            if st in summary:
                summary[st] += 1
            if row['location']['is_flagged']:
                summary['flagged'] += 1

        # Apply optional UI filters
        status_filter = (request.query_params.get('status') or '').strip().lower()
        search_term = (request.query_params.get('search') or '').strip().lower()

        filtered = serialized_all
        if status_filter == 'flagged':
            filtered = [r for r in filtered if r['location']['is_flagged']]
        elif status_filter == 'offline':
            filtered = [r for r in filtered if r['location']['status'] in ('offline', 'no_record')]
        elif status_filter == 'unverified':
            filtered = [r for r in filtered if r['location']['status'] in ('location_off', 'offline', 'no_record')]
        elif status_filter:
            filtered = [r for r in filtered if r['location']['status'] == status_filter]

        if search_term:
            filtered = [
                r for r in filtered
                if search_term in r['full_name'].lower()
                or search_term in (r['position'] or '').lower()
                or search_term in (r['school_name'] or '').lower()
                or search_term in (r['location']['detected_school_name'] or '').lower()
            ]

        schools = School.objects.all().order_by('name', 'pk')
        return Response({
            'scoped_school_id': locked_school_id,
            'summary': summary,
            'schools': SchoolMapSerializer(schools, many=True).data,
            'employees': filtered,
        })

    @action(detail=False, methods=['get'], url_path='events', permission_classes=[IsFacilityMonitorRole])
    def events(self, request):
        user = request.user
        qs = (
            EmployeeLocationEvent.objects
            .select_related('employee', 'assigned_school', 'detected_school')
            .order_by('-recorded_at', '-id')
        )

        if not user.is_superuser and user.role == Role.PRINCIPAL:
            principal_emp = getattr(user, 'employee_profile', None)
            if not principal_emp or not principal_emp.school_id:
                qs = qs.none()
            else:
                qs = qs.filter(employee__school_id=principal_emp.school_id)
        else:
            school_param = request.query_params.get('school')
            if school_param and school_param.isdigit():
                qs = qs.filter(Q(assigned_school_id=int(school_param)) | Q(employee__school_id=int(school_param)))

        date_param = request.query_params.get('date')
        if date_param:
            parsed = parse_date(date_param)
            if parsed:
                qs = qs.filter(recorded_at__date=parsed)

        employee_param = request.query_params.get('employee')
        if employee_param and employee_param.isdigit():
            qs = qs.filter(employee_id=int(employee_param))

        status_param = (request.query_params.get('status') or '').strip().lower()
        if status_param == 'flagged':
            qs = qs.filter(is_flagged=True)
        elif status_param:
            qs = qs.filter(status=status_param)

        paginator = LocationEventPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = EmployeeLocationEventSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)
