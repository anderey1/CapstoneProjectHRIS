import { AlertTriangle, Building2, MapPinOff, RefreshCw } from 'lucide-react';
import { useLocationReporter } from '../hooks/useLocationReporter';
import { formatErrorCode, formatRelativeTime } from '../utils/locationFormatters';

/**
 * Runs the single background geolocation heartbeat for the logged-in employee
 * and renders a full-width alert banner ONLY when the employee is flagged
 * (location off, outside facility, or at another school).
 *
 * When safely inside the assigned facility, status is shown quietly in Navbar.
 */
export default function LocationTrackerBar() {
  const { hasEmployeeProfile, location, assignedSchool, isChecking, reportNow } = useLocationReporter();

  if (!hasEmployeeProfile || !location) return null;

  const status = location.status;
  if (status === 'in_facility') return null;

  if (status === 'location_off') {
    return (
      <div
        role="alert"
        className="border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900 md:px-6"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <MapPinOff className="h-4 w-4 shrink-0 text-error" aria-hidden="true" />
            <span>
              <strong className="font-semibold">Location is turned off — Flagged as Not in Zone.</strong>{' '}
              Enable browser location access so your presence at{' '}
              <span className="font-medium">{assignedSchool?.name || 'your assigned facility'}</span> can be verified
              {location.location_error ? ` (${formatErrorCode(location.location_error)}).` : '.'}
            </span>
          </div>
          <button
            type="button"
            onClick={reportNow}
            disabled={isChecking}
            className="inline-flex min-h-8 items-center gap-1.5 rounded border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin' : ''}`} aria-hidden="true" />
            {isChecking ? 'Checking...' : 'Retry location'}
          </button>
        </div>
      </div>
    );
  }

  if (status === 'outside_facility') {
    return (
      <div
        role="status"
        className="border-b border-red-200/80 bg-red-50/70 px-4 py-2 text-xs text-red-900 md:px-6"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-error" aria-hidden="true" />
            <span>
              <strong className="font-semibold">Outside assigned facility</strong> — Your current location is outside{' '}
              <span className="font-medium">{assignedSchool?.name || 'your assigned school'}</span> (updated{' '}
              {formatRelativeTime(location.last_ping_at)}).
            </span>
          </div>
          <button
            type="button"
            onClick={reportNow}
            disabled={isChecking}
            className="inline-flex min-h-8 items-center gap-1.5 rounded border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin' : ''}`} aria-hidden="true" />
            {isChecking ? 'Updating...' : 'Update location'}
          </button>
        </div>
      </div>
    );
  }

  if (status === 'other_school') {
    return (
      <div
        role="status"
        className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950 md:px-6"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              <strong className="font-semibold">Detected at another school:</strong>{' '}
              <span className="font-medium">{location.detected_school_name || 'Another DepEd facility'}</span>
              {assignedSchool?.name ? ` (assigned: ${assignedSchool.name})` : ''} · updated{' '}
              {formatRelativeTime(location.last_ping_at)}
            </span>
          </div>
          <button
            type="button"
            onClick={reportNow}
            disabled={isChecking}
            className="inline-flex min-h-8 items-center gap-1.5 rounded border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin' : ''}`} aria-hidden="true" />
            {isChecking ? 'Updating...' : 'Update location'}
          </button>
        </div>
      </div>
    );
  }

  return null;
}
