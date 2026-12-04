import pytest
from rest_framework.test import APIClient
from django.contrib.auth import get_user_model
from core.models import Employee, AuditLog, Role

User = get_user_model()

@pytest.mark.django_db
def test_register_existing_employee_success_and_approval(hr_user, settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    client = APIClient()

    data = {
        "first_name": "Jane",
        "last_name": "Doe",
        "department": "Instructional",
        "position": "Teacher I",
        "role": "TEACHING",
        "username": "janedoe",
        "email": "jane.doe@deped.gov.ph",
        "password": "SecurePassword123!"
    }

    # Register (Creates User and Employee)
    response = client.post('/api/employees/register-existing/', data, format='json')
    assert response.status_code == 201
    assert "submitted successfully" in response.data["message"]

    # Verify database updates (user created but inactive, employee created)
    user = User.objects.get(username="janedoe")
    assert user.is_active is False
    
    employee = Employee.objects.get(user=user)
    assert employee.first_name == "Jane"
    assert employee.last_name == "Doe"

    # HR User for approval
    client.force_authenticate(user=hr_user)

    # List pending
    response_pending = client.get('/api/employees/pending-registrations/')
    assert response_pending.status_code == 200
    assert response_pending.data['count'] == 1
    assert response_pending.data['results'][0]['id'] == employee.id

    # Approve
    response_approve = client.post(f'/api/employees/{employee.id}/approve-registration/')
    assert response_approve.status_code == 200
    assert "approved" in response_approve.data["message"]

    # Verify active
    user.refresh_from_db()
    assert user.is_active is True

@pytest.mark.django_db
def test_register_existing_employee_rejection(hr_user, settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    client = APIClient()

    data = {
        "first_name": "Bob",
        "last_name": "Jones",
        "department": "Instructional",
        "position": "Teacher II",
        "role": "TEACHING",
        "username": "bobjones",
        "email": "bob.jones@deped.gov.ph",
        "password": "SecurePassword123!"
    }

    # Register
    response = client.post('/api/employees/register-existing/', data, format='json')
    assert response.status_code == 201

    user = User.objects.get(username="bobjones")
    employee = Employee.objects.get(user=user)

    # HR User for rejection
    client.force_authenticate(user=hr_user)

    # Reject
    response_reject = client.post(f'/api/employees/{employee.id}/reject-registration/', {'reason': 'Unable to verify employment'}, format='json')
    assert response_reject.status_code == 200
    assert "rejected" in response_reject.data["message"]

    # Verify retained inactive user and rejected employee.
    user.refresh_from_db()
    employee.refresh_from_db()
    assert not user.is_active
    assert employee.registration_status == 'rejected'
    assert employee.rejection_reason == 'Unable to verify employment'

@pytest.mark.django_db
def test_register_existing_employee_failures():
    client = APIClient()

    # 1. Test missing fields
    response = client.post('/api/employees/register-existing/', {}, format='json')
    assert response.status_code == 400
    assert "required" in response.data["error"]

    # 2. Test already registered (username/email conflict)
    User.objects.create_user(username="taken_user", email="taken@deped.gov.ph", password="password")

    # Conflict on username
    data_username_conflict = {
        "first_name": "Alice",
        "last_name": "Smith",
        "department": "Instructional",
        "position": "Teacher II",
        "role": "TEACHING",
        "username": "taken_user",
        "email": "alice@deped.gov.ph",
        "password": "SecurePassword123!"
    }
    response = client.post('/api/employees/register-existing/', data_username_conflict, format='json')
    assert response.status_code == 400
    assert "Username is already taken" in response.data["error"]

    # Conflict on email
    data_email_conflict = {
        "first_name": "Alice",
        "last_name": "Smith",
        "department": "Instructional",
        "position": "Teacher II",
        "role": "TEACHING",
        "username": "alice_smith",
        "email": "taken@deped.gov.ph",
        "password": "SecurePassword123!"
    }
    response = client.post('/api/employees/register-existing/', data_email_conflict, format='json')
    assert response.status_code == 400
    assert "Email is already registered" in response.data["error"]


@pytest.mark.django_db
def test_employee_manager_create_with_user_supports_inactive():
    emp = Employee.objects.create_with_user(
        user_data={
            "username": "inactive_user",
            "password": "password123",
            "is_active": False,
        },
        employee_data={
            "first_name": "Inactive",
            "last_name": "User",
        }
    )
    assert emp.user.is_active is False
    assert emp.user.username == "inactive_user"
    assert emp.first_name == "Inactive"


@pytest.mark.django_db
def test_deleted_employee_frees_email_and_username_for_reuse(hr_user):
    from rest_framework.test import APIClient

    emp = Employee.objects.create_with_user(
        user_data={
            "username": "reusable_user",
            "email": "reusable@deped.gov.ph",
            "password": "SecurePassword123!",
            "role": "TEACHING",
            "is_active": True,
        },
        employee_data={
            "first_name": "Reusable",
            "last_name": "Teacher",
            "department": "Instructional",
            "position": "Teacher I",
            "email": "reusable@deped.gov.ph",
        },
    )

    hr_client = APIClient()
    hr_client.force_authenticate(user=hr_user)
    del_res = hr_client.delete(f"/api/employees/{emp.pk}/")
    assert del_res.status_code == 204
    assert not User.objects.filter(username="reusable_user").exists()

    public_client = APIClient()
    re_res = public_client.post(
        "/api/employees/register-existing/",
        {
            "first_name": "Reusable",
            "last_name": "Teacher",
            "department": "Instructional",
            "position": "Teacher I",
            "role": "TEACHING",
            "username": "reusable_user",
            "email": "reusable@deped.gov.ph",
            "password": "SecurePassword123!",
        },
        format="json",
    )
    assert re_res.status_code == 201

