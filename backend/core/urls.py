from .views.password_setup import PasswordSetupView
from .views.dashboard_operations import operations, insight
from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views.notification import NotificationViewSet
from .views import (
    AttendanceViewSet, LoanViewSet, EmployeeViewSet, EmployeeDocumentViewSet,
    LeaveViewSet, PayrollViewSet, PerformanceReviewViewSet,
    ApplicantViewSet, AuditLogViewSet, SchoolViewSet, SalaryGradeViewSet,
    PDSExtractionView, FacilityLocationViewSet,
    dashboard_stats,
)

router = DefaultRouter()
router.register(r'attendance', AttendanceViewSet)
router.register(r'loans', LoanViewSet)
router.register(r'employees', EmployeeViewSet)
router.register(r'employee-documents', EmployeeDocumentViewSet)
router.register(r'leaves', LeaveViewSet)
router.register(r'payroll', PayrollViewSet)
router.register(r'performance', PerformanceReviewViewSet)
router.register(r'applicants', ApplicantViewSet)
router.register(r'audit-logs', AuditLogViewSet)
router.register(r'schools', SchoolViewSet)
router.register(r'salary-grades', SalaryGradeViewSet)
router.register(r'notifications', NotificationViewSet, basename='notification')
router.register(r'locations', FacilityLocationViewSet, basename='location')


urlpatterns = [
    path('password-setup/', PasswordSetupView.as_view(), name='password-setup'),
    # CRUD endpoints via ViewSets
    path('', include(router.urls)),

    # PDS OCR Extraction
    path('pds/extract/', PDSExtractionView.as_view(), name='pds_extract'),

    # Dashboard & Operational Analytics
    path('dashboard/operations/', operations, name='dashboard_operations'),
    path('dashboard/operations/insight/<str:metric>/', insight, name='dashboard_operations_insight'),
    path('dashboard/', dashboard_stats, name='dashboard_stats'),
]
