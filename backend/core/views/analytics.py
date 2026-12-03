from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.db.models import Count, Sum
from ..models import Employee, ProvidentLoan, Attendance, LeaveRequest, Payroll, Applicant, School, Role
from ..permissions import IsManagement


@api_view(['GET'])
@permission_classes([IsAuthenticated, IsManagement])
def dashboard_stats(request):
    total_employees = Employee.objects.count()
    teaching_count = Employee.objects.filter(user__role=Role.TEACHING).count()
    non_teaching_count = Employee.objects.filter(user__role=Role.NON_TEACHING).count()

    total_payroll = Payroll.objects.filter(status='released').aggregate(total=Sum('net_salary'))['total'] or 0
    pending_payroll_approval = Payroll.objects.filter(status='draft').count()
    ready_for_release = Payroll.objects.filter(status='approved').count()

    total_loans_disbursed = ProvidentLoan.objects.filter(status__in=['released', 'paid']).aggregate(total=Sum('loan_amount'))['total'] or 0
    approved_loans_pending = ProvidentLoan.objects.filter(status='approved').aggregate(total=Sum('loan_amount'))['total'] or 0
    pending_loan_verification = ProvidentLoan.objects.filter(status='pending').count()
    pending_loan_approval = ProvidentLoan.objects.filter(status='verified').count()
    active_loans_count = ProvidentLoan.objects.filter(status='released').count()

    attendance_alerts = Attendance.objects.filter(is_dtr_approved=False).count()
    total_attendance_records = Attendance.objects.count()
    approved_attendance_records = Attendance.objects.filter(is_dtr_approved=True).count()
    dtr_approval_rate = round((approved_attendance_records / total_attendance_records * 100), 1) if total_attendance_records > 0 else 0.0

    leaves_supervisor = LeaveRequest.objects.filter(status='pending_supervisor').count()
    leaves_hr = LeaveRequest.objects.filter(status='pending_hr').count()
    leaves_superintendent = LeaveRequest.objects.filter(status='pending_superintendent').count()
    leaves_checking = LeaveRequest.objects.filter(status='pending_checking').count()
    leaves_records = LeaveRequest.objects.filter(status='pending_records').count()
    pending_leaves = leaves_checking + leaves_supervisor + leaves_records + leaves_hr + leaves_superintendent

    active_applicants = Applicant.objects.exclude(status__in=['hired', 'disqualified', 'rejected']).count()
    pending_ipcrf = Employee.objects.exclude(performance_reviews__isnull=False).count()

    schools_breakdown = list(
        School.objects.annotate(employee_count=Count('personnel'))
        .filter(employee_count__gt=0)
        .values('name', 'employee_count')
        .order_by('-employee_count')
    )

    most_used = LeaveRequest.objects.values('leave_type').annotate(count=Count('id')).order_by('-count').first()
    most_used_leave = "None"
    if most_used:
        type_choices_dict = dict(LeaveRequest.TYPE_CHOICES)
        most_used_leave = type_choices_dict.get(most_used['leave_type'], most_used['leave_type'])

    pending_action_total = pending_leaves + pending_loan_verification + pending_loan_approval + pending_payroll_approval

    teaching_pct = round((teaching_count / total_employees * 100), 1) if total_employees > 0 else 0
    insights = {
        "workforce": {
            "title": "Workforce Deployment & School Staffing",
            "summary": f"Teaching personnel account for {teaching_pct}% ({teaching_count} of {total_employees}) across {len(schools_breakdown)} active station(s). Non-teaching staff account for {non_teaching_count} personnel.",
            "status": "Optimal Deployment" if teaching_pct >= 50 else "Review Deployment"
        },
        "attendance": {
            "title": "DTR Review and Approval",
            "summary": f"DTR approval stands at {dtr_approval_rate}%. {attendance_alerts} daily records are awaiting HR review.",
            "status": "Attention Needed" if attendance_alerts > 0 else "Compliant"
        },
        "finance": {
            "title": "Provident Fund & Payroll Disbursement",
            "summary": f"Active loan portfolio has disbursed ₱{total_loans_disbursed:,.2f} with {active_loans_count} active amortizations running on automatic payroll deduction.",
            "status": "Healthy Portfolio"
        },
        "action_items": [
            f"{leaves_supervisor} leave request(s) awaiting School Principal recommendation",
            f"{leaves_hr} leave request(s) awaiting HR certification",
            f"{leaves_superintendent} leave request(s) awaiting Superintendent final sign-off",
            f"{pending_loan_verification} Provident loan application(s) awaiting Accountant verification",
            f"{pending_loan_approval} Provident loan application(s) awaiting Superintendent approval",
            f"{pending_payroll_approval} Payroll cycle(s) in draft status pending review"
        ]
    }

    return Response({
        "total_employees": total_employees,
        "teaching_count": teaching_count,
        "non_teaching_count": non_teaching_count,
        "total_loans": ProvidentLoan.objects.count(),
        "active_loans_count": active_loans_count,
        "approved_loan_count": ProvidentLoan.objects.filter(status='approved').count(),
        "total_payroll_disbursed": f"{total_payroll:,.2f}",
        "pending_payroll_approval": pending_payroll_approval,
        "ready_for_release": ready_for_release,
        "total_loan_portfolio": f"{total_loans_disbursed:,.2f}",
        "total_approved_pending": f"{approved_loans_pending:,.2f}",
        "pending_loan_approvals": pending_loan_approval,
        "pending_loan_verification": pending_loan_verification,
        "attendance_alerts": attendance_alerts,
        "dtr_approval_rate": dtr_approval_rate,
        "pending_leaves": pending_leaves,
        "pending_leaves_checking": leaves_checking,
        "pending_leaves_records": leaves_records,
        "pending_leaves_supervisor": leaves_supervisor,
        "pending_leaves_hr": leaves_hr,
        "pending_leaves_superintendent": leaves_superintendent,
        "pending_action_total": pending_action_total,
        "active_applicants": active_applicants,
        "pending_ipcrf": pending_ipcrf,
        "most_used_leave": most_used_leave,
        "schools_breakdown": schools_breakdown,
        "insights": insights,
    })
