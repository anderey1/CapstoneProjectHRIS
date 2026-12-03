from rest_framework import status as http_status
from rest_framework.decorators import action
from rest_framework.response import Response
from django.shortcuts import get_object_or_404
from django.db import transaction
from ...models import Employee, AuditLog
from ...permissions import IsAccountant
from ...utils import parse_cutoff_dates
from ...services.payroll_workflow import generate_payroll_for_employee


class PayrollGenerationActions:
    @action(detail=False, methods=['POST'], permission_classes=[IsAccountant])
    def generate(self, request):
        """Generates a payroll record for a specific employee using PayrollCalculator."""
        employee_id = request.data.get('employee_id')
        if not employee_id:
            return Response({"detail": "employee_id is required."}, status=400)

        employee = get_object_or_404(Employee, id=employee_id)
        cutoff = request.data.get('cutoff', request.data.get('cutoff_period', 'Unknown Cutoff'))
        start_date, end_date = parse_cutoff_dates(cutoff)

        with transaction.atomic():
            payroll, outcome, reason = generate_payroll_for_employee(employee, cutoff, start_date, end_date)
            if outcome == 'skipped':
                return Response({"detail": reason}, status=400)
            AuditLog.objects.create(
                user=request.user,
                action=f"Generated payroll for {employee} ({cutoff})"
            )

        serializer = self.get_serializer(payroll)
        return Response(serializer.data, status=http_status.HTTP_201_CREATED)

    @action(detail=False, methods=['POST'], permission_classes=[IsAccountant])
    def bulk_generate(self, request):
        cutoff = request.data.get('cutoff', request.data.get('cutoff_period'))
        if not cutoff:
            return Response({"detail": "cutoff_period is required."}, status=400)

        start_date, end_date = parse_cutoff_dates(cutoff)
        employees = Employee.objects.filter(user__is_active=True)
        generated_count = 0
        updated_count = 0
        skipped = []

        with transaction.atomic():
            for employee in employees:
                _, outcome, reason = generate_payroll_for_employee(employee, cutoff, start_date, end_date)
                if outcome == 'created':
                    generated_count += 1
                elif outcome == 'updated':
                    updated_count += 1
                else:
                    skipped.append({"employee": str(employee), "reason": reason})

        AuditLog.objects.create(
            user=request.user,
            action=f"Bulk generated payroll for cutoff {cutoff}: generated {generated_count}, updated {updated_count}, skipped {len(skipped)}"
        )

        return Response({
            "message": "Bulk payroll generation complete.",
            "generated": generated_count,
            "updated": updated_count,
            "skipped": skipped
        }, status=200)
