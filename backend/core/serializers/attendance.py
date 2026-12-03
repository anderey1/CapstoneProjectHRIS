from rest_framework import serializers
from ..models import Attendance, DTRReport
from ..utils.attendance import compute_dtr_metrics

TIME_FIELDS = ('am_in', 'am_out', 'pm_in', 'pm_out')


class DTRReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = DTRReport
        fields = ('id', 'employee_record', 'section_unit', 'employee_id', 'employee_name', 'month', 'year',
                  'filename', 'updated_at')
        read_only_fields = fields


class AttendanceSerializer(serializers.ModelSerializer):
    employee_name = serializers.ReadOnlyField(source='employee.__str__')
    department = serializers.ReadOnlyField(source='employee.department')
    employee_identifier = serializers.ReadOnlyField(source='employee.agency_employee_no')
    section_unit = serializers.ReadOnlyField(source='report.section_unit', default='')
    # Summary columns are optional on edit; blanks are recomputed from the time logs.
    late = serializers.DecimalField(max_digits=6, decimal_places=2, min_value=0, required=False, allow_null=True)
    total_am = serializers.DecimalField(max_digits=6, decimal_places=2, min_value=0, required=False, allow_null=True)
    total_pm = serializers.DecimalField(max_digits=6, decimal_places=2, min_value=0, required=False, allow_null=True)
    hours_ot_ut = serializers.DecimalField(max_digits=6, decimal_places=2, min_value=0, required=False, allow_null=True)

    class Meta:
        model = Attendance
        fields = '__all__'
        read_only_fields = ('status', 'report', 'is_dtr_approved', 'dtr_approved_by', 'dtr_approved_at')

    def validate(self, attrs):
        instance = self.instance
        if instance and instance.is_dtr_approved:
            raise serializers.ValidationError({'detail': 'Approved DTR is locked. Reopen it before editing.'})
        if instance and ('employee' in attrs and attrs['employee'] != instance.employee or
                         'date' in attrs and attrs['date'] != instance.date):
            raise serializers.ValidationError({'detail': 'Employee and date cannot change. Delete and re-add the day instead.'})
        times = {field: attrs.get(field, getattr(instance, field, None)) for field in TIME_FIELDS}
        ordered = [value for value in times.values() if value is not None]
        if any(a > b for a, b in zip(ordered, ordered[1:])):
            raise serializers.ValidationError({'detail': 'Time logs must be in order: A.M. In, A.M. Out, P.M. In, P.M. Out.'})
        explicit = {field: attrs.get(field) for field in ('late', 'total_am', 'total_pm', 'hours_ot_ut', 'ot_ut', 'attendance')}
        day = attrs.get('date', getattr(instance, 'date', None))
        metrics = compute_dtr_metrics(**times, ot_in=attrs.get('ot_in', getattr(instance, 'ot_in', None)),
                                      ot_out=attrs.get('ot_out', getattr(instance, 'ot_out', None)),
                                      day=day, explicit=explicit)
        attrs.update(metrics)
        return attrs
