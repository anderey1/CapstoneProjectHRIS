export function formatLocalDate(isoDate, options = { month: 'short', day: 'numeric', weekday: 'short' }) {
  if (!isoDate) return '--';
  const parts = String(isoDate).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(isoDate);
  const local = new Date(parts[0], parts[1] - 1, parts[2]);
  return local.toLocaleDateString('en-US', options);
}

export function formatTime12(timeStr, fallback = '--:--') {
  if (!timeStr) return fallback;
  const parts = String(timeStr).split(':');
  if (parts.length < 2) return String(timeStr);
  let hours = parseInt(parts[0], 10);
  if (Number.isNaN(hours)) return String(timeStr);
  const minutes = parts[1];
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${hours}:${minutes.padStart(2, '0')} ${ampm}`;
}

export function formatHours(value, fallback = '0.00') {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num.toFixed(2) : String(value);
}

export function attendanceBadgeClass(status) {
  switch (status) {
    case 'present':
      return 'border-emerald-300 bg-emerald-50 text-emerald-800';
    case 'late':
      return 'border-amber-300 bg-amber-50 text-amber-900';
    case 'half_day':
      return 'border-sky-300 bg-sky-50 text-sky-900';
    case 'official_business':
    case 'holiday':
      return 'border-blue-300 bg-blue-50 text-[#0038a8]';
    case 'on_leave':
      return 'border-indigo-300 bg-indigo-50 text-indigo-900';
    case 'absent':
      return 'border-red-300 bg-red-50 text-red-800';
    case 'incomplete':
      return 'border-orange-300 bg-orange-50 text-orange-900';
    default:
      return 'border-slate-300 bg-slate-100 text-slate-700';
  }
}

export function monthNameFromYm(ym) {
  if (!ym || !ym.includes('-')) return '';
  const [year, month] = ym.split('-').map(Number);
  if (!year || !month) return '';
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long' });
}
