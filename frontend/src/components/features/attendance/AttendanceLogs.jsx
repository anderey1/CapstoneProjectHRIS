import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import {
  attendanceBadgeClass,
  formatHours,
  formatLocalDate,
  formatTime12,
} from '../../../features/attendance/utils/attendanceFormatters';

function RecordFlags({ record }) {
  const flags = [];
  if (Number(record.late) > 0) {
    flags.push({
      key: 'late',
      label: `Late ${formatHours(record.late)}h`,
      tone: 'border-amber-300 bg-amber-50 text-amber-900',
    });
  }
  if (record.ot_ut && Number(record.hours_ot_ut) > 0) {
    const isOt = String(record.ot_ut).toUpperCase() === 'OT';
    flags.push({
      key: 'otut',
      label: `${record.ot_ut} ${isOt ? '+' : '-'}${formatHours(record.hours_ot_ut)}h`,
      tone: isOt ? 'border-blue-200 bg-blue-50 text-primary' : 'border-amber-300 bg-amber-50 text-amber-900',
    });
  }

  return (
    <div className="space-y-1">
      {flags.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {flags.map(flag => (
            <span
              key={flag.key}
              className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${flag.tone}`}
            >
              {flag.label}
            </span>
          ))}
        </div>
      ) : !record.remarks ? (
        <span className="text-slate-500">On schedule</span>
      ) : null}
      {record.remarks && (
        <p className="max-w-52 truncate text-[11px] text-slate-600" title={record.remarks}>
          {record.remarks}
        </p>
      )}
    </div>
  );
}

export default function AttendanceLogs({
  records = [],
  summary = {},
  isLoading,
  searchTerm,
  setSearchTerm,
  deptFilter,
  setDeptFilter,
  selectedMonth,
  setSelectedMonth,
  departments = [],
  totalCount,
}) {
  const hasFilters = Boolean(searchTerm || selectedMonth || deptFilter !== 'All');

  return (
    <section className="space-y-4 p-4 sm:p-5" aria-labelledby="daily-logs-heading">
      {/* Compact Header & Filter Strip */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 id="daily-logs-heading" className="text-base font-bold text-slate-900">
            Daily attendance logs
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
            {isLoading ? (
              'Loading records...'
            ) : (
              <>
                <span className="font-semibold text-slate-900">{totalCount ?? records.length}</span> records
                <span className="mx-1.5 text-slate-400">|</span>
                <span className="text-emerald-800">{summary.present || 0} present</span>
                <span className="mx-1.5 text-slate-400">|</span>
                <span className="text-amber-900">{summary.late || 0} late</span>
                <span className="mx-1.5 text-slate-400">|</span>
                <span className="text-primary">{summary.pending || 0} pending review</span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          <label className="w-full text-xs font-semibold text-slate-700 sm:w-56">
            Find personnel
            <span className="relative mt-1 block">
              <Search aria-hidden="true" className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                className="block min-h-10 w-full rounded border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs font-normal text-slate-900 focus:border-primary"
                type="search"
                placeholder="Search name or department"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
            </span>
          </label>

          <label className="w-full text-xs font-semibold text-slate-700 sm:w-auto">
            Month
            <input
              type="month"
              className="mt-1 block min-h-10 w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-normal text-slate-900 focus:border-primary"
              value={selectedMonth}
              onChange={e => setSelectedMonth(e.target.value)}
            />
          </label>

          <label className="w-full text-xs font-semibold text-slate-700 sm:w-48">
            Department
            <select
              className="mt-1 block min-h-10 w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-normal text-slate-900 focus:border-primary"
              value={deptFilter}
              onChange={e => setDeptFilter(e.target.value)}
            >
              <option value="All">All departments</option>
              {departments.map(value => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>

          {hasFilters && (
            <button
              type="button"
              onClick={() => { setSearchTerm(''); setSelectedMonth(''); setDeptFilter('All'); }}
              className="min-h-10 cursor-pointer rounded border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* 6-Column Scannable Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Personnel</th>
              <th scope="col" className="px-3 py-3 font-semibold">Date</th>
              <th scope="col" className="px-3 py-3 font-semibold">Time logs &amp; hours</th>
              <th scope="col" className="px-3 py-3 font-semibold">Flags &amp; remarks</th>
              <th scope="col" className="px-3 py-3 font-semibold">Attendance</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">DTR review</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {isLoading ? (
              <tr>
                <td colSpan={6} className="p-12 text-center text-slate-600" role="status">
                  Loading attendance records...
                </td>
              </tr>
            ) : records.length ? (
              records.map(record => {
                const totalHrs = (Number(record.total_am) || 0) + (Number(record.total_pm) || 0);
                return (
                  <tr key={record.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link
                        className="whitespace-nowrap font-semibold text-primary hover:underline focus-visible:underline"
                        to={`/staff-dtr?employee_id=${record.employee}&month=${record.date.slice(0, 7)}`}
                      >
                        {record.employee_name}
                      </Link>
                      <div className="mt-0.5 text-[11px] text-slate-600">
                        {record.employee_identifier ? <span className="font-mono">{record.employee_identifier}</span> : null}
                        {record.employee_identifier ? <span className="mx-1.5 text-slate-400">|</span> : null}
                        <span>{record.section_unit || record.department || 'Unassigned'}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums text-slate-900">
                      <div className="font-semibold">{formatLocalDate(record.date)}</div>
                      <div className="font-mono text-[11px] text-slate-500">{record.date}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <div className="font-mono text-[11px] text-slate-800">
                        <span className="font-sans font-semibold text-slate-500">AM </span>
                        {formatTime12(record.am_in)} to {formatTime12(record.am_out)}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-800">
                        <span className="font-sans font-semibold text-slate-500">PM </span>
                        {formatTime12(record.pm_in)} to {formatTime12(record.pm_out)}
                      </div>
                      {totalHrs > 0 && (
                        <div className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                          {totalHrs.toFixed(2)}h total ({formatHours(record.total_am)} AM / {formatHours(record.total_pm)} PM)
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <RecordFlags record={record} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${attendanceBadgeClass(record.status)}`}>
                        {record.attendance || record.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <span className={`inline-flex rounded border px-2.5 py-0.5 text-xs font-semibold ${
                        record.is_dtr_approved
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-amber-300 bg-amber-50 text-amber-900'
                      }`}>
                        {record.is_dtr_approved ? 'Approved' : 'Pending'}
                      </span>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={6} className="px-6 py-14 text-center text-sm text-slate-600">
                  No attendance logs match these filters. Select another month or upload a DTR Excel file.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
