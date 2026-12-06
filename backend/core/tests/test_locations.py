from datetime import timedelta
from decimal import Decimal
from django.utils import timezone
import pytest
from rest_framework.test import APIClient

from core.models import (
    Employee,
    EmployeeLocationEvent,
    EmployeeLocationStatus,
    Role,
    School,
    User,
)
from core.utils.geofence import normalize_boundary_geojson, point_in_geojson


WEST1_OVERPASS_FEATURE_COLLECTION = {
    "type": "FeatureCollection",
    "generator": "overpass-turbo",
    "features": [
        {
            "type": "Feature",
            "id": "relation/16200509",
            "properties": {"name": "Lucena West I Elementary School"},
            "geometry": {
                "type": "Polygon",
                "coordinates": [
                    [
                        [121.6056263, 13.9354598],
                        [121.6049343, 13.935466],
                        [121.6049235, 13.9343418],
                        [121.6056873, 13.9343349],
                        [121.6056981, 13.9354591],
                        [121.6056263, 13.9354598],
                    ]
                ],
            },
        }
    ],
}


@pytest.fixture
def west1_school(db):
    return School.objects.create(
        name='Lucena West I Elementary School',
        latitude=Decimal('13.934901'),
        longitude=Decimal('121.605311'),
        radius_meters=150,
        boundary_geojson=normalize_boundary_geojson(WEST1_OVERPASS_FEATURE_COLLECTION),
    )


@pytest.fixture
def sdo_school(db):
    # SDO's 200m circle overlaps West 1 polygon — tests polygon precedence.
    return School.objects.create(
        name='Schools Division Office - Lucena City',
        latitude=Decimal('13.934531'),
        longitude=Decimal('121.605024'),
        radius_meters=200,
    )


@pytest.fixture
def lcnhs_school(db):
    return School.objects.create(
        name='Lucena City National High School',
        latitude=Decimal('13.947121'),
        longitude=Decimal('121.627735'),
        radius_meters=200,
        boundary_geojson={
            "type": "Polygon",
            "coordinates": [
                [
                    [121.6272, 13.9476],
                    [121.6283, 13.9476],
                    [121.6283, 13.9466],
                    [121.6272, 13.9466],
                    [121.6272, 13.9476],
                ]
            ],
        },
    )


@pytest.fixture
def west1_teacher(db, west1_school):
    user = User.objects.create_user(
        username='west1_teacher_test',
        password='password123',
        role=Role.TEACHING,
    )
    emp = Employee.objects.create(
        user=user,
        first_name='Juan',
        last_name='Dela Cruz',
        position='Teacher II',
        department='Intermediate',
        school=west1_school,
        salary=Decimal('30898.00'),
        registration_status='none',
    )
    return emp


@pytest.fixture
def west1_principal(db, west1_school):
    user = User.objects.create_user(
        username='west1_principal_test',
        password='password123',
        role=Role.PRINCIPAL,
    )
    return Employee.objects.create(
        user=user,
        first_name='Teresa',
        last_name='Mendoza',
        position='School Principal II',
        department='Administration',
        school=west1_school,
        salary=Decimal('62100.00'),
        registration_status='none',
    )


@pytest.fixture
def lcnhs_teacher(db, lcnhs_school):
    user = User.objects.create_user(
        username='lcnhs_teacher_test',
        password='password123',
        role=Role.TEACHING,
    )
    return Employee.objects.create(
        user=user,
        first_name='Maria',
        last_name='Santos',
        position='Teacher I',
        department='Mathematics',
        school=lcnhs_school,
        salary=Decimal('28512.00'),
        registration_status='none',
    )


