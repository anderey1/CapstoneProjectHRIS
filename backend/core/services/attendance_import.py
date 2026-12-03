"""Validate DTR report sheets into per-employee monthly reports. Never saves source files."""
import calendar
import re
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path

from ..models import Attendance, BiometricEmployeeMapping, Employee
from ..utils.attendance import compute_dtr_metrics, status_from_label
from .attendance_files import LABEL_LOOKUP, REPORT_FIELDS, find_header, norm, read_upload  # noqa: F401

TIME_FIELDS = ('am_in', 'am_out', 'pm_in', 'pm_out')
HOUR_FIELDS = ('late', 'total_am', 'total_pm', 'hours_ot_ut')
TEXT_FIELDS = ('ot_ut', 'attendance', 'remarks')
# Every Attendance column written by an import or an HR edit.
RECORD_FIELDS = TIME_FIELDS + HOUR_FIELDS + TEXT_FIELDS + ('status',)
BLANK = (None, '')
EMPTY_TEXT = {'-', '--', '--:--', 'n/a', 'na'}
TIME_FORMATS = ('%H:%M', '%H:%M:%S', '%I:%M %p', '%I:%M:%S %p', '%I:%M%p', '%I:%M:%S%p', '%I %p', '%I%p')
DATE_FORMATS = ('%Y-%m-%d', '%m/%d/%Y', '%m/%d/%y', '%Y/%m/%d', '%m-%d-%Y', '%d-%b-%Y', '%d-%b-%y',
                '%b %d, %Y', '%B %d, %Y', '%d %b %Y', '%d %B %Y')
MONTHS = {name.lower(): number for number, name in enumerate(calendar.month_name) if name}
MONTHS.update({name.lower(): number for number, name in enumerate(calendar.month_abbr) if name})


def text(value):
    if value is None or isinstance(value, bool):
        return ''
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def is_blank(value):
    return value in BLANK or (isinstance(value, str) and value.strip().lower() in EMPTY_TEXT | {''})


