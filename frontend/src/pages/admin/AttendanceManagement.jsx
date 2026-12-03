import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileText, Upload, Users, ClipboardCheck } from 'lucide-react';
import { QUERY_KEYS } from '../../api/queryKeys';
import { useAuth } from '../../context/AuthContext';
import AttendanceImport from '../../features/attendance/components/AttendanceImport';
import AttendanceSummary from '../../features/attendance/components/AttendanceSummary';
import AttendanceLogs from '../../components/features/attendance/AttendanceLogs';
import { usePaginatedList } from '../../hooks/usePaginatedList';
import Pagination from '../../components/common/Pagination';

export default function AttendanceManagement() {
  const { user } = useAuth();
  const isSuperuser = Boolean(user?.is_superuser);
  const canImport = isSuperuser || user?.role === 'HR';
  const canViewSummary = isSuperuser || ['HR', 'ACCOUNTANT', 'SUPERINTENDENT'].includes(user?.role);
  const isPrincipal = user?.role === 'PRINCIPAL';
  const isAccountant = user?.role === 'ACCOUNTANT';

  const [params] = useSearchParams();
  const requestedView = params.get('view');
  const allowedViews = [
    ...(canViewSummary ? ['summary'] : []),
    'records',
    ...(canImport ? ['import', 'mappings'] : []),
  ];
  const defaultView = canViewSummary ? 'summary' : 'records';
  const active = allowedViews.includes(requestedView) ? requestedView : defaultView;

  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState('All');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [year, month] = selectedMonth.split('-');

  const { records, summary, pagination, isLoading, isError, refetch } = usePaginatedList(
    QUERY_KEYS.ATTENDANCE,
    'attendance/',
    { search: searchTerm, department: deptFilter, year, month },
  );

  const tabs = [
    ...(canViewSummary ? [{ id: 'summary', label: 'Cutoff summary', icon: ClipboardCheck }] : []),
    { id: 'records', label: 'Daily logs', icon: FileText },
    ...(canImport
      ? [
          { id: 'import', label: 'Upload DTR Excel', icon: Upload },
          { id: 'mappings', label: 'Biometric IDs', icon: Users },
        ]
      : []),
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-8 [&_:is(button,a,input,select,textarea):focus-visible]:outline-2 [&_:is(button,a,input,select,textarea):focus-visible]:outline-offset-2 [&_:is(button,a,input,select,textarea):focus-visible]:outline-primary">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-primary">
            <FileText size={20} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {isPrincipal ? 'School attendance monitor' : 'Attendance management'}
            </h1>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
              {isPrincipal
                ? 'Read-only CSC Form 48 logs for your assigned school personnel and direct subordinates.'
                : isAccountant
                  ? 'Read-only cutoff DTR approvals and days worked for semi-monthly payroll.'
                  : 'Upload DTR Excel files, check daily logs, and clear monthly DTRs for payroll.'}
            </p>
          </div>
        </div>
        <Link
          to="/staff-dtr"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
        >
          <FileText size={15} aria-hidden="true" />
          {isPrincipal ? 'View school Form 48 DTRs' : 'Open Staff Form 48 DTRs'}
        </Link>
      </header>

      <section className="min-w-0 overflow-hidden rounded-lg border border-slate-300 bg-white shadow-sm" aria-label="Attendance workspace">
        <nav aria-label="Attendance workspace tabs" className="flex overflow-x-auto border-b border-slate-200 bg-slate-50/70 px-3 sm:px-5">
          {tabs.map(({ id, label, icon: Icon }) => (
            <Link
              key={id}
              to={id === defaultView ? '/attendance-management' : `?view=${id}`}
              aria-current={active === id ? 'page' : undefined}
              className={`inline-flex min-h-13 shrink-0 items-center justify-center gap-2 border-b-2 px-3.5 py-3 text-xs font-semibold transition-colors sm:px-4 ${
                active === id
                  ? 'border-primary bg-white text-primary'
                  : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              <Icon size={15} aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>

        {canViewSummary && active === 'summary' && (
          <AttendanceSummary departments={summary.departments || []} />
        )}

        {active === 'records' && (
          <div>
            {isError ? (
              <div role="alert" className="m-5 rounded border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                Could not load attendance records.{' '}
                <button type="button" className="cursor-pointer font-semibold underline" onClick={() => refetch()}>
                  Try again
                </button>
              </div>
            ) : (
              <AttendanceLogs
                records={records}
                summary={summary}
                isLoading={isLoading}
                searchTerm={searchTerm}
                setSearchTerm={setSearchTerm}
                deptFilter={deptFilter}
                setDeptFilter={setDeptFilter}
                selectedMonth={selectedMonth}
                setSelectedMonth={setSelectedMonth}
                departments={summary.departments || []}
                totalCount={pagination.count}
              />
            )}
            <Pagination pagination={pagination} label="attendance records" />
          </div>
        )}

        {canImport && (active === 'import' || active === 'mappings') && (
          <div className="p-4 sm:p-5">
            <AttendanceImport mode={active === 'mappings' ? 'mappings' : 'import'} />
          </div>
        )}
      </section>
    </div>
  );
}
