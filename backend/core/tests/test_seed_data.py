import io
import tempfile
from datetime import date
from decimal import Decimal

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import override_settings

from core.management.commands.seed_data import Command
from core.models import Employee, LeaveRequest, Payroll, ProvidentLoan, School, User


def _command():
    return Command(stdout=io.StringIO())


@pytest.mark.django_db
def test_repeated_vacation_leave_is_capped(teacher_employee):
    teacher_employee.deduct_leave("vacation", Decimal("10"))
    teacher_employee.refresh_from_db()
    assert teacher_employee.vacation_leave_balance == Decimal("5")

    teacher_employee.deduct_leave("vacation", Decimal("5"))
    teacher_employee.refresh_from_db()
    assert teacher_employee.vacation_leave_balance == Decimal("0")


@pytest.mark.django_db
def test_sick_leave_spills_into_vacation(teacher_employee):
    Employee.objects.filter(pk=teacher_employee.pk).update(
        sick_leave_balance=Decimal("2.000"),
        vacation_leave_balance=Decimal("15.000"),
    )
    teacher_employee.refresh_from_db()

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


def test_build_cutoffs_marks_stages_and_completed_flags():
    cmd = _command()
    cmd.today = date(2026, 11, 29)
    cmd.yesterday = date(2026, 11, 28)
    cmd.window_start = date(2026, 10, 1)

    cutoffs = cmd._build_cutoffs()
    assert len(cutoffs) == 4
    assert cutoffs[0]["start"] == date(2026, 10, 1)
    assert cutoffs[0]["end"] == date(2026, 10, 15)
    assert cutoffs[0]["stage"] == "released"
    assert cutoffs[1]["end"] == date(2026, 10, 31)
    assert cutoffs[2]["stage"] == "review"
    assert cutoffs[-1]["start"] == date(2026, 11, 16)
    assert cutoffs[-1]["end"] == date(2026, 11, 30)
    assert cutoffs[-1]["completed"] is False
    assert cutoffs[-1]["stage"] == "open"


def test_build_cutoffs_omits_second_half_before_16th():
    cmd = _command()
    cmd.today = date(2026, 11, 5)
    cmd.yesterday = date(2026, 11, 4)
    cmd.window_start = date(2026, 10, 1)

    cutoffs = cmd._build_cutoffs()
    assert len(cutoffs) == 3
    assert cutoffs[-1]["start"] == date(2026, 11, 1)
    assert cutoffs[-1]["end"] == date(2026, 11, 15)
    assert cutoffs[-1]["stage"] == "open"


@pytest.mark.django_db
def test_seed_data_rejects_invalid_months_and_debug_false():
    with override_settings(DEBUG=False):
        with pytest.raises(CommandError, match="DEBUG is false"):
            call_command("seed_data", stdout=io.StringIO())

    with override_settings(DEBUG=True):
        with pytest.raises(CommandError, match="--months must be between 1 and 11"):
            call_command("seed_data", months=0, stdout=io.StringIO())


@pytest.mark.django_db(transaction=True)
def test_seed_data_command_populates_coherent_dataset():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
        with override_settings(DEBUG=True, MEDIA_ROOT=tmpdir):
            call_command("seed_data", months=2, stdout=io.StringIO())

    assert School.objects.exists()
    assert User.objects.filter(username="admin").exists()
    assert User.objects.filter(username="hr_lucena").exists()
    assert User.objects.filter(username="superintendent").exists()
    assert User.objects.filter(username="accountant").exists()
    assert User.objects.filter(username="maria.santos").exists()
    assert LeaveRequest.objects.exists()
    assert ProvidentLoan.objects.exists()
    assert Payroll.objects.exists()
