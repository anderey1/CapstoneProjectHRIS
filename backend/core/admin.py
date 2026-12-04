from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from .services.performance import compute_rpms_score
from .models import (
    User, Employee, School, Attendance, LeaveRequest, 
    ProvidentLoan, LoanPayment, LoanDocument, Payroll, 
    PerformanceReview, Applicant, ApplicantDocument, AuditLog,
    EmployeeLocationStatus, EmployeeLocationEvent
)
@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = ('username', 'email', 'role', 'is_staff')
    list_filter = ('role', 'is_staff', 'is_superuser')
    fieldsets = BaseUserAdmin.fieldsets + (
        ('Custom Fields', {'fields': ('role',)}),
    )
    add_fieldsets = BaseUserAdmin.add_fieldsets + (
        ('Custom Fields', {'fields': ('role',)}),
    )

@admin.register(Employee)
class EmployeeAdmin(admin.ModelAdmin):
    list_display = ('first_name', 'last_name', 'position', 'department', 'school')
    search_fields = ('first_name', 'last_name', 'position', 'department')
    list_filter = ('department', 'school')

@admin.register(School)
class SchoolAdmin(admin.ModelAdmin):
    list_display = ('name', 'latitude', 'longitude', 'radius_meters')
    fields = ('name', 'latitude', 'longitude', 'radius_meters', 'boundary_geojson')
    search_fields = ('name',)

    def has_add_permission(self, request):
        return request.user.is_active and request.user.is_superuser

    def has_change_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_superuser

    def has_delete_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_superuser

@admin.register(Attendance)
class AttendanceAdmin(admin.ModelAdmin):
    list_display = ('employee', 'date', 'am_in', 'am_out', 'pm_in', 'pm_out', 'status', 'is_dtr_approved')
    list_filter = ('status', 'date', 'is_dtr_approved')
    search_fields = ('employee__first_name', 'employee__last_name')

@admin.register(LeaveRequest)
class LeaveRequestAdmin(admin.ModelAdmin):
    list_display = ('employee', 'leave_type', 'start_date', 'end_date', 'status')
    list_filter = ('status', 'leave_type', 'date_applied')
    search_fields = ('employee__first_name', 'employee__last_name')

class LoanPaymentInline(admin.TabularInline):
    model = LoanPayment
    extra = 0

class LoanDocumentInline(admin.TabularInline):
    model = LoanDocument
    extra = 0
    readonly_fields = ('uploaded_at',)

@admin.register(ProvidentLoan)
class ProvidentLoanAdmin(admin.ModelAdmin):
    list_display = ('employee', 'loan_amount', 'purpose', 'status', 'date_applied', 'reviewed_by')
    list_filter = ('status', 'purpose', 'date_applied')
    search_fields = ('employee__first_name', 'employee__last_name')
    inlines = [LoanDocumentInline, LoanPaymentInline]

@admin.register(LoanDocument)
class LoanDocumentAdmin(admin.ModelAdmin):
    list_display = ('loan', 'doc_type', 'file', 'uploaded_at')
    list_filter = ('doc_type', 'uploaded_at')
    search_fields = ('loan__employee__first_name', 'loan__employee__last_name')

@admin.register(Payroll)
class PayrollAdmin(admin.ModelAdmin):
    list_display = ('employee', 'cutoff_period', 'net_salary', 'date_generated')
    list_filter = ('cutoff_period', 'date_generated')
    search_fields = ('employee__first_name', 'employee__last_name')

@admin.register(PerformanceReview)
class PerformanceReviewAdmin(admin.ModelAdmin):
    list_display = ('employee', 'period', 'get_average_score', 'is_promotion_eligible')
    list_filter = ('period', 'is_promotion_eligible')
    search_fields = ('employee__first_name', 'employee__last_name')

    def get_average_score(self, obj):
        return compute_rpms_score(obj.punctuality_score, obj.quality_score, obj.behavior_score)
    get_average_score.short_description = 'RPMS Score'

class ApplicantDocumentInline(admin.TabularInline):
    model = ApplicantDocument
    extra = 0

@admin.register(Applicant)
class ApplicantAdmin(admin.ModelAdmin):
    list_display = ('first_name', 'last_name', 'position_applied', 'status', 'date_applied')
    list_filter = ('status', 'position_applied')
    search_fields = ('first_name', 'last_name', 'position_applied')
    inlines = [ApplicantDocumentInline]

@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ('timestamp', 'user', 'action')
    list_filter = ('timestamp', 'user')
    search_fields = ('action', 'user__username')
    readonly_fields = ('timestamp', 'user', 'action')


@admin.register(EmployeeLocationStatus)
class EmployeeLocationStatusAdmin(admin.ModelAdmin):
    list_display = ('employee', 'status', 'is_flagged', 'detected_school', 'match_method', 'last_ping_at')
    list_filter = ('status', 'is_flagged', 'match_method', 'detected_school')
    search_fields = ('employee__first_name', 'employee__last_name')


@admin.register(EmployeeLocationEvent)
class EmployeeLocationEventAdmin(admin.ModelAdmin):
    list_display = ('employee', 'status', 'previous_status', 'detected_school', 'is_flagged', 'recorded_at')
    list_filter = ('status', 'is_flagged', 'detected_school')
    search_fields = ('employee__first_name', 'employee__last_name')
