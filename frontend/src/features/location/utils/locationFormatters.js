export const LOCATION_STATUS_META = {
  in_facility: {
    label: 'Inside Facility',
    shortLabel: 'In Facility',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-600',
    pinColor: '#15803d',
  },
  other_school: {
    label: 'At Another School',
    shortLabel: 'Other School',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
    dotClass: 'bg-amber-500',
    pinColor: '#d97706',
  },
  outside_facility: {
    label: 'Outside Facility',
    shortLabel: 'Outside',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
    dotClass: 'bg-red-600',
    pinColor: '#b91c1c',
  },
  location_off: {
    label: 'Location Off',
    shortLabel: 'Location Off',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
    dotClass: 'bg-red-600',
    pinColor: '#b91c1c',
  },
  no_record: {
    label: 'No Signal',
    shortLabel: 'No Signal',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-500',
    pinColor: '#475569',
  },
};

export function getLocationStatusMeta(status) {
  return LOCATION_STATUS_META[status] || LOCATION_STATUS_META.no_record;
}

export function formatRelativeTime(isoString) {
  if (!isoString) return 'Never reported';
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed.getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function formatErrorCode(code) {
  switch (code) {
    case 'permission_denied':
      return 'Location permission denied';
    case 'position_unavailable':
      return 'GPS position unavailable';
    case 'timeout':
      return 'Location request timed out';
    case 'unsupported':
      return 'Browser does not support GPS';
    case 'no_ping_yet':
      return 'No location reported yet';
    default:
      return code ? code.replace(/_/g, ' ') : 'Location disabled';
  }
}

/**
 * Client-side extraction of Polygon / MultiPolygon geometry from raw GeoJSON
 * (accepts Polygon, MultiPolygon, Feature, or FeatureCollection such as Overpass exports).
 */
export function extractGeoJsonPolygon(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('File must contain a valid JSON object.');
  }
  if (raw.type === 'Polygon' || raw.type === 'MultiPolygon') {
    if (!Array.isArray(raw.coordinates) || raw.coordinates.length === 0) {
      throw new Error(`${raw.type} has no coordinates.`);
    }
    return { type: raw.type, coordinates: raw.coordinates };
  }
  if (raw.type === 'Feature') {
    return extractGeoJsonPolygon(raw.geometry);
  }
  if (raw.type === 'FeatureCollection') {
    if (!Array.isArray(raw.features) || raw.features.length === 0) {
      throw new Error('FeatureCollection has no features.');
    }
    const polys = raw.features
      .map(f => f?.geometry)
      .filter(g => g && (g.type === 'Polygon' || g.type === 'MultiPolygon'));
    if (polys.length === 0) {
      throw new Error('FeatureCollection does not contain a Polygon or MultiPolygon.');
    }
    if (polys.length === 1) {
      return { type: polys[0].type, coordinates: polys[0].coordinates };
    }
    const merged = [];
    for (const g of polys) {
      if (g.type === 'Polygon') merged.push(g.coordinates);
      else merged.push(...g.coordinates);
    }
    return { type: 'MultiPolygon', coordinates: merged };
  }
  throw new Error('GeoJSON must be a Polygon, MultiPolygon, Feature, or FeatureCollection.');
}

export function getGeoJsonCentroid(geometry) {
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
  const lngs = pts.map(p => Number(p[0]));
  const lats = pts.map(p => Number(p[1]));
  return [(Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lngs) + Math.max(...lngs)) / 2];
}
