from rest_framework import viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import ValidationError
from ..models import PerformanceReview, Role, AuditLog
from ..serializers import PerformanceReviewSerializer
from ..services.performance import compute_rpms_score, is_promotion_eligible
from .listing import PaginatedListMixin
from ..utils import generate_performance_summary


class PerformanceReviewViewSet(PaginatedListMixin, viewsets.ModelViewSet):
    queryset = PerformanceReview.objects.all().order_by('-date_evaluated', '-pk')
    serializer_class = PerformanceReviewSerializer

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            # Allow all authenticated users to create (employees can upload their own IPCRF)
            if self.action == 'create':
                permission_classes = [IsAuthenticated]
            else:
                from ..permissions import IsHROrSuperintendent
                permission_classes = [IsAuthenticated, IsHROrSuperintendent]
        else:
            permission_classes = [IsAuthenticated]
        return [permission() for permission in permission_classes]

    def get_queryset(self):
        user = self.request.user
        if user.is_superuser or user.role in [Role.HR, Role.ACCOUNTANT, Role.SUPERINTENDENT]:
            return PerformanceReview.objects.select_related('employee', 'employee__user').order_by('-date_evaluated', '-pk')
        return PerformanceReview.objects.select_related('employee', 'employee__user').filter(employee__user=user).order_by('-date_evaluated', '-pk')

    @staticmethod
    def _evaluate_scores(punctuality, quality, behavior, period):
        weighted = compute_rpms_score(punctuality, quality, behavior)
        if weighted is None:
            return "File Uploaded", False
        scores = {
            'punctuality_score': float(punctuality),
            'quality_score': float(quality),
            'behavior_score': float(behavior),
        }
        summary = generate_performance_summary(scores, f"Period: {period}")
        eligible = is_promotion_eligible(punctuality, quality, behavior)
        return summary, eligible

    def perform_create(self, serializer):
        user = self.request.user
        is_rater = user.is_superuser or user.role in [Role.HR, Role.SUPERINTENDENT]
        employee = serializer.validated_data.get('employee')

        # Security: Employees can only create records for themselves
        if not is_rater:
            from ..models import Employee
            try:
                user_employee = Employee.objects.get(user=user)
                if employee and employee != user_employee:
                    raise ValidationError("You can only create performance records for yourself.")
                employee = user_employee
            except Employee.DoesNotExist:
                raise ValidationError("Employee profile not found.")

        # If admin/hr didn't provide an employee, it's an error unless they have a profile too
        if not employee:
            from ..models import Employee
            try:
                employee = Employee.objects.get(user=user)
            except Employee.DoesNotExist:
                raise ValidationError("Please select an employee.")

        if not is_rater:
            # Self-submitted IPCRF uploads cannot self-assign official ratings or promotion eligibility
            save_kwargs = {
                'employee': employee,
                'punctuality_score': None,
                'quality_score': None,
                'behavior_score': None,
                'ai_summary': "File Uploaded",
                'is_promotion_eligible': False,
            }
        else:
            punctuality = serializer.validated_data.get('punctuality_score')
            quality = serializer.validated_data.get('quality_score')
            behavior = serializer.validated_data.get('behavior_score')
            summary, eligible = self._evaluate_scores(
                punctuality, quality, behavior, serializer.validated_data.get('period', '')
            )
            save_kwargs = {
                'employee': employee,
                'ai_summary': summary,
                'is_promotion_eligible': eligible,
            }

        instance = serializer.save(**save_kwargs)

        AuditLog.objects.create(
            user=self.request.user,
            action=f"Created Rating/Upload: {instance.employee} ({instance.period})"
        )

    def perform_update(self, serializer):
        instance = serializer.instance
        punctuality = serializer.validated_data.get('punctuality_score', instance.punctuality_score)
        quality = serializer.validated_data.get('quality_score', instance.quality_score)
        behavior = serializer.validated_data.get('behavior_score', instance.behavior_score)
        period = serializer.validated_data.get('period', instance.period)
        summary, eligible = self._evaluate_scores(punctuality, quality, behavior, period)
        updated = serializer.save(ai_summary=summary, is_promotion_eligible=eligible)
        AuditLog.objects.create(
            user=self.request.user,
            action=f"Updated Rating: {updated.employee} ({updated.period})"
        )

    def perform_destroy(self, instance):
        AuditLog.objects.create(
            user=self.request.user,
            action=f"Deleted Rating: {instance.employee} ({instance.period})"
        )
        instance.delete()
