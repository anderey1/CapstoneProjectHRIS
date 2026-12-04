import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { Box, Building2, Clock, Crosshair, Maximize2, Minus, Plus, X } from 'lucide-react';
import {
  formatErrorCode,
  formatRelativeTime,
  getGeoJsonCentroid,
  getLocationStatusMeta,
} from '../utils/locationFormatters';
import {
  getGeoJsonBounds,
  getLatLngPointsBounds,
  getMapStyleConfig,
} from '../utils/maplibreStyles';
import { MapStyleSwitcher } from './MapTileToggle';

const DEFAULT_CENTER_LNG_LAT = [121.605311, 13.934901]; // Lucena West I Elementary School [lng, lat]
const SCHOOLS_SOURCE_ID = 'deped-schools-polygons';
const SCHOOLS_FILL_LAYER_ID = 'deped-schools-fill';
const SCHOOLS_LINE_LAYER_ID = 'deped-schools-line';

function getInitials(emp) {
  const f = (emp.first_name || '').trim()[0] || '';
  const l = (emp.last_name || '').trim()[0] || '';
  return (f + l).toUpperCase() || '?';
}

function createAvatarPinElement(emp, color, isSelected) {
  const wrapper = document.createElement('button');
  wrapper.type = 'button';
  wrapper.className = 'facility-avatar-pin cursor-pointer focus-visible:outline-2 focus-visible:outline-primary';
  wrapper.setAttribute('aria-label', `${emp.full_name} — ${getLocationStatusMeta(emp.location.status).label}`);

  const shell = document.createElement('div');
  shell.className = 'facility-pin-shell';
  shell.dataset.selected = String(isSelected);
  shell.style.background = color;

  if (emp.location?.signal_state === 'live') {
    const pulse = document.createElement('span');
    pulse.className = 'facility-pin-pulse';
    pulse.style.background = color;
    shell.appendChild(pulse);
  }

  const label = document.createElement('span');
  label.textContent = getInitials(emp);
  shell.appendChild(label);
  wrapper.appendChild(shell);
  return wrapper;
}

function createSchoolTagElement(name, isDark) {
  const short = name
    .replace(' Elementary School', ' ES')
    .replace(' National High School', ' NHS')
    .replace('Schools Division Office - Lucena City', 'SDO Lucena');

  const tag = document.createElement('div');
  tag.className = 'facility-school-tag';
  tag.textContent = short;
  Object.assign(tag.style, {
    display: 'inline-flex',
    alignItems: 'center',
    whiteSpace: 'nowrap',
    padding: '2px 8px',
    borderRadius: '9999px',
    background: isDark ? 'rgba(15,23,42,0.84)' : 'rgba(255,255,255,0.92)',
    color: isDark ? '#f8fafc' : '#0f172a',
    border: isDark ? '1px solid rgba(148,163,184,0.35)' : '1px solid rgba(15,23,42,0.12)',
    fontSize: '10px',
    fontWeight: '700',
    boxShadow: '0 2px 6px rgba(15,23,42,0.16)',
    backdropFilter: 'blur(6px)',
    pointerEvents: 'none',
  });
  return tag;
}

function spreadCollidingPositions(employees) {
  const buckets = new Map();
  for (const emp of employees) {
    const lat = Number(emp.location.latitude);
    const lng = Number(emp.location.longitude);
    const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ emp, lat, lng });
  }

  const placed = [];
  for (const group of buckets.values()) {
    if (group.length === 1) {
      placed.push({ emp: group[0].emp, lngLat: [group[0].lng, group[0].lat] });
      continue;
    }
    const radiusDeg = 0.000045;
    group.forEach((item, idx) => {
      const angle = (2 * Math.PI * idx) / group.length;
      placed.push({
        emp: item.emp,
        lngLat: [
          item.lng + radiusDeg * Math.cos(angle),
          item.lat + radiusDeg * Math.sin(angle),
        ],
      });
    });
  }
  return placed;
}

function buildSchoolsFeatureCollection(schools) {
  return {
    type: 'FeatureCollection',
    features: schools
      .filter((s) => s.boundary_geojson)
      .map((s) => ({
        type: 'Feature',
        id: s.id,
        properties: { id: s.id, name: s.name },
        geometry: s.boundary_geojson,
      })),
  };
}

