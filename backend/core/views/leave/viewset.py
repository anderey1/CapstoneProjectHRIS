from rest_framework import viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError
from ...services.leave_calendar import calendar_response
from ...services.leave_scope import visible_leaves_for_user
from ...models import LeaveRequest
from ...serializers import LeaveRequestSerializer
from ..listing import PaginatedListMixin

from .applications import LeaveApplicationActions
from .processing import LeaveProcessingActions


class LeaveViewSet(
    PaginatedListMixin,
    LeaveApplicationActions,
    LeaveProcessingActions,
    viewsets.ModelViewSet,
):
    queryset = LeaveRequest.objects.all().order_by('-date_applied', '-pk')
    serializer_class = LeaveRequestSerializer
    permission_classes = [IsAuthenticated]

    @action(detail=False, methods=['get'])
    def calendar(self, request):
        try:
            year = int(request.query_params.get('year', ''))
        except (TypeError, ValueError):
            raise ValidationError('Enter a valid calendar year.')
        return Response(calendar_response(year))

    def get_queryset(self):
        return visible_leaves_for_user(self.request.user)
