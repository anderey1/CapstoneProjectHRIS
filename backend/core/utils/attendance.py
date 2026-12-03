from datetime import date as date_type, time
from decimal import Decimal, ROUND_HALF_UP

from django.utils import timezone

AM_START, AM_END = time(8), time(12)
PM_START, PM_END = time(13), time(17)
ZERO = Decimal('0.00')
CENT = Decimal('0.01')

# Payroll credit per normalized status. Holiday only credits weekdays.
FULL_DAY_STATUSES = ('present', 'late', 'official_business', 'holiday')
HALF_DAY_STATUSES = ('half_day',)


def get_attendance_status(check_in_time):
    """
    Determines if check-in is 'present' or 'late'.
    Standard DepEd cut-off is 8:00 AM Philippine Standard Time.
    """
    local_time = timezone.localtime(check_in_time)
    cutoff_time = local_time.replace(hour=8, minute=0, second=0, microsecond=0)
    if local_time > cutoff_time:
        return 'late'
    return 'present'


def _minutes(value):
    return value.hour * 60 + value.minute + value.second / 60


def _hours(start, end):
    """Hours from start to end, never negative, rounded to 0.01."""
    if start is None or end is None:
        return ZERO
    minutes = max(0, _minutes(end) - _minutes(start))
    return (Decimal(str(minutes)) / Decimal(60)).quantize(CENT, rounding=ROUND_HALF_UP)


def _within(start, end, low, high):
    if start is None or end is None:
        return ZERO
    return _hours(max(start, low), min(end, high))


def status_from_label(label):
    """Map the free-text Attendance column to a normalized status, or None if unknown."""
    text = ''.join(ch for ch in (label or '').lower() if ch.isalnum())
    if not text:
        return None
    if text in ('present', 'ontime', 'p'):
        return 'present'
    if text.startswith('late') or text.startswith('tard'):
        return 'late'
    if text.startswith('halfday') or text in ('hd', 'half'):
        return 'half_day'
    if text.startswith('officialbusiness') or text.startswith('officialtime') or text in ('ob', 'travel'):
        return 'official_business'
    if 'leave' in text or text in ('vl', 'sl', 'fl', 'spl'):
        return 'on_leave'
    if 'holiday' in text or text in ('suspension', 'classsuspension', 'worksuspension'):
        return 'holiday'
    if text in ('weekend', 'restday', 'saturday', 'sunday', 'sat', 'sun', 'rd'):
        return 'rest_day'
    if text.startswith('absent') or text in ('a', 'awol'):
        return 'absent'
    if text.startswith('incomplete'):
        return 'incomplete'
    return None


STATUS_LABELS = {
    'present': 'Present', 'late': 'Late', 'half_day': 'Half Day', 'official_business': 'Official Business',
    'on_leave': 'On Leave', 'holiday': 'Holiday', 'rest_day': 'Rest Day', 'absent': 'Absent', 'incomplete': 'Incomplete',
}


def compute_dtr_metrics(am_in=None, am_out=None, pm_in=None, pm_out=None, ot_in=None, ot_out=None,
                        day=None, explicit=None):
    """
    Fill DTR summary columns using the DepEd 08:00-12:00 / 13:00-17:00 schedule.
    Values in `explicit` (from the uploaded file or HR edit) win over computed ones.
    Durations are hours. Undertime counts early departures; Late is its own column.
    hours_ot_ut is the net of overtime minus undertime, labelled OT or UT.
    """
    explicit = {key: value for key, value in (explicit or {}).items() if value not in (None, '')}
    # Employees who punch only arrival and final departure take the standard lunch break.
    spans_day = am_in is not None and pm_out is not None
    eff_am_out = am_out or (AM_END if spans_day else None)
    eff_pm_in = pm_in or (PM_START if spans_day else None)
    am_session = am_in is not None and eff_am_out is not None
    pm_session = eff_pm_in is not None and pm_out is not None

    total_am = _within(am_in, eff_am_out, AM_START, AM_END) if am_session else ZERO
    total_pm = _within(eff_pm_in, pm_out, PM_START, PM_END) if pm_session else ZERO
    late = ZERO
    if am_in is not None and am_in > AM_START:
        late += _hours(AM_START, am_in)
    if pm_in is not None and pm_in > PM_START:
        late += _hours(PM_START, pm_in)
    undertime = ZERO
    if am_session and am_out is not None and am_out < AM_END:
        undertime += _hours(am_out, AM_END)
    if pm_session and pm_out < PM_END:
        undertime += _hours(pm_out, PM_END)
    if ot_in is not None and ot_out is not None:
        overtime = _hours(ot_in, ot_out)
    elif pm_out is not None and pm_out > PM_END:
        overtime = _hours(PM_END, pm_out)
    else:
        overtime = ZERO
    net = overtime - undertime
    ot_ut = 'OT' if net > 0 else 'UT' if net < 0 else ''

    has_punch = any(value is not None for value in (am_in, am_out, pm_in, pm_out))
    if am_session and pm_session:
        computed = 'late' if late > 0 else 'present'
    elif am_session or pm_session:
        computed = 'half_day'
    elif has_punch:
        computed = 'incomplete'
    elif isinstance(day, date_type) and day.weekday() >= 5:
        computed = 'rest_day'
    else:
        computed = 'absent'

    label = str(explicit.get('attendance', '')).strip()
    status = status_from_label(label) or computed
    return {
        'late': explicit.get('late', late),
        'total_am': explicit.get('total_am', total_am),
        'total_pm': explicit.get('total_pm', total_pm),
        'ot_ut': str(explicit.get('ot_ut', ot_ut)).strip()[:20],
        'hours_ot_ut': explicit.get('hours_ot_ut', abs(net)),
        'attendance': (label or STATUS_LABELS[computed])[:50],
        'status': status,
    }


def day_credit(status, day):
    """Payroll day credit for one attendance record."""
    if status in HALF_DAY_STATUSES:
        return Decimal('0.5')
    if status == 'holiday' and day.weekday() >= 5:
        return ZERO
    return Decimal('1') if status in FULL_DAY_STATUSES else ZERO

