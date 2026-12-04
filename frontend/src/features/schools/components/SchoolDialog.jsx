import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { Check, Crosshair, LocateFixed, MapPin, PenTool, School, Trash2, Undo2, Upload, X } from 'lucide-react';
import AccessibleDialog from '../../../components/common/AccessibleDialog';
import { extractGeoJsonPolygon, getGeoJsonCentroid } from '../../location/utils/locationFormatters';
import { getGeoJsonBounds, getMapStyleConfig } from '../../location/utils/maplibreStyles';
import { MapStyleSwitcher } from '../../location/components/MapTileToggle';

const DIVISION_OFFICE_LNG_LAT = [121.617800, 13.937200]; // [lng, lat]
const BOUNDARY_SOURCE_ID = 'school-dialog-boundary';
const BOUNDARY_FILL_ID = 'school-dialog-boundary-fill';
const BOUNDARY_LINE_ID = 'school-dialog-boundary-line';
const DRAFT_SOURCE_ID = 'school-dialog-draft';
const DRAFT_FILL_ID = 'school-dialog-draft-fill';
const DRAFT_LINE_ID = 'school-dialog-draft-line';

function createSchoolPinEl() {
  const el = document.createElement('div');
  el.className = 'school-map-pin';
  el.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 22v-4a2 2 0 1 0-4 0v4"/><path d="m18 10 3.447 1.724a1 1 0 0 1 .553.894V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-7.382a1 1 0 0 1 .553-.894L6 10"/><path d="M18 5v17"/><path d="m4 6 7.106-3.553a2 2 0 0 1 1.788 0L20 6"/><path d="M6 5v17"/><circle cx="12" cy="9" r="2"/></svg>`;
  return el;
}

function createDraftVertexEl(isFirst) {
  const el = document.createElement('div');
  Object.assign(el.style, {
    width: isFirst ? '12px' : '10px',
    height: isFirst ? '12px' : '10px',
    borderRadius: '9999px',
    background: isFirst ? '#15803d' : '#0038a8',
    border: '2px solid #ffffff',
    boxShadow: '0 2px 6px rgba(15,23,42,0.35)',
  });
  return el;
}

function buildDrawnPolygon(vertices) {
  const ring = vertices.map(([lat, lng]) => [Number(lng.toFixed(7)), Number(lat.toFixed(7))]);
  ring.push([...ring[0]]);
  return { type: 'Polygon', coordinates: [ring] };
}

function buildDraftFeatureCollection(vertices) {
  if (vertices.length >= 3) {
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: buildDrawnPolygon(vertices),
        },
      ],
    };
  }
  if (vertices.length === 2) {
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: vertices.map(([lat, lng]) => [lng, lat]),
          },
        },
      ],
    };
  }
  return { type: 'FeatureCollection', features: [] };
}

