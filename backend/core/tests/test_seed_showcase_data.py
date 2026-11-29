import io
from datetime import date
from decimal import Decimal

import pytest

from core.management.commands.seed_showcase_data import Command
from core.models import Employee, School


def _command():
    return Command(stdout=io.StringIO())


@pytest.mark.django_db
def test_snapshot_school_locations_reads_current_db_values():
    School.objects.create(
        name="LCNHS",
        latitude=Decimal("14.100000"),
        longitude=Decimal("122.000000"),
    )

    assert _command()._snapshot_school_locations()["LCNHS"] == (
        Decimal("14.100000"),
        Decimal("122.000000"),
    )


@pytest.mark.django_db
def test_snapshot_school_locations_skips_null_coordinates():
    School.objects.create(name="No Coordinates", latitude=None, longitude=None)

    assert "No Coordinates" not in _command()._snapshot_school_locations()


@pytest.mark.django_db
def test_seed_schools_prefers_snapshot_and_falls_back():
    cmd = _command()
    cmd.schools = {}
    cmd.school_locations = {
        "LCNHS": (Decimal("14.100000"), Decimal("122.000000")),
    }

    School.objects.all().delete()
    cmd._seed_schools()

    lcnhs = School.objects.get(name="LCNHS")
    assert lcnhs.latitude == Decimal("14.100000")
    assert lcnhs.longitude == Decimal("122.000000")

    south = School.objects.get(name="South 1")
    assert south.latitude == Decimal("13.921000")
    assert south.longitude == Decimal("121.611000")


@pytest.mark.django_db
def test_available_paid_days_is_type_aware(teacher_employee):
    cmd = _command()

    assert cmd._available_paid_days(teacher_employee, "sick") == Decimal("30")
    assert cmd._available_paid_days(teacher_employee, "vacation") == Decimal("15")
    assert cmd._available_paid_days(teacher_employee, "maternity") is None


@pytest.mark.django_db
def test_repeated_vacation_leave_is_capped(teacher_employee):
    cmd = _command()

    assert cmd._available_paid_days(teacher_employee, "vacation") == Decimal("15")

    teacher_employee.deduct_leave("vacation", Decimal("10"))
    teacher_employee.refresh_from_db()
    assert cmd._available_paid_days(teacher_employee, "vacation") == Decimal("5")

    teacher_employee.deduct_leave("vacation", Decimal("5"))
    teacher_employee.refresh_from_db()
    assert teacher_employee.vacation_leave_balance == Decimal("0")


@pytest.mark.django_db
def test_sick_leave_spills_into_vacation(teacher_employee):
    cmd = _command()
    Employee.objects.filter(pk=teacher_employee.pk).update(
        sick_leave_balance=Decimal("2.000"),
        vacation_leave_balance=Decimal("15.000"),
    )
    teacher_employee.refresh_from_db()

    assert cmd._available_paid_days(teacher_employee, "sick") == Decimal("17")

    teacher_employee.deduct_leave("sick", Decimal("10"))
    teacher_employee.refresh_from_db()
    assert teacher_employee.sick_leave_balance == Decimal("0")
    assert teacher_employee.vacation_leave_balance == Decimal("7")


@pytest.mark.django_db
def test_statutory_leave_does_not_deduct(teacher_employee):
    teacher_employee.deduct_leave("maternity", Decimal("3"))
    teacher_employee.refresh_from_db()

    assert teacher_employee.sick_leave_balance == Decimal("15")
    assert teacher_employee.vacation_leave_balance == Decimal("15")


def test_month_windows_clamp_current_month_to_today():
    cmd = _command()
    cmd.today = date(2026, 11, 29)

    current = cmd._month_windows(2)[-1]

    assert current["first_end"] == date(2026, 11, 15)
    assert current["second_end"] == date(2026, 11, 29)
    assert current["end"] == date(2026, 11, 29)
    assert current["second_label"] == "November 16-29, 2026"


def test_month_windows_omits_second_half_before_16th():
    cmd = _command()
    cmd.today = date(2026, 11, 5)

    current = cmd._month_windows(2)[-1]

    assert "second_start" not in current
    assert current["first_end"] == date(2026, 11, 5)


def test_month_windows_keep_historical_months_complete():
    cmd = _command()
    cmd.today = date(2026, 11, 5)

    october = cmd._month_windows(2)[0]

    assert october["first_end"] == date(2026, 10, 15)
    assert october["second_end"] == date(2026, 10, 31)



def test_station_tag_always_fits_max_length():
    cmd = _command()
    for school_name in ["LCNHS", "South 1", "West 1", "North 1", "East 1", "Division Office - Lucena City"]:
        tag = cmd._station_tag(school_name)
        # 2026-<tag>-9999 must fit in 30 chars
        employee_no = f"2026-{tag}-9999"
        assert len(employee_no) <= 30, f"{employee_no!r} is {len(employee_no)} chars (max 30)"
