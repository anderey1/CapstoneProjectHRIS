import { setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

setWorkerUrl(maplibreWorkerUrl);

export const MAPLIBRE_STYLES = {
  vector: {
    label: '3D Vector',
    style: 'https://tiles.openfreemap.org/styles/liberty',
    isDark: false,
    polygonStroke: '#0038a8',
    polygonFill: '#0038a8',
    polygonOpacity: 0.16,
  },
  minimal: {
    label: 'Clean',
    style: 'https://tiles.openfreemap.org/styles/positron',
    isDark: false,
    polygonStroke: '#0038a8',
    polygonFill: '#0038a8',
    polygonOpacity: 0.14,
  },
  satellite: {
    label: 'Satellite',
    isDark: true,
    polygonStroke: '#fcd116',
    polygonFill: '#fcd116',
    polygonOpacity: 0.22,
    style: {
      version: 8,
      sources: {
        esriSatellite: {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
          maxzoom: 17,
          attribution: 'Tiles &copy; Esri &mdash; Maxar',
        },
        cartoLabels: {
          type: 'raster',
          tiles: [
            'https://a.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}@2x.png',
            'https://b.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}@2x.png',
            'https://c.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}@2x.png',
          ],
          tileSize: 256,
          maxzoom: 19,
          attribution: '&copy; CARTO',
        },
      },
      layers: [
        { id: 'esri-satellite-layer', type: 'raster', source: 'esriSatellite' },
        { id: 'carto-labels-layer', type: 'raster', source: 'cartoLabels', paint: { 'raster-opacity': 0.92 } },
      ],
    },
  },
};

export function getMapStyleConfig(styleKey = 'vector') {
  return MAPLIBRE_STYLES[styleKey] || MAPLIBRE_STYLES.vector;
}

/**
 * Compute MapLibre [[minLng, minLat], [maxLng, maxLat]] bounds for a GeoJSON Polygon or MultiPolygon.
 */
export function getGeoJsonBounds(geometry) {
  if (!geometry || !geometry.coordinates) return null;
  const pts = [];
  if (geometry.type === 'Polygon') {
    for (const ring of geometry.coordinates) {
      for (const p of ring) pts.push(p);
    }
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates) {
      for (const ring of poly) {
        for (const p of ring) pts.push(p);
      }
    }
  }
  if (pts.length === 0) return null;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of pts) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

/**
 * Compute MapLibre [[minLng, minLat], [maxLng, maxLat]] bounds from an array of [lat, lng] points.
 */
export function getLatLngPointsBounds(points) {
  if (!Array.isArray(points) || points.length === 0) return null;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lat, lng] of points) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}
