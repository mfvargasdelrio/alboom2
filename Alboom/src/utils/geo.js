// Distancia en km entre dos coordenadas GPS (formula de Haversine)
export const getDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

// Pre-filtro rapido: esta el punto dentro del bounding box del poligono?
export const pointInBoundingBox = (lat, lon, pts) => {
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (const p of pts) {
    if (p.latitude < minLat) minLat = p.latitude;
    if (p.latitude > maxLat) maxLat = p.latitude;
    if (p.longitude < minLon) minLon = p.longitude;
    if (p.longitude > maxLon) maxLon = p.longitude;
  }
  return lat >= minLat && lat <= maxLat && lon >= minLon && lon <= maxLon;
};

// Ray Casting: esta el punto (lat, lon) dentro del poligono?
// Se lanza un rayo horizontal hacia la derecha y se cuentan los cruces con los lados.
// Impar = dentro, Par = fuera.
export const isPointInPolygon = (lat, lon, pts) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const yi = pts[i].latitude,  xi = pts[i].longitude;
    const yj = pts[j].latitude,  xj = pts[j].longitude;
    // El rayo cruza este lado del poligono?
    const crosses = (yi > lat) !== (yj > lat) &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
};

// Comprueba si unas coordenadas estan dentro de una zona individual
export const isInSingleZone = (coords, zone) => {
  if (zone.type === 'polygon' && Array.isArray(zone.points) && zone.points.length >= 3) {
    if (!pointInBoundingBox(coords.latitude, coords.longitude, zone.points)) return false;
    return isPointInPolygon(coords.latitude, coords.longitude, zone.points);
  }
  // Circulo (o fallback)
  if (zone.lat == null || zone.lon == null) return false;
  return getDistance(coords.latitude, coords.longitude, zone.lat, zone.lon) <= (zone.radius_km ?? 10);
};

// Comprueba si un album tiene zona geografica configurada
export const albumHasZone = (album) => {
  if (Array.isArray(album.zones) && album.zones.length > 0) return true;
  if (album.zone_type === 'polygon' && Array.isArray(album.polygonPoints) && album.polygonPoints.length >= 3) return true;
  if (album.lat != null && album.lon != null) return true;
  return false;
};

// Funcion unificada: soporta multiples zonas y modo legacy (zona unica)
export const isInZone = (coords, album) => {
  if (!coords || coords.latitude == null || coords.longitude == null) return false;

  // Multi-zona: el usuario esta en el album si esta en CUALQUIERA de las zonas
  if (Array.isArray(album.zones) && album.zones.length > 0) {
    return album.zones.some(zone => isInSingleZone(coords, zone));
  }

  // Compatibilidad con albumes legacy (zona unica)
  if (album.zone_type === 'polygon' &&
      Array.isArray(album.polygonPoints) &&
      album.polygonPoints.length >= 3) {
    if (!pointInBoundingBox(coords.latitude, coords.longitude, album.polygonPoints)) return false;
    return isPointInPolygon(coords.latitude, coords.longitude, album.polygonPoints);
  }
  // Zona circular
  if (album.lat == null || album.lon == null) return false;
  return getDistance(coords.latitude, coords.longitude, album.lat, album.lon) <= (album.radiusKm ?? 10);
};
