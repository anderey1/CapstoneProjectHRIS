import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import {
  Box,
  Building2,
  Clock,
  Compass,
  ExternalLink,
  Filter,
  LocateFixed,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  Route,
  X,
} from 'lucide-react';
import {
  calculateDistanceMeters,
  createCirclePolygon,
  formatAccuracyLabel,
  formatDistanceMeters,
  formatErrorCode,
  formatNearestSchoolFallback,
  formatRelativeTime,
  getGeoJsonCentroid,
  getLocationStatusMeta,
} from '../utils/locationFormatters';
import {
  getGeoJsonBounds,
  getLatLngPointsBounds,
  getMapStyleConfig,
} from '../utils/maplibreStyles';
import { useReverseGeocode } from '../hooks/useReverseGeocode';
import { useEmployeeLocationTrail } from '../hooks/useFacilityMonitor';
import { MapStyleSwitcher } from './MapTileToggle';

const DEFAULT_CENTER_LNG_LAT = [121.605311, 13.934901]; // Lucena West I Elementary School [lng, lat]
const SCHOOLS_SOURCE_ID = 'deped-schools-polygons';
const SCHOOLS_FILL_LAYER_ID = 'deped-schools-fill';
const SCHOOLS_LINE_LAYER_ID = 'deped-schools-line';

const ACCURACY_SOURCE_ID = 'selected-accuracy-ring';
const ACCURACY_FILL_LAYER_ID = 'selected-accuracy-fill';
const ACCURACY_LINE_LAYER_ID = 'selected-accuracy-line';

const DISTANCE_SOURCE_ID = 'selected-distance-line';
const DISTANCE_LINE_LAYER_ID = 'selected-distance-line-layer';

const TRAIL_SOURCE_ID = 'employee-movement-trail';
const TRAIL_LINE_LAYER_ID = 'employee-movement-trail-line';
const TRAIL_POINTS_LAYER_ID = 'employee-movement-trail-points';

const EMPTY_FC = { type: 'FeatureCollection', features: [] };

function getInitials(emp) {
  const f = (emp.first_name || '').trim()[0] || '';
  const l = (emp.last_name || '').trim()[0] || '';
  return (f + l).toUpperCase() || '?';
}

function getSchoolAnchorLngLat(school) {
  if (!school) return null;
  if (school.boundary_geojson) {
    const centroid = getGeoJsonCentroid(school.boundary_geojson);
    if (centroid) return [centroid[1], centroid[0]];
  }
  if (school.latitude != null && school.longitude != null) {
    return [Number(school.longitude), Number(school.latitude)];
  }
  return null;
}