export default function SchoolDialog({ school, deleting, pending, error, onClose, onSubmit }) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const styleReadyRef = useRef(false);
  const pinMarkerRef = useRef(null);
  const draftMarkersRef = useRef([]);

  const [name, setName] = useState(school?.name || '');
  // point is stored as [lat, lng] to match form display & backend serializer
  const [point, setPoint] = useState(school?.latitude != null && school?.longitude != null
    ? [Number(school.latitude), Number(school.longitude)] : null);
  const [boundary, setBoundary] = useState(school?.boundary_geojson || null);
  const [mapStyle, setMapStyle] = useState('vector');
  const [styleRevision, setStyleRevision] = useState(0);
  const [geoError, setGeoError] = useState('');
  const [isDrawing, setIsDrawing] = useState(false);
  const [draftVertices, setDraftVertices] = useState([]);
  const geoFileInputRef = useRef(null);

  const isDrawingRef = useRef(isDrawing);
  useEffect(() => {
    isDrawingRef.current = isDrawing;
  }, [isDrawing]);

  const fieldErrors = error?.response?.data;
  const hasMap = !deleting;

  // Initialize MapLibre GL JS inside the dialog
  useEffect(() => {
    if (!hasMap || !mapContainerRef.current || mapRef.current) return undefined;

    const initialCenter = school?.latitude != null && school?.longitude != null
      ? [Number(school.longitude), Number(school.latitude)]
      : DIVISION_OFFICE_LNG_LAT;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: getMapStyleConfig('vector').style,
      center: initialCenter,
      zoom: 16,
      maxZoom: 20,
      attributionControl: { compact: true },
    });

    const onStyleReady = () => {
      styleReadyRef.current = true;
      setStyleRevision((r) => r + 1);
    };
    map.on('style.load', onStyleReady);
    map.on('load', onStyleReady);

    map.on('click', (event) => {
      const clicked = [event.lngLat.lat, event.lngLat.lng];
      if (isDrawingRef.current) {
        setDraftVertices((prev) => [...prev, clicked]);
      } else {
        setPoint(clicked);
      }
    });

    if (school?.boundary_geojson) {
      const bounds = getGeoJsonBounds(school.boundary_geojson);
      if (bounds) {
        map.once('load', () => {
          map.fitBounds(bounds, { padding: 48, maxZoom: 18, duration: 0 });
        });
      }
    }

    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => map.resize())
      : null;
    observer?.observe(mapContainerRef.current);

    mapRef.current = map;

    return () => {
      observer?.disconnect();
      map.off('style.load', onStyleReady);
      map.off('load', onStyleReady);
      styleReadyRef.current = false;
      pinMarkerRef.current?.remove();
      pinMarkerRef.current = null;
      draftMarkersRef.current.forEach((m) => m.remove());
      draftMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [hasMap, school?.boundary_geojson, school?.latitude, school?.longitude]);

  // Switch basemap style
  const appliedStyleRef = useRef('vector');
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedStyleRef.current === mapStyle) return;
    appliedStyleRef.current = mapStyle;
    styleReadyRef.current = false;
    map.setStyle(getMapStyleConfig(mapStyle).style);
  }, [mapStyle]);

  // Sync saved boundary GeoJSON layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    const styleCfg = getMapStyleConfig(mapStyle);
    const data = boundary && !isDrawing
      ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: boundary }] }
      : { type: 'FeatureCollection', features: [] };

    try {
      const src = map.getSource(BOUNDARY_SOURCE_ID);
      if (src) {
        src.setData(data);
        if (map.getLayer(BOUNDARY_FILL_ID)) {
          map.setPaintProperty(BOUNDARY_FILL_ID, 'fill-color', styleCfg.polygonFill);
          map.setPaintProperty(BOUNDARY_FILL_ID, 'fill-opacity', styleCfg.polygonOpacity);
        }
        if (map.getLayer(BOUNDARY_LINE_ID)) {
          map.setPaintProperty(BOUNDARY_LINE_ID, 'line-color', styleCfg.polygonStroke);
        }
      } else {
        map.addSource(BOUNDARY_SOURCE_ID, { type: 'geojson', data });
        map.addLayer({
          id: BOUNDARY_FILL_ID,
          type: 'fill',
          source: BOUNDARY_SOURCE_ID,
          paint: { 'fill-color': styleCfg.polygonFill, 'fill-opacity': styleCfg.polygonOpacity },
        });
        map.addLayer({
          id: BOUNDARY_LINE_ID,
          type: 'line',
          source: BOUNDARY_SOURCE_ID,
          paint: { 'line-color': styleCfg.polygonStroke, 'line-width': 2.5 },
        });
      }
    } catch {
      // Style is mid-transition; next style.load will re-run.
    }
  }, [boundary, isDrawing, mapStyle, styleRevision]);

  // Sync draft drawing polygon & vertex markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    const data = isDrawing
      ? buildDraftFeatureCollection(draftVertices)
      : { type: 'FeatureCollection', features: [] };

    try {
      const src = map.getSource(DRAFT_SOURCE_ID);
      if (src) {
        src.setData(data);
      } else {
        map.addSource(DRAFT_SOURCE_ID, { type: 'geojson', data });
        map.addLayer({
          id: DRAFT_FILL_ID,
          type: 'fill',
          source: DRAFT_SOURCE_ID,
          paint: { 'fill-color': '#0038a8', 'fill-opacity': 0.2 },
        });
        map.addLayer({
          id: DRAFT_LINE_ID,
          type: 'line',
          source: DRAFT_SOURCE_ID,
          paint: { 'line-color': '#0038a8', 'line-width': 2.5, 'line-dasharray': [2, 2] },
        });
      }
    } catch {
      // Style is mid-transition; next style.load will re-run.
    }
  }, [draftVertices, isDrawing, styleRevision]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    draftMarkersRef.current.forEach((m) => m.remove());
    if (!isDrawing) {
      draftMarkersRef.current = [];
      return;
    }
    draftMarkersRef.current = draftVertices.map(([lat, lng], idx) =>
      new maplibregl.Marker({ element: createDraftVertexEl(idx === 0), anchor: 'center' })
        .setLngLat([lng, lat])
        .addTo(map),
    );
  }, [draftVertices, isDrawing]);

  // Sync school center pin marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!point || isDrawing) {
      pinMarkerRef.current?.remove();
      pinMarkerRef.current = null;
      return;
    }
    if (!pinMarkerRef.current) {
      pinMarkerRef.current = new maplibregl.Marker({ element: createSchoolPinEl(), anchor: 'center' })
        .setLngLat([point[1], point[0]])
        .addTo(map);
    } else {
      pinMarkerRef.current.setLngLat([point[1], point[0]]);
    }
  }, [point, isDrawing]);

  const handleUseCenter = () => {
    const center = mapRef.current?.getCenter();
    if (center) setPoint([center.lat, center.lng]);
  };

  const handleCenterOnPin = () => {
    if (point && mapRef.current) {
      mapRef.current.flyTo({ center: [point[1], point[0]], zoom: Math.max(mapRef.current.getZoom(), 16), duration: 450 });
    }
  };

  const handleResetView = () => {
    mapRef.current?.flyTo({ center: DIVISION_OFFICE_LNG_LAT, zoom: 16, duration: 450 });
  };

  const handleStartDrawing = () => {
    setGeoError('');
    setDraftVertices([]);
    setIsDrawing(true);
  };

  const handleFinishDrawing = () => {
    if (draftVertices.length < 3) {
      setGeoError('Click at least 3 corners on the map to form a polygon.');
      return;
    }
    const polygon = buildDrawnPolygon(draftVertices);
    setBoundary(polygon);
    setIsDrawing(false);
    setDraftVertices([]);
    setGeoError('');
    const centroid = getGeoJsonCentroid(polygon);
    if (centroid && !point) setPoint(centroid);
  };

  const handleCancelDrawing = () => {
    setIsDrawing(false);
    setDraftVertices([]);
    setGeoError('');
  };

  const handleGeoJsonUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setGeoError('');
    setIsDrawing(false);
    setDraftVertices([]);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const polygon = extractGeoJsonPolygon(parsed);
      setBoundary(polygon);
      const centroid = getGeoJsonCentroid(polygon);
      if (centroid && !point) setPoint(centroid);
      const bounds = getGeoJsonBounds(polygon);
      if (bounds && mapRef.current) {
        mapRef.current.fitBounds(bounds, { padding: 48, maxZoom: 18, duration: 500 });
      }
    } catch (err) {
      setGeoError(err?.message || 'Invalid GeoJSON file.');
    } finally {
      if (geoFileInputRef.current) geoFileInputRef.current.value = '';
    }
  };

  return (
    <AccessibleDialog
      onClose={() => { if (!pending) onClose(); }}
      labelledBy="school-dialog-title"
      describedBy="school-dialog-description"
      noBackdropClose={deleting || pending}
      className={`flex flex-col overflow-hidden bg-white p-0 rounded-xl border border-slate-200 shadow-2xl max-h-[calc(100dvh-24px)] ${
        hasMap ? 'w-full max-w-[920px]' : 'w-full max-w-[500px]'
      }`}
    >
      <form
        className="flex flex-col flex-1 min-h-0"
        onSubmit={(event) => {
          event.preventDefault();
          let finalBoundary = boundary;
          let finalPoint = point;

          if (hasMap && isDrawing) {
            if (draftVertices.length < 3) {
              setGeoError('Place at least 3 corners to finish the polygon, or click Cancel to stop drawing.');
              return;
            }
            finalBoundary = buildDrawnPolygon(draftVertices);
            setBoundary(finalBoundary);
            setIsDrawing(false);
            setDraftVertices([]);
            setGeoError('');
            if (!finalPoint) {
              const centroid = getGeoJsonCentroid(finalBoundary);
              if (centroid) {
                finalPoint = centroid;
                setPoint(centroid);
              }
            }
          }

          onSubmit({
            name,
            ...(hasMap && finalPoint ? { latitude: finalPoint[0].toFixed(6), longitude: finalPoint[1].toFixed(6) } : {}),
            ...(hasMap ? { boundary_geojson: finalBoundary } : {}),
          });
        }}
      >
        <div className="relative flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-5 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0 pr-10">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                deleting ? 'border-red-200 bg-red-50 text-error' : 'border-blue-200 bg-blue-50 text-primary'
              }`}
            >
              {deleting ? <Trash2 size={20} aria-hidden="true" /> : <School size={21} strokeWidth={1.7} aria-hidden="true" />}
            </span>
            <div>
              <h2 id="school-dialog-title" className="text-lg font-semibold tracking-tight text-slate-900">
                {deleting ? 'Delete school' : school ? 'Edit school' : 'Add school'}
              </h2>
              <p id="school-dialog-description" className="mt-0.5 text-xs text-slate-500">
                {deleting
                  ? 'This removes the school from the directory. This action cannot be undone.'
                  : school
                    ? 'Update the school name, map pin, and GeoJSON facility polygon.'
                    : 'Enter the official school name, pin its location, and define its facility polygon.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="absolute right-3.5 top-3.5 btn btn-ghost btn-square btn-sm text-slate-400 hover:text-slate-700"
            aria-label="Close dialog"
            disabled={pending}
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="px-6 py-5 overflow-y-auto flex-1 min-h-0 space-y-5">
          {deleting ? (
            <>
              <div className="flex items-center gap-3 rounded border border-slate-200 px-4 py-3 text-sm text-slate-700">
                <School size={20} className="shrink-0 text-slate-500" aria-hidden="true" />
                <strong className="break-words">{school.name}</strong>
              </div>
              <p className="text-xs text-slate-500">Personnel must be reassigned before this school can be removed.</p>
            </>
          ) : (
            <>
              <div>
                <label htmlFor="school-name" className="block text-sm font-semibold text-slate-700 mb-2">
                  School name
                </label>
                <input
                  type="text"
                  id="school-name"
                  maxLength={100}
                  required
                  disabled={pending}
                  value={name}
                  placeholder="Enter the official school name"
                  autoComplete="off"
                  className={`input input-bordered w-full text-sm ${fieldErrors?.name ? 'input-error' : ''}`}
                  aria-invalid={Boolean(fieldErrors?.name)}
                  aria-describedby={fieldErrors?.name ? 'error-name' : 'school-name-hint'}
                  onChange={(event) => setName(event.target.value)}
                />
                {fieldErrors?.name ? (
                  <p id="error-name" className="mt-2 text-xs text-error">
                    {[].concat(fieldErrors.name).join(' ')}
                  </p>
                ) : (
                  <p id="school-name-hint" className="mt-1.5 text-xs text-slate-500">
                    Use the name shown in official personnel records.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span id="school-location-label" className="text-sm font-semibold text-slate-700">
                    School location
                  </span>
                  {point ? (
                    <p role="status" className="inline-flex items-center gap-1.5 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium tabular-nums text-primary">
                      <MapPin size={14} aria-hidden="true" />
                      <span>{point[0].toFixed(6)}, {point[1].toFixed(6)}</span>
                    </p>
                  ) : (
                    <span className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-500">
                      No pin placed
                    </span>
                  )}
                </div>

                <div
                  id="school-location"
                  className="facility-map-modern relative isolate z-0 h-[clamp(250px,45dvh,460px)] w-full rounded-lg border border-slate-300 overflow-hidden bg-slate-100 [&_.maplibregl-canvas]:cursor-crosshair"
                  role="application"
                  aria-labelledby="school-location-label"
                  aria-describedby="school-location-hint"
                >
                  <MapStyleSwitcher value={mapStyle} onChange={setMapStyle} />
                  <div ref={mapContainerRef} className="h-full w-full" />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p id="school-location-hint" className="text-xs text-slate-500">
                    {isDrawing
                      ? `Drawing polygon: click corners on the map (${draftVertices.length} ${draftVertices.length === 1 ? 'corner' : 'corners'} placed).`
                      : point
                        ? 'Click anywhere on the map to move the pin, or scroll to zoom.'
                        : 'Click anywhere on the map to place the pin, or scroll to zoom.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className="btn btn-outline btn-xs gap-1.5 min-h-9" disabled={pending} onClick={handleUseCenter}>
                      <Crosshair size={14} aria-hidden="true" />
                      <span>Use map center</span>
                    </button>
                    {point && (
                      <button type="button" className="btn btn-outline btn-xs gap-1.5 min-h-9" disabled={pending} onClick={handleCenterOnPin}>
                        <LocateFixed size={14} aria-hidden="true" />
                        <span>Center on pin</span>
                      </button>
                    )}
                    <button type="button" className="btn btn-outline btn-xs min-h-9" disabled={pending} onClick={handleResetView}>
                      <span>Division office</span>
                    </button>
                  </div>
                </div>

                {/* GeoJSON Facility Boundary Upload & Interactive Drawing */}
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-slate-800 block">Facility GeoJSON polygon boundary</span>
                      <span className="text-[11px] text-slate-500">
                        Draw the campus shape directly on the map or upload a .geojson file to store exact polygon geofencing in the database.
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={geoFileInputRef}
                        type="file"
                        accept=".geojson,.json,application/geo+json,application/json"
                        className="hidden"
                        onChange={handleGeoJsonUpload}
                      />
                      {isDrawing ? (
                        <>
                          <button
                            type="button"
                            disabled={pending || draftVertices.length === 0}
                            onClick={() => setDraftVertices((prev) => prev.slice(0, -1))}
                            className="btn btn-outline btn-xs gap-1 min-h-8"
                          >
                            <Undo2 size={13} aria-hidden="true" />
                            <span>Undo</span>
                          </button>
                          <button
                            type="button"
                            disabled={pending || draftVertices.length < 3}
                            onClick={handleFinishDrawing}
                            className="btn btn-primary btn-xs gap-1 min-h-8"
                          >
                            <Check size={13} aria-hidden="true" />
                            <span>Finish polygon ({draftVertices.length})</span>
                          </button>
                          <button
                            type="button"
                            disabled={pending}
                            onClick={handleCancelDrawing}
                            className="btn btn-ghost btn-xs min-h-8"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={pending}
                            onClick={handleStartDrawing}
                            className="btn btn-outline btn-xs gap-1.5 min-h-8"
                          >
                            <PenTool size={13} aria-hidden="true" />
                            <span>{boundary ? 'Redraw polygon' : 'Draw polygon'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => geoFileInputRef.current?.click()}
                            className="btn btn-outline btn-xs gap-1.5 min-h-8"
                          >
                            <Upload size={13} aria-hidden="true" />
                            <span>{boundary ? 'Replace GeoJSON' : 'Upload GeoJSON'}</span>
                          </button>
                          {boundary && (
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => {
                                setBoundary(null);
                                setGeoError('');
                              }}
                              className="btn btn-ghost btn-xs text-error hover:bg-red-50 min-h-8"
                            >
                              Remove
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {boundary && !isDrawing && (
                    <p className="text-[11px] font-medium text-emerald-800">
                      GeoJSON {boundary.type} loaded and previewed on the map. Save to store in the database.
                    </p>
                  )}
                  {(geoError || fieldErrors?.boundary_geojson) && (
                    <p role="alert" className="text-xs text-error">
                      {geoError || [].concat(fieldErrors.boundary_geojson).join(' ')}
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="text-xs text-error">
              {fieldErrors?.detail || 'Unable to save this change. Check the school name and try again.'}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4 shrink-0">
          {hasMap && !point && !(isDrawing && draftVertices.length >= 3) && (
            <p className="text-xs text-slate-500">Place a pin on the map to enable saving.</p>
          )}
          <div className="flex items-center gap-2.5 ml-auto">
            <button type="button" className="btn btn-outline btn-sm" disabled={pending} onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className={`btn btn-sm ${deleting ? 'btn-error text-white' : 'btn-primary'}`}
              disabled={pending || (hasMap && !point && !(isDrawing && draftVertices.length >= 3))}
            >
              {pending ? 'Saving...' : deleting ? 'Delete school' : 'Save school'}
            </button>
          </div>
        </div>
      </form>
    </AccessibleDialog>
  );
}
