import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  Upload,
  AlertCircle,
  CheckCircle2,
  Search,
  Link2,
  FileSpreadsheet,
  X,
  RefreshCw,
  SlidersHorizontal,
  ArrowRight,
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../../api/axios';
import { fetchAllPages } from '../../../api/pagination';
import { QUERY_KEYS } from '../../../api/queryKeys';
import Pagination from '../../../components/common/Pagination';
import { attendanceBadgeClass, formatHours, formatTime12, monthNameFromYm } from '../utils/attendanceFormatters';

const fieldClass = 'mt-1 block min-h-10 w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-normal text-slate-900 focus:border-primary disabled:opacity-50';
const primaryButtonClass = 'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded border border-secondary bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButtonClass = 'inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function PreviewFlags({ row }) {
  const flags = [];
  if (Number(row.late) > 0) {
    flags.push({ key: 'late', label: `Late ${formatHours(row.late)}h`, tone: 'border-amber-300 bg-amber-50 text-amber-900' });
  }
  if (row.ot_ut && Number(row.hours_ot_ut) > 0) {
    const isOt = String(row.ot_ut).toUpperCase() === 'OT';
    flags.push({
      key: 'otut',
      label: `${row.ot_ut} ${isOt ? '+' : '-'}${formatHours(row.hours_ot_ut)}h`,
      tone: isOt ? 'border-blue-200 bg-blue-50 text-primary' : 'border-amber-300 bg-amber-50 text-amber-900',
    });
  }
  if (!flags.length && !row.remarks) return <span className="text-slate-500">Clean</span>;
  return (
    <div className="space-y-1">
      {flags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {flags.map(f => (
            <span key={f.key} className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${f.tone}`}>
              {f.label}
            </span>
          ))}
        </div>
      )}
      {row.remarks && <p className="max-w-44 truncate text-[11px] text-slate-600" title={row.remarks}>{row.remarks}</p>}
    </div>
  );
}

export default function AttendanceImport({ mode = 'import' }) {
  const client = useQueryClient();
  const fileInputRef = useRef(null);

  const [file, setFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [message, setMessage] = useState('');
  const [isErrorMsg, setIsErrorMsg] = useState(false);
  const [busy, setBusy] = useState(false);

  const [showFallback, setShowFallback] = useState(false);
  const [fallback, setFallback] = useState({ employee_record: '', section_unit: '', period: '' });
  const [rowFilter, setRowFilter] = useState('all');
  const [previewPage, setPreviewPage] = useState(1);

  const [mapping, setMapping] = useState({ source_id: '', biometric_id: '', employee_id: '' });
  const [quickLinks, setQuickLinks] = useState({});
  const showMappings = mode === 'mappings';
  const [mappingSearch, setMappingSearch] = useState('');
  const [mappingPageState, setMappingPageState] = useState({ key: '', page: 1 });

  const { data: employees = [], isError: employeeError } = useQuery({
    queryKey: [QUERY_KEYS.EMPLOYEES, 'attendance-import'],
    queryFn: ({ signal }) => fetchAllPages('employees/', {}, signal),
  });

  const { data: mappings = [], isLoading: mappingsLoading, isError: mappingsError } = useQuery({
    queryKey: [QUERY_KEYS.BIOMETRIC_MAPPINGS],
    queryFn: () => api.get('attendance/biometric_mappings/').then(r => r.data),
    enabled: showMappings,
  });

  async function downloadTemplate(fileType = 'xlsx') {
    try {
      const { data } = await api.get('attendance/import_template/', { responseType: 'blob', params: { file_type: fileType } });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `dtr-report-template.${fileType}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setIsErrorMsg(true);
      setMessage('Template download failed. Try again.');
    }
  }

  function appendFallback(form, override = fallback) {
    if (override.employee_record) form.append('employee_record', override.employee_record);
    if (override.section_unit.trim()) form.append('section_unit', override.section_unit.trim());
    if (override.period) {
      const [yr] = override.period.split('-');
      form.append('month', monthNameFromYm(override.period));
      form.append('year', yr);
    }
  }

  async function runPreview(targetFile, overrideFallback = fallback) {
    if (!targetFile) return;
    setBusy(true);
    setMessage('');
    setIsErrorMsg(false);
    setImportResult(null);
    try {
      const form = new FormData();
      form.append('file', targetFile);
      appendFallback(form, overrideFallback);
      const { data } = await api.post('attendance/import_preview/', form);
      setPreview(data);
      setRowFilter('all');
      setPreviewPage(1);
    } catch (error) {
      setIsErrorMsg(true);
      if (error.response?.data?.errors) {
        setPreview(error.response.data);
      } else {
        setPreview(null);
      }
      setMessage(error.response?.data?.detail || 'Could not read that file. Check the DTR report format and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmImport() {
    if (!file || !preview?.preview_token) return;
    setBusy(true);
    setMessage('');
    setIsErrorMsg(false);
    try {
      const form = new FormData();
      form.append('file', file);
      appendFallback(form);
      form.append('preview_token', preview.preview_token);
      const { data } = await api.post('attendance/import_commit/', form);
      setImportResult({
        filename: file.name,
        alreadyImported: Boolean(data.already_imported),
        newDays: data.new_days || 0,
        updatedDays: data.updated_days || 0,
        duplicates: data.duplicates || 0,
        skippedRows: data.skipped_rows || 0,
        reports: data.reports || preview.reports || [],
      });
      setPreview(null);
      setFile(null);
      setShowFallback(false);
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
    } catch (error) {
      setIsErrorMsg(true);
      if (error.response?.data?.errors) setPreview(error.response.data);
      setMessage(error.response?.data?.detail || 'Import failed. Preview the file again.');
    } finally {
      setBusy(false);
    }
  }

  function handleSelectedFile(chosen) {
    if (!chosen) return;
    setFile(chosen);
    setPreview(null);
    setImportResult(null);
    setMessage('');
    runPreview(chosen);
  }

  function resetUpload() {
    setFile(null);
    setPreview(null);
    setImportResult(null);
    setMessage('');
    setIsErrorMsg(false);
    setShowFallback(false);
    setFallback({ employee_record: '', section_unit: '', period: '' });
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function quickLinkEmployee(item) {
    const selectedEmpId = quickLinks[item.employee_id];
    if (!selectedEmpId) return;
    setBusy(true);
    setMessage('');
    setIsErrorMsg(false);
    try {
      await api.post('attendance/biometric_mappings/', {
        source_id: item.section_unit || 'DEFAULT',
        biometric_id: item.employee_id,
        employee_id: selectedEmpId,
      });
      client.invalidateQueries({ queryKey: [QUERY_KEYS.BIOMETRIC_MAPPINGS] });
      await runPreview(file);
    } catch (error) {
      setIsErrorMsg(true);
      setMessage(error.response?.data?.detail || 'Could not link biometric ID.');
      setBusy(false);
    }
  }

  async function saveMapping(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setIsErrorMsg(false);
    try {
      await api.post('attendance/biometric_mappings/', mapping);
      client.invalidateQueries({ queryKey: [QUERY_KEYS.BIOMETRIC_MAPPINGS] });
      setPreview(null);
      setMapping({ source_id: '', biometric_id: '', employee_id: '' });
      setMessage('Biometric ID linked.');
    } catch (error) {
      setIsErrorMsg(true);
      setMessage(error.response?.data?.detail || 'Could not save mapping.');
    } finally {
      setBusy(false);
    }
  }

  const allPreviewRows = useMemo(() => preview?.rows || [], [preview]);
  const filteredPreviewRows = useMemo(() => {
    if (rowFilter === 'all') return allPreviewRows;
    return allPreviewRows.filter(row => row.change === rowFilter);
  }, [allPreviewRows, rowFilter]);

  if (showMappings) {
    const filteredMappings = mappings.filter(item =>
      `${item.source_id} ${item.biometric_id} ${item.employee__last_name} ${item.employee__first_name}`
        .toLowerCase()
        .includes(mappingSearch.toLowerCase())
    );
    const MAPPING_PAGE_SIZE = 10;
    const mPage = mappingPageState.key === mappingSearch ? mappingPageState.page : 1;
    const mTotalPages = Math.max(1, Math.ceil(filteredMappings.length / MAPPING_PAGE_SIZE));
    const safeMappingPage = Math.min(mPage, mTotalPages);
    const pagedMappings = filteredMappings.slice((safeMappingPage - 1) * MAPPING_PAGE_SIZE, safeMappingPage * MAPPING_PAGE_SIZE);
    const mappingPagination = {
      page: safeMappingPage,
      count: filteredMappings.length,
      pageSize: MAPPING_PAGE_SIZE,
      hasPrevious: safeMappingPage > 1,
      hasNext: safeMappingPage < mTotalPages,
      isFetching: mappingsLoading,
      isError: mappingsError,
      retry: () => client.invalidateQueries({ queryKey: [QUERY_KEYS.BIOMETRIC_MAPPINGS] }),
      setPage: nextPage => setMappingPageState({ key: mappingSearch, page: nextPage }),
    };

    return (
      <section className="space-y-5" aria-labelledby="mapping-heading">
        <div className="border-b border-slate-200 pb-4">
          <h2 id="mapping-heading" className="text-base font-bold text-slate-900">Biometric ID links</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Only needed when a biometric machine uses a different ID than an employee&apos;s DepEd Agency Employee No. You can also link unmatched IDs directly while previewing an upload.
          </p>
        </div>

        <form onSubmit={saveMapping} className="rounded-lg border border-slate-300 bg-slate-50 p-4">
          <div className="grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)_auto]">
            <label className="min-w-0 text-xs font-semibold text-slate-700">
              Biometric ID
              <input
                required
                placeholder="e.g. 0042"
                maxLength={100}
                className={fieldClass}
                value={mapping.biometric_id}
                onChange={e => setMapping({ ...mapping, biometric_id: e.target.value })}
              />
            </label>
            <label className="min-w-0 text-xs font-semibold text-slate-700">
              Personnel record
              <select
                required
                className={fieldClass}
                value={mapping.employee_id}
                onChange={e => setMapping({ ...mapping, employee_id: e.target.value })}
              >
                <option value="">Select employee</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.last_name}, {emp.first_name} ({emp.agency_employee_no || `#${emp.id}`})
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-0 text-xs font-semibold text-slate-700">
              Section / unit (optional)
              <input
                placeholder="Default"
                maxLength={100}
                className={fieldClass}
                value={mapping.source_id}
                onChange={e => setMapping({ ...mapping, source_id: e.target.value })}
              />
            </label>
            <button className={primaryButtonClass} disabled={busy || employeeError}>
              <Link2 size={14} aria-hidden="true" />
              {busy ? 'Linking...' : 'Link ID'}
            </button>
          </div>
        </form>

        {message && (
          <p role={isErrorMsg ? 'alert' : 'status'} className={`rounded border p-3 text-xs font-medium ${isErrorMsg ? 'border-red-300 bg-red-50 text-red-800' : 'border-blue-300 bg-blue-50 text-slate-900'}`}>
            {message}
          </p>
        )}
        {(employeeError || mappingsError) && (
          <p role="alert" className="text-xs font-medium text-red-800">Could not load mapping records. Refresh to try again.</p>
        )}

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-xs font-semibold text-slate-700">
              Linked biometric IDs <span className="font-mono text-slate-500">({filteredMappings.length})</span>
            </h3>
            <label className="relative block w-full sm:w-64">
              <span className="sr-only">Search biometric mappings</span>
              <Search size={14} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                className="block min-h-10 w-full rounded border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-primary"
                placeholder="Search ID, section, or name"
                value={mappingSearch}
                onChange={e => setMappingSearch(e.target.value)}
              />
            </label>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">Biometric ID</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Linked personnel</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Section / device</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {mappingsLoading ? (
                  <tr><td colSpan={3} className="py-10 text-center text-slate-600">Loading mappings...</td></tr>
                ) : pagedMappings.length > 0 ? (
                  pagedMappings.map(item => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">{item.biometric_id}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{item.employee__last_name}, {item.employee__first_name}</td>
                      <td className="px-4 py-3 text-slate-600">{item.source_id}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="px-4 py-12 text-center text-slate-600">
                      No custom biometric ID links yet. Employees matching their Agency Employee No. do not need one.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <Pagination pagination={mappingPagination} label="biometric ID links" />
          </div>
        </div>
      </section>
    );
  }

  // Step calculation: 1 = Upload, 2 = Review & resolve, 3 = Complete
  const step = importResult ? 3 : file ? 2 : 1;
  const totalActionable = (preview?.new_days || 0) + (preview?.updated_days || 0);
  const PREVIEW_PAGE_SIZE = 10;
  const previewTotalPages = Math.max(1, Math.ceil(filteredPreviewRows.length / PREVIEW_PAGE_SIZE));
  const safePreviewPage = Math.min(previewPage, previewTotalPages);
  const pagedPreviewRows = filteredPreviewRows.slice((safePreviewPage - 1) * PREVIEW_PAGE_SIZE, safePreviewPage * PREVIEW_PAGE_SIZE);
  const previewPagination = {
    page: safePreviewPage,
    count: filteredPreviewRows.length,
    pageSize: PREVIEW_PAGE_SIZE,
    hasPrevious: safePreviewPage > 1,
    hasNext: safePreviewPage < previewTotalPages,
    isFetching: busy,
    isError: false,
    retry: () => {},
    setPage: setPreviewPage,
  };
  const fileExt = file?.name?.split('.').pop()?.toUpperCase() || '';

  return (
    <section className="space-y-5" aria-labelledby="import-heading">
      {/* Hidden shared file input for dropzone & Replace button */}
      <input
        ref={fileInputRef}
        id="dtr-file-upload"
        type="file"
        accept=".xlsx,.xls,.csv"
        disabled={busy}
        className="sr-only"
        onChange={event => {
          const chosen = event.target.files?.[0];
          if (chosen) handleSelectedFile(chosen);
        }}
      />

      {/* Top Header + Templates */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 id="import-heading" className="text-base font-bold text-slate-900">Upload DTR Excel or CSV</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Drop a biometric DTR export to validate automatically, resolve any unmatched IDs, and import.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondaryButtonClass} onClick={() => downloadTemplate('xlsx')}>
            <Download size={14} aria-hidden="true" /> Excel template
          </button>
          <button type="button" className={secondaryButtonClass} onClick={() => downloadTemplate('csv')}>
            <Download size={14} aria-hidden="true" /> CSV template
          </button>
        </div>
      </div>

      {/* 3-Step Workflow Bar */}
      <ol className="grid grid-cols-3 gap-2" aria-label="Import progress">
        {[
          [1, 'Upload file'],
          [2, 'Review & resolve'],
          [3, 'Complete'],
        ].map(([num, title]) => {
          const isDone = step > num || (step === 3 && num === 3);
          const isCurrent = step === num && num !== 3;
          return (
            <li
              key={num}
              className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold ${
                isDone
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : isCurrent
                    ? 'border-primary bg-blue-50 text-primary'
                    : 'border-slate-200 bg-slate-50 text-slate-500'
              }`}
            >
              <span
                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
                  isDone
                    ? 'bg-emerald-600 text-white'
                    : isCurrent
                      ? 'bg-primary text-white'
                      : 'bg-slate-200 text-slate-600'
                }`}
              >
                {isDone ? '✓' : num}
              </span>
              <span className="truncate">{title}</span>
            </li>
          );
        })}
      </ol>

      {/* STEP 1: Drag-and-Drop Zone */}
      {step === 1 && (
        <div className="space-y-4">
          <label
            htmlFor="dtr-file-upload"
            onDragOver={event => {
              event.preventDefault();
              if (!busy) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => {
              event.preventDefault();
              setDragging(false);
              if (busy) return;
              const dropped = event.dataTransfer.files?.[0];
              if (dropped) handleSelectedFile(dropped);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2 ${
              dragging
                ? 'border-primary bg-blue-50/80'
                : 'border-slate-300 bg-slate-50/70 hover:border-primary/70 hover:bg-blue-50/30'
            }`}
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-blue-200 bg-white text-primary shadow-xs">
              <FileSpreadsheet size={22} aria-hidden="true" />
            </div>
            <p className="mt-4 text-sm font-bold text-slate-900">
              {dragging ? 'Release to validate this DTR file' : 'Drop your biometric DTR file here, or click to browse'}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Validation starts automatically once selected. Nothing is saved until you confirm.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2 text-[11px] font-semibold text-slate-600">
              <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5">.xlsx / .xls</span>
              <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5">.csv</span>
              <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5">Single or multi-sheet</span>
              <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5">Up to 5 MB</span>
            </div>
          </label>

          {message && (
            <div role="alert" className="flex items-start gap-2.5 rounded border border-red-300 bg-red-50 p-3.5 text-xs font-medium text-red-800">
              <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>{message}</span>
            </div>
          )}

          {/* Quiet 3-column operational hints */}
          <div className="grid gap-3 border-t border-slate-200 pt-4 text-xs text-slate-600 sm:grid-cols-3">
            <div>
              <p className="font-semibold text-slate-800">Automatic ID matching</p>
              <p className="mt-0.5">Matches DepEd Agency Employee No. or linked biometric IDs. Unmatched IDs can be linked inline.</p>
            </div>
            <div>
              <p className="font-semibold text-slate-800">Auto-computed hours</p>
              <p className="mt-0.5">Blank Late, Total A.M./P.M., and OT/UT cells compute from 8:00 AM-12:00 PM and 1:00 PM-5:00 PM.</p>
            </div>
            <div>
              <p className="font-semibold text-slate-800">Safe re-uploads</p>
              <p className="mt-0.5">Unapproved days update cleanly; approved monthly DTRs remain locked against overwrites.</p>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: Collapsed File Bar + Review & Resolve Workspace */}
      {step === 2 && (
        <div className="space-y-4">
          {/* Compact Selected-File Pill Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-300 bg-slate-50 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-white text-primary">
                <FileSpreadsheet size={18} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-xs font-bold text-slate-900">{file?.name}</p>
                  {fileExt && (
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                      {fileExt}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 tabular-nums">
                  {formatBytes(file?.size)} {busy ? '| Validating file...' : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowFallback(prev => !prev)}
                className={secondaryButtonClass}
              >
                <SlidersHorizontal size={13} aria-hidden="true" />
                {showFallback ? 'Hide overrides' : 'Override employee / month'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className={secondaryButtonClass}
              >
                <RefreshCw size={13} aria-hidden="true" />
                Replace file
              </button>
              <button
                type="button"
                disabled={busy}
                aria-label="Remove selected file"
                onClick={resetUpload}
                className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Optional Fallback Override Drawer (for table-only Excel exports) */}
          {showFallback && (
            <form
              onSubmit={e => {
                e.preventDefault();
                runPreview(file, fallback);
              }}
              className="rounded-lg border border-slate-300 bg-white p-4"
            >
              <p className="text-xs font-semibold text-slate-800">
                Fallback report details (only used when the sheet omits top Employee ID, Section, or Month cells)
              </p>
              <div className="mt-3 grid items-end gap-3 sm:grid-cols-4">
                <label className="text-xs font-semibold text-slate-700">
                  Personnel
                  <select
                    className={fieldClass}
                    value={fallback.employee_record}
                    onChange={e => setFallback({ ...fallback, employee_record: e.target.value })}
                  >
                    <option value="">Read from file</option>
                    {employees.map(emp => (
                      <option key={emp.id} value={emp.id}>
                        {emp.last_name}, {emp.first_name} ({emp.agency_employee_no || `#${emp.id}`})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Section / unit
                  <input
                    type="text"
                    placeholder="Optional"
                    className={fieldClass}
                    value={fallback.section_unit}
                    onChange={e => setFallback({ ...fallback, section_unit: e.target.value })}
                  />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Month &amp; year
                  <input
                    type="month"
                    className={fieldClass}
                    value={fallback.period}
                    onChange={e => setFallback({ ...fallback, period: e.target.value })}
                  />
                </label>
                <button type="submit" disabled={busy} className={primaryButtonClass}>
                  Apply &amp; re-validate
                </button>
              </div>
            </form>
          )}

          {busy && !preview && (
            <div role="status" className="rounded-lg border border-slate-200 bg-white p-10 text-center text-xs font-medium text-slate-600">
              Reading worksheets and validating attendance logs...
            </div>
          )}

          {message && (
            <div role={isErrorMsg ? 'alert' : 'status'} className={`flex items-start gap-2.5 rounded border p-3.5 text-xs font-medium ${isErrorMsg ? 'border-red-300 bg-red-50 text-red-800' : 'border-blue-300 bg-blue-50 text-slate-900'}`}>
              <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>{message}</span>
            </div>
          )}

          {preview && (
            <>
              {/* Readiness & Primary Confirm Bar */}
              <div className={`flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between ${
                preview.can_import
                  ? 'border-emerald-300 bg-emerald-50/60'
                  : 'border-red-300 bg-red-50/60'
              }`}>
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {preview.can_import
                      ? totalActionable > 0
                        ? `Ready to import ${totalActionable} ${totalActionable === 1 ? 'day' : 'days'}`
                        : 'All days in this file already match existing records'
                      : `${preview.errors?.length || 0} blocking ${preview.errors?.length === 1 ? 'issue' : 'issues'} must be resolved`}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-700 tabular-nums">
                    {preview.new_days || 0} new | {preview.updated_days || 0} updates | {preview.duplicates || 0} unchanged | {preview.skipped_rows || 0} blank/rest rows skipped
                  </p>
                </div>

                <button
                  type="button"
                  className={primaryButtonClass}
                  disabled={busy || !preview.can_import || !preview.preview_token}
                  onClick={confirmImport}
                >
                  <CheckCircle2 size={15} aria-hidden="true" />
                  {busy ? 'Importing...' : `Confirm import (${totalActionable} days)`}
                </button>
              </div>

              {/* Inline Unmatched Biometric ID Linker */}
              {preview.unmatched_ids?.length > 0 && (
                <div className="space-y-3 rounded-lg border border-blue-300 bg-blue-50/70 p-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Link unmatched biometric IDs</h3>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Select the matching personnel record below to connect the ID and re-validate this file automatically.
                    </p>
                  </div>
                  <div className="space-y-2">
                    {preview.unmatched_ids.map(item => (
                      <div key={item.employee_id} className="flex flex-wrap items-center gap-2 rounded border border-slate-200 bg-white p-2.5 text-xs">
                        <span className="font-mono font-semibold text-slate-900">{item.employee_id}</span>
                        {item.employee_name && <span className="text-slate-600">({item.employee_name})</span>}
                        <select
                          aria-label={`Select employee for biometric ID ${item.employee_id}`}
                          className="min-h-9 min-w-48 flex-1 rounded border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs text-slate-900"
                          value={quickLinks[item.employee_id] || ''}
                          onChange={e => setQuickLinks({ ...quickLinks, [item.employee_id]: e.target.value })}
                        >
                          <option value="">Select personnel...</option>
                          {employees.map(emp => (
                            <option key={emp.id} value={emp.id}>
                              {emp.last_name}, {emp.first_name} ({emp.agency_employee_no || `#${emp.id}`})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busy || !quickLinks[item.employee_id]}
                          onClick={() => quickLinkEmployee(item)}
                          className={primaryButtonClass}
                        >
                          Link &amp; re-validate
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {preview.errors?.length > 0 && (
                <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-red-900" role="alert">
                  <p className="flex items-center gap-2 text-xs font-bold">
                    <AlertCircle size={15} aria-hidden="true" /> Blocking errors
                  </p>
                  <ul className="mt-2 max-h-40 list-disc overflow-auto pl-5 text-xs">
                    {preview.errors.map((error, i) => (
                      <li key={i}>
                        {error.sheet ? `${error.sheet} ` : ''}{error.row ? `(Row ${error.row}): ` : ''}{error.detail}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {preview.warnings?.length > 0 && (
                <details className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
                  <summary className="cursor-pointer text-xs font-semibold text-amber-950">
                    {preview.warnings.length} incomplete {preview.warnings.length === 1 ? 'day' : 'days'} flagged for HR review
                  </summary>
                  <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs text-amber-950">
                    {preview.warnings.map((warning, i) => (
                      <li key={i}>{warning.employee} ({warning.date}): {warning.detail}</li>
                    ))}
                  </ul>
                </details>
              )}

              {/* Detected Report Info Cards */}
              {preview.reports?.length > 0 && (
                <div className="grid gap-3 md:grid-cols-2">
                  {preview.reports.map((rep, idx) => (
                    <div key={idx} className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{rep.employee_name}</span>
                        <span className="font-mono text-slate-600">{rep.employee_id || '--'}</span>
                      </div>
                      <p className="mt-1 text-slate-600">
                        {rep.section_unit || 'No section'} | {rep.month} {rep.year} | <span className="font-mono">{rep.filename}</span>
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Filterable, Paginated Preview Table */}
              {allPreviewRows.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter preview rows">
                    {[
                      ['all', 'All rows', allPreviewRows.length],
                      ['new', 'New', preview.new_days || 0],
                      ['update', 'Updates', preview.updated_days || 0],
                      ['same', 'Unchanged', preview.duplicates || 0],
                    ].map(([key, label, count]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={rowFilter === key}
                        onClick={() => { setRowFilter(key); setPreviewPage(1); }}
                        className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded border px-3 py-1 text-xs font-semibold transition-colors ${
                          rowFilter === key
                            ? 'border-primary bg-primary text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{label}</span>
                        <span className={`rounded px-1.5 py-0.5 text-[11px] tabular-nums ${
                          rowFilter === key ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                        }`}>
                          {count}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="overflow-hidden rounded-lg border border-slate-300 bg-white">
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
                          <tr>
                            <th scope="col" className="px-3 py-2.5 font-semibold">Action</th>
                            <th scope="col" className="px-3 py-2.5 font-semibold">Employee &amp; date</th>
                            <th scope="col" className="px-3 py-2.5 font-semibold">Time logs</th>
                            <th scope="col" className="px-3 py-2.5 text-right font-semibold">AM / PM hrs</th>
                            <th scope="col" className="px-3 py-2.5 font-semibold">Flags &amp; remarks</th>
                            <th scope="col" className="px-3 py-2.5 font-semibold">Attendance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {pagedPreviewRows.length > 0 ? (
                            pagedPreviewRows.map((row, i) => (
                              <tr key={`${row.date}-${row.employee}-${i}`} className="hover:bg-slate-50">
                                <td className="whitespace-nowrap px-3 py-2.5">
                                  <span className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                                    row.change === 'new'
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                      : row.change === 'update'
                                        ? 'border-blue-300 bg-blue-50 text-primary'
                                        : 'border-slate-300 bg-slate-100 text-slate-700'
                                  }`}>
                                    {row.change}
                                  </span>
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5">
                                  <div className="font-semibold text-slate-900">{row.employee}</div>
                                  <div className="font-mono text-[11px] text-slate-500">{row.date}</div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-slate-800">
                                  <div>AM {formatTime12(row.am_in)} - {formatTime12(row.am_out)}</div>
                                  <div>PM {formatTime12(row.pm_in)} - {formatTime12(row.pm_out)}</div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-800">
                                  {formatHours(row.total_am)} / {formatHours(row.total_pm)}
                                </td>
                                <td className="px-3 py-2.5">
                                  <PreviewFlags row={row} />
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5">
                                  <span className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${attendanceBadgeClass(row.status)}`}>
                                    {row.attendance}
                                  </span>
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={6} className="px-4 py-10 text-center text-slate-600">
                                No rows match this filter.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    <Pagination pagination={previewPagination} label="validated days" />
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* STEP 3: Dedicated Import Complete Panel */}
      {step === 3 && importResult && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50/50 p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                <CheckCircle2 size={20} aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-slate-900">
                  {importResult.alreadyImported ? 'File already imported' : 'DTR import complete'}
                </h3>
                <p className="text-xs text-slate-700">
                  <span className="font-mono font-semibold">{importResult.filename}</span>
                  {importResult.alreadyImported
                    ? ' matched an earlier import with no new changes.'
                    : ' has been saved. Imported days remain pending until monthly DTR approval.'}
                </p>
                <dl className="flex flex-wrap gap-3 pt-2 text-xs tabular-nums">
                  <div className="rounded border border-emerald-200 bg-white px-3 py-1.5">
                    <dt className="text-[11px] text-slate-500">New days</dt>
                    <dd className="font-bold text-emerald-800">{importResult.newDays}</dd>
                  </div>
                  <div className="rounded border border-blue-200 bg-white px-3 py-1.5">
                    <dt className="text-[11px] text-slate-500">Updated</dt>
                    <dd className="font-bold text-primary">{importResult.updatedDays}</dd>
                  </div>
                  <div className="rounded border border-slate-200 bg-white px-3 py-1.5">
                    <dt className="text-[11px] text-slate-500">Unchanged</dt>
                    <dd className="font-bold text-slate-700">{importResult.duplicates}</dd>
                  </div>
                  <div className="rounded border border-slate-200 bg-white px-3 py-1.5">
                    <dt className="text-[11px] text-slate-500">Skipped blank/rest</dt>
                    <dd className="font-bold text-slate-700">{importResult.skippedRows}</dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-emerald-200 pt-4">
            <Link to="/attendance-management" className={primaryButtonClass}>
              Review &amp; approve in Cutoff summary
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <Link to="?view=records" className={secondaryButtonClass}>
              View Daily logs
            </Link>
            <button type="button" onClick={resetUpload} className={secondaryButtonClass}>
              <Upload size={14} aria-hidden="true" />
              Upload another file
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
