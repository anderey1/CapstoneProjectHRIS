# pyrefly: ignore [missing-import]
from django.db import models
# pyrefly: ignore [missing-import]
from django.contrib.auth.models import AbstractUser
from django.contrib.auth.models import UserManager as DjangoUserManager
from django.core.exceptions import ValidationError
class Role(models.TextChoices):
    # Core System Roles
    HR = 'HR', 'HR Staff'
    ACCOUNTANT = 'ACCOUNTANT', 'Accountant'
    SUPERINTENDENT = 'SUPERINTENDENT', 'Superintendent'
    
    # Staff Categories
    TEACHING = 'TEACHING', 'Teaching Staff'
    NON_TEACHING = 'NON_TEACHING', 'Non-Teaching Staff'
    PRINCIPAL = 'PRINCIPAL', 'School Principal'


MANAGEMENT_ROLES = [Role.HR, Role.ACCOUNTANT, Role.SUPERINTENDENT]


class UserManager(DjangoUserManager):
    def create_superuser(self, username, email=None, password=None, **extra_fields):
        extra_fields.setdefault('role', '')
        return super().create_superuser(username, email, password, **extra_fields)


class User(AbstractUser):
    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.TEACHING,
        blank=True,
    )
    objects = UserManager()

    class Meta(AbstractUser.Meta):
        constraints = [
            models.CheckConstraint(
                condition=models.Q(is_superuser=True) | ~models.Q(role=''),
                name='staff_role_required',
            ),
        ]

    def clean(self):
        super().clean()
        if not self.role and not self.is_superuser:
            raise ValidationError({'role': 'A staff role is required for non-superusers.'})

    @property
    def is_management(self):
        return self.is_superuser or self.role in MANAGEMENT_ROLES


    def __str__(self):
        return f"{self.username} ({self.role})"


class School(models.Model):
    name = models.CharField(max_length=100)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    radius_meters = models.IntegerField(default=100) # Geofencing radius
    boundary_geojson = models.JSONField(null=True, blank=True)

    def __str__(self):
        return self.name


class EmployeeManager(models.Manager):
    def create_with_user(self, user_data, employee_data):
        """
        Atomsically creates a User and its corresponding Employee profile.
        """
        from django.db import transaction
        from django.contrib.auth import get_user_model
        User = get_user_model()
        
        with transaction.atomic():
            user = User.objects.create_user(
                username=user_data['username'],
                email=user_data.get('email', ''),
                password=user_data['password'],
                role=user_data.get('role', Role.TEACHING),
                first_name=employee_data.get('first_name', ''),
                last_name=employee_data.get('last_name', ''),
                is_active=user_data.get('is_active', True)
            )
            employee = self.create(user=user, **employee_data)
            return employee

class SalaryGrade(models.Model):
    """
    Standardized Salary Grade based on SSL (Salary Standardization Law).
    """
    grade = models.IntegerField(unique=True) # e.g., 1 to 33
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    label = models.CharField(max_length=100, null=True, blank=True, help_text="e.g., 'Teacher I', 'Principal II'")

    class Meta:
        ordering = ['grade']

    def __str__(self):
        label_str = f" [{self.label}]" if self.label else ""
        return f"SG {self.grade}{label_str} (₱{self.amount:,.2f})"


