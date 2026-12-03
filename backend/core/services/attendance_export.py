"""Build DTR Excel reports in the same layout HR uploads (Report Information + 12-column table)."""
import calendar
import csv
from datetime import date
from decimal import Decimal
from io import BytesIO, StringIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

from .attendance_files import FLAT_HEADERS, RECORD_COLUMNS, RECORD_HEADERS

HEADER_FILL = PatternFill('solid', fgColor='263238')
BAND_FILL = PatternFill('solid', fgColor='00E5FF')
THIN = Side(style='thin', color='94A3B8')
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
WIDTHS = [14, 11, 11, 11, 11, 9, 11, 11, 9, 13, 18, 40]
TABLE_ROW = 6


def _info_rows(sheet, info):
    # Label cells followed by their value, matching the GENERATE REPORT screen.
    layout = [
        (3, 1, 'Section/Unit', info.get('section_unit', '')), (3, 6, 'Employee ID', info.get('employee_id', '')),
        (3, 9, 'Name', info.get('employee_name', '')),
        (4, 1, 'Month', info.get('month', '')), (4, 3, 'Year', info.get('year', '')),
        (4, 6, 'Filename', info.get('filename', '')),
    ]
    for row, column, label, value in layout:
        sheet.cell(row=row, column=column, value=label).font = Font(bold=True)
        target = sheet.cell(row=row, column=column + 1, value=value if value not in (None, '') else None)
        target.border = BORDER


def build_dtr_workbook(info=None, records=None, month=None, year=None):
    """Return .xlsx bytes. Without records, returns the blank upload template."""
    info = info or {}
    book = Workbook()
    sheet = book.active
    sheet.title = (info.get('employee_name') or 'DTR')[:31].replace('/', '-')
    sheet['A1'] = 'DAILY TIME RECORD REPORT'
    sheet['A1'].font = Font(bold=True, size=13)
    _info_rows(sheet, info)
    for column, (header, width) in enumerate(zip(RECORD_HEADERS, WIDTHS), 1):
        head = sheet.cell(row=TABLE_ROW, column=column, value=header)
        head.font = Font(bold=True, color='FFFFFF')
        head.fill = HEADER_FILL
        head.alignment = Alignment(horizontal='center', vertical='center')
        head.border = BORDER
        sheet.cell(row=TABLE_ROW + 1, column=column).fill = BAND_FILL
        sheet.column_dimensions[head.column_letter].width = width
    sheet.freeze_panes = sheet.cell(row=TABLE_ROW + 2, column=1)

    row_number = TABLE_ROW + 2
    totals = {'late': Decimal('0'), 'total_am': Decimal('0'), 'total_pm': Decimal('0')}
    if records is not None and month and year:
        by_date = {record.date: record for record in records}
        for day in range(1, calendar.monthrange(year, month)[1] + 1):
            current = date(year, month, day)
            record = by_date.get(current)
            values = [current] + [getattr(record, field, None) if record else None for field in RECORD_COLUMNS[1:]]
            if record is None and current.weekday() >= 5:
                values[RECORD_COLUMNS.index('attendance')] = 'Rest Day'
            for column, value in enumerate(values, 1):
                target = sheet.cell(row=row_number, column=column, value=value if value != '' else None)
                target.border = BORDER
                field = RECORD_COLUMNS[column - 1]
                if field == 'date':
                    target.number_format = 'yyyy-mm-dd'
                elif field in ('am_in', 'am_out', 'pm_in', 'pm_out'):
                    target.number_format = 'h:mm AM/PM'
                elif isinstance(value, Decimal):
                    target.number_format = '0.00'
            if record:
                for field in totals:
                    totals[field] += getattr(record, field) or 0
            row_number += 1
        sheet.cell(row=row_number, column=1, value='TOTAL').font = Font(bold=True)
        for field, value in totals.items():
            target = sheet.cell(row=row_number, column=RECORD_COLUMNS.index(field) + 1, value=value)
            target.number_format = '0.00'
            target.font = Font(bold=True)
    else:
        for offset in range(31):
            for column in range(1, len(RECORD_HEADERS) + 1):
                sheet.cell(row=row_number + offset, column=column).border = BORDER
    output = BytesIO()
    book.save(output)
    return output.getvalue()


def build_csv_template():
    output = StringIO(newline='')
    csv.writer(output).writerow(FLAT_HEADERS)
    return output.getvalue().encode('utf-8-sig')