export default function FacilityMapCanvas({
  schools = [],
  employees = [],
  selectedEmployee = null,
  focusTarget = null,
  onSelectEmployee,
  onClearSelection,
  onFitAll,
}) {
  const [mapStyle, setMapStyle] = useState('vector');
  const [is3D, setIs3D] = useState(true);
  const [styleRevision, setStyleRevision] = useState(0);

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const styleReadyRef = useRef(false);
  const hasAutoFittedRef = useRef(false);
  const employeeMarkersRef = useRef([]);
  const schoolTagMarkersRef = useRef([]);
  const onSelectRef = useRef(onSelectEmployee);
  useEffect(() => {
    onSelectRef.current = onSelectEmployee;
  }, [onSelectEmployee]);

  const placedEmployees = useMemo(() => {
    const mappable = employees.filter(
      (emp) => emp.location?.latitude != null && emp.location?.longitude != null,
    );
    return spreadCollidingPositions(mappable);
  }, [employees]);

  const schoolsFeatureCollection = useMemo(
    () => buildSchoolsFeatureCollection(schools),
    [schools],
  );

  const initialPolygon = useMemo(() => {
    const west1 = schools.find((s) => s.name === 'Lucena West I Elementary School' && s.boundary_geojson);
    if (west1) return west1.boundary_geojson;
    return schools.find((s) => s.boundary_geojson)?.boundary_geojson || null;
  }, [schools]);

  const schoolTags = useMemo(
    () =>
      schools
        .filter((s) => s.boundary_geojson)
        .map((s) => {
          const centroid = getGeoJsonCentroid(s.boundary_geojson);
          return centroid ? { id: s.id, name: s.name, lngLat: [centroid[1], centroid[0]] } : null;
        })
        .filter(Boolean),
    [schools],
  );

  // Initialize MapLibre GL JS instance once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return undefined;

    const map = new maplibregl.Map({
      container: el,
      style: getMapStyleConfig('vector').style,
      center: DEFAULT_CENTER_LNG_LAT,
      zoom: 17,
      pitch: 30,
      bearing: 0,
      maxZoom: 20,
      attributionControl: { compact: true },
    });

    const handleStyleReady = () => {
      styleReadyRef.current = true;
      setStyleRevision((r) => r + 1);
    };
    map.on('style.load', handleStyleReady);
    map.on('load', handleStyleReady);

    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => map.resize())
      : null;
    observer?.observe(el);

    mapRef.current = map;

    return () => {
      observer?.disconnect();
      map.off('style.load', handleStyleReady);
      map.off('load', handleStyleReady);
      styleReadyRef.current = false;
      employeeMarkersRef.current.forEach((m) => m.remove());
      employeeMarkersRef.current = [];
      schoolTagMarkersRef.current.forEach((m) => m.remove());
      schoolTagMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch MapLibre style when user toggles Vector / Clean / Satellite
  const appliedStyleRef = useRef('vector');
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedStyleRef.current === mapStyle) return;
    appliedStyleRef.current = mapStyle;
    styleReadyRef.current = false;
    map.setStyle(getMapStyleConfig(mapStyle).style);
  }, [mapStyle]);

  // Sync WebGL GeoJSON polygon source + fill/line layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    const styleCfg = getMapStyleConfig(mapStyle);
    try {
      const existingSource = map.getSource(SCHOOLS_SOURCE_ID);

      if (existingSource) {
        existingSource.setData(schoolsFeatureCollection);
        if (map.getLayer(SCHOOLS_FILL_LAYER_ID)) {
          map.setPaintProperty(SCHOOLS_FILL_LAYER_ID, 'fill-color', styleCfg.polygonFill);
          map.setPaintProperty(SCHOOLS_FILL_LAYER_ID, 'fill-opacity', styleCfg.polygonOpacity);
        }
        if (map.getLayer(SCHOOLS_LINE_LAYER_ID)) {
          map.setPaintProperty(SCHOOLS_LINE_LAYER_ID, 'line-color', styleCfg.polygonStroke);
        }
      } else {
        map.addSource(SCHOOLS_SOURCE_ID, {
          type: 'geojson',
          data: schoolsFeatureCollection,
        });
        map.addLayer({
          id: SCHOOLS_FILL_LAYER_ID,
          type: 'fill',
          source: SCHOOLS_SOURCE_ID,
          paint: {
            'fill-color': styleCfg.polygonFill,
            'fill-opacity': styleCfg.polygonOpacity,
          },
        });
        map.addLayer({
          id: SCHOOLS_LINE_LAYER_ID,
          type: 'line',
          source: SCHOOLS_SOURCE_ID,
          paint: {
            'line-color': styleCfg.polygonStroke,
            'line-width': 2.5,
          },
        });
      }
    } catch {
      // Style is mid-transition; next style.load event will re-run this effect.
    }
  }, [schoolsFeatureCollection, mapStyle, styleRevision]);

  // Auto-fit once to Lucena West I polygon when schools first arrive
  useEffect(() => {
    const map = mapRef.current;
    if (!map || hasAutoFittedRef.current || !initialPolygon) return;
    const bounds = getGeoJsonBounds(initialPolygon);
    if (bounds) {
      map.fitBounds(bounds, { padding: 80, maxZoom: 18, duration: 0 });
      hasAutoFittedRef.current = true;
    }
  }, [initialPolygon, styleRevision]);

  // Handle explicit focus actions (clicking employee, Focus school, Fit all)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;

    if (focusTarget.type === 'point' && focusTarget.coords) {
      // focusTarget.coords arrives as [lat, lng]; MapLibre expects [lng, lat]
      const [lat, lng] = focusTarget.coords;
      map.flyTo({
        center: [lng, lat],
        zoom: focusTarget.zoom || 18,
        duration: 600,
      });
    } else if (focusTarget.type === 'geojson' && focusTarget.geometry) {
      const bounds = getGeoJsonBounds(focusTarget.geometry);
      if (bounds) {
        map.fitBounds(bounds, { padding: 80, maxZoom: 18, duration: 600 });
      }
    } else if (focusTarget.type === 'bounds' && focusTarget.points?.length) {
      const bounds = getLatLngPointsBounds(focusTarget.points);
      if (bounds) {
        map.fitBounds(bounds, { padding: 70, maxZoom: 16, duration: 650 });
      }
    }
  }, [focusTarget]);

  // Sync floating school name tags
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    schoolTagMarkersRef.current.forEach((m) => m.remove());
    const isDark = getMapStyleConfig(mapStyle).isDark;
    schoolTagMarkersRef.current = schoolTags.map((tag) =>
      new maplibregl.Marker({
        element: createSchoolTagElement(tag.name, isDark),
        anchor: 'center',
      })
        .setLngLat(tag.lngLat)
        .addTo(map),
    );
  }, [schoolTags, mapStyle]);

  // Sync employee avatar pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    employeeMarkersRef.current.forEach((m) => m.remove());
    employeeMarkersRef.current = placedEmployees.map(({ emp, lngLat }) => {
      const meta = getLocationStatusMeta(emp.location.status);
      const isSelected = selectedEmployee?.id === emp.id;
      const el = createAvatarPinElement(emp, meta.pinColor, isSelected);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectRef.current?.(emp);
      });
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat(lngLat)
        .addTo(map);
      if (isSelected) {
        marker.getElement().style.zIndex = '15';
      }
      return marker;
    });
  }, [placedEmployees, selectedEmployee?.id]);

  const toggle3D = () => {
    const map = mapRef.current;
    if (!map) return;
    const next = !is3D;
    setIs3D(next);
    map.easeTo({ pitch: next ? 45 : 0, duration: 350 });
  };

  const selectedMeta = selectedEmployee ? getLocationStatusMeta(selectedEmployee.location.status) : null;

  return (
    <div className="facility-map-modern relative isolate z-0 h-[440px] w-full overflow-hidden bg-slate-100 lg:h-full lg:min-h-[580px]">
      {/* MapLibre WebGL Container */}
      <div ref={containerRef} className="h-full w-full" />

      {/* Floating Top-Left Compact Legend Pill */}
      <div className="pointer-events-none absolute left-3 top-3 z-20 hidden sm:flex items-center gap-3 rounded-lg border border-slate-900/10 bg-white/90 px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-md backdrop-blur-md">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" /> Inside
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" /> Other school
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden="true" /> Flagged
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-3.5 rounded-xs border border-primary bg-primary/20" aria-hidden="true" /> Zone
        </span>
      </div>

      {/* Floating Top-Right Map Style Switcher (3D Vector / Clean / Satellite) */}
      <MapStyleSwitcher value={mapStyle} onChange={setMapStyle} />

      {/* Floating Bottom-Right Sleek Glass Controls (+, -, 3D Tilt, Fit All) */}
      <div
        role="group"
        aria-label="Map controls"
        className="pointer-events-auto absolute bottom-8 right-3 z-20 flex flex-col overflow-hidden rounded-lg border border-slate-900/10 bg-white/90 shadow-md backdrop-blur-md divide-y divide-slate-200/80"
      >
        <button
          type="button"
          onClick={() => mapRef.current?.zoomIn({ duration: 250 })}
          aria-label="Zoom in"
          title="Zoom in"
          className="flex h-9 w-9 items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Plus size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => mapRef.current?.zoomOut({ duration: 250 })}
          aria-label="Zoom out"
          title="Zoom out"
          className="flex h-9 w-9 items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Minus size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={toggle3D}
          aria-pressed={is3D}
          aria-label="Toggle 3D tilt"
          title={is3D ? 'Switch to flat 2D view' : 'Switch to 3D tilted view'}
          className={`flex h-9 w-9 items-center justify-center text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
            is3D ? 'bg-primary/10 text-primary' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Box size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onFitAll}
          aria-label="Fit all schools"
          title="Fit all schools"
          className="flex h-9 w-9 items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Maximize2 size={14} aria-hidden="true" />
        </button>
      </div>

      {/* Floating Bottom-Left Frosted-Glass Employee Detail Card */}
      {selectedEmployee && selectedMeta && (
        <div
          role="region"
          aria-label={`Selected employee ${selectedEmployee.full_name}`}
          className="pointer-events-auto absolute bottom-4 left-3 z-20 w-[calc(100%-4.5rem)] max-w-[330px] rounded-xl border border-slate-900/10 bg-white/95 p-3.5 shadow-xl backdrop-blur-md"
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-xs"
                style={{ backgroundColor: selectedMeta.pinColor }}
              >
                {getInitials(selectedEmployee)}
              </div>
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-slate-900">{selectedEmployee.full_name}</h3>
                <p className="truncate text-[11px] text-slate-500">{selectedEmployee.position}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Close employee details"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${selectedMeta.badgeClass}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${selectedMeta.dotClass}`} aria-hidden="true" />
              {selectedMeta.label}
            </span>
            {selectedEmployee.location.match_method === 'polygon' && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                GeoJSON Verified
              </span>
            )}
            {selectedEmployee.location.signal_state === 'live' && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                Live
              </span>
            )}
          </div>

          <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
            <div className="flex items-center gap-1.5">
              <Building2 size={12} className="shrink-0 text-slate-400" aria-hidden="true" />
              <span className="truncate">
                <strong className="font-semibold text-slate-700">Assigned:</strong> {selectedEmployee.school_name || 'Unassigned'}
              </span>
            </div>
            {selectedEmployee.location.detected_school_name && selectedEmployee.location.status === 'other_school' && (
              <div className="truncate pl-4 font-medium text-amber-800">
                Currently at {selectedEmployee.location.detected_school_name}
              </div>
            )}
            {selectedEmployee.location.latitude != null ? (
              <div className="flex items-center gap-1.5 tabular-nums text-slate-500">
                <Crosshair size={12} className="shrink-0 text-slate-400" aria-hidden="true" />
                <span>
                  {Number(selectedEmployee.location.latitude).toFixed(5)}, {Number(selectedEmployee.location.longitude).toFixed(5)}
                  {selectedEmployee.location.accuracy_meters ? ` (±${Math.round(selectedEmployee.location.accuracy_meters)}m)` : ''}
                </span>
              </div>
            ) : (
              <div className="pl-4 font-medium text-red-700">
                {formatErrorCode(selectedEmployee.location.location_error)}
              </div>
            )}
            <div className="flex items-center gap-1.5 text-slate-500">
              <Clock size={12} className="shrink-0 text-slate-400" aria-hidden="true" />
              <span>Updated {formatRelativeTime(selectedEmployee.location.last_ping_at)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