function createAvatarPinElement(emp, color, isSelected) {
  const meta = getLocationStatusMeta(emp.location.status);
  const isLive = emp.location?.signal_state === 'live';
  const wrapper = document.createElement('button');
  wrapper.type = 'button';
  wrapper.className = 'facility-avatar-pin cursor-pointer focus-visible:outline-2 focus-visible:outline-primary';
  wrapper.setAttribute(
    'aria-label',
    isLive
      ? `${emp.full_name} — ${meta.label}`
      : `${emp.full_name} — Offline (last seen ${formatRelativeTime(emp.location?.last_ping_at)})`,
  );

  const tooltip = document.createElement('div');
  tooltip.className = 'facility-pin-tooltip';
  tooltip.textContent = isLive
    ? `${emp.full_name} · ${meta.shortLabel}`
    : `${emp.full_name} · Offline (${formatRelativeTime(emp.location?.last_ping_at)})`;
  wrapper.appendChild(tooltip);

  const shell = document.createElement('div');
  shell.className = 'facility-pin-shell';
  shell.dataset.selected = String(isSelected);
  shell.dataset.offline = String(!isLive);
  shell.style.background = color;

  if (isLive) {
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

function createSchoolTagElement(school, isDark, isSelected, onClick) {
  const short = school.name
    .replace(' Elementary School', ' ES')
    .replace(' National High School', ' NHS')
    .replace('Schools Division Office - Lucena City', 'SDO Lucena');

  const tag = document.createElement('button');
  tag.type = 'button';
  tag.className = 'facility-school-tag focus-visible:outline-2 focus-visible:outline-primary';
  tag.textContent = short;
  tag.title = `Inspect ${school.name}`;
  tag.setAttribute('aria-label', `Inspect ${school.name}`);
  Object.assign(tag.style, {
    display: 'inline-flex',
    alignItems: 'center',
    whiteSpace: 'nowrap',
    padding: '2px 8px',
    borderRadius: '9999px',
    background: isSelected
      ? '#0038a8'
      : isDark
        ? 'rgba(15,23,42,0.84)'
        : 'rgba(255,255,255,0.92)',
    color: isSelected ? '#ffffff' : isDark ? '#f8fafc' : '#0f172a',
    border: isSelected
      ? '1px solid #0038a8'
      : isDark
        ? '1px solid rgba(148,163,184,0.35)'
        : '1px solid rgba(15,23,42,0.12)',
    fontSize: '10px',
    fontWeight: '700',
    boxShadow: '0 2px 6px rgba(15,23,42,0.16)',
    backdropFilter: 'blur(6px)',
  });
  tag.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick?.(school);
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
  allEmployees = [],
  selectedEmployee = null,
  selectedSchool = null,
  selectedEvent = null,
  focusTarget = null,
  isPrincipal = false,
  showOfflinePins = false,
  isPolygonFiltered = false,
  onSelectEmployee,
  onSelectSchool,
  onFilterToSchool,
  onFocusSchool,
  onClearSelection,
  onFitAll,
}) {
  const [mapStyle, setMapStyle] = useState('vector');
  const [is3D, setIs3D] = useState(true);
  const [bearing, setBearing] = useState(0);
  const [hoveredSchoolId, setHoveredSchoolId] = useState(null);
  const [trailEmployeeId, setTrailEmployeeId] = useState(null);
  const [styleRevision, setStyleRevision] = useState(0);

  const showTrail = Boolean(selectedEmployee && trailEmployeeId === selectedEmployee.id);
  const trailQuery = useEmployeeLocationTrail(selectedEmployee?.id, showTrail);
  const trailEvents = useMemo(() => trailQuery.data || [], [trailQuery.data]);

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const styleReadyRef = useRef(false);
  const hasAutoFittedRef = useRef(false);
  const employeeMarkersRef = useRef([]);
  const schoolTagMarkersRef = useRef([]);
  const distanceLabelMarkerRef = useRef(null);
  const eventMarkerRef = useRef(null);

  const schoolsRef = useRef(schools);
  const onSelectEmployeeRef = useRef(onSelectEmployee);
  const onSelectSchoolRef = useRef(onSelectSchool);
  const onClearSelectionRef = useRef(onClearSelection);

  useEffect(() => {
    schoolsRef.current = schools;
    onSelectEmployeeRef.current = onSelectEmployee;
    onSelectSchoolRef.current = onSelectSchool;
    onClearSelectionRef.current = onClearSelection;
  }, [schools, onSelectEmployee, onSelectSchool, onClearSelection]);

  // Escape key closes active floating card / selection
  useEffect(() => {
    if (!selectedEmployee && !selectedSchool && !selectedEvent) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setTrailEmployeeId(null);
        onClearSelectionRef.current?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedEmployee, selectedSchool, selectedEvent]);

  const placedEmployees = useMemo(() => {
    const mappable = employees.filter(
      (emp) =>
        emp.location?.latitude != null
        && emp.location?.longitude != null
        && (
          emp.location?.signal_state === 'live'
          || showOfflinePins
          || emp.id === selectedEmployee?.id
        ),
    );
    return spreadCollidingPositions(mappable);
  }, [employees, showOfflinePins, selectedEmployee?.id]);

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
          const lngLat = getSchoolAnchorLngLat(s);
          return lngLat ? { school: s, lngLat } : null;
        })
        .filter(Boolean),
    [schools],
  );

  const selectedEmployeeAssignedSchool = useMemo(
    () => (selectedEmployee ? schools.find((s) => s.id === selectedEmployee.school) || null : null),
    [schools, selectedEmployee],
  );

  const distanceInfo = useMemo(() => {
    if (!selectedEmployee || !selectedEmployeeAssignedSchool) return null;
    const status = selectedEmployee.location?.status;
    if (status !== 'outside_facility' && status !== 'other_school') return null;
    const empLat = selectedEmployee.location?.latitude;
    const empLng = selectedEmployee.location?.longitude;
    if (empLat == null || empLng == null) return null;
    const schoolLngLat = getSchoolAnchorLngLat(selectedEmployeeAssignedSchool);
    if (!schoolLngLat) return null;

    const meters = calculateDistanceMeters(
      Number(empLat),
      Number(empLng),
      schoolLngLat[1],
      schoolLngLat[0],
    );
    return {
      fromLngLat: [Number(empLng), Number(empLat)],
      toLngLat: schoolLngLat,
      midLngLat: [(Number(empLng) + schoolLngLat[0]) / 2, (Number(empLat) + schoolLngLat[1]) / 2],
      meters,
      label: `${formatDistanceMeters(meters)} to assigned school`,
    };
  }, [selectedEmployee, selectedEmployeeAssignedSchool]);

  const selectedSchoolStats = useMemo(() => {
    if (!selectedSchool) return null;
    const pool = allEmployees.length > 0 ? allEmployees : employees;
    const assigned = pool.filter((e) => e.school === selectedSchool.id);
    const visitors = pool.filter(
      (e) =>
        e.school !== selectedSchool.id
        && e.location?.status === 'other_school'
        && e.location?.detected_school === selectedSchool.id,
    );
    let inside = 0;
    let outside = 0;
    let unverified = 0;
    for (const emp of assigned) {
      const st = emp.location?.status;
      if (st === 'in_facility') inside += 1;
      else if (st === 'outside_facility' || st === 'other_school') outside += 1;
      else unverified += 1;
    }
    return {
      total: assigned.length,
      inside,
      outside,
      unverified,
      visitors: visitors.length,
    };
  }, [selectedSchool, allEmployees, employees]);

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
    const handleRotate = () => {
      setBearing(map.getBearing());
    };
    const handleMapClick = (e) => {
      if (map.getLayer(SCHOOLS_FILL_LAYER_ID)) {
        const hit = map.queryRenderedFeatures(e.point, { layers: [SCHOOLS_FILL_LAYER_ID] });
        if (hit.length > 0) {
          const hitId = hit[0].properties?.id ?? hit[0].id;
          const found = schoolsRef.current.find((s) => String(s.id) === String(hitId));
          if (found) {
            setTrailEmployeeId(null);
            onSelectSchoolRef.current?.(found);
            return;
          }
        }
      }
      setTrailEmployeeId(null);
      onClearSelectionRef.current?.();
    };
    const handleMouseMove = (e) => {
      if (!map.getLayer(SCHOOLS_FILL_LAYER_ID)) return;
      const hit = map.queryRenderedFeatures(e.point, { layers: [SCHOOLS_FILL_LAYER_ID] });
      if (hit.length > 0) {
        const hitId = hit[0].properties?.id ?? hit[0].id;
        map.getCanvas().style.cursor = 'pointer';
        setHoveredSchoolId((prev) => (prev === hitId ? prev : hitId));
      } else {
        map.getCanvas().style.cursor = '';
        setHoveredSchoolId((prev) => (prev === null ? prev : null));
      }
    };

    map.on('style.load', handleStyleReady);
    map.on('load', handleStyleReady);
    map.on('rotate', handleRotate);
    map.on('click', handleMapClick);
    map.on('mousemove', handleMouseMove);

    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => map.resize())
      : null;
    observer?.observe(el);

    mapRef.current = map;

    return () => {
      observer?.disconnect();
      map.off('style.load', handleStyleReady);
      map.off('load', handleStyleReady);
      map.off('rotate', handleRotate);
      map.off('click', handleMapClick);
      map.off('mousemove', handleMouseMove);
      styleReadyRef.current = false;
      employeeMarkersRef.current.forEach((m) => m.remove());
      employeeMarkersRef.current = [];
      schoolTagMarkersRef.current.forEach((m) => m.remove());
      schoolTagMarkersRef.current = [];
      distanceLabelMarkerRef.current?.remove();
      distanceLabelMarkerRef.current = null;
      eventMarkerRef.current?.remove();
      eventMarkerRef.current = null;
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

  // Sync WebGL GeoJSON polygon source + interactive hover/select styling
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    const styleCfg = getMapStyleConfig(mapStyle);
    const activeSchoolId = selectedSchool?.id ?? -1;
    const hoverId = hoveredSchoolId ?? -1;
    const fillOpacityExpr = [
      'case',
      ['==', ['get', 'id'], activeSchoolId],
      Math.min(styleCfg.polygonOpacity + 0.16, 0.42),
      ['==', ['get', 'id'], hoverId],
      Math.min(styleCfg.polygonOpacity + 0.1, 0.34),
      styleCfg.polygonOpacity,
    ];
    const lineWidthExpr = [
      'case',
      ['==', ['get', 'id'], activeSchoolId],
      3.5,
      ['==', ['get', 'id'], hoverId],
      3.0,
      2.2,
    ];

    try {
      const existingSource = map.getSource(SCHOOLS_SOURCE_ID);

      if (existingSource) {
        existingSource.setData(schoolsFeatureCollection);
        if (map.getLayer(SCHOOLS_FILL_LAYER_ID)) {
          map.setPaintProperty(SCHOOLS_FILL_LAYER_ID, 'fill-color', styleCfg.polygonFill);
          map.setPaintProperty(SCHOOLS_FILL_LAYER_ID, 'fill-opacity', fillOpacityExpr);
        }
        if (map.getLayer(SCHOOLS_LINE_LAYER_ID)) {
          map.setPaintProperty(SCHOOLS_LINE_LAYER_ID, 'line-color', styleCfg.polygonStroke);
          map.setPaintProperty(SCHOOLS_LINE_LAYER_ID, 'line-width', lineWidthExpr);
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
            'fill-opacity': fillOpacityExpr,
          },
        });
        map.addLayer({
          id: SCHOOLS_LINE_LAYER_ID,
          type: 'line',
          source: SCHOOLS_SOURCE_ID,
          paint: {
            'line-color': styleCfg.polygonStroke,
            'line-width': lineWidthExpr,
          },
        });
      }
    } catch {
      // Style is mid-transition; next style.load event will re-run this effect.
    }
  }, [schoolsFeatureCollection, mapStyle, styleRevision, hoveredSchoolId, selectedSchool?.id]);

  // Sync GPS accuracy ring (only for GPS-grade readings <= 500m)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    const lat = selectedEmployee?.location?.latitude;
    const lng = selectedEmployee?.location?.longitude;
    const acc = Number(selectedEmployee?.location?.accuracy_meters);
    const showRing = lat != null && lng != null && Number.isFinite(acc) && acc > 0 && acc <= 500;
    const ringData = showRing
      ? { type: 'FeatureCollection', features: [createCirclePolygon(Number(lng), Number(lat), acc)] }
      : EMPTY_FC;

    try {
      const existing = map.getSource(ACCURACY_SOURCE_ID);
      if (existing) {
        existing.setData(ringData);
      } else {
        map.addSource(ACCURACY_SOURCE_ID, { type: 'geojson', data: ringData });
        map.addLayer({
          id: ACCURACY_FILL_LAYER_ID,
          type: 'fill',
          source: ACCURACY_SOURCE_ID,
          paint: {
            'fill-color': '#0038a8',
            'fill-opacity': 0.12,
          },
        });
        map.addLayer({
          id: ACCURACY_LINE_LAYER_ID,
          type: 'line',
          source: ACCURACY_SOURCE_ID,
          paint: {
            'line-color': '#0038a8',
            'line-width': 1.5,
            'line-dasharray': [2, 2],
            'line-opacity': 0.7,
          },
        });
      }
    } catch {
      // Wait for next style revision
    }
  }, [selectedEmployee, styleRevision]);

  // Sync dashed distance line & midpoint label to assigned school when outside/other_school
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    const lineData = distanceInfo
      ? {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: [distanceInfo.fromLngLat, distanceInfo.toLngLat],
              },
            },
          ],
        }
      : EMPTY_FC;

    try {
      const existing = map.getSource(DISTANCE_SOURCE_ID);
      if (existing) {
        existing.setData(lineData);
      } else {
        map.addSource(DISTANCE_SOURCE_ID, { type: 'geojson', data: lineData });
        map.addLayer({
          id: DISTANCE_LINE_LAYER_ID,
          type: 'line',
          source: DISTANCE_SOURCE_ID,
          paint: {
            'line-color': '#b91c1c',
            'line-width': 2.5,
            'line-dasharray': [3, 2],
            'line-opacity': 0.85,
          },
        });
      }
    } catch {
      // Wait for next style revision
    }

    distanceLabelMarkerRef.current?.remove();
    distanceLabelMarkerRef.current = null;
    if (distanceInfo) {
      const pill = document.createElement('div');
      pill.className = 'facility-distance-pill';
      pill.textContent = distanceInfo.label;
      distanceLabelMarkerRef.current = new maplibregl.Marker({
        element: pill,
        anchor: 'center',
      })
        .setLngLat(distanceInfo.midLngLat)
        .addTo(map);
    }
  }, [distanceInfo, styleRevision]);

  // Sync movement trail polyline & stop dots when user toggles Trail ON
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    const coords = showTrail
      ? trailEvents.map((ev) => [Number(ev.longitude), Number(ev.latitude)])
      : [];

    const features = [];
    if (coords.length >= 2) {
      features.push({
        type: 'Feature',
        properties: { kind: 'line' },
        geometry: { type: 'LineString', coordinates: coords },
      });
    }
    if (showTrail) {
      trailEvents.forEach((ev, idx) => {
        features.push({
          type: 'Feature',
          properties: { kind: 'point', idx: idx + 1 },
          geometry: {
            type: 'Point',
            coordinates: [Number(ev.longitude), Number(ev.latitude)],
          },
        });
      });
    }

    const trailData = { type: 'FeatureCollection', features };

    try {
      const existing = map.getSource(TRAIL_SOURCE_ID);
      if (existing) {
        existing.setData(trailData);
      } else {
        map.addSource(TRAIL_SOURCE_ID, { type: 'geojson', data: trailData });
        map.addLayer({
          id: TRAIL_LINE_LAYER_ID,
          type: 'line',
          source: TRAIL_SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'line'],
          paint: {
            'line-color': '#0038a8',
            'line-width': 3,
            'line-opacity': 0.85,
          },
        });
        map.addLayer({
          id: TRAIL_POINTS_LAYER_ID,
          type: 'circle',
          source: TRAIL_SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'point'],
          paint: {
            'circle-radius': 5,
            'circle-color': '#fcd116',
            'circle-stroke-color': '#0038a8',
            'circle-stroke-width': 2,
          },
        });
      }
    } catch {
      // Wait for next style revision
    }

    if (showTrail && coords.length >= 2) {
      const bounds = getLatLngPointsBounds(coords.map(([lng, lat]) => [lat, lng]));
      if (bounds) {
        map.fitBounds(bounds, { padding: 90, maxZoom: 18, duration: 600 });
      }
    }
  }, [showTrail, trailEvents, styleRevision]);

  // Sync clicked History event marker
  useEffect(() => {
    const map = mapRef.current;
    eventMarkerRef.current?.remove();
    eventMarkerRef.current = null;
    if (!map || !selectedEvent || selectedEvent.latitude == null || selectedEvent.longitude == null) {
      return;
    }

    const el = document.createElement('div');
    el.className = 'facility-event-pin';
    const pulse = document.createElement('span');
    pulse.className = 'facility-pin-pulse';
    pulse.style.background = '#0038a8';
    el.appendChild(pulse);

    eventMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
      .setLngLat([Number(selectedEvent.longitude), Number(selectedEvent.latitude)])
      .addTo(map);
  }, [selectedEvent]);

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

  // Handle explicit focus actions (clicking employee, Focus school, Fit all, History event)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;

    if (focusTarget.type === 'point' && focusTarget.coords) {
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

  // Sync clickable floating school name tags
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    schoolTagMarkersRef.current.forEach((m) => m.remove());
    const isDark = getMapStyleConfig(mapStyle).isDark;
    schoolTagMarkersRef.current = schoolTags.map(({ school, lngLat }) =>
      new maplibregl.Marker({
        element: createSchoolTagElement(
          school,
          isDark,
          selectedSchool?.id === school.id,
          (clickedSchool) => {
            setTrailEmployeeId(null);
            onSelectSchoolRef.current?.(clickedSchool);
          },
        ),
        anchor: 'center',
      })
        .setLngLat(lngLat)
        .addTo(map),
    );
  }, [schoolTags, mapStyle, selectedSchool?.id]);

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
        onSelectEmployeeRef.current?.(emp);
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

  const resetNorth = () => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ bearing: 0, pitch: is3D ? 30 : 0, duration: 350 });
  };

  const selectedMeta = selectedEmployee ? getLocationStatusMeta(selectedEmployee.location.status) : null;
  const activeLat = selectedEmployee?.location?.latitude ?? selectedEvent?.latitude ?? null;
  const activeLng = selectedEmployee?.location?.longitude ?? selectedEvent?.longitude ?? null;
  const reverseGeocodeQuery = useReverseGeocode(activeLat, activeLng);

  const selectedAddress = useMemo(() => {
    if (activeLat == null || activeLng == null) return '';
    if (reverseGeocodeQuery.data) return reverseGeocodeQuery.data;
    if (reverseGeocodeQuery.isPending) return 'Looking up address...';
    const detectedName = selectedEmployee?.location?.detected_school_name ?? selectedEvent?.detected_school_name;
    const status = selectedEmployee?.location?.status ?? selectedEvent?.status;
    return formatNearestSchoolFallback(activeLat, activeLng, schools, detectedName, status);
  }, [
    activeLat,
    activeLng,
    reverseGeocodeQuery.data,
    reverseGeocodeQuery.isPending,
    schools,
    selectedEmployee?.location?.detected_school_name,
    selectedEmployee?.location?.status,
    selectedEvent?.detected_school_name,
    selectedEvent?.status,
  ]);

  const selectedAccuracyLabel = formatAccuracyLabel(selectedEmployee?.location?.accuracy_meters);
  const selectedRawCoords = activeLat != null && activeLng != null
    ? `${Number(activeLat).toFixed(5)}, ${Number(activeLng).toFixed(5)}`
    : '';

  const selectedEventMeta = selectedEvent ? getLocationStatusMeta(selectedEvent.status) : null;

  return (
    <div className="facility-map-modern relative isolate z-0 h-[440px] w-full overflow-hidden bg-slate-100 lg:h-full">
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

      {/* Floating Bottom-Right Sleek Glass Controls (+, -, Compass, 3D Tilt, Fit All) */}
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
          onClick={resetNorth}
          aria-label="Reset map orientation to north"
          title="Reset north"
          className="flex h-9 w-9 items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Compass
            size={15}
            aria-hidden="true"
            style={{ transform: `rotate(${-bearing}deg)`, transition: 'transform 150ms ease' }}
          />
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
          aria-label="Fit all schools in view"
          title="Fit all schools"
          className="flex h-9 w-9 items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Maximize2 size={15} aria-hidden="true" />
        </button>
      </div>

      {/* Floating Bottom-Left Selected Employee Card */}
      {selectedEmployee && selectedMeta && (
        <div
          role="dialog"
          aria-label={`Location details for ${selectedEmployee.full_name}`}
          className="pointer-events-auto absolute bottom-3 left-3 right-16 z-20 max-w-xs rounded-xl border border-slate-900/10 bg-white/95 p-3.5 shadow-xl backdrop-blur-md"
        >
          <div className="flex items-start justify-between gap-2">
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
              onClick={() => {
                setTrailEmployeeId(null);
                onClearSelection?.();
              }}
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
            {selectedEmployee.location.signal_state === 'live' ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                Live
              </span>
            ) : (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                {selectedEmployee.location.signal_state === 'offline' ? 'Signed out' : 'Last known'}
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
            {selectedEmployee.location.status === 'offline' && selectedEmployee.location.last_status && (
              <div className="truncate pl-4 text-slate-500">
                Last status: <strong className="font-medium text-slate-700">{getLocationStatusMeta(selectedEmployee.location.last_status).label}</strong>
              </div>
            )}
            {selectedEmployee.location.detected_school_name && selectedEmployee.location.status === 'other_school' && (
              <div className="truncate pl-4 font-medium text-amber-800">
                Currently at {selectedEmployee.location.detected_school_name}
              </div>
            )}
            {distanceInfo && (
              <div className="truncate pl-4 font-medium text-red-700">
                {distanceInfo.label}
              </div>
            )}
            {selectedEmployee.location.latitude != null ? (
              <div
                className="flex items-start gap-1.5 text-slate-600"
                title={selectedRawCoords ? `Coordinates: ${selectedRawCoords}` : undefined}
              >
                <MapPin size={12} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span className="leading-snug">
                  {selectedAddress}
                  {selectedAccuracyLabel ? (
                    <span className="text-slate-400"> · {selectedAccuracyLabel}</span>
                  ) : null}
                </span>
              </div>
            ) : (
              <div className="pl-4 font-medium text-red-700">
                {formatErrorCode(selectedEmployee.location.location_error)}
              </div>
            )}
            <div className="flex items-center gap-1.5 text-slate-500">
              <Clock size={12} className="shrink-0 text-slate-400" aria-hidden="true" />
              <span>
                {selectedEmployee.location.signal_state === 'live'
                  ? `Updated ${formatRelativeTime(selectedEmployee.location.last_ping_at)}`
                  : `Last seen ${formatRelativeTime(selectedEmployee.location.last_ping_at)}`}
              </span>
            </div>
          </div>

          {/* Quick Actions: Trail toggle, Assigned school focus, Employee profile */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
            <button
              type="button"
              aria-pressed={showTrail}
              onClick={() => setTrailEmployeeId((prev) => (prev === selectedEmployee.id ? null : selectedEmployee.id))}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${
                showTrail
                  ? 'border-primary bg-primary text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Route size={11} aria-hidden="true" />
              {showTrail
                ? trailQuery.isPending
                  ? 'Loading...'
                  : `Trail (${trailEvents.length})`
                : 'Trail'}
            </button>
            {selectedEmployeeAssignedSchool && (
              <button
                type="button"
                onClick={() => onFocusSchool?.(selectedEmployeeAssignedSchool)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                <LocateFixed size={11} aria-hidden="true" />
                School
              </button>
            )}
            <Link
              to={`/employees/${selectedEmployee.id}`}
              className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-primary hover:bg-blue-50"
            >
              Profile
              <ExternalLink size={11} aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}

      {/* Floating Bottom-Left Selected School Summary Card */}
      {!selectedEmployee && selectedSchool && selectedSchoolStats && (
        <div
          role="dialog"
          aria-label={`Facility summary for ${selectedSchool.name}`}
          className="pointer-events-auto absolute bottom-3 left-3 right-16 z-20 max-w-xs rounded-xl border border-slate-900/10 bg-white/95 p-3.5 shadow-xl backdrop-blur-md"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Building2 size={17} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-slate-900">{selectedSchool.name}</h3>
                <p className="text-[11px] text-slate-500">
                  {selectedSchool.has_polygon ? 'GeoJSON geofence active' : 'Point location only'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Close school summary"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-1.5 border-t border-slate-100 pt-2.5 text-center">
            <div className="rounded-lg bg-emerald-50/80 px-2 py-1.5">
              <div className="text-sm font-bold tabular-nums text-emerald-800">{selectedSchoolStats.inside}</div>
              <div className="text-[10px] font-medium text-emerald-700">Inside</div>
            </div>
            <div className="rounded-lg bg-red-50/80 px-2 py-1.5">
              <div className="text-sm font-bold tabular-nums text-red-800">{selectedSchoolStats.outside}</div>
              <div className="text-[10px] font-medium text-red-700">Outside</div>
            </div>
            <div className="rounded-lg bg-slate-100 px-2 py-1.5">
              <div className="text-sm font-bold tabular-nums text-slate-700">{selectedSchoolStats.unverified}</div>
              <div className="text-[10px] font-medium text-slate-500">Offline</div>
            </div>
          </div>

          {selectedSchoolStats.visitors > 0 && (
            <p className="mt-2 text-[11px] font-medium text-amber-800">
              +{selectedSchoolStats.visitors} visiting personnel from other schools
            </p>
          )}

          <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 pt-2.5">
            <button
              type="button"
              onClick={() => onFocusSchool?.(selectedSchool)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LocateFixed size={11} aria-hidden="true" />
              Zoom to zone
            </button>
            {!isPrincipal && (
              isPolygonFiltered ? (
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <X size={11} aria-hidden="true" />
                  Show all
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onFilterToSchool?.(selectedSchool.id)}
                  className="ml-auto inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-primary/90"
                >
                  <Filter size={11} aria-hidden="true" />
                  Filter roster
                </button>
              )
            )}
          </div>
        </div>
      )}

      {/* Floating Bottom-Left Selected History Event Card */}
      {!selectedEmployee && !selectedSchool && selectedEvent && selectedEventMeta && (
        <div
          role="dialog"
          aria-label={`Movement event for ${selectedEvent.employee_name}`}
          className="pointer-events-auto absolute bottom-3 left-3 right-16 z-20 max-w-xs rounded-xl border border-slate-900/10 bg-white/95 p-3.5 shadow-xl backdrop-blur-md"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">Movement Event</p>
              <h3 className="truncate text-sm font-bold text-slate-900">{selectedEvent.employee_name}</h3>
            </div>
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Close movement event details"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="mt-2 flex items-center gap-1.5">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${selectedEventMeta.badgeClass}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${selectedEventMeta.dotClass}`} aria-hidden="true" />
              {selectedEventMeta.label}
            </span>
          </div>

          <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
            <div
              className="flex items-start gap-1.5"
              title={selectedRawCoords ? `Coordinates: ${selectedRawCoords}` : undefined}
            >
              <MapPin size={12} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="leading-snug">{selectedAddress}</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-500">
              <Clock size={12} className="shrink-0 text-slate-400" aria-hidden="true" />
              <span>
                {new Date(selectedEvent.recorded_at).toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
