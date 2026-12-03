from rest_framework import permissions
from core.models import Role


class BaseRolePermission(permissions.BasePermission):
    allowed_roles = []

    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.is_superuser or request.user.role in self.allowed_roles)
        )


class IsHR(BaseRolePermission):
    allowed_roles = [Role.HR]


class IsSuperintendent(BaseRolePermission):
    allowed_roles = [Role.SUPERINTENDENT]


class IsHROrSuperintendent(BaseRolePermission):
    allowed_roles = [Role.SUPERINTENDENT, Role.HR]


class IsAccountant(BaseRolePermission):
    allowed_roles = [Role.ACCOUNTANT]


class IsManagement(BaseRolePermission):
    """Matches frontend isManagement check."""
    allowed_roles = [Role.HR, Role.ACCOUNTANT, Role.SUPERINTENDENT]


class IsSuperuser(permissions.BasePermission):
    """School configuration is restricted to authenticated system superusers."""
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_superuser)
