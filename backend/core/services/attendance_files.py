"""Read bounded DTR report spreadsheets into plain sheets of cell values. Never saves files."""
import csv
from datetime import date, datetime, time
from hashlib import sha256
from io import BytesIO, StringIO
from pathlib import Path
from zipfile import ZipFile

from openpyxl import load_workbook
import xlrd
from rest_framework.exceptions import ValidationError

# Daily table columns, in the order of the DTR Excel report.
RECORD_COLUMNS = ['date', 'am_in', 'am_out', 'pm_in', 'pm_out', 'late', 'total_am', 'total_pm',
                  'ot_ut', 'hours_ot_ut', 'attendance', 'remarks']
RECORD_HEADERS = ['Date', 'A.M. In', 'A.M. Out', 'P.M. In', 'P.M. Out', 'Late', 'Total A.M.', 'Total P.M.',
                  'OT/UT', 'Hours of OT/UT', 'Attendance', 'Remarks']
# Report Information fields.
REPORT_FIELDS = ['section_unit', 'employee_id', 'employee_name', 'month', 'year', 'filename']
REPORT_LABELS = ['Section/Unit', 'Employee ID', 'Name', 'Month', 'Year', 'Filename']
# Flat CSV/Excel layout: report fields repeated on every daily row.
FLAT_HEADERS = REPORT_FIELDS + RECORD_COLUMNS

MAX_ROWS = 10000
MAX_SHEETS = 100
MAX_COLUMNS = 30
MAX_BYTES = 5 * 1024 * 1024
CONTENT_TYPES = {
    '.xlsx': {'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'},
    '.xls': {'application/vnd.ms-excel', 'application/msexcel', 'application/octet-stream'},
    '.csv': {'text/csv', 'text/plain', 'application/csv', 'application/vnd.ms-excel', 'application/octet-stream'},
}


def _trim(row):
    row = list(row[:MAX_COLUMNS])
    while row and row[-1] in (None, ''):
        row.pop()
    return row


def _check_total(total):
    # Report sheets carry header and footer rows on top of the daily rows.
    if total > MAX_ROWS + MAX_SHEETS * 40:
        raise ValueError('Workbook exceeds the row limit.')


def norm(value):
    return ''.join(ch for ch in str(value or '').lower() if ch.isalnum())


COLUMN_ALIASES = {
    'date': {'date', 'day'},
    'am_in': {'amin', 'amarrival', 'morningin'},
    'am_out': {'amout', 'amdeparture', 'morningout'},
    'pm_in': {'pmin', 'pmarrival', 'afternoonin'},
    'pm_out': {'pmout', 'pmdeparture', 'afternoonout'},
    'late': {'late', 'tardiness'},
    'total_am': {'totalam'},
    'total_pm': {'totalpm'},
    'ot_ut': {'otut'},
    'hours_ot_ut': {'hoursofotut', 'hoursotut', 'otuthours'},
    'attendance': {'attendance'},
    'remarks': {'remarks', 'remark'},
}
LABEL_ALIASES = {
    'section_unit': {'sectionunit', 'section', 'unit'},
    'employee_id': {'employeeid', 'employeeno', 'empid', 'agencyemployeeno'},
    'employee_name': {'name', 'employeename'},
    'month': {'month'},
    'year': {'year'},
    'filename': {'filename'},
}
LABEL_LOOKUP = {alias: field for field, aliases in LABEL_ALIASES.items() for alias in aliases}
COLUMN_LOOKUP = {alias: field for field, aliases in {**COLUMN_ALIASES, **LABEL_ALIASES}.items() for alias in aliases}


def find_header(row):
    """Return {field: column index} when the row is a DTR table header, else None."""
    columns = {}
    for index, value in enumerate(row):
        field = COLUMN_LOOKUP.get(norm(value))
        if field and field not in columns:
            columns[field] = index
    return columns if {'date', 'am_in', 'pm_out'} <= columns.keys() else None


