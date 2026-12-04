"""Pure-Python GeoJSON boundary normalization, point-in-polygon, and radius geofencing."""
import math

EARTH_RADIUS_METERS = 6371000.0
EDGE_EPSILON = 1e-12


def _validate_position(pos):
    if not isinstance(pos, (list, tuple)) or len(pos) < 2:
        raise ValueError("Each GeoJSON coordinate must be a [longitude, latitude] pair.")
    lng, lat = pos[0], pos[1]
    if isinstance(lng, bool) or isinstance(lat, bool) or not isinstance(lng, (int, float)) or not isinstance(lat, (int, float)):
        raise ValueError("GeoJSON coordinates must be numeric.")
    if not math.isfinite(lng) or not math.isfinite(lat):
        raise ValueError("GeoJSON coordinates must be finite numbers.")
    if not (-180.0 <= lng <= 180.0) or not (-90.0 <= lat <= 90.0):
        raise ValueError("GeoJSON coordinates are out of range (longitude -180..180, latitude -90..90).")
    return [float(lng), float(lat)]


def _validate_ring(ring):
    if not isinstance(ring, list) or len(ring) < 4:
        raise ValueError("Each polygon linear ring must have at least 4 coordinate pairs.")
    cleaned = [_validate_position(p) for p in ring]
    if cleaned[0] != cleaned[-1]:
        cleaned.append(list(cleaned[0]))
    return cleaned


def _validate_polygon_coords(coords):
    if not isinstance(coords, list) or not coords:
        raise ValueError("Polygon must contain at least one linear ring.")
    return [_validate_ring(ring) for ring in coords]


def _extract_geometries(raw):
    if not isinstance(raw, dict):
        raise ValueError("GeoJSON boundary must be a JSON object.")

    geo_type = raw.get("type")
    if geo_type == "Polygon":
        return [{"type": "Polygon", "coordinates": _validate_polygon_coords(raw.get("coordinates"))}]
    if geo_type == "MultiPolygon":
        raw_polys = raw.get("coordinates")
        if not isinstance(raw_polys, list) or not raw_polys:
            raise ValueError("MultiPolygon must contain at least one polygon.")
        return [{
            "type": "MultiPolygon",
            "coordinates": [_validate_polygon_coords(poly) for poly in raw_polys],
        }]
    if geo_type == "Feature":
        geom = raw.get("geometry")
        if not geom:
            raise ValueError("GeoJSON Feature is missing a geometry.")
        return _extract_geometries(geom)
    if geo_type == "FeatureCollection":
        features = raw.get("features")
        if not isinstance(features, list) or not features:
            raise ValueError("GeoJSON FeatureCollection must contain at least one feature.")
        geoms = []
        for feature in features:
            if not isinstance(feature, dict):
                continue
            geom = feature.get("geometry")
            if isinstance(geom, dict) and geom.get("type") in ("Polygon", "MultiPolygon"):
                geoms.extend(_extract_geometries(geom))
        if not geoms:
            raise ValueError("GeoJSON FeatureCollection does not contain any Polygon or MultiPolygon geometry.")
        return geoms

    raise ValueError(
        "GeoJSON boundary must be a Polygon, MultiPolygon, Feature, or FeatureCollection containing a polygon."
    )


def normalize_boundary_geojson(raw):
    """Normalize a GeoJSON Polygon/MultiPolygon/Feature/FeatureCollection into a single Polygon or MultiPolygon."""
    if raw is None or raw == "":
        return None
    geoms = _extract_geometries(raw)
    if len(geoms) == 1:
        return geoms[0]

    polygons = []
    for geom in geoms:
        if geom["type"] == "Polygon":
            polygons.append(geom["coordinates"])
        else:
            polygons.extend(geom["coordinates"])
    return {"type": "MultiPolygon", "coordinates": polygons}