def _auth_client(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def test_normalize_overpass_feature_collection_and_point_in_polygon():
    poly = normalize_boundary_geojson(WEST1_OVERPASS_FEATURE_COLLECTION)
    assert poly['type'] == 'Polygon'
    assert point_in_geojson(13.934901, 121.605311, poly) is True
    assert point_in_geojson(13.941000, 121.615000, poly) is False


def test_normalize_rejects_invalid_geojson():
    with pytest.raises(ValueError):
        normalize_boundary_geojson({'type': 'Point', 'coordinates': [121.6, 13.9]})
    with pytest.raises(ValueError):
        normalize_boundary_geojson({'type': 'Polygon', 'coordinates': [[[999, 13.9], [121.6, 13.9], [121.6, 14.0], [999, 13.9]]]})


@pytest.mark.django_db
def test_ping_inside_west1_polygon_beats_overlapping_sdo_radius(west1_teacher, sdo_school, lcnhs_school):
    client = _auth_client(west1_teacher.user)
    res = client.post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.934901, 'longitude': 121.605311, 'accuracy_meters': 10},
        format='json',
    )
    assert res.status_code == 200
    loc = res.data['location']
    assert loc['status'] == 'in_facility'
    assert loc['is_flagged'] is False
    assert loc['match_method'] == 'polygon'
    assert loc['detected_school_name'] == 'Lucena West I Elementary School'
    assert res.data['event_recorded'] is True


@pytest.mark.django_db
def test_stepping_just_outside_west1_polygon_ignores_sdo_circle_radius(west1_teacher, sdo_school):
    # SDO has no polygon, only a 200m radius overlapping nearby.
    # Stepping just north of West 1 polygon (within SDO's 200m circle) must strictly be outside_facility.
    client = _auth_client(west1_teacher.user)
    res = client.post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.935700, 'longitude': 121.605300},
        format='json',
    )
    assert res.status_code == 200
    loc = res.data['location']
    assert loc['status'] == 'outside_facility'
    assert loc['is_flagged'] is True
    assert loc['detected_school_name'] is None
    assert loc['match_method'] == 'none'


@pytest.mark.django_db
def test_employee_at_school_without_polygon_is_flagged_outside(sdo_school):
    user = User.objects.create_user(username='sdo_no_poly', password='password123', role=Role.NON_TEACHING)
    Employee.objects.create(
        user=user,
        first_name='Roberto',
        last_name='Navarro',
        position='Admin Officer II',
        department='Admin',
        school=sdo_school,
        salary=Decimal('28512.00'),
        registration_status='none',
    )
    res = _auth_client(user).post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.934531, 'longitude': 121.605024},
        format='json',
    )
    assert res.status_code == 200
    assert res.data['location']['status'] == 'outside_facility'
    assert res.data['location']['is_flagged'] is True


@pytest.mark.django_db
def test_ping_transitions_and_event_deduplication(west1_teacher, sdo_school, lcnhs_school):
    client = _auth_client(west1_teacher.user)

    # 1. Inside West 1 -> event created
    res1 = client.post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.934901, 'longitude': 121.605311},
        format='json',
    )
    assert res1.status_code == 200
    assert res1.data['event_recorded'] is True

    # 2. Repeated ping inside West 1 -> no duplicate event
    res2 = client.post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.935000, 'longitude': 121.605350},
        format='json',
    )
    assert res2.status_code == 200
    assert res2.data['event_recorded'] is False
    assert EmployeeLocationEvent.objects.filter(employee=west1_teacher).count() == 1

    # 3. Moves to another school (LCNHS polygon) -> other_school + new event
    res3 = client.post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.947121, 'longitude': 121.627735},
        format='json',
    )
    assert res3.status_code == 200
    assert res3.data['location']['status'] == 'other_school'
    assert res3.data['location']['detected_school_name'] == 'Lucena City National High School'
    assert res3.data['location']['match_method'] == 'polygon'
    assert res3.data['location']['is_flagged'] is True
    assert res3.data['event_recorded'] is True

    # 4. Outside all facilities -> outside_facility + new event
    res4 = client.post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.941000, 'longitude': 121.615000},
        format='json',
    )
    assert res4.status_code == 200
    assert res4.data['location']['status'] == 'outside_facility'
    assert res4.data['location']['is_flagged'] is True
    assert res4.data['event_recorded'] is True

    # 5. Location turned off -> location_off + flagged + new event
    res5 = client.post(
        '/api/locations/ping/',
        {'location_enabled': False, 'error_code': 'permission_denied'},
        format='json',
    )
    assert res5.status_code == 200
    assert res5.data['location']['status'] == 'location_off'
    assert res5.data['location']['is_flagged'] is True
    assert res5.data['location']['location_error'] == 'permission_denied'
    assert res5.data['event_recorded'] is True

    assert EmployeeLocationEvent.objects.filter(employee=west1_teacher).count() == 4
    assert EmployeeLocationStatus.objects.get(employee=west1_teacher).status == 'location_off'


