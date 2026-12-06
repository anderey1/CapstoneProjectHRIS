import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import Pagination from '../../components/common/Pagination';
import { useAuth } from '../../context/AuthContext';
import { useFacilityMonitor, useLocationEvents } from '../../features/location/hooks/useFacilityMonitor';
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
  const [showOfflinePins, setShowOfflinePins] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [inspectorTab, setInspectorTab] = useState('roster');
  const [eventDate, setEventDate] = useState('');
  const [eventPage, setEventPage] = useState(1);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(null);
  const [selectedSchoolId, setSelectedSchoolId] = useState(null);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [focusTarget, setFocusTarget] = useState(null);
  const focusSeqRef = useRef(0);

  const monitorQuery = useFacilityMonitor({
    school: schoolFilter,
    status: statusFilter,
    search: searchTerm,
  });

  const eventsQuery = useLocationEvents({
    school: schoolFilter,
    date: eventDate,
    status: statusFilter === 'unverified' ? 'location_off' : statusFilter,
    page: eventPage,
  });

  const schools = useMemo(() => monitorQuery.data?.schools || [], [monitorQuery.data]);
  const employees = useMemo(() => monitorQuery.data?.employees || [], [monitorQuery.data]);
  const offlineWithPinCount = useMemo(
    () =>
      employees.filter(
        (e) =>
          e.location?.signal_state !== 'live'
          && e.location?.latitude != null
          && e.location?.longitude != null,
      ).length,
    [employees],
  );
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

  const primaryPolygonSchool = useMemo(
    () =>
      schools.find((s) => String(s.id) === String(schoolFilter))
      || schools.find((s) => s.name === 'Lucena West I Elementary School')
      || schools.find((s) => s.has_polygon)
      || null,
    [schoolFilter, schools],
  );

  const eventsData = eventsQuery.data;
  const eventRows = eventsData?.results || [];
  const totalEventPages = Math.max(1, Math.ceil((eventsData?.count || 0) / 20));
  const hasActiveFilters = Boolean(schoolFilter || polygonFilterSchoolId != null || statusFilter || searchTerm || showOfflinePins);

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
    setSelectedEvent(null);
  }

  function handleLocateEmployee(emp) {
    setSelectedEmployeeId(emp.id);
    setSelectedSchoolId(null);
    setSelectedEvent(null);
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
    setSelectedEvent(null);
    setInspectorTab('roster');
    focusSchool(school);
  }

  function handleLocateEvent(ev) {
    if (!ev || ev.latitude == null || ev.longitude == null) return;
    setSelectedEvent(ev);
    setSelectedEmployeeId(null);
    setSelectedSchoolId(null);
    nextFocus({
      type: 'point',
      coords: [Number(ev.latitude), Number(ev.longitude)],
      zoom: 18,
    });
  }

  function handleSchoolChange(value) {
    setSchoolFilter(value);
    setPolygonFilterSchoolId(null);
    setEventPage(1);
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
    setShowOfflinePins(false);
    setSearchTerm('');
    setEventPage(1);
  }

  const metricPills = [
    {
      key: 'in_facility',
      label: 'Inside',
      count: summary.in_facility,
      dot: 'bg-emerald-600',
      activeClass: 'border-emerald-500 bg-emerald-50 text-emerald-900',
    },
    {
      key: 'other_school',
      label: 'Other school',
      count: summary.other_school,
      dot: 'bg-amber-500',
      activeClass: 'border-amber-500 bg-amber-50 text-amber-950',
    },
    {
      key: 'outside_facility',
      label: 'Outside',
      count: summary.outside_facility,
      dot: 'bg-red-600',
      activeClass: 'border-red-500 bg-red-50 text-red-900',
    },
    {
      key: 'location_off',
      label: 'GPS off',
      count: summary.location_off,
      dot: 'bg-red-500',
      activeClass: 'border-red-400 bg-red-50 text-red-900',
    },
    {
      key: 'offline',
      label: 'Offline',
      count: (summary.offline || 0) + (summary.no_record || 0),
      dot: 'bg-slate-400',
      activeClass: 'border-slate-700 bg-slate-100 text-slate-900',
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-3 p-3 md:p-4 lg:h-full lg:flex-1 lg:min-h-0 lg:overflow-hidden">
      {/* Compact Modern Command Header */}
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

        {/* Inline Clickable Status Metric Pills */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
          {metricPills.map((pill) => {
            const active = statusFilter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setStatusFilter((prev) => (prev === pill.key ? '' : pill.key));
                  setEventPage(1);
                }}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                  active
                    ? pill.activeClass
                    : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${pill.dot}`} aria-hidden="true" />
                <span>{pill.label}</span>
                <span className="font-bold tabular-nums">{monitorQuery.isPending ? '—' : pill.count}</span>
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={showOfflinePins}
            onClick={() => setShowOfflinePins((prev) => !prev)}
            title="Overlay muted pins for offline employees' last known locations"
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
              showOfflinePins
                ? 'border-slate-700 bg-slate-700 text-white'
                : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full border ${showOfflinePins ? 'border-white bg-slate-400' : 'border-slate-400 bg-transparent'}`}
              aria-hidden="true"
            />
            <span>Last known</span>
            <span className="font-bold tabular-nums">{monitorQuery.isPending ? '—' : offlineWithPinCount}</span>
          </button>
        </div>

        {/* Right Controls: School Selector + Focus + Refresh */}
        <div className="flex flex-wrap items-center gap-2">
          {!isPrincipal && (
            <SchoolFilterCombobox
              schools={schools}
              value={schoolFilter}
              onChange={handleSchoolChange}
            />
          )}

          {primaryPolygonSchool && (
            <button
              type="button"
              onClick={() => focusSchool(primaryPolygonSchool)}
              className="btn btn-outline btn-xs h-8 min-h-8 gap-1.5 px-2.5 text-xs font-medium"
            >
              <LocateFixed size={13} aria-hidden="true" />
              <span className="hidden sm:inline">
                {primaryPolygonSchool.name.replace(' Elementary School', '').replace(' National High School', ' NHS').replace(' - Lucena City', '')}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              monitorQuery.refetch();
              eventsQuery.refetch();
            }}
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
              selectedEvent={selectedEvent}
              focusTarget={focusTarget}
              isPrincipal={isPrincipal}
              showOfflinePins={showOfflinePins}
              isPolygonFiltered={polygonFilterSchoolId != null && selectedSchool?.id === polygonFilterSchoolId}
              onSelectEmployee={(emp) => {
                setSelectedEmployeeId(emp.id);
                setSelectedSchoolId(null);
                setSelectedEvent(null);
              }}
              onSelectSchool={handleSelectSchool}
              onFilterToSchool={(id) => {
                handleSchoolChange(String(id));
                setInspectorTab('roster');
              }}
              onFocusSchool={focusSchool}
              onClearSelection={clearAllSelections}
              onFitAll={focusAllSchools}
            />
          )}
        </div>

        {/* Right: Docked Inspector (Personnel / Movement History) */}
        <aside
          aria-label="Personnel and movement inspector"
          className="flex w-full shrink-0 flex-col border-t border-slate-200 bg-white lg:w-[370px] lg:min-h-0 lg:border-l lg:border-t-0"
        >
          {/* Segmented Tab Switcher */}
          <div className="border-b border-slate-200 p-3 space-y-2.5">
            <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Inspector views">
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'roster'}
                onClick={() => setInspectorTab('roster')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-all ${
                  inspectorTab === 'roster'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users size={13} aria-hidden="true" />
                Personnel ({visibleEmployees.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'history'}
                onClick={() => setInspectorTab('history')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-all ${
                  inspectorTab === 'history'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Clock size={13} aria-hidden="true" />
                History ({eventsData?.count ?? 0})
              </button>
            </div>

            {inspectorTab === 'roster' ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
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
            ) : (
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="inspector-event-date" className="text-[11px] font-medium text-slate-500">
                  Filter date
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="inspector-event-date"
                    type="date"
                    value={eventDate}
                    onChange={(e) => {
                      setEventDate(e.target.value);
                      setEventPage(1);
                    }}
                    className="input input-bordered input-xs h-7 text-xs bg-white"
                  />
                  {eventDate && (
                    <button
                      type="button"
                      onClick={() => {
                        setEventDate('');
                        setEventPage(1);
                      }}
                      className="btn btn-ghost btn-xs text-[11px]"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Inspector Scroll Body */}
          {inspectorTab === 'roster' ? (
            <div className="max-h-[420px] flex-1 divide-y divide-slate-100 overflow-y-auto lg:max-h-none">
              {monitorQuery.isPending ? (
                <div className="space-y-2.5 p-3" role="status" aria-label="Loading personnel">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <div key={n} className="flex animate-pulse items-center gap-3 rounded-lg p-2">
                      <div className="h-9 w-9 rounded-full bg-slate-200" />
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
                visibleEmployees.map((emp) => {
                  const meta = getLocationStatusMeta(emp.location.status);
                  const isSelected = emp.id === selectedEmployeeId;
                  const isLive = emp.location?.signal_state === 'live';
                  const hasPin = emp.location?.latitude != null && emp.location?.longitude != null;
                  const subtitle = emp.location.status === 'other_school' && emp.location.detected_school_name
                    ? `At ${emp.location.detected_school_name}`
                    : emp.location.status === 'offline'
                      ? emp.location.signal_state === 'offline'
                        ? `Signed out${emp.location.detected_school_name ? ` · Last at ${emp.location.detected_school_name}` : ''}`
                        : `No signal${emp.location.detected_school_name ? ` · Last at ${emp.location.detected_school_name}` : ''}`
                      : emp.location.status === 'location_off' || emp.location.status === 'no_record'
                        ? formatErrorCode(emp.location.location_error)
                        : emp.school_name || 'Unassigned';
                  return (
                    <button
                      key={emp.id}
                      type="button"
                      onClick={() => handleLocateEmployee(emp)}
                      className={`flex w-full items-start gap-3 px-3.5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-primary ${
                        isSelected ? 'bg-blue-50/75' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <div
                          className={`flex h-9 w-9 items-center justify-center rounded-full text-[11px] font-bold text-white shadow-xs ${
                            isLive ? '' : 'opacity-70'
                          }`}
                          style={{ backgroundColor: meta.pinColor }}
                        >
                          {getInitials(emp)}
                        </div>
                        {isLive && (
                          <span
                            className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-500"
                            title="Live ping"
                          />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-900">{emp.full_name}</span>
                          <span className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                            {meta.shortLabel}
                          </span>
                        </div>
                        <p className="truncate text-[11px] text-slate-500">{emp.position}</p>
                        <p className="mt-1 truncate text-[11px] text-slate-600">{subtitle}</p>
                        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                          <span className="tabular-nums">
                            {isLive
                              ? formatRelativeTime(emp.location.last_ping_at)
                              : emp.location.last_ping_at
                                ? `Last seen ${formatRelativeTime(emp.location.last_ping_at)}`
                                : 'Never reported'}
                          </span>
                          <span className="inline-flex items-center gap-0.5 font-semibold text-primary">
                            <MapPin size={10} aria-hidden="true" />
                            {hasPin ? (isLive ? 'Locate' : 'Last seen') : 'School'}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          ) : (
            <>
              <div className="max-h-[420px] flex-1 divide-y divide-slate-100 overflow-y-auto lg:max-h-none">
                {eventsQuery.isPending ? (
                  <div className="p-6 text-center text-xs text-slate-500">Loading movement history...</div>
                ) : eventsQuery.isError ? (
                  <div className="p-6 text-center text-xs text-red-700">
                    Could not load history.{' '}
                    <button type="button" onClick={() => eventsQuery.refetch()} className="underline font-semibold">
                      Retry
                    </button>
                  </div>
                ) : eventRows.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 px-4 py-14 text-center text-xs text-slate-500">
                    <Clock size={22} className="text-slate-300" aria-hidden="true" />
                    <p className="font-medium text-slate-700">No movement events recorded</p>
                  </div>
                ) : (
                  eventRows.map((ev) => {
                    const meta = getLocationStatusMeta(ev.status);
                    const hasCoords = ev.latitude != null && ev.longitude != null;
                    const isSelectedEvent = selectedEvent?.id === ev.id;
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        disabled={!hasCoords}
                        onClick={() => handleLocateEvent(ev)}
                        className={`block w-full px-3.5 py-3 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-primary ${
                          isSelectedEvent
                            ? 'bg-blue-50/75'
                            : hasCoords
                              ? 'cursor-pointer hover:bg-slate-50/90'
                              : 'cursor-default opacity-80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold text-slate-900">{ev.employee_name}</span>
                          <span className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                            {meta.shortLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          {ev.status === 'other_school' && ev.detected_school_name
                            ? `Entered ${ev.detected_school_name}`
                            : ev.status === 'in_facility' && ev.detected_school_name
                              ? `Inside ${ev.detected_school_name}`
                              : ev.status === 'offline'
                                ? ev.location_error === 'signed_out'
                                  ? 'Signed out of session'
                                  : 'Went offline'
                                : ev.status === 'location_off'
                                  ? formatErrorCode(ev.location_error)
                                  : 'Outside all school polygons'}
                        </p>
                        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                          <span className="tabular-nums">
                            {new Date(ev.recorded_at).toLocaleString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </span>
                          {hasCoords && (
                            <span className="inline-flex items-center gap-0.5 font-semibold text-primary">
                              <MapPin size={10} aria-hidden="true" />
                              Locate
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
              {totalEventPages > 1 && (
                <div className="border-t border-slate-200 px-3 py-2">
                  <Pagination
                    currentPage={eventPage}
                    totalPages={totalEventPages}
                    onPageChange={setEventPage}
                  />
                </div>
              )}
            </>
          )}
        </aside>
      </section>
    </div>
  );
}