def parse_time(value):
    if is_blank(value):
        return None
    if isinstance(value, datetime):
        value = value.time()
    if isinstance(value, time):
        if value.tzinfo:
            raise ValueError('Use local times without a time zone.')
        return value.replace(microsecond=0)
    if isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value < 1:
        seconds = round(value * 86400)
        return time(seconds // 3600, seconds % 3600 // 60, seconds % 60)
    cleaned = str(value).strip().upper().replace('.', '')
    for fmt in TIME_FORMATS:
        try:
            return datetime.strptime(cleaned, fmt).time()
        except ValueError:
            continue
    raise ValueError(f'Invalid time "{value}". Use HH:MM or h:mm AM/PM.')


def parse_hours(value):
    """Accept decimal hours (0.25) or a duration (00:15). Returns hours as Decimal."""
    if is_blank(value):
        return None
    if isinstance(value, bool):
        raise ValueError('Invalid hours value.')
    if isinstance(value, timedelta):
        hours = Decimal(str(value.total_seconds())) / 3600
    elif isinstance(value, (datetime, time)):
        moment = value.time() if isinstance(value, datetime) else value
        hours = Decimal(moment.hour) + Decimal(moment.minute) / 60 + Decimal(moment.second) / 3600
    elif isinstance(value, (int, float, Decimal)):
        hours = Decimal(str(value))
    else:
        raw = str(value).strip()
        if ':' in raw:
            parts = raw.split(':')
            if len(parts) > 3 or not all(part.isdigit() for part in parts):
                raise ValueError(f'Invalid hours "{value}".')
            numbers = [int(part) for part in parts] + [0] * (3 - len(parts))
            hours = Decimal(numbers[0]) + Decimal(numbers[1]) / 60 + Decimal(numbers[2]) / 3600
        else:
            try:
                hours = Decimal(raw)
            except InvalidOperation:
                raise ValueError(f'Invalid hours "{value}". Use decimal hours or HH:MM.') from None
    if not Decimal('0') <= hours < Decimal('100'):
        raise ValueError(f'Hours "{value}" are out of range.')
    return hours.quantize(Decimal('0.01'))


def parse_month(value):
    """Return (month number, year or None)."""
    if is_blank(value):
        return None, None
    if isinstance(value, (date, datetime)):
        return value.month, value.year
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        number = int(value)
        if number == value and 1 <= number <= 12:
            return number, None
        raise ValueError(f'Invalid month "{value}".')
    raw = str(value).strip()
    match = re.fullmatch(r'(\d{4})-(\d{1,2})', raw)
    if match:
        return parse_month(int(match.group(2)))[0], int(match.group(1))
    if raw.isdigit():
        return parse_month(int(raw))[0], None
    match = re.fullmatch(r'([A-Za-z]+)\.?,?\s*(\d{4})?', raw)
    if match and match.group(1).lower() in MONTHS:
        return MONTHS[match.group(1).lower()], int(match.group(2)) if match.group(2) else None
    raise ValueError(f'Invalid month "{value}". Use the month name or number.')


def parse_year(value):
    if is_blank(value):
        return None
    try:
        year = int(float(text(value)))
    except ValueError:
        raise ValueError(f'Invalid year "{value}".') from None
    if not 1900 <= year <= 2100:
        raise ValueError(f'Invalid year "{value}".')
    return year


def parse_date(value, month=None, year=None):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    day = None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if value != int(value):
            raise ValueError(f'Invalid date "{value}".')
        if 1 <= value <= 31:
            day = int(value)
        elif 20000 <= value <= 80000:  # Excel serial date stored as a plain number
            return date(1899, 12, 30) + timedelta(days=int(value))
    else:
        raw = str(value).strip()
        for fmt in DATE_FORMATS:
            try:
                return datetime.strptime(raw, fmt).date()
            except ValueError:
                continue
        # Report rows often show only the day: "1", "01 Mon", "1-Sat", "Mon 1".
        match = re.fullmatch(r'(\d{1,2})(?:[\s\-/,(.]+[A-Za-z]{2,9}\)?)?', raw) or \
            re.fullmatch(r'[A-Za-z]{2,9}[.,]?\s+(\d{1,2})', raw)
        if match:
            day = int(match.group(1))
    if day is None:
        raise ValueError(f'Invalid date "{value}".')
    if not (month and year):
        raise ValueError('Day-only dates need the report Month and Year.')
    try:
        return date(year, month, day)
    except ValueError:
        raise ValueError(f'Day {day} does not exist in {calendar.month_name[month]} {year}.') from None


def label_field(value):
    """Return (report field, inline value) when a cell is a Report Information label."""
    raw = text(value)
    if not raw:
        return None, None
    head, separator, tail = raw.partition(':')
    field = LABEL_LOOKUP.get(norm(head))
    return (field, tail.strip() if separator else '') if field else (None, None)


def read_metadata(rows):
    """Read label/value pairs. Values sit right of the label, after a colon, or directly below."""
    meta = {}
    for r, row in enumerate(rows):
        for c, cell in enumerate(row):
            field, inline = label_field(cell)
            if not field:
                continue
            found = inline or None
            if not found:
                for candidate in row[c + 1:]:
                    if candidate in BLANK:
                        continue
                    if not label_field(candidate)[0]:
                        found = candidate
                    break
            if found in BLANK and r + 1 < len(rows) and c < len(rows[r + 1]):
                below = rows[r + 1][c]
                if below not in BLANK and not label_field(below)[0]:
                    found = below
            if found not in BLANK:
                meta[field] = found
    return meta


def sheet_blocks(rows):
    """Yield (metadata, columns, header index, end index) for each DTR table in a sheet."""
    headers = [(index, columns) for index, row in enumerate(rows) if (columns := find_header(row))]
    for n, (index, columns) in enumerate(headers):
        start = headers[n - 1][0] + 1 if n else 0
        end = headers[n + 1][0] if n + 1 < len(headers) else len(rows)
        yield read_metadata(rows[start:index]), columns, index, end


class EmployeeLookup:
    """Agency employee number first, then the school/device ID mapping."""

    def __init__(self):
        self.agency = defaultdict(list)
        for employee in Employee.objects.exclude(agency_employee_no__isnull=True).exclude(agency_employee_no=''):
            self.agency[employee.agency_employee_no.strip()].append(employee)
        self.mappings = list(BiometricEmployeeMapping.objects.select_related('employee'))
        self.cache = {}

    def resolve(self, employee_id, section):
        key = (employee_id, section)
        if key not in self.cache:
            self.cache[key] = self._resolve(employee_id, section)
        return self.cache[key]

    def _resolve(self, employee_id, section):
        matches = self.agency.get(employee_id, [])
        if len(matches) > 1:
            raise ValueError(f'Employee ID "{employee_id}" matches more than one personnel record.')
        if matches:
            return matches[0]
        exact = [m.employee for m in self.mappings if m.biometric_id == employee_id and m.source_id == section]
        if exact:
            return exact[0]
        loose = {m.employee.pk: m.employee for m in self.mappings if m.biometric_id == employee_id}
        if len(loose) == 1:
            return next(iter(loose.values()))
        raise ValueError(f'Employee ID "{employee_id}" does not match an agency employee number or ID mapping.')

    def by_pk(self, pk):
        if not pk:
            raise ValueError('Employee ID is missing. Add it to the file or choose the employee before previewing.')
        if pk not in self.cache:
            self.cache[pk] = Employee.objects.filter(pk=pk).first()
        if not self.cache[pk]:
            raise ValueError('Selected employee does not exist.')
        return self.cache[pk]


def cell(row, columns, field):
    index = columns.get(field)
    return row[index] if index is not None and index < len(row) else None


def parse_day(row, columns, month, year):
    """Return (date, values) for a daily row, or None when the row should be skipped."""
    raw_date = cell(row, columns, 'date')
    raw_times = {field: cell(row, columns, field) for field in TIME_FIELDS}
    has_input = any(not is_blank(value) for value in raw_times.values()) or \
        any(not is_blank(cell(row, columns, field)) for field in ('attendance', 'remarks'))
    if any(isinstance(value, str) and value.startswith('=') for value in row):
        raise ValueError('Formulas are not accepted in CSV files. Save values only.')
    if is_blank(raw_date) or text(raw_date).lower().startswith('total'):
        if has_input:
            raise ValueError('Date is required.')
        return None
    try:
        day = parse_date(raw_date, month, year)
    except ValueError:
        if not has_input:
            return None  # signature lines and other footer text
        raise
    times = {field: parse_time(value) for field, value in raw_times.items()}
    explicit = {field: parse_hours(cell(row, columns, field)) for field in HOUR_FIELDS}
    explicit.update({field: text(cell(row, columns, field)) for field in TEXT_FIELDS})
    for field in TEXT_FIELDS:
        if is_blank(explicit[field]):
            explicit[field] = ''
    label = explicit['attendance']
    if not any(times.values()) and not explicit['remarks'] and (not label or status_from_label(label) == 'rest_day'):
        return day, None  # blank day or rest day: nothing to store
    validate_chronology(times)
    values = {**times, **compute_dtr_metrics(**times, day=day, explicit=explicit)}
    values['remarks'] = explicit['remarks']
    return day, values


def validate_chronology(times):
    ordered = [times[field] for field in TIME_FIELDS if times.get(field) is not None]
    if any(a > b for a, b in zip(ordered, ordered[1:])):
        raise ValueError('Time logs must be in order: A.M. In, A.M. Out, P.M. In, P.M. Out.')
    for start, end in (('am_in', 'am_out'), ('pm_in', 'pm_out')):
        if times.get(start) and times.get(end) and times[start] == times[end]:
            raise ValueError(f'{start.upper()} and {end.upper()} cannot be the same time.')


def serialize(values):
    return {key: value.isoformat() if isinstance(value, time) else str(value) if isinstance(value, Decimal) else value
            for key, value in values.items()}


def changed(current, values):
    return any(getattr(current, field) != values[field] for field in RECORD_FIELDS)


def preview_upload(sheets, filename, fallback=None, lock=False):
    """Validate every sheet and return (result, reports) without writing."""
    fallback = fallback or {}
    lookup = EmployeeLookup()
    reports, errors, warnings, unmatched = {}, [], [], {}
    skipped, found_table = 0, False
    default_name = Path(filename).stem[:255]
    for sheet_name, rows in sheets:
        for meta, columns, header_index, end in sheet_blocks(rows):
            found_table = True
            for index in range(header_index + 1, end):
                row = rows[index]
                date_cell = cell(row, columns, 'date')
                if not any(value not in BLANK for value in row):
                    continue
                # Report Information rows of the next stacked report in the same sheet.
                if label_field(date_cell)[0] or (is_blank(date_cell) and any(label_field(value)[0] for value in row)):
                    continue
                ref = {'sheet': sheet_name, 'row': index + 1}
                try:
                    row_meta = {**meta, **{field: cell(row, columns, field) for field in REPORT_FIELDS
                                           if not is_blank(cell(row, columns, field))}}
                    month, month_year = parse_month(row_meta.get('month') or fallback.get('month'))
                    year = parse_year(row_meta.get('year')) or month_year or parse_year(fallback.get('year'))
                    parsed = parse_day(row, columns, month, year)
                    if parsed is None:
                        continue
                    day, values = parsed
                    if month and year and (day.month, day.year) != (month, year):
                        raise ValueError(f'{day.isoformat()} is outside the report month {calendar.month_name[month]} {year}.')
                    if values is None:
                        skipped += 1
                        continue
                    employee_id = text(row_meta.get('employee_id'))
                    section = text(row_meta.get('section_unit')) or text(fallback.get('section_unit'))
                    try:
                        employee = lookup.resolve(employee_id, section) if employee_id else lookup.by_pk(fallback.get('employee'))
                    except ValueError as exc:
                        if employee_id:
                            unmatched.setdefault(employee_id, {'employee_id': employee_id, 'section_unit': section or 'DEFAULT', 'employee_name': text(row_meta.get('employee_name'))})
                        raise exc
                    key = (employee.pk, day.year, day.month)
                    report = reports.setdefault(key, {
                        'employee': employee, 'section_unit': section[:255],
                        'employee_id': (employee_id or employee.agency_employee_no or '')[:50],
                        'employee_name': (text(row_meta.get('employee_name')) or str(employee))[:255],
                        'month': calendar.month_name[day.month], 'year': day.year,
                        'filename': (text(row_meta.get('filename')) or default_name)[:255], 'days': {},
                    })
                    previous = report['days'].get(day)
                    if previous and previous['values'] != values:
                        raise ValueError(f'{employee} {day.isoformat()} appears twice with different values.')
                    if not previous:
                        report['days'][day] = {'values': values, 'ref': ref}
                except (ValueError, TypeError) as exc:
                    errors.append({**ref, 'detail': str(exc)})
    if not found_table:
        errors.append({'sheet': None, 'row': None, 'detail': 'No DTR table found. The header row needs Date, A.M. In and P.M. Out columns.'})

    rows_out, counts = [], {'new': 0, 'update': 0, 'same': 0}
    for report in reports.values():
        queryset = Attendance.objects.select_for_update() if lock else Attendance.objects
        current = {record.date: record for record in queryset.filter(employee=report['employee'], date__in=list(report['days']))}
        report_counts = {'new': 0, 'update': 0, 'same': 0}
        for day, entry in sorted(report['days'].items()):
            record = current.get(day)
            values = entry['values']
            if record is None:
                change = 'new'
            elif not changed(record, values):
                change = 'same'
            elif record.is_dtr_approved:
                errors.append({**entry['ref'], 'detail': f'Approved DTR for {report["employee"]} on {day.isoformat()} is locked. Reopen it before importing changes.'})
                continue
            else:
                change = 'update'
            entry.update(current=record, change=change)
            counts[change] += 1
            report_counts[change] += 1
            if values['status'] == 'incomplete':
                missing = [field.replace('_', ' ').upper() for field in TIME_FIELDS if values[field] is None]
                warnings.append({'employee': str(report['employee']), 'date': day.isoformat(), 'detail': f'Missing logs: {", ".join(missing)}'})
            rows_out.append({**entry['ref'], 'employee': str(report['employee']), 'date': day.isoformat(),
                             'change': change, **serialize(values)})
        report.update(counts=report_counts)
    if not reports and not errors:
        errors.append({'sheet': None, 'row': None, 'detail': 'File contains no attendance days.'})
    result = {
        'reports': [{key: report[key] for key in REPORT_FIELDS} | {'employee': report['employee'].pk, **report.get('counts', {})}
                    for report in reports.values()],
        'rows': rows_out, 'errors': errors, 'warnings': warnings, 'unmatched_ids': list(unmatched.values()), 'skipped_rows': skipped,
        'new_days': counts['new'], 'updated_days': counts['update'], 'duplicates': counts['same'],
        'can_import': bool(reports) and not errors,
    }
    return result, list(reports.values())