@pytest.mark.django_db
def test_monitor_and_events_rbac_and_principal_scoping(
    hr_user, west1_principal, west1_teacher, lcnhs_teacher, lcnhs_school
):
    # Ping both teachers so events exist
    _auth_client(west1_teacher.user).post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.947121, 'longitude': 121.627735},
        format='json',
    )
    _auth_client(lcnhs_teacher.user).post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.947121, 'longitude': 121.627735},
        format='json',
    )

    # Teaching & Accountant cannot access monitor or events
    assert _auth_client(west1_teacher.user).get('/api/locations/monitor/').status_code == 403
    assert _auth_client(west1_teacher.user).get('/api/locations/events/').status_code == 403

    acct = User.objects.create_user(username='acct_geo_test', password='password123', role=Role.ACCOUNTANT)
    assert _auth_client(acct).get('/api/locations/monitor/').status_code == 403

    # Principal sees ONLY West 1 staff (even when trying ?school=<lcnhs_id> bypass)
    principal_res = _auth_client(west1_principal.user).get(f'/api/locations/monitor/?school={lcnhs_school.id}')
    assert principal_res.status_code == 200
    emp_ids = {e['id'] for e in principal_res.data['employees']}
    assert west1_teacher.id in emp_ids
    assert lcnhs_teacher.id not in emp_ids

    principal_events = _auth_client(west1_principal.user).get('/api/locations/events/')
    assert principal_events.status_code == 200
    event_emp_ids = {ev['employee'] for ev in principal_events.data['results']}
    assert west1_teacher.id in event_emp_ids
    assert lcnhs_teacher.id not in event_emp_ids

    # HR sees both schools' employees
    hr_res = _auth_client(hr_user).get('/api/locations/monitor/')
    assert hr_res.status_code == 200
    hr_emp_ids = {e['id'] for e in hr_res.data['employees']}
    assert west1_teacher.id in hr_emp_ids
    assert lcnhs_teacher.id in hr_emp_ids


@pytest.mark.django_db
def test_school_boundary_geojson_stored_via_api(west1_school):
    superuser = User.objects.create_superuser(username='geo_su', password='password123', email='su@example.com')
    client = _auth_client(superuser)

    # Upload Overpass FeatureCollection -> normalized & stored in DB
    res = client.patch(
        f'/api/schools/{west1_school.id}/',
        {'boundary_geojson': WEST1_OVERPASS_FEATURE_COLLECTION},
        format='json',
    )
    assert res.status_code == 200
    assert res.data['has_polygon'] is True
    assert res.data['boundary_geojson']['type'] == 'Polygon'

    west1_school.refresh_from_db()
    assert west1_school.boundary_geojson['type'] == 'Polygon'

    # Invalid GeoJSON rejected with 400
    bad = client.patch(
        f'/api/schools/{west1_school.id}/',
        {'boundary_geojson': {'type': 'Point', 'coordinates': [121.6, 13.9]}},
        format='json',
    )
    assert bad.status_code == 400