def geojson_centroid(geometry):
    """Return bounding-box center (latitude, longitude) for a normalized Polygon or MultiPolygon."""
    if not isinstance(geometry, dict):
        return None
    geo_type = geometry.get("type")
    coords = geometry.get("coordinates") or []
    points = []
    if geo_type == "Polygon":
        for ring in coords:
            points.extend(ring)
    elif geo_type == "MultiPolygon":
        for poly in coords:
            for ring in poly:
                points.extend(ring)
    if not points:
        return None
    lngs = [p[0] for p in points]
    lats = [p[1] for p in points]
    return ((min(lats) + max(lats)) / 2.0, (min(lngs) + max(lngs)) / 2.0)


def _point_on_segment(px, py, x1, y1, x2, y2):
    cross = (py - y1) * (x2 - x1) - (px - x1) * (y2 - y1)
    if abs(cross) > EDGE_EPSILON:
        return False
    return (
        min(x1, x2) - EDGE_EPSILON <= px <= max(x1, x2) + EDGE_EPSILON
        and min(y1, y2) - EDGE_EPSILON <= py <= max(y1, y2) + EDGE_EPSILON
    )


def point_in_ring(lng, lat, ring):
    """Ray-casting point-in-ring test with boundary-edge inclusion."""
    inside = False
    n = len(ring)
    if n < 3:
        return False
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if _point_on_segment(lng, lat, xj, yj, xi, yi):
            return True
        if ((yi > lat) != (yj > lat)) and (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def point_in_polygon(lng, lat, polygon_coords):
    """Check if (lng, lat) lies inside the outer ring and outside any inner holes."""
    if not polygon_coords:
        return False
    if not point_in_ring(lng, lat, polygon_coords[0]):
        return False
    for hole in polygon_coords[1:]:
        if point_in_ring(lng, lat, hole):
            return False
    return True


def point_in_geojson(lat, lng, geometry):
    """Return True if (lat, lng) is inside the normalized GeoJSON Polygon or MultiPolygon."""
    if not isinstance(geometry, dict):
        return False
    geo_type = geometry.get("type")
    coords = geometry.get("coordinates")
    if geo_type == "Polygon":
        return point_in_polygon(float(lng), float(lat), coords)
    if geo_type == "MultiPolygon":
        return any(point_in_polygon(float(lng), float(lat), poly) for poly in (coords or []))
    return False


def haversine_meters(lat1, lng1, lat2, lng2):
    """Great-circle distance between two (lat, lng) points in meters."""
    phi1 = math.radians(float(lat1))
    phi2 = math.radians(float(lat2))
    dphi = math.radians(float(lat2) - float(lat1))
    dlambda = math.radians(float(lng2) - float(lng1))
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return 2.0 * EARTH_RADIUS_METERS * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _within_school_radius(lat, lng, school):
    if school.latitude is None or school.longitude is None:
        return None
    radius = school.radius_meters or 100
    distance = haversine_meters(lat, lng, school.latitude, school.longitude)
    if distance <= radius:
        return distance
    return None


def evaluate_location(employee, latitude, longitude, schools):
    """
    Determine an employee's facility zone strictly from GeoJSON polygons.

    Precedence:
    1. Assigned school's GeoJSON polygon -> in_facility (not flagged)
    2. Any other school's GeoJSON polygon -> other_school (flagged)
    3. Otherwise (including schools without a polygon yet) -> outside_facility (flagged)
    """
    assigned_id = employee.school_id
    assigned_school = next((s for s in schools if s.pk == assigned_id), None)

    # 1. Assigned school polygon
    if assigned_school and assigned_school.boundary_geojson:
        if point_in_geojson(latitude, longitude, assigned_school.boundary_geojson):
            return ("in_facility", assigned_school, False, "polygon")

    # 2. Other schools' polygons
    for school in schools:
        if school.pk == assigned_id or not school.boundary_geojson:
            continue
        if point_in_geojson(latitude, longitude, school.boundary_geojson):
            return ("other_school", school, True, "polygon")

    # 3. Outside all configured school polygons
    return ("outside_facility", None, True, "none")
