import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Wallet,
  Upload,
  Search,
  Building2,
  Users,
  Calendar,
} from 'lucide-react';
import AccessibleDialog from '../../../components/common/AccessibleDialog';
import Pagination from '../../../components/common/Pagination';
import { useAuth } from '../../../context/AuthContext';
import { useAttendanceSummary } from '../hooks/useAttendanceSummary';
import { formatHours } from '../utils/attendanceFormatters';

const primaryBtn = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded border border-secondary bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50';
const secondaryBtn = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
const compactBtn = 'inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50';
const compactPrimaryBtn = 'inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded border border-secondary bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50';

const STATE_ORDER = { pending: 0, approved: 1, none: 2 };

function statusBadge(state) {
  if (state === 'approved') {
    return (
      <span className="inline-flex rounded border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
        Approved
      </span>
    );
  }
  if (state === 'pending') {
    return (
      <span className="inline-flex rounded border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
        Needs approval
      </span>
    );
  }
  return (
    <span className="inline-flex rounded border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
      Missing DTR
    </span>
  );
}

function AttendanceFlags({ row }) {
  if (row.records_count === 0) {
    return <span className="text-slate-500">--</span>;
  }

  const flags = [];
  if (row.incomplete_days > 0) {
    flags.push({
      key: 'incomplete',
      label: `${row.incomplete_days} incomplete`,
      tone: 'border-orange-300 bg-orange-50 text-orange-900',
    });
  }
  if (row.absent_days > 0) {
    flags.push({
      key: 'absent',
      label: `${row.absent_days} absent`,
      tone: 'border-red-300 bg-red-50 text-red-800',
    });
  }
  if (row.late_count > 0) {
    flags.push({
      key: 'late',
      label: `${row.late_count} late (${formatHours(row.late_hours)}h)`,
      tone: 'border-amber-300 bg-amber-50 text-amber-900',
    });
  }
  if (Number(row.ut_hours) > 0) {
    flags.push({
      key: 'ut',
      label: `UT ${formatHours(row.ut_hours)}h`,
      tone: 'border-amber-300 bg-amber-50 text-amber-900',
    });
  }
  if (Number(row.ot_hours) > 0) {
    flags.push({
      key: 'ot',
      label: `OT +${formatHours(row.ot_hours)}h`,
      tone: 'border-blue-200 bg-blue-50 text-primary',
    });
  }

  if (flags.length === 0) {
    return <span className="text-xs font-medium text-emerald-800">Clean</span>;
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {flags.map(flag => (
        <span
          key={flag.key}
          className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${flag.tone}`}
        >
          {flag.label}
        </span>
      ))}
    </div>
  );
}

export default function AttendanceSummary({ departments = [] }) {
  const { user } = useAuth();
  const isSuperuser = Boolean(user?.is_superuser);
  const isHR = isSuperuser || user?.role === 'HR';
  const canApprove = isHR || user?.role === 'SUPERINTENDENT';
  const canOpenPayroll = isSuperuser || user?.role === 'ACCOUNTANT' || user?.role === 'SUPERINTENDENT';

  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [cutoff, setCutoff] = useState(() => (new Date().getDate() <= 15 ? '1' : '2'));
  const [department, setDepartment] = useState('All');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewMode, setViewMode] = useState('employee');
  const [search, setSearch] = useState('');
  const [pageState, setPageState] = useState({ key: '', page: 1 });
  const [feedback, setFeedback] = useState(null);

  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [reopenTarget, setReopenTarget] = useState(null);
  const [reopenReason, setReopenReason] = useState('');

  const {
    summary,
    isLoading,
    isError,
    refetch,
    pendingQueue,
    approveMonth,
    isApprovingMonth,
    bulkApprove,
    isBulkApproving,
    unapproveMonth,
    isUnapproving,
  } = useAttendanceSummary({ month, cutoff, department, canViewQueue: canApprove });

  const totals = summary?.totals || {
    employees: 0,
    approved: 0,
    pending: 0,
    no_records: 0,
    payroll_ready: 0,
    late_hours: '0.00',
  };

  const deptBreakdowns = summary?.departments || [];
  const deptOptions = useMemo(() => {
    if (departments.length) return departments;
    return [...new Set((summary?.results || []).map(r => r.department).filter(Boolean))].sort();
  }, [departments, summary]);

  // Group other months from pendingQueue into compact clickable month jump pills
  const otherPendingMonths = useMemo(() => {
    if (!canApprove || !pendingQueue.length) return [];
    const counts = new Map();
    for (const item of pendingQueue) {
      if (item.month === month) continue;
      counts.set(item.month, (counts.get(item.month) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [canApprove, pendingQueue, month]);

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...(summary?.results || [])]
      .filter(row => {
        if (statusFilter !== 'all' && row.dtr_state !== statusFilter) return false;
        if (!query) return true;
        const hay = `${row.employee_name} ${row.agency_employee_no} ${row.department} ${row.school_name}`.toLowerCase();
        return hay.includes(query);
      })
      .sort((a, b) => {
        const orderDiff = (STATE_ORDER[a.dtr_state] ?? 9) - (STATE_ORDER[b.dtr_state] ?? 9);
        if (orderDiff !== 0) return orderDiff;
        return a.employee_name.localeCompare(b.employee_name);
      });
  }, [summary, statusFilter, search]);

  const totalCount = totals.employees || 0;
  const approvedPct = totalCount ? Math.round((totals.approved / totalCount) * 100) : 0;
  const pendingPct = totalCount ? Math.round((totals.pending / totalCount) * 100) : 0;
  const payrollReadyForCutoff = cutoff !== 'full' && totals.pending === 0 && totals.approved > 0;

  const PAGE_SIZE = 10;
  const pageKey = `${month}|${cutoff}|${department}|${statusFilter}|${search}|${viewMode}`;
  const currentPage = pageState.key === pageKey ? pageState.page : 1;
  const activeList = viewMode === 'department' ? deptBreakdowns : filteredRows;
  const totalPages = Math.max(1, Math.ceil(activeList.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedList = activeList.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const tablePagination = {
    page: safePage,
    count: activeList.length,
    pageSize: PAGE_SIZE,
    hasPrevious: safePage > 1,
    hasNext: safePage < totalPages,
    isFetching: isLoading,
    isError,
    retry: refetch,
    setPage: nextPage => setPageState({ key: pageKey, page: nextPage }),
  };

  async function handleApproveOne(employeeId, targetMonth = month) {
    setFeedback(null);
    try {
      const res = await approveMonth({ employeeId, targetMonth });
      setFeedback({ type: 'info', text: res.message || 'Monthly DTR approved.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.detail || 'Could not approve DTR.' });
    }
  }

  async function handleConfirmBulkApprove() {
    setFeedback(null);
    try {
      const res = await bulkApprove({ targetMonth: month, targetDepartment: department });
      setBulkConfirmOpen(false);
      setFeedback({ type: 'info', text: res.message || 'Bulk approval completed.' });
    } catch (err) {
      setBulkConfirmOpen(false);
      setFeedback({ type: 'error', text: err.response?.data?.detail || 'Bulk DTR approval failed.' });
    }
  }

  async function handleReopenSubmit(event) {
    event.preventDefault();
    if (!reopenTarget) return;
    setFeedback(null);
    try {
      const res = await unapproveMonth({
        employeeId: reopenTarget.employee_id,
        targetMonth: month,
        reason: reopenReason,
      });
      setReopenTarget(null);
      setReopenReason('');
      setFeedback({ type: 'info', text: res.message || 'DTR reopened for editing.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.detail || 'Could not reopen DTR.' });
    }
  }

  // Decide the single clearest headline and primary action for the current role & state
  let readinessTitle = 'No active personnel in this scope';
  let readinessDetail = 'Choose another department to view cutoff attendance.';
  if (isLoading) {
    readinessTitle = 'Loading cutoff readiness...';
    readinessDetail = 'Checking uploaded DTRs and payroll approval status.';
  } else if (totalCount > 0) {
    if (totals.pending > 0) {
      readinessTitle = `${totals.pending} ${totals.pending === 1 ? 'employee needs' : 'employees need'} DTR approval`;
      readinessDetail = `${totals.approved} approved, ${totals.no_records} missing DTR, ${totals.late_hours}h total late in ${summary?.cutoff_label || month}.`;
    } else if (totals.approved > 0) {
      readinessTitle = `All uploaded DTRs are approved (${totals.approved} of ${totalCount})`;
      readinessDetail = `${totals.payroll_ready} payroll-ready${totals.no_records > 0 ? `, ${totals.no_records} without DTR uploaded` : ''}, ${totals.late_hours}h total late.`;
    } else {
      readinessTitle = `No DTRs uploaded for ${summary?.cutoff_label || month}`;
      readinessDetail = `${totalCount} active personnel have no attendance logs in this cutoff yet.`;
    }
  }

  return (
    <section className="space-y-5 p-4 sm:p-5" aria-labelledby="cutoff-summary-heading">
      {/* 1. Compact Period & Scope Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 id="cutoff-summary-heading" className="text-base font-bold text-slate-900">
            Cutoff readiness
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            {summary?.cutoff_label ? summary.cutoff_label : 'Select a month and cutoff window.'}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-semibold text-slate-700">
            Month
            <input
              type="month"
              className="mt-1 block min-h-11 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-normal text-slate-900 focus:border-primary"
              value={month}
              onChange={e => { if (e.target.value) setMonth(e.target.value); }}
            />
          </label>

          <fieldset className="min-w-0">
            <legend className="text-xs font-semibold text-slate-700">Cutoff</legend>
            <div className="mt-1 inline-flex rounded border border-slate-300 bg-slate-50 p-0.5">
              {[
                ['1', '1st (1-15)'],
                ['2', '2nd (16-end)'],
                ['full', 'Full month'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={cutoff === value}
                  onClick={() => setCutoff(value)}
                  className={`min-h-10 cursor-pointer rounded px-3 text-xs font-semibold transition-colors ${
                    cutoff === value
                      ? 'bg-primary text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="min-w-44 text-xs font-semibold text-slate-700">
            Department
            <select
              className="mt-1 block min-h-11 w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-normal text-slate-900 focus:border-primary"
              value={department}
              onChange={e => setDepartment(e.target.value)}
            >
              <option value="All">All departments</option>
              {deptOptions.map(dept => <option key={dept} value={dept}>{dept}</option>)}
            </select>
          </label>
        </div>
      </div>

      {/* 2. Single Readiness Banner + Role-Specific Primary Action */}
      <div className="rounded-lg border border-slate-300 bg-slate-50 p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-slate-900">{readinessTitle}</p>
              {!isLoading && totals.pending === 0 && totals.approved > 0 && (
                <span className="inline-flex rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  Cleared for payroll
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600">{readinessDetail}</p>

            {/* Stacked Progress Bar */}
            {totalCount > 0 && !isLoading && (
              <div className="space-y-1.5 pt-1">
                <div
                  className="flex h-2 w-full overflow-hidden rounded-full bg-slate-200"
                  role="img"
                  aria-label={`${totals.approved} approved, ${totals.pending} pending approval, ${totals.no_records} missing DTR`}
                >
                  {approvedPct > 0 && <div className="bg-emerald-600" style={{ width: `${approvedPct}%` }} />}
                  {pendingPct > 0 && <div className="bg-amber-500" style={{ width: `${pendingPct}%` }} />}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-medium text-slate-700 tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-emerald-600" aria-hidden="true" />
                    Approved: {totals.approved}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-amber-500" aria-hidden="true" />
                    Needs approval: {totals.pending}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-slate-300" aria-hidden="true" />
                    Missing DTR: {totals.no_records}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Single Primary Next Action */}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {canApprove && totals.pending > 0 ? (
              <button
                type="button"
                className={primaryBtn}
                disabled={isLoading || isBulkApproving}
                onClick={() => setBulkConfirmOpen(true)}
              >
                <CheckCircle2 size={15} aria-hidden="true" />
                Approve all pending ({totals.pending})
              </button>
            ) : canOpenPayroll && payrollReadyForCutoff ? (
              <Link
                to={`/payroll-management?cutoff=${encodeURIComponent(summary?.cutoff_label || '')}`}
                className={primaryBtn}
              >
                <Wallet size={15} aria-hidden="true" />
                Open payroll for this cutoff
              </Link>
            ) : isHR && totals.approved === 0 && totals.pending === 0 ? (
              <Link to="?view=import" className={primaryBtn}>
                <Upload size={15} aria-hidden="true" />
                Upload DTR Excel
              </Link>
            ) : canOpenPayroll && totals.pending > 0 ? (
              <span className="inline-flex min-h-11 items-center rounded border border-amber-300 bg-amber-50 px-3.5 text-xs font-semibold text-amber-900">
                Waiting on HR ({totals.pending} pending)
              </span>
            ) : canOpenPayroll && cutoff === 'full' && totals.approved > 0 ? (
              <button
                type="button"
                onClick={() => setCutoff('1')}
                className={secondaryBtn}
              >
                <Wallet size={15} aria-hidden="true" />
                Switch to 1st cutoff for payroll
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* 3. Compact Cross-Month Pending Notice (Only if OTHER months need approval) */}
      {otherPendingMonths.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
          <span className="inline-flex items-center gap-2 font-medium">
            <Calendar size={14} aria-hidden="true" className="shrink-0 text-amber-800" />
            Other months still have pending DTR approvals:
          </span>
          <div className="flex flex-wrap gap-1.5">
            {otherPendingMonths.map(([ym, count]) => (
              <button
                key={ym}
                type="button"
                onClick={() => { setMonth(ym); setStatusFilter('pending'); setViewMode('employee'); }}
                className="inline-flex min-h-8 cursor-pointer items-center rounded border border-amber-400 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-amber-950 hover:bg-amber-100"
              >
                {ym} ({count})
              </button>
            ))}
          </div>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded border p-3.5 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border-red-300 bg-red-50 text-red-800'
              : 'border-blue-300 bg-blue-50 text-slate-900'
          }`}
        >
          <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 4. Focused Toolbar: Status Filter Pills + Search + View Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by DTR status">
          {[
            ['all', 'All', totals.employees],
            ['pending', 'Needs approval', totals.pending],
            ['none', 'Missing DTR', totals.no_records],
            ['approved', 'Approved', totals.approved],
          ].map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              aria-pressed={viewMode === 'employee' && statusFilter === key}
              onClick={() => { setStatusFilter(key); setViewMode('employee'); }}
              className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'employee' && statusFilter === key
                  ? 'border-primary bg-primary text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>{label}</span>
              <span className={`rounded px-1.5 py-0.5 text-[11px] tabular-nums ${
                viewMode === 'employee' && statusFilter === key
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}>
                {isLoading ? '--' : count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === 'employee' && (
            <label className="relative block w-full sm:w-56">
              <span className="sr-only">Search personnel</span>
              <Search size={14} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                placeholder="Search name or ID"
                className="block min-h-10 w-full rounded border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-primary"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </label>
          )}

          <div className="inline-flex rounded border border-slate-300 bg-slate-50 p-0.5" role="group" aria-label="Summary view mode">
            <button
              type="button"
              aria-pressed={viewMode === 'employee'}
              onClick={() => setViewMode('employee')}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded px-2.5 text-xs font-semibold ${
                viewMode === 'employee' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users size={13} aria-hidden="true" />
              By employee
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'department'}
              onClick={() => setViewMode('department')}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded px-2.5 text-xs font-semibold ${
                viewMode === 'department' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 size={13} aria-hidden="true" />
              By department
            </button>
          </div>
        </div>
      </div>

      {/* 5. Main Table (Either By Employee or By Department) */}
      {isError ? (
        <div role="alert" className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load the cutoff summary.{' '}
          <button type="button" className="cursor-pointer font-semibold underline" onClick={() => refetch()}>
            Try again
          </button>
        </div>
      ) : viewMode === 'department' ? (
        <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Department / School</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Personnel</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Approved</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Needs approval</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Missing DTR</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Late hrs</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-600" role="status">
                    Loading department breakdown...
                  </td>
                </tr>
              ) : pagedList.length > 0 ? (
                pagedList.map(dept => (
                  <tr key={dept.department} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-semibold text-slate-900">{dept.department}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-800">{dept.employees}</td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-emerald-800">{dept.approved}</td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-amber-900">{dept.pending}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-600">{dept.no_records}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-700">{dept.late_hours}h</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          if (deptOptions.includes(dept.department)) setDepartment(dept.department);
                          else setSearch(dept.department);
                          setViewMode('employee');
                        }}
                        className={compactBtn}
                      >
                        View staff
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-sm text-slate-600">
                    No department totals available for this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <Pagination pagination={tablePagination} label="departments" />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Personnel</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Days worked</th>
                <th scope="col" className="px-3 py-3 font-semibold">Attendance flags</th>
                <th scope="col" className="px-3 py-3 font-semibold">DTR status</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-600" role="status">
                    Loading cutoff attendance summary...
                  </td>
                </tr>
              ) : pagedList.length > 0 ? (
                pagedList.map(row => (
                  <tr key={row.employee_id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <Link
                          to={`/staff-dtr?employee_id=${row.employee_id}&month=${month}`}
                          className="font-semibold text-primary hover:underline"
                        >
                          {row.employee_name}
                        </Link>
                        {!row.has_salary && (
                          <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-800">
                            No salary set
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-600">
                        <span className="font-mono">{row.agency_employee_no || `#${row.employee_id}`}</span>
                        <span className="mx-1.5 text-slate-400">|</span>
                        <span>{row.department || row.school_name || 'Unassigned'}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <div className="font-semibold tabular-nums text-slate-900">{row.days_worked}</div>
                      {row.records_count > 0 && (
                        <div className="text-[11px] tabular-nums text-slate-500">
                          {row.records_count} {row.records_count === 1 ? 'log' : 'logs'}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <AttendanceFlags row={row} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {statusBadge(row.dtr_state)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        {canApprove && row.dtr_state === 'pending' ? (
                          <>
                            <Link
                              to={`/staff-dtr?employee_id=${row.employee_id}&month=${month}`}
                              className="px-1.5 text-xs font-medium text-slate-600 underline underline-offset-4 hover:text-primary"
                            >
                              Inspect
                            </Link>
                            <button
                              type="button"
                              disabled={isApprovingMonth}
                              onClick={() => handleApproveOne(row.employee_id, month)}
                              className={compactPrimaryBtn}
                            >
                              Approve
                            </button>
                          </>
                        ) : isHR && row.dtr_state === 'approved' ? (
                          <>
                            <Link
                              to={`/staff-dtr?employee_id=${row.employee_id}&month=${month}`}
                              className="px-1.5 text-xs font-medium text-slate-600 underline underline-offset-4 hover:text-primary"
                            >
                              Open DTR
                            </Link>
                            <button
                              type="button"
                              onClick={() => { setReopenTarget(row); setReopenReason(''); }}
                              className={compactBtn}
                            >
                              <RotateCcw size={12} aria-hidden="true" />
                              Reopen
                            </button>
                          </>
                        ) : (
                          <Link
                            to={`/staff-dtr?employee_id=${row.employee_id}&month=${month}`}
                            className={compactBtn}
                          >
                            Open DTR
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="px-6 py-14 text-center text-sm text-slate-600">
                    No personnel match these filters.{' '}
                    {(statusFilter !== 'all' || search) && (
                      <button
                        type="button"
                        onClick={() => { setStatusFilter('all'); setSearch(''); }}
                        className="cursor-pointer font-semibold text-primary underline underline-offset-4"
                      >
                        Reset filters
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <Pagination pagination={tablePagination} label="personnel" />
        </div>
      )}

      {/* Bulk Approve Confirmation Dialog */}
      <AccessibleDialog
        open={bulkConfirmOpen}
        onClose={() => { if (!isBulkApproving) setBulkConfirmOpen(false); }}
        labelledBy="bulk-approve-title"
        describedBy="bulk-approve-desc"
        className="w-full max-w-md rounded-lg border border-slate-300 bg-white p-6 shadow-xl"
      >
        <div className="space-y-4">
          <h3 id="bulk-approve-title" className="text-base font-bold text-slate-900">
            Approve all pending DTRs for {month}?
          </h3>
          <p id="bulk-approve-desc" className="text-xs leading-relaxed text-slate-600">
            This will approve all pending monthly DTR records for {totals.pending}{' '}
            {totals.pending === 1 ? 'employee' : 'employees'}
            {department !== 'All' ? ` in ${department}` : ' across all departments'}. Approved records are locked for editing and cleared for payroll generation.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isBulkApproving}
              onClick={() => setBulkConfirmOpen(false)}
              className={secondaryBtn}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isBulkApproving}
              onClick={handleConfirmBulkApprove}
              className={primaryBtn}
            >
              {isBulkApproving ? 'Approving...' : `Approve ${totals.pending} ${totals.pending === 1 ? 'DTR' : 'DTRs'}`}
            </button>
          </div>
        </div>
      </AccessibleDialog>

      {/* Reopen Approved DTR Dialog */}
      <AccessibleDialog
        open={Boolean(reopenTarget)}
        onClose={() => { if (!isUnapproving) setReopenTarget(null); }}
        labelledBy="reopen-dtr-title"
        describedBy="reopen-dtr-desc"
        className="w-full max-w-md rounded-lg border border-slate-300 bg-white p-6 shadow-xl"
      >
        <form onSubmit={handleReopenSubmit} className="space-y-4">
          <h3 id="reopen-dtr-title" className="text-base font-bold text-slate-900">
            Reopen approved monthly DTR
          </h3>
          <p id="reopen-dtr-desc" className="text-xs leading-relaxed text-slate-600">
            Reopening unlocks {reopenTarget?.employee_name}&apos;s DTR for {month} so HR can edit records or re-import a corrected Excel file. This action is logged and is blocked if payroll for this period is already approved or released.
          </p>
          <label className="block text-xs font-semibold text-slate-700">
            Reason for reopening
            <textarea
              required
              rows={3}
              maxLength={300}
              placeholder="State the correction needed (for example: official business travel order submitted)"
              className="mt-1.5 block w-full rounded border border-slate-300 bg-slate-50 p-2.5 text-xs text-slate-900 focus:border-primary focus:bg-white"
              value={reopenReason}
              onChange={e => setReopenReason(e.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isUnapproving}
              onClick={() => setReopenTarget(null)}
              className={secondaryBtn}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isUnapproving || !reopenReason.trim()}
              className={primaryBtn}
            >
              {isUnapproving ? 'Reopening...' : 'Confirm reopen'}
            </button>
          </div>
        </form>
      </AccessibleDialog>
    </section>
  );
}
