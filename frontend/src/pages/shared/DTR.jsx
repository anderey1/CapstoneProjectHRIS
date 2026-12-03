import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileText, AlertCircle } from 'lucide-react';
import api from '../../api/axios';
import { fetchAllPages } from '../../api/pagination';
import { QUERY_KEYS } from '../../api/queryKeys';
import {
  attendanceBadgeClass,
  formatHours,
  formatLocalDate,
  formatTime12,
} from '../../features/attendance/utils/attendanceFormatters';

const DTR = () => {
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [downloading, setDownloading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const { data: records = [], isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: [QUERY_KEYS.ATTENDANCE, 'mine', selectedMonth],
    queryFn: ({ signal }) => {
      const [year, month] = selectedMonth.split('-');
      return fetchAllPages('attendance/', { month, year, scope: 'mine' }, signal);
    },
  });

  const sortedRecords = [...records].sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const handleDownloadPdf = async cutoff => {
    try {
      setDownloading(true);
      setErrorMessage('');

      const response = await api.get('attendance/dtr_pdf/', {
        params: { month: selectedMonth, cutoff },
        responseType: 'blob',
      });

      const blob = response.data;
      if (!(blob instanceof Blob) || blob.size === 0) {
        throw new Error('The server returned an empty PDF response.');
      }

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `DTR_${selectedMonth}_Cutoff_${cutoff || 'Full'}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setErrorMessage(
        error?.response?.data?.detail ||
        error?.message ||
        'Unable to generate the PDF right now.'
      );
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadExcel = async () => {
    try {
      setDownloading(true);
      setErrorMessage('');
      const response = await api.get('attendance/export_excel/', {
        params: { month: selectedMonth },
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `DTR_${selectedMonth}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setErrorMessage(error?.response?.data?.detail || 'Unable to export the Excel report right now.');
    } finally {
      setDownloading(false);
    }
  };

  if (isLoading) {
    return (
      <div role="status" className="flex h-[60vh] items-center justify-center gap-3 p-8 text-sm text-slate-600">
        <span aria-hidden="true" className="loading loading-spinner loading-lg text-primary"></span>
        Loading attendance records...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 md:flex-row md:items-center">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-primary">
            <FileText className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Daily Time Record (CSC Form No. 48)
            </h1>
            <p className="text-xs text-slate-600">
              Official monthly attendance logs and hours summary • Department of Education
            </p>
          </div>
        </div>

        <div className="flex w-full flex-wrap items-end justify-start gap-3 md:w-auto md:justify-end">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Attendance month
            <input
              type="month"
              required
              value={selectedMonth}
              onChange={e => { if (e.target.value) setSelectedMonth(e.target.value); }}
              className="min-h-11 rounded border border-slate-400 bg-white px-3 py-1.5 text-sm font-normal text-slate-800"
            />
          </label>

          <button
            type="button"
            disabled={downloading || isError}
            onClick={handleDownloadExcel}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export Excel (.xlsx)
          </button>

          <div className="dropdown dropdown-end">
            <button
              type="button"
              tabIndex={0}
              disabled={downloading || isError}
              className="btn btn-primary btn-sm flex min-h-11 items-center gap-1.5"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {downloading ? 'Generating...' : 'Export Form 48 PDF'}
            </button>
            <ul tabIndex={0} className="dropdown-content menu z-20 mt-1 w-56 rounded-lg border border-slate-300 bg-white p-2 text-xs shadow-lg">
              <li className="menu-title text-xs font-semibold text-slate-500">Select Form 48 cutoff</li>
              <li><button type="button" onClick={() => handleDownloadPdf('1')} className="py-2 text-slate-700 hover:bg-slate-50">1st cutoff (1st to 15th day)</button></li>
              <li><button type="button" onClick={() => handleDownloadPdf('2')} className="py-2 text-slate-700 hover:bg-slate-50">2nd cutoff (16th to end of month)</button></li>
              <li><button type="button" onClick={() => handleDownloadPdf('split')} className="py-2 text-slate-700 hover:bg-slate-50">Split cards (full month)</button></li>
              <li><button type="button" onClick={() => handleDownloadPdf('')} className="py-2 font-semibold text-primary hover:bg-blue-50">Full month single document</button></li>
            </ul>
          </div>
        </div>
      </header>

      {errorMessage && (
        <div role="alert" className="flex items-start gap-2.5 rounded border border-red-300 bg-red-50 p-3.5 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {isError ? (
        <section role="alert" className="rounded-lg border border-red-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Attendance records could not load</h2>
          <p className="mt-2 text-sm text-slate-600">Your records have not changed. Try loading this period again.</p>
          <button
            type="button"
            disabled={isFetching}
            onClick={() => refetch()}
            className="mt-4 min-h-11 cursor-pointer rounded bg-primary px-4 text-sm font-medium text-white disabled:opacity-60"
          >
            {isFetching ? 'Retrying...' : 'Retry'}
          </button>
        </section>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-300 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                  <th scope="col" className="px-4 py-3 font-semibold">Date</th>
                  <th scope="col" className="px-3 py-3 text-center font-semibold">A.M. In</th>
                  <th scope="col" className="px-3 py-3 text-center font-semibold">A.M. Out</th>
                  <th scope="col" className="px-3 py-3 text-center font-semibold">P.M. In</th>
                  <th scope="col" className="px-3 py-3 text-center font-semibold">P.M. Out</th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">Late</th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">Total A.M.</th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">Total P.M.</th>
                  <th scope="col" className="px-3 py-3 text-center font-semibold">OT/UT</th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">Hours OT/UT</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Attendance</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Remarks</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">DTR status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {sortedRecords.length > 0 ? (
                  sortedRecords.map(rec => (
                    <tr key={rec.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                        <div>{formatLocalDate(rec.date)}</div>
                        <div className="font-mono text-[11px] text-slate-500">{rec.date}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-center font-mono text-emerald-800">{formatTime12(rec.am_in)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-center font-mono text-slate-800">{formatTime12(rec.am_out)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-center font-mono text-emerald-800">{formatTime12(rec.pm_in)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-center font-mono text-slate-800">{formatTime12(rec.pm_out)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-800">{formatHours(rec.late)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-800">{formatHours(rec.total_am)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-800">{formatHours(rec.total_pm)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-center text-slate-800">{rec.ot_ut || '--'}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-800">{formatHours(rec.hours_ot_ut)}</td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${attendanceBadgeClass(rec.status)}`}>
                          {rec.attendance || rec.status}
                        </span>
                      </td>
                      <td className="max-w-44 truncate px-3 py-3 text-slate-700" title={rec.remarks}>
                        {rec.remarks || '--'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <span className={`inline-flex rounded border px-2 py-0.5 text-xs font-medium ${
                          rec.is_dtr_approved
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-amber-300 bg-amber-50 text-amber-900'
                        }`}>
                          {rec.is_dtr_approved ? 'Approved' : 'Pending review'}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={13} className="px-4 py-16 text-center text-sm text-slate-600">
                      No attendance records for this month. Select another month or contact HR about missing entries.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default DTR;