class Employee(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='employee_profile', null=True, blank=True)
    objects = EmployeeManager()
    
    registration_status = models.CharField(max_length=12, choices=[('none', 'Not a registration'), ('pending', 'Pending'), ('approved', 'Approved'), ('rejected', 'Rejected')], default='none')
    rejection_reason = models.TextField(blank=True)
    reviewed_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='reviewed_registrations')
    reviewed_at = models.DateTimeField(null=True, blank=True)
    setup_nonce = models.UUIDField(null=True, blank=True, editable=False)

    # Personal Information (PDS Section I)
    first_name = models.CharField(max_length=50)
    last_name = models.CharField(max_length=50)
    middle_name = models.CharField(max_length=50, null=True, blank=True)
    name_extension = models.CharField(max_length=10, null=True, blank=True) # Jr., Sr., etc.
    
    date_of_birth = models.DateField(null=True, blank=True)
    place_of_birth = models.CharField(max_length=255, null=True, blank=True)
    sex = models.CharField(max_length=10, null=True, blank=True) # Male/Female
    civil_status = models.CharField(max_length=20, null=True, blank=True)
    
    # Government IDs
    umid_id = models.CharField(max_length=30, null=True, blank=True)
    pagibig_id = models.CharField(max_length=30, null=True, blank=True)
    philhealth_no = models.CharField(max_length=30, null=True, blank=True)
    philsys_id = models.CharField(max_length=30, null=True, blank=True)
    tin_no = models.CharField(max_length=30, null=True, blank=True)
    agency_employee_no = models.CharField(max_length=50, null=True, blank=True) # Employee ID
    
    # Contact Info
    mobile_no = models.CharField(max_length=20, null=True, blank=True)
    email = models.EmailField(null=True, blank=True)
    residential_address = models.TextField(null=True, blank=True)
    permanent_address = models.TextField(null=True, blank=True)

    # Work Information
    position = models.CharField(max_length=100, null=True, blank=True)
    department = models.CharField(max_length=100, null=True, blank=True)
    school = models.ForeignKey(School, on_delete=models.PROTECT, null=True, blank=True, related_name='personnel')
    supervisor = models.ForeignKey(
        'self', 
        on_delete=models.SET_NULL, 
        null=True, 
        blank=True, 
        related_name='subordinates',
        help_text="Immediate supervisor (e.g. Principal or Head Teacher) who gives recommending approval."
     )

    leave_duty = models.CharField(
        max_length=20,
        choices=[('', 'No processing duty'), ('checker', 'Administrative Assistant II'), ('records', 'Records Unit')],
        default='', blank=True,
    )
    leave_checker = models.ForeignKey(
        'self', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='leave_applicants',
        help_text='Administrative Assistant II assigned to check teaching leave applications.',
    )
    
    # Salary Grade Linkage
    salary_grade = models.ForeignKey(SalaryGrade, on_delete=models.SET_NULL, null=True, blank=True, related_name='employees')
    salary = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True, help_text="Base monthly salary. Auto-filled if Position or Salary Grade is set.")
    
    date_hired = models.DateField(null=True, blank=True)

    # Bank Information (Mock Disbursement)
    bank_name = models.CharField(max_length=100, default="Land Bank of the Philippines")
    account_number = models.CharField(max_length=20, null=True, blank=True)

    # Leave Balances (Standard CSC)
    vacation_leave_balance = models.DecimalField(max_digits=5, decimal_places=3, default=15.0)
    sick_leave_balance = models.DecimalField(max_digits=5, decimal_places=3, default=15.0)

    # E-Signature for DTRs/Forms
    e_signature = models.ImageField(upload_to='e_signatures/', null=True, blank=True)

    # Legacy field for compatibility if needed, but we'll use the ones above
    @property
    def leave_balance(self):
        return self.vacation_leave_balance + self.sick_leave_balance

    def deduct_leave(self, leave_type: str, days):
        """
        Deducts leave credits according to standard CSC rules:
        - sick leave: consumes sick balance first; remaining spills to vacation balance.
        - vacation / forced leave: consumes vacation balance only.
        - statutory special leaves: granted with pay, 0 balance deducted.
        Returns the number of days deducted.
        """
        from decimal import Decimal
        from django.core.exceptions import ValidationError
        
        duration = Decimal(str(days))
        days_deducted = Decimal('0.0')

        if leave_type == 'sick':
            total_balance = self.sick_leave_balance + self.vacation_leave_balance
            if total_balance < duration:
                raise ValidationError("Insufficient leave balance.")
            if self.sick_leave_balance >= duration:
                self.sick_leave_balance -= duration
            else:
                remaining = duration - self.sick_leave_balance
                self.sick_leave_balance = Decimal('0.0')
                self.vacation_leave_balance -= remaining
            days_deducted = duration
            self.save(update_fields=['sick_leave_balance', 'vacation_leave_balance'])

        elif leave_type in ['vacation', 'forced']:
            if self.vacation_leave_balance < duration:
                raise ValidationError(f"Insufficient vacation balance. Employee only has {self.vacation_leave_balance} days left.")
            self.vacation_leave_balance -= duration
            days_deducted = duration
            self.save(update_fields=['vacation_leave_balance'])

        else:
            days_deducted = Decimal('0.0')

        return days_deducted

    def save(self, *args, **kwargs):
        # 1. If position is provided, try to auto-match the Salary Grade
        if self.position and not self.salary_grade:
            matched_sg = SalaryGrade.objects.filter(label__icontains=self.position.strip()).first()
            if matched_sg:
                self.salary_grade = matched_sg

        # 2. Auto-sync salary with SalaryGrade amount if linked
        if self.salary_grade:
            self.salary = self.salary_grade.amount
            
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.first_name} {self.last_name}"


class EmployeeDocument(models.Model):
    employee = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name='documents')
    document_type = models.CharField(max_length=100)
    file = models.FileField(upload_to='employee_documents/')
    file_name = models.CharField(max_length=255, blank=True)
    uploaded_at = models.DateTimeField(auto_now_add=True)
    verified = models.BooleanField(default=False)
    verified_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='verified_documents'
    )
    verified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-uploaded_at']

    def __str__(self):
        return f"{self.employee} - {self.document_type}"
