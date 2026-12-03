import { useSearchParams } from 'react-router-dom';
import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FileText,
  Download,
  AlertCircle,
  Users,
  Search,
  Plus,
  Pencil,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import api from '../../api/axios';
import { QUERY_KEYS } from '../../api/queryKeys';
import { fetchAllPages } from '../../api/pagination';
import { useAuth } from '../../context/AuthContext';
import AccessibleDialog from '../../components/common/AccessibleDialog';
import {
  attendanceBadgeClass,
  formatHours,
  formatLocalDate,
  formatTime12,
  monthNameFromYm,
} from '../../features/attendance/utils/attendanceFormatters';

const fieldClass = 'mt-1.5 block min-h-11 w-full rounded border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-primary focus:bg-white disabled:opacity-50';
const primaryBtn = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded border border-secondary bg-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50';
const secondaryBtn = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

const EMPTY_FORM = {
  id: null,
  date: '',
  am_in: '',
  am_out: '',
  pm_in: '',
  pm_out: '',
  late: '',
  total_am: '',
  total_pm: '',
  ot_ut: '',
  hours_ot_ut: '',
  attendance: '',
  remarks: '',
};

function toTimeInput(value) {
  return value ? String(value).slice(0, 5) : '';
}

const StaffDTRManagement = () => {
  const { user } = useAuth();
  const isSuperuser = Boolean(user?.is_superuser);
  const canEdit = isSuperuser || user?.role === 'HR';
  const canApprove = canEdit || user?.role === 'SUPERINTENDENT';
  const isPrincipal = user?.role === 'PRINCIPAL';

  const [params] = useSearchParams();
  const client = useQueryClient();

  const [selectedMonth, setSelectedMonth] = useState(() =>
    /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('month') || '')
      ? params.get('month')
      : new Date().toISOString().slice(0, 7)
  );
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(() =>
    /^\d+$/.test(params.get('employee_id') || '') ? params.get('employee_id') : ''
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [exportFilename, setExportFilename] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState(EMPTY_FORM);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  const invalidateAttendance = () => {
    for (const key of [
      QUERY_KEYS.ATTENDANCE,
      QUERY_KEYS.ATTENDANCE_SUMMARY,
      QUERY_KEYS.ATTENDANCE_PENDING_QUEUE,
      QUERY_KEYS.DTR_REPORTS,
      QUERY_KEYS.DASHBOARD_OPERATIONS,
      QUERY_KEYS.AUDIT_LOGS,
    ]) {
      client.invalidateQueries({ queryKey: [key] });
    }
  };

  const { data: employees = [], isLoading: employeesLoading } = useQuery({
    queryKey: [QUERY_KEYS.EMPLOYEES, 'dtr-staff'],
    queryFn: ({ signal }) => fetchAllPages('employees/', {}, signal),
  });

  const { data: records = [], isLoading: recordsLoading } = useQuery({
    queryKey: [QUERY_KEYS.ATTENDANCE, selectedMonth, selectedEmployeeId],
    queryFn: ({ signal }) => {
      const [year, month] = selectedMonth.split('-');
      return fetchAllPages('attendance/', { month, year, employee_id: selectedEmployeeId }, signal);
    },
    enabled: Boolean(selectedEmployeeId),
  });

  const { data: reports = [] } = useQuery({
    queryKey: [QUERY_KEYS.DTR_REPORTS, selectedMonth, selectedEmployeeId],
    queryFn: ({ signal }) =>
      api.get('attendance/reports/', { params: { employee_id: selectedEmployeeId, month: selectedMonth }, signal }).then(r => r.data),
    enabled: Boolean(selectedEmployeeId),
  });

  const approveMutation = useMutation({
    mutationFn: () => api.post('attendance/approve_dtr/', { employee_id: selectedEmployeeId, month: selectedMonth }).then(r => r.data),
    onSuccess: data => {
      invalidateAttendance();
      setFeedback({ type: 'info', text: data.message || 'Monthly DTR approved.' });
    },
    onError: error => setFeedback({ type: 'error', text: error.response?.data?.detail || 'DTR approval failed.' }),
  });

  const unapproveMutation = useMutation({
    mutationFn: () =>
      api.post('attendance/unapprove_dtr/', {
        employee_id: selectedEmployeeId,
        month: selectedMonth,
        reason: reopenReason,
      }).then(r => r.data),
    onSuccess: data => {
      invalidateAttendance();
      setReopenOpen(false);
      setReopenReason('');
      setFeedback({ type: 'info', text: data.message || 'DTR reopened for editing.' });
    },
    onError: error => setFeedback({ type: 'error', text: error.response?.data?.detail || 'Could not reopen DTR.' }),
  });

  const saveRecordMutation = useMutation({
    mutationFn: async payload => {
      const body = {
        employee: Number(selectedEmployeeId),
        date: payload.date,
        am_in: payload.am_in || null,
        am_out: payload.am_out || null,
        pm_in: payload.pm_in || null,
        pm_out: payload.pm_out || null,
        late: payload.late === '' ? null : payload.late,
        total_am: payload.total_am === '' ? null : payload.total_am,
        total_pm: payload.total_pm === '' ? null : payload.total_pm,
        ot_ut: payload.ot_ut || '',
        hours_ot_ut: payload.hours_ot_ut === '' ? null : payload.hours_ot_ut,
        attendance: payload.attendance || '',
        remarks: payload.remarks || '',
      };
      if (payload.id) {
        return api.patch(`attendance/${payload.id}/`, body).then(r => r.data);
      }
      return api.post('attendance/', body).then(r => r.data);
    },
    onSuccess: () => {
      invalidateAttendance();
      setEditOpen(false);
      setFeedback({ type: 'info', text: 'Attendance record saved.' });
    },
    onError: error => {
      const data = error.response?.data;
      const msg = data?.detail || (typeof data === 'object' ? Object.values(data).flat().join(' ') : null) || 'Could not save attendance record.';
      setFeedback({ type: 'error', text: msg });
    },
  });

  const deleteRecordMutation = useMutation({
    mutationFn: id => api.delete(`attendance/${id}/`),
    onSuccess: () => {
      invalidateAttendance();
      setEditOpen(false);
      setFeedback({ type: 'info', text: 'Attendance record deleted.' });
    },
    onError: error => setFeedback({ type: 'error', text: error.response?.data?.detail || 'Could not delete record.' }),
  });

  const selectedEmployee = employees.find(e => String(e.id) === String(selectedEmployeeId));
  const latestReport = reports[0] || null;
  const sortedRecords = [...records].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const allApproved = sortedRecords.length > 0 && sortedRecords.every(row => row.is_dtr_approved);
  const anyApproved = sortedRecords.some(row => row.is_dtr_approved);

  const [yearNum] = selectedMonth.split('-');
  const monthLabel = monthNameFromYm(selectedMonth);
  const defaultExportName = selectedEmployee
    ? `DTR_${selectedEmployee.last_name}_${monthLabel}_${yearNum}`
    : `DTR_${selectedMonth}`;

  const filteredEmployees = employees.filter(emp =>
    `${emp.first_name} ${emp.last_name} ${emp.agency_employee_no || ''}`.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (emp.position || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  function openAddModal() {
    setFeedback(null);
    setEditForm({
      ...EMPTY_FORM,
      date: `${selectedMonth}-01`,
    });
    setEditOpen(true);
  }

  function openEditModal(row) {
    setFeedback(null);
    setEditForm({
      id: row.id,
      date: row.date,
      am_in: toTimeInput(row.am_in),
      am_out: toTimeInput(row.am_out),
      pm_in: toTimeInput(row.pm_in),
      pm_out: toTimeInput(row.pm_out),
      late: row.late ?? '',
      total_am: row.total_am ?? '',
      total_pm: row.total_pm ?? '',
      ot_ut: row.ot_ut || '',
      hours_ot_ut: row.hours_ot_ut ?? '',
      attendance: row.attendance || '',
      remarks: row.remarks || '',
    });
    setEditOpen(true);
  }

  const handleDownloadPdf = async cutoff => {
    try {
      if (!selectedEmployeeId) return;
      setDownloading(true);
      setFeedback(null);

      const response = await api.get('attendance/dtr_pdf/', {
        params: { month: selectedMonth, cutoff, employee_id: selectedEmployeeId },
        responseType: 'blob',
      });

      const blob = response.data;
      if (!(blob instanceof Blob) || blob.size === 0) {
        throw new Error('The server returned an empty PDF response.');
      }

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const empName = selectedEmployee ? `${selectedEmployee.last_name}_${selectedEmployee.first_name}` : `Emp_${selectedEmployeeId}`;
      link.setAttribute('download', `DTR_${empName}_${selectedMonth}_Cutoff_${cutoff || 'Full'}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error?.response?.data?.detail || error?.message || 'Unable to generate the Form 48 PDF.',
      });
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadExcel = async () => {
    try {
      if (!selectedEmployeeId) return;
      setDownloading(true);
      setFeedback(null);
      const chosenName = (exportFilename.trim() || latestReport?.filename || defaultExportName).replace(/\.xlsx$/i, '');
      const response = await api.get('attendance/export_excel/', {
        params: { month: selectedMonth, employee_id: selectedEmployeeId, filename: chosenName },
        responseType: 'blob',
      });
      const blob = response.data;
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${chosenName}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error?.response?.data?.detail || 'Unable to export the DTR Excel report.',
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 md:flex-row md:items-center">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-primary">
            <FileText className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {isPrincipal ? 'School staff daily time records' : 'Staff daily time records'}
            </h1>
            <p className="text-xs text-slate-600">
              Civil Service Commission Form No. 48 and monthly DTR Excel report management
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          <label className="text-xs font-semibold text-slate-700">
            DTR month
            <input
              type="month"
              value={selectedMonth}
              onChange={e => { if (e.target.value) setSelectedMonth(e.target.value); }}
              className="mt-1 block min-h-11 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-normal text-slate-800"
            />
          </label>

          {canEdit && selectedEmployeeId && !allApproved && (
            <button type="button" className={secondaryBtn} onClick={openAddModal}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Edit / add day
            </button>
          )}

          {canApprove && (
            <button
              type="button"
              className={primaryBtn}
              disabled={!sortedRecords.length || approveMutation.isPending || allApproved}
              onClick={() => approveMutation.mutate()}
            >
              {approveMutation.isPending ? 'Approving...' : allApproved ? 'DTR approved' : 'Approve monthly DTR'}
            </button>
          )}

          {canEdit && anyApproved && (
            <button
              type="button"
              className={secondaryBtn}
              onClick={() => { setReopenReason(''); setReopenOpen(true); }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reopen DTR
            </button>
          )}

          <button
            type="button"
            disabled={!selectedEmployeeId || downloading}
            onClick={handleDownloadExcel}
            className={secondaryBtn}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export Report (.xlsx)
          </button>

          <div className="dropdown dropdown-end">
            <button
              type="button"
              tabIndex={0}
              disabled={!selectedEmployeeId || downloading}
              className={secondaryBtn}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Form 48 PDF
            </button>
            <ul tabIndex={0} className="dropdown-content menu z-20 mt-2 w-56 rounded-lg border border-slate-300 bg-white p-2 text-xs shadow-lg">
              <li className="menu-title text-xs font-semibold text-slate-500">Choose Form 48 cutoff</li>
              <li><button type="button" onClick={() => handleDownloadPdf('1')} className="py-2 font-medium text-slate-800">1st cutoff (Days 1 to 15)</button></li>
              <li><button type="button" onClick={() => handleDownloadPdf('2')} className="py-2 font-medium text-slate-800">2nd cutoff (Day 16 to end)</button></li>
              <li><button type="button" onClick={() => handleDownloadPdf('split')} className="py-2 font-medium text-slate-800">Split (both cutoffs)</button></li>
              <li><button type="button" onClick={() => handleDownloadPdf('')} className="py-2 font-semibold text-primary">Full month</button></li>
            </ul>
          </div>
        </div>
      </header>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded border p-3.5 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border-red-300 bg-red-50 text-red-800'
              : 'border-blue-300 bg-blue-50 text-slate-900'
          }`}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        {/* Personnel Picker */}
        <aside className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-1" aria-label="Personnel list">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Users className="h-4 w-4 text-primary" aria-hidden="true" />
              Personnel ({filteredEmployees.length})
            </span>
          </div>

          <label className="block">
            <span className="sr-only">Filter personnel by name or ID</span>
            <span className="relative block">
              <Search className="absolute left-3 top-3 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                placeholder="Filter by name or ID"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="block min-h-10 w-full rounded border border-slate-300 bg-slate-50 pl-8 pr-3 text-xs text-slate-900 focus:border-primary focus:bg-white"
              />
            </span>
          </label>

          <div className="max-h-[520px] space-y-1 divide-y divide-slate-100 overflow-y-auto pr-1">
            {employeesLoading ? (
              <div className="py-8 text-center text-xs text-slate-500">Loading personnel list...</div>
            ) : filteredEmployees.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">No matching personnel found.</div>
            ) : (
              filteredEmployees.map(emp => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => {
                    setSelectedEmployeeId(String(emp.id));
                    setExportFilename('');
                    setFeedback(null);
                  }}
                  className={`flex w-full cursor-pointer flex-col gap-0.5 rounded-lg p-2.5 text-left text-xs transition-colors ${
                    String(selectedEmployeeId) === String(emp.id)
                      ? 'border border-blue-200 bg-blue-50 font-bold text-primary'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="font-semibold">{emp.first_name} {emp.last_name}</span>
                  <span className="truncate text-[11px] text-slate-500">
                    {emp.agency_employee_no ? `ID ${emp.agency_employee_no} • ` : ''}{emp.position || 'Staff'}
                  </span>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Right Workspace: Report Information + 12-Column Daily Table */}
        <div className="space-y-4 lg:col-span-3">
          {!selectedEmployeeId ? (
            <div className="space-y-3 rounded-xl border border-dashed border-slate-300 bg-white p-16 text-center text-slate-500">
              <Users className="mx-auto h-12 w-12 stroke-1 text-slate-400" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-700">
                Select an employee from the left panel to inspect their DTR Report Information and daily records.
              </p>
            </div>
          ) : recordsLoading ? (
            <div role="status" className="rounded-xl border border-slate-200 bg-white p-16 text-center text-sm text-slate-600">
              Loading daily time records...
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-slate-300 bg-white shadow-sm">
              {/* Report Information Panel (6 canonical fields) */}
              <div className="border-b border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                  <h2 className="text-sm font-bold text-slate-900">Report Information</h2>
                  <span className="rounded border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-primary">
                    {sortedRecords.length} daily records
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                  <div className="rounded border border-slate-200 bg-white p-2.5">
                    <div className="text-slate-500">Section / Unit</div>
                    <div className="mt-0.5 font-semibold text-slate-900">
                      {latestReport?.section_unit || selectedEmployee?.department || selectedEmployee?.school_name || 'Unassigned'}
                    </div>
                  </div>
                  <div className="rounded border border-slate-200 bg-white p-2.5">
                    <div className="text-slate-500">Employee ID</div>
                    <div className="mt-0.5 font-mono font-semibold text-slate-900">
                      {latestReport?.employee_id || selectedEmployee?.agency_employee_no || `#${selectedEmployee?.id}`}
                    </div>
                  </div>
                  <div className="rounded border border-slate-200 bg-white p-2.5">
                    <div className="text-slate-500">Name</div>
                    <div className="mt-0.5 font-semibold text-slate-900">
                      {latestReport?.employee_name || `${selectedEmployee?.first_name || ''} ${selectedEmployee?.last_name || ''}`.trim()}
                    </div>
                  </div>
                  <div className="rounded border border-slate-200 bg-white p-2.5">
                    <div className="text-slate-500">Month</div>
                    <div className="mt-0.5 font-semibold text-slate-900">{latestReport?.month || monthLabel}</div>
                  </div>
                  <div className="rounded border border-slate-200 bg-white p-2.5">
                    <div className="text-slate-500">Year</div>
                    <div className="mt-0.5 font-mono font-semibold text-slate-900">{latestReport?.year || yearNum}</div>
                  </div>
                  <div className="rounded border border-slate-200 bg-white p-2.5">
                    <label className="block text-slate-500" htmlFor="dtr-export-filename">
                      Filename
                    </label>
                    <input
                      id="dtr-export-filename"
                      type="text"
                      placeholder={latestReport?.filename || defaultExportName}
                      value={exportFilename}
                      onChange={e => setExportFilename(e.target.value)}
                      className="mt-0.5 block w-full rounded border border-slate-300 bg-slate-50 px-2 py-1 font-mono text-xs text-slate-900 focus:border-primary focus:bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* 12-Column Attendance Records Table */}
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
                      <th scope="col" className="px-3 py-3 font-semibold">Date</th>
                      <th scope="col" className="px-2.5 py-3 text-center font-semibold">A.M. In</th>
                      <th scope="col" className="px-2.5 py-3 text-center font-semibold">A.M. Out</th>
                      <th scope="col" className="px-2.5 py-3 text-center font-semibold">P.M. In</th>
                      <th scope="col" className="px-2.5 py-3 text-center font-semibold">P.M. Out</th>
                      <th scope="col" className="px-2.5 py-3 text-right font-semibold">Late</th>
                      <th scope="col" className="px-2.5 py-3 text-right font-semibold">Total A.M.</th>
                      <th scope="col" className="px-2.5 py-3 text-right font-semibold">Total P.M.</th>
                      <th scope="col" className="px-2.5 py-3 text-center font-semibold">OT/UT</th>
                      <th scope="col" className="px-2.5 py-3 text-right font-semibold">Hours OT/UT</th>
                      <th scope="col" className="px-2.5 py-3 font-semibold">Attendance</th>
                      <th scope="col" className="px-2.5 py-3 font-semibold">Remarks</th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">Review</th>
                      {canEdit && <th scope="col" className="px-3 py-3 text-right font-semibold">Edit</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {sortedRecords.length > 0 ? (
                      sortedRecords.map(row => (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-slate-900">
                            <div>{formatLocalDate(row.date)}</div>
                            <div className="font-mono text-[11px] font-normal text-slate-500">{row.date}</div>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-center font-mono">{formatTime12(row.am_in)}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-center font-mono">{formatTime12(row.am_out)}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-center font-mono">{formatTime12(row.pm_in)}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-center font-mono">{formatTime12(row.pm_out)}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums">{formatHours(row.late)}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums">{formatHours(row.total_am)}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums">{formatHours(row.total_pm)}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-center">{row.ot_ut || '--'}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums">{formatHours(row.hours_ot_ut)}</td>
                          <td className="whitespace-nowrap px-2.5 py-2.5">
                            <span className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${attendanceBadgeClass(row.status)}`}>
                              {row.attendance || row.status}
                            </span>
                          </td>
                          <td className="max-w-44 truncate px-2.5 py-2.5 text-slate-700" title={row.remarks}>
                            {row.remarks || '--'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            <span className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${
                              row.is_dtr_approved
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : 'border-amber-300 bg-amber-50 text-amber-900'
                            }`}>
                              {row.is_dtr_approved ? 'Approved' : 'Pending'}
                            </span>
                          </td>
                          {canEdit && (
                            <td className="whitespace-nowrap px-3 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={row.is_dtr_approved}
                                title={row.is_dtr_approved ? 'Reopen the monthly DTR before editing' : `Edit ${row.date}`}
                                aria-label={`Edit attendance for ${row.date}`}
                                onClick={() => openEditModal(row)}
                                className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded border border-slate-300 bg-white px-2 text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Pencil size={13} aria-hidden="true" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={canEdit ? 14 : 13} className="px-6 py-14 text-center text-sm text-slate-600">
                          No attendance records found for {monthLabel} {yearNum}.
                          {canEdit ? ' Upload a DTR Excel report or click "Edit / add day" above.' : ''}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Attendance Dialog */}
      <AccessibleDialog
        open={editOpen}
        onClose={() => { if (!saveRecordMutation.isPending) setEditOpen(false); }}
        labelledBy="edit-attendance-title"
        describedBy="edit-attendance-desc"
        className="w-full max-w-2xl rounded-lg border border-slate-300 bg-white p-6 shadow-xl"
      >
        <form
          onSubmit={e => {
            e.preventDefault();
            saveRecordMutation.mutate(editForm);
          }}
          className="space-y-4"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h3 id="edit-attendance-title" className="text-base font-bold text-slate-900">
                {editForm.id ? `Edit attendance (${editForm.date})` : 'Add daily attendance record'}
              </h3>
              <p id="edit-attendance-desc" className="mt-0.5 text-xs text-slate-600">
                Leave Late, Total A.M./P.M., OT/UT, or Attendance blank to auto-calculate from DepEd official hours (8:00 AM to 12:00 PM and 1:00 PM to 5:00 PM).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-xs font-semibold text-slate-700">
              Date
              <input
                type="date"
                required
                disabled={Boolean(editForm.id)}
                className={fieldClass}
                value={editForm.date}
                onChange={e => setEditForm({ ...editForm, date: e.target.value })}
              />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Attendance label
              <input
                type="text"
                maxLength={50}
                placeholder="Auto (e.g. Present, Late, OB)"
                className={fieldClass}
                value={editForm.attendance}
                onChange={e => setEditForm({ ...editForm, attendance: e.target.value })}
              />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              OT / UT type
              <select
                className={fieldClass}
                value={editForm.ot_ut}
                onChange={e => setEditForm({ ...editForm, ot_ut: e.target.value })}
              >
                <option value="">Auto</option>
                <option value="OT">OT (Overtime)</option>
                <option value="UT">UT (Undertime)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['am_in', 'A.M. In'],
              ['am_out', 'A.M. Out'],
              ['pm_in', 'P.M. In'],
              ['pm_out', 'P.M. Out'],
            ].map(([field, label]) => (
              <label key={field} className="text-xs font-semibold text-slate-700">
                {label}
                <input
                  type="time"
                  className={fieldClass}
                  value={editForm[field]}
                  onChange={e => setEditForm({ ...editForm, [field]: e.target.value })}
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['late', 'Late (hrs)'],
              ['total_am', 'Total A.M. (hrs)'],
              ['total_pm', 'Total P.M. (hrs)'],
              ['hours_ot_ut', 'Hours of OT/UT'],
            ].map(([field, label]) => (
              <label key={field} className="text-xs font-semibold text-slate-700">
                {label}
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Auto"
                  className={fieldClass}
                  value={editForm[field]}
                  onChange={e => setEditForm({ ...editForm, [field]: e.target.value })}
                />
              </label>
            ))}
          </div>

          <label className="block text-xs font-semibold text-slate-700">
            Remarks
            <textarea
              rows={2}
              placeholder="Optional travel order, leave reference, or machine note"
              className="mt-1.5 block w-full rounded border border-slate-300 bg-slate-50 p-2.5 text-xs text-slate-900 focus:border-primary focus:bg-white"
              value={editForm.remarks}
              onChange={e => setEditForm({ ...editForm, remarks: e.target.value })}
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
            <div>
              {editForm.id && (
                <button
                  type="button"
                  disabled={deleteRecordMutation.isPending}
                  onClick={() => deleteRecordMutation.mutate(editForm.id)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                >
                  <Trash2 size={14} aria-hidden="true" />
                  Delete day
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditOpen(false)} className={secondaryBtn}>
                Cancel
              </button>
              <button type="submit" disabled={saveRecordMutation.isPending} className={primaryBtn}>
                {saveRecordMutation.isPending ? 'Saving...' : 'Save attendance'}
              </button>
            </div>
          </div>
        </form>
      </AccessibleDialog>

      {/* Reopen DTR Dialog */}
      <AccessibleDialog
        open={reopenOpen}
        onClose={() => { if (!unapproveMutation.isPending) setReopenOpen(false); }}
        labelledBy="staff-reopen-title"
        describedBy="staff-reopen-desc"
        className="w-full max-w-md rounded-lg border border-slate-300 bg-white p-6 shadow-xl"
      >
        <form
          onSubmit={e => {
            e.preventDefault();
            unapproveMutation.mutate();
          }}
          className="space-y-4"
        >
          <h3 id="staff-reopen-title" className="text-base font-bold text-slate-900">
            Reopen approved DTR ({selectedMonth})
          </h3>
          <p id="staff-reopen-desc" className="text-xs leading-relaxed text-slate-600">
            Provide the reason for reopening this employee&apos;s DTR. Reopening is logged in Activity Logs and is blocked once semi-monthly payroll is approved or released.
          </p>
          <label className="block text-xs font-semibold text-slate-700">
            Reason
            <textarea
              required
              rows={3}
              maxLength={300}
              placeholder="Explain why this DTR needs adjustment"
              className="mt-1.5 block w-full rounded border border-slate-300 bg-slate-50 p-2.5 text-xs text-slate-900 focus:border-primary focus:bg-white"
              value={reopenReason}
              onChange={e => setReopenReason(e.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setReopenOpen(false)} className={secondaryBtn}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={unapproveMutation.isPending || !reopenReason.trim()}
              className={primaryBtn}
            >
              {unapproveMutation.isPending ? 'Reopening...' : 'Confirm reopen'}
            </button>
          </div>
        </form>
      </AccessibleDialog>
    </div>
  );
};

export default StaffDTRManagement;
