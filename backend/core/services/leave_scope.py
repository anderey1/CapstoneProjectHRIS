"""Canonical LeaveRequest visibility queryset shared by views and notification services."""
from django.db.models import Q
from ..models import LeaveRequest, Role


def visible_leaves_for_user(user):
    base_qs = LeaveRequest.objects.select_related(
        'employee',
        'employee__user',
        'employee__school',
        'assigned_checker',
        'assigned_principal',
        'principal_signed_by',
    ).prefetch_related('actions').order_by('-date_applied', '-pk')

    if user.is_superuser:
        return base_qs.all()

    role = user.role
    employee_profile = getattr(user, 'employee_profile', None)

    if role == Role.PRINCIPAL:
        scope = Q(employee__user=user)
        if employee_profile and employee_profile.school_id:
            scope |= Q(employee__school_id=employee_profile.school_id, employee__user__role=Role.TEACHING)
        return base_qs.filter(scope)

    if role == Role.HR:
        return base_qs.all()

    if role == Role.SUPERINTENDENT:
        return base_qs.filter(
            Q(employee__user=user) |
            Q(status='pending_superintendent') |
            Q(status='approved') |
            Q(status='rejected', rejection_stage='pending_superintendent')
        )

    if employee_profile:
        scope = (
            Q(employee__user=user) |
            Q(employee__supervisor=employee_profile, workflow='standard') |
            Q(assigned_principal=employee_profile) |
            Q(actions__actor=user)
        )
        return base_qs.filter(scope).distinct()

    return base_qs.filter(employee__user=user)