def read_xlsx(data):
    with ZipFile(BytesIO(data)) as archive:
        infos = archive.infolist()
        if sum(info.file_size for info in infos) > 25 * 1024 * 1024 or len(infos) > 4 * MAX_SHEETS + 50:
            raise ValueError('Workbook is too large when expanded.')
        if any('vbaProject' in name for name in archive.namelist()):
            raise ValueError('Macros are not supported.')
    # data_only reads the cached result of formula cells instead of the formula text.
    book = load_workbook(BytesIO(data), read_only=True, data_only=True, keep_links=False)
    try:
        if len(book.worksheets) > MAX_SHEETS:
            raise ValueError('Workbook has too many worksheets.')
        sheets, total = [], 0
        for sheet in book.worksheets:
            rows = []
            for row in sheet.iter_rows(values_only=True):
                rows.append(_trim(row))
                total += 1
                _check_total(total)
            sheets.append((sheet.title, rows))
        return sheets
    finally:
        book.close()


def _xls_value(cell, datemode):
    if cell.ctype == xlrd.XL_CELL_ERROR:
        return None
    if cell.ctype == xlrd.XL_CELL_DATE:
        # Pure time cells have no date part; xldate_as_datetime would misread them.
        year, month, day, hour, minute, second = xlrd.xldate_as_tuple(cell.value, datemode)
        if (year, month, day) == (0, 0, 0):
            return time(hour, minute, second)
        if (hour, minute, second) == (0, 0, 0):
            return date(year, month, day)
        return datetime(year, month, day, hour, minute, second)
    return cell.value


def read_xls(data):
    book = xlrd.open_workbook(file_contents=data, on_demand=True, logfile=StringIO())
    try:
        if book.nsheets > MAX_SHEETS:
            raise ValueError('Workbook has too many worksheets.')
        sheets, total = [], 0
        for index in range(book.nsheets):
            sheet = book.sheet_by_index(index)
            total += sheet.nrows
            _check_total(total)
            rows = [_trim([_xls_value(cell, book.datemode) for cell in sheet.row(r)]) for r in range(sheet.nrows)]
            sheets.append((sheet.name, rows))
        return sheets
    finally:
        book.release_resources()


def _decode(data):
    if data.startswith((b'\xff\xfe', b'\xfe\xff')):
        content = data.decode('utf-16')
    else:
        try:
            content = data.decode('utf-8-sig')
        except UnicodeDecodeError:
            content = data.decode('cp1252')
    if '\x00' in content:
        raise ValueError('CSV must be UTF-8 or Windows-1252 text.')
    return content


def read_csv(data):
    content = _decode(data)
    # Pick the delimiter that produces a recognizable DTR header row.
    for delimiter in (',', ';', '\t'):
        reader = csv.reader(StringIO(content, newline=''), delimiter=delimiter, strict=True)
        rows = []
        for row in reader:
            rows.append(_trim([value.strip() for value in row]))
            if len(rows) > MAX_ROWS + 50:
                raise ValueError('CSV exceeds the row limit.')
        if any(find_header(row) for row in rows[:40]):
            return [('CSV', rows)]
    raise ValueError('CSV headers do not match the DTR template.')


def read_upload(upload):
    """Return (sha256, filename, [(sheet_name, rows)])."""
    extension = Path(upload.name).suffix.lower() if upload else ''
    if extension not in CONTENT_TYPES:
        raise ValidationError({'detail': 'Upload an Excel (.xlsx or .xls) or CSV (.csv) DTR file.'})
    if upload.size > MAX_BYTES:
        raise ValidationError({'detail': 'DTR file exceeds the 5 MB limit.'})
    content_type = (upload.content_type or '').split(';')[0].lower()
    if content_type not in CONTENT_TYPES[extension]:
        raise ValidationError({'detail': 'Invalid DTR file content type.'})
    data = upload.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValidationError({'detail': 'DTR file exceeds the 5 MB limit.'})
    try:
        reader = {'.xlsx': read_xlsx, '.xls': read_xls, '.csv': read_csv}[extension]
        sheets = reader(data)
    except Exception as exc:
        raise ValidationError({'detail': 'Invalid DTR file. Use the DTR report template, at most 100 worksheets and 10,000 daily rows.'}) from exc
    return sha256(data).hexdigest(), Path(upload.name).name[:255], sheets