@pytest.mark.django_db
def test_unassigned_employee_and_invalid_coords(hr_user, west1_school):
    user = User.objects.create_user(username='unassigned_geo_test', password='password123', role=Role.NON_TEACHING)
    emp = Employee.objects.create(
        user=user,
        first_name='Alex',
        last_name='Reyes',
        position='Clerk',
        department='General',
        school=None,
        salary=Decimal('19744.00'),
        registration_status='none',
    )

    client = _auth_client(user)
    # Out-of-range coordinate rejected cleanly
    bad = client.post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 120.0, 'longitude': 121.6},
        format='json',
    )
    assert bad.status_code == 400

    # Valid ping outside any school works even with school=None
    ok = client.post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.941000, 'longitude': 121.615000},
        format='json',
    )
    assert ok.status_code == 200
    assert ok.data['location']['status'] == 'outside_facility'

    # Monitor serializes unassigned employee without error
    mon = _auth_client(hr_user).get('/api/locations/monitor/')
    assert mon.status_code == 200
    assert any(e['id'] == emp.id and e['school_name'] is None for e in mon.data['employees'])


@pytest.mark.django_db
def test_offline_endpoint_marks_employee_offline_and_records_event(hr_user, west1_teacher):
    teacher_client = _auth_client(west1_teacher.user)
    hr_client = _auth_client(hr_user)

    # 1. Teacher pings inside West 1 -> live & counted in in_facility
    ping_res = teacher_client.post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.934901, 'longitude': 121.605311},
        format='json',
    )
    assert ping_res.status_code == 200
    assert ping_res.data['location']['signal_state'] == 'live'

    mon_live = hr_client.get('/api/locations/monitor/')
    assert mon_live.status_code == 200
    assert mon_live.data['summary']['in_facility'] == 1
    assert mon_live.data['summary']['offline'] == 0

    # 2. Teacher logs out -> POST /api/locations/offline/
    off_res = teacher_client.post('/api/locations/offline/')
    assert off_res.status_code == 200
    assert off_res.data['status'] == 'offline'
    assert off_res.data['event_recorded'] is True

    # Calling offline again is idempotent (no duplicate event)
    off_res_2 = teacher_client.post('/api/locations/offline/')
    assert off_res_2.status_code == 200
    assert off_res_2.data['event_recorded'] is False

    # Monitor shows offline, preserves last coords & last_status, and excludes from in_facility
    mon_off = hr_client.get('/api/locations/monitor/')
    assert mon_off.status_code == 200
    assert mon_off.data['summary']['in_facility'] == 0
    assert mon_off.data['summary']['offline'] == 1
    emp_row = next(e for e in mon_off.data['employees'] if e['id'] == west1_teacher.id)
    assert emp_row['location']['status'] == 'offline'
    assert emp_row['location']['signal_state'] == 'offline'
    assert emp_row['location']['last_status'] == 'in_facility'
    assert emp_row['location']['is_flagged'] is False
    assert emp_row['location']['latitude'] is not None

    # Offline event recorded in history
    events = EmployeeLocationEvent.objects.filter(employee=west1_teacher, status='offline')
    assert events.count() == 1
    assert events.first().location_error == 'signed_out'

    # 3. Teacher logs back in and pings -> returns live and logs return event
    back_res = teacher_client.post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.934901, 'longitude': 121.605311},
        format='json',
    )
    assert back_res.status_code == 200
    assert back_res.data['location']['signal_state'] == 'live'
    assert back_res.data['location']['is_online'] is True
    assert back_res.data['event_recorded'] is True


@pytest.mark.django_db
def test_stale_ping_treated_as_offline_in_monitor(hr_user, west1_teacher):
    teacher_client = _auth_client(west1_teacher.user)
    teacher_client.post(
        '/api/locations/ping/',
        {'location_enabled': True, 'latitude': 13.934901, 'longitude': 121.605311},
        format='json',
    )

    # Backdate last_ping_at past STALE_MINUTES (3 min)
    EmployeeLocationStatus.objects.filter(employee=west1_teacher).update(
        last_ping_at=timezone.now() - timedelta(minutes=5),
    )

    mon = _auth_client(hr_user).get('/api/locations/monitor/')
    assert mon.status_code == 200
    assert mon.data['summary']['in_facility'] == 0
    assert mon.data['summary']['offline'] == 1
    emp_row = next(e for e in mon.data['employees'] if e['id'] == west1_teacher.id)
    assert emp_row['location']['status'] == 'offline'
    assert emp_row['location']['signal_state'] == 'stale'
    assert emp_row['location']['last_status'] == 'in_facility'
