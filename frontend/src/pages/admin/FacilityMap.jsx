import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Map as MapIcon,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useFacilityMonitor } from '../../features/location/hooks/useFacilityMonitor';
import FacilityMapCanvas from '../../features/location/components/FacilityMapCanvas';
import SchoolFilterCombobox from '../../features/location/components/SchoolFilterCombobox';
import {
  formatErrorCode,
  formatRelativeTime,
  getLocationStatusMeta,
} from '../../features/location/utils/locationFormatters';

function getInitials(emp) {
  const f = (emp.first_name || '').trim()[0] || '';
  const l = (emp.last_name || '').trim()[0] || '';
  return (f + l).toUpperCase() || '?';
}

export default function FacilityMap() {
  const { user } = useAuth();
  const isPrincipal = !user?.is_superuser && user?.role === 'PRINCIPAL';

  const [schoolFilter, setSchoolFilter] = useState('');
  const [polygonFilterSchoolId, setPolygonFilterSchoolId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(null);
  const [selectedSchoolId, setSelectedSchoolId] = useState(null);
  const [focusTarget, setFocusTarget] = useState(null);
  const focusSeqRef = useRef(0);

  const monitorQuery = useFacilityMonitor({
    school: schoolFilter,
    status: statusFilter,
    search: searchTerm,
  });

  const schools = useMemo(() => monitorQuery.data?.schools || [], [monitorQuery.data]);
  const employees = useMemo(() => monitorQuery.data?.employees || [], [monitorQuery.data]);
  const visibleEmployees = useMemo(() => {
    const scoped = polygonFilterSchoolId != null
      ? employees.filter(
          (e) =>
            e.location?.signal_state === 'live'
            && Number(e.location?.detected_school) === Number(polygonFilterSchoolId),
        )
      : employees;
    const rank = (e) => {
      if (e.location?.signal_state === 'live') return 0;
      if (e.location?.signal_state === 'offline' || e.location?.signal_state === 'stale') return 1;
      return 2;
    };
    return [...scoped].sort((a, b) => rank(a) - rank(b));
  }, [employees, polygonFilterSchoolId]);
  const onlineEmployees = useMemo(
    () => visibleEmployees.filter((e) => e.location?.signal_state === 'live'),
    [visibleEmployees],
  );
  const offlineEmployees = useMemo(
    () => visibleEmployees.filter((e) => e.location?.signal_state !== 'live'),
    [visibleEmployees],
  );
  const summary = monitorQuery.data?.summary || {
    total: 0,
    in_facility: 0,
    other_school: 0,
    outside_facility: 0,
    location_off: 0,
    offline: 0,
    no_record: 0,
    flagged: 0,
  };

  const selectedEmployee = useMemo(
    () => visibleEmployees.find((e) => e.id === selectedEmployeeId) || null,
    [visibleEmployees, selectedEmployeeId],
  );

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) || null,
    [schools, selectedSchoolId],
  );

  const polygonFilterSchool = useMemo(
    () => (polygonFilterSchoolId != null ? schools.find((s) => s.id === polygonFilterSchoolId) || null : null),
    [schools, polygonFilterSchoolId],
  );

  const hasActiveFilters = Boolean(schoolFilter || polygonFilterSchoolId != null || statusFilter || searchTerm);

  function nextFocus(payload) {
    focusSeqRef.current += 1;
    setFocusTarget({ ...payload, seq: focusSeqRef.current });
  }

  function focusSchool(school) {
    if (!school) return;
    if (school.boundary_geojson) {
      nextFocus({ type: 'geojson', geometry: school.boundary_geojson });
    } else if (school.latitude != null && school.longitude != null) {
      nextFocus({
        type: 'point',
        coords: [Number(school.latitude), Number(school.longitude)],
        zoom: 17,
      });
    }
  }

  function focusAllSchools() {
    const pts = schools
      .filter((s) => s.latitude != null && s.longitude != null)
      .map((s) => [Number(s.latitude), Number(s.longitude)]);
    if (pts.length > 0) {
      nextFocus({ type: 'bounds', points: pts });
    }
  }

  function clearAllSelections() {
    setSelectedEmployeeId(null);
    setSelectedSchoolId(null);
    setPolygonFilterSchoolId(null);
  }

  function handleLocateEmployee(emp) {
    setSelectedEmployeeId(emp.id);
    setSelectedSchoolId(null);
    if (emp.location?.latitude != null && emp.location?.longitude != null) {
      nextFocus({
        type: 'point',
        coords: [Number(emp.location.latitude), Number(emp.location.longitude)],
        zoom: 18,
      });
      return;
    }
    const assigned = schools.find((s) => s.id === emp.school);
    if (assigned) focusSchool(assigned);
  }

  function handleSelectSchool(school) {
    if (!school) return;
    if (!isPrincipal && schoolFilter) {
      setSchoolFilter('');
    }
    setSelectedSchoolId(school.id);
    setPolygonFilterSchoolId(school.id);
    setSelectedEmployeeId(null);
    focusSchool(school);
  }

  function handleSchoolChange(value) {
    setSchoolFilter(value);
    setPolygonFilterSchoolId(null);
    if (value) {
      const found = schools.find((s) => String(s.id) === String(value));
      if (found) focusSchool(found);
    }
  }

  function resetFilters() {
    setSchoolFilter('');
    setPolygonFilterSchoolId(null);
    setSelectedSchoolId(null);
    setStatusFilter('');
    setSearchTerm('');
  }

  const offlineTotal = (summary.offline || 0) + (summary.no_record || 0);
  const statusOptions = [
    { value: '', label: `All statuses (${summary.total})` },
    { value: 'in_facility', label: `Inside (${summary.in_facility})` },
    { value: 'other_school', label: `Other school (${summary.other_school})` },
    { value: 'outside_facility', label: `Outside (${summary.outside_facility})` },
    { value: 'location_off', label: `GPS off (${summary.location_off})` },
    { value: 'offline', label: `Offline (${offlineTotal})` },
  ];

  function renderEmployeeRow(emp) {
    const meta = getLocationStatusMeta(emp.location.status);
    const isSelected = emp.id === selectedEmployeeId;
    const isLive = emp.location?.signal_state === 'live';
    const contextText = emp.location.status === 'other_school' && emp.location.detected_school_name
      ? `At ${emp.location.detected_school_name}`
      : emp.location.status === 'offline'
        ? emp.location.signal_state === 'offline'
          ? 'Signed out'
          : 'No signal'
        : emp.location.status === 'location_off' || emp.location.status === 'no_record'
          ? formatErrorCode(emp.location.location_error)
          : emp.school_name || emp.position || 'Unassigned';
    const timeText = isLive
      ? formatRelativeTime(emp.location.last_ping_at)
      : emp.location.last_ping_at
        ? `Last seen ${formatRelativeTime(emp.location.last_ping_at)}`
        : 'Never reported';

    return (
      <button
        key={emp.id}
        type="button"
        onClick={() => handleLocateEmployee(emp)}
        className={`flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-primary ${
          isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
        }`}
      >
        <div className="relative shrink-0">
          <div
            className={`flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold text-white shadow-xs ${
              isLive ? '' : 'opacity-65'
            }`}
            style={{ backgroundColor: meta.pinColor }}
          >
            {getInitials(emp)}
          </div>
          {isLive && (
            <span
              className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500"
              title="Online"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-slate-900">{emp.full_name}</span>
            <span className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${meta.badgeClass}`}>
              {meta.shortLabel}
            </span>
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="truncate">{contextText}</span>
            <span className="shrink-0 text-[10px] tabular-nums text-slate-400">{timeText}</span>
          </div>
        </div>
      </button>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-3 p-3 md:p-4 lg:h-full lg:flex-1 lg:min-h-0 lg:overflow-hidden">
      {/* Ultra-Minimal Command Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-2.5 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-white shadow-xs">
            <MapIcon size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold tracking-tight text-slate-900">
              {isPrincipal ? 'School Facility Map' : 'Facility Location Monitor'}
            </h1>
            <p className="truncate text-[11px] text-slate-500">
              Live GeoJSON polygon geofencing · DepEd Lucena City Division
            </p>
          </div>
        </div>

        {/* Right Controls: School Selector + Sync */}
        <div className="flex flex-wrap items-center gap-2">
          {!isPrincipal && (
            <SchoolFilterCombobox
              schools={schools}
              value={schoolFilter}
              onChange={handleSchoolChange}
            />
          )}

          <button
            type="button"
            onClick={() => monitorQuery.refetch()}
            disabled={monitorQuery.isFetching}
            aria-label="Refresh facility locations"
            className="btn btn-primary btn-xs h-8 min-h-8 gap-1.5 px-3 text-xs"
          >
            <RefreshCw size={13} className={monitorQuery.isFetching ? 'animate-spin' : ''} aria-hidden="true" />
            <span>Sync</span>
          </button>
        </div>
      </header>

      {/* Seamless Full-Canvas Split Shell: Edge-to-Edge Map + Docked Right Inspector */}
      <section
        aria-label="Facility map and personnel inspector"
        className="flex flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-sm lg:flex-1 lg:min-h-0 lg:flex-row"
      >
        {/* Left: Full-Bleed Map Canvas */}
        <div className="relative flex-1 min-w-0 min-h-0">
          {monitorQuery.isError ? (
            <div role="alert" className="flex h-[440px] flex-col items-center justify-center gap-3 bg-red-50/50 p-6 text-center text-sm text-red-900 lg:h-full">
              <AlertTriangle size={24} className="text-error" aria-hidden="true" />
              <div>
                <p className="font-semibold">Facility tracking data could not load</p>
                <p className="mt-0.5 text-xs text-red-800">Check your connection and try syncing again.</p>
              </div>
              <button type="button" onClick={() => monitorQuery.refetch()} className="btn btn-outline btn-sm bg-white">
                Try again
              </button>
            </div>
          ) : (
            <FacilityMapCanvas
              schools={schools}
              employees={visibleEmployees}
              allEmployees={employees}
              selectedEmployee={selectedEmployee}
              selectedSchool={selectedSchool}
              focusTarget={focusTarget}
              isPrincipal={isPrincipal}
              isPolygonFiltered={polygonFilterSchoolId != null && selectedSchool?.id === polygonFilterSchoolId}
              onSelectEmployee={(emp) => {
                setSelectedEmployeeId(emp.id);
                setSelectedSchoolId(null);
              }}
              onSelectSchool={handleSelectSchool}
              onFilterToSchool={(id) => handleSchoolChange(String(id))}
              onFocusSchool={focusSchool}
              onClearSelection={clearAllSelections}
              onFitAll={focusAllSchools}
            />
          )}
        </div>

        {/* Right: Docked Personnel Inspector */}
        <aside
          aria-label="Personnel inspector"
          className="flex w-full shrink-0 flex-col border-t border-slate-200 bg-white lg:w-[370px] lg:min-h-0 lg:border-l lg:border-t-0"
        >
          <div className="border-b border-slate-200 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Users size={13} className="text-primary" aria-hidden="true" />
                  Personnel
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 tabular-nums">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  {monitorQuery.isPending ? '—' : `${onlineEmployees.length} online`}
                </span>
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="btn btn-ghost btn-xs text-[11px] text-slate-500"
                >
                  Reset
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_144px]">
              <div className="relative min-w-0">
                <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search personnel or school..."
                  aria-label="Search personnel or school"
                  className="input input-bordered input-sm h-8 min-h-8 w-full pl-8 text-xs bg-slate-50/60 focus:bg-white"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter personnel by status"
                className="select select-bordered select-sm h-8 min-h-8 w-full min-w-0 text-xs bg-slate-50/60 focus:bg-white"
              >
                {statusOptions.map((opt) => (
                  <option key={opt.value || 'all'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {polygonFilterSchool && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/20 bg-blue-50/70 px-2.5 py-1.5 text-[11px] text-primary">
                <span className="truncate font-medium">
                  Inside {polygonFilterSchool.name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPolygonFilterSchoolId(null);
                    setSelectedSchoolId(null);
                  }}
                  className="shrink-0 font-semibold underline hover:text-secondary"
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          {/* Inspector Scroll Body */}
          <div className="max-h-[420px] flex-1 overflow-y-auto lg:max-h-none">
            {monitorQuery.isPending ? (
              <div className="space-y-2 p-3" role="status" aria-label="Loading personnel">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div key={n} className="flex animate-pulse items-center gap-2.5 rounded-lg p-2">
                    <div className="h-8 w-8 rounded-full bg-slate-200" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3 w-2/3 rounded bg-slate-200" />
                      <div className="h-2.5 w-1/2 rounded bg-slate-100" />
                    </div>
                  </div>
                ))}
              </div>
            ) : visibleEmployees.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-14 text-center text-xs text-slate-500">
                <Users size={22} className="text-slate-300" aria-hidden="true" />
                <p className="font-medium text-slate-700">No personnel match this filter</p>
                {hasActiveFilters && (
                  <button type="button" onClick={resetFilters} className="btn btn-outline btn-xs mt-1">
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              <div>
                {onlineEmployees.length > 0 && (
                  <section aria-label="Online personnel">
                    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-slate-50/95 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 backdrop-blur-xs">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                        Online ({onlineEmployees.length})
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {onlineEmployees.map(renderEmployeeRow)}
                    </div>
                  </section>
                )}

                {offlineEmployees.length > 0 && (
                  <section aria-label="Offline personnel">
                    <div className="sticky top-0 z-10 flex items-center justify-between border-y border-slate-100 bg-slate-50/95 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 backdrop-blur-xs">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                        Offline ({offlineEmployees.length})
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {offlineEmployees.map(renderEmployeeRow)}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        </aside>
      </section>
    </div>
  );
}
