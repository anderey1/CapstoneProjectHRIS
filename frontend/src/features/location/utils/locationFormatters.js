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
  offline: {
    label: 'Offline',
    shortLabel: 'Offline',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-400',
    pinColor: '#64748b',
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
    case 'signed_out':
      return 'Signed out';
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

export function formatAccuracyLabel(accuracyMeters) {
  if (accuracyMeters == null || !Number.isFinite(Number(accuracyMeters))) return '';
  const meters = Math.round(Number(accuracyMeters));
  if (meters <= 0) return '';
  if (meters >= 1000) {
    return `within ~${(meters / 1000).toFixed(1)} km`;
  }
  return `within ~${meters} m`;
}

export function formatReverseGeocodeAddress(data) {
  if (!data || typeof data !== 'object') return null;
  const addr = data.address;
  if (addr && typeof addr === 'object') {
    const primary = addr.amenity || addr.building || addr.school || addr.road || addr.pedestrian || addr.neighbourhood;
    const area = addr.quarter || addr.suburb || addr.village || addr.hamlet || addr.city_district;
    const city = addr.city || addr.town || addr.municipality;
    const parts = [];
    for (const part of [primary, area, city]) {
      if (part && !parts.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
        parts.push(part);
      }
    }
    if (parts.length > 0) {
      return parts.join(', ');
    }
  }
  if (typeof data.display_name === 'string' && data.display_name.trim()) {
    return data.display_name
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(', ');
  }
  return null;
}

export function calculateDistanceMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistanceMeters(meters) {
  if (meters == null || !Number.isFinite(Number(meters))) return '';
  const m = Math.max(0, Number(meters));
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m)} m`;
}

export function createCirclePolygon(lng, lat, radiusMeters, steps = 48) {
  const coords = [];
  const earthRadius = 6371000;
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const angularDist = radiusMeters / earthRadius;

  for (let i = 0; i <= steps; i += 1) {
    const bearing = (i / steps) * 2 * Math.PI;
    const pLat = Math.asin(
      Math.sin(latRad) * Math.cos(angularDist)
      + Math.cos(latRad) * Math.sin(angularDist) * Math.cos(bearing),
    );
    const pLng =
      lngRad
      + Math.atan2(
        Math.sin(bearing) * Math.sin(angularDist) * Math.cos(latRad),
        Math.cos(angularDist) - Math.sin(latRad) * Math.sin(pLat),
      );
    coords.push([(pLng * 180) / Math.PI, (pLat * 180) / Math.PI]);
  }

  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [coords],
    },
  };
}

export function formatNearestSchoolFallback(latitude, longitude, schools = [], detectedSchoolName = null, status = null) {
  if (detectedSchoolName) {
    return status === 'in_facility' ? `Inside ${detectedSchoolName}` : `At ${detectedSchoolName}`;
  }
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng) && Array.isArray(schools) && schools.length > 0) {
    let nearest = null;
    let minMeters = Infinity;
    for (const s of schools) {
      if (s.latitude == null || s.longitude == null) continue;
      const dist = calculateDistanceMeters(lat, lng, Number(s.latitude), Number(s.longitude));
      if (dist < minMeters) {
        minMeters = dist;
        nearest = s;
      }
    }
    if (nearest && Number.isFinite(minMeters)) {
      if (minMeters < 100) return `Near ${nearest.name}`;
      return `${formatDistanceMeters(minMeters)} from ${nearest.name}`;
    }
  }
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    const ns = lat >= 0 ? 'N' : 'S';
    const ew = lng >= 0 ? 'E' : 'W';
    return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lng).toFixed(4)}° ${ew}`;
  }
  return 'Location recorded';
}
