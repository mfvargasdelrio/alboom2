// Reglas de alboom web que no dependen del navegador (se prueban en tests/unit/web.test.cjs).
// Deben coincidir con la app del teléfono: los dos escriben en la misma base de datos.

export const PAGE_SIZE = 30;
export const PHOTO_BUCKET = 'alubum-photos';
export const MAX_PHOTO_BYTES = 20 * 1024 * 1024; // igual que src/utils/security.js

// Mantener igual al primer dominio de JOIN_HOSTS en src/config/links.js
export const JOIN_URL_BASE = 'https://alboom.pages.dev/join/';

export const PRESETS = [
  { id: 'cumple', emoji: '🎂', label: 'Cumpleaños' },
  { id: 'boda', emoji: '💍', label: 'Boda' },
  { id: 'empresa', emoji: '🏢', label: 'Empresa' },
  { id: 'viaje', emoji: '✈️', label: 'Viaje' },
  { id: 'festival', emoji: '🎪', label: 'Festival' },
  { id: 'casa', emoji: '🏠', label: 'Casa' },
  { id: 'custom', emoji: '✏️', label: 'Personalizado' },
];

// Igual que COMPRESS_PRESETS en src/services/imageCompression.js
export const QUALITY = {
  alta: { compress: 0.85, maxSide: 4000, minBytes: 2000000, maxBytes: 3000000 },
  media: { compress: 0.80, maxSide: 2560, minBytes: 600000, maxBytes: 1000000 },
  baja: { compress: 0.50, maxSide: 1067 },
};
const LOWEST = 0.5, HIGHEST = 0.95, MAX_TRIES = 5;

// Las más chicas ya perdieron calidad antes (WhatsApp, redes): subirles el peso no la recupera
export const isCameraSize = (longest) => longest >= 2400;

// Una foto negra o de un solo color casi no pesa. Guardarla en grande no aporta nada, y
// chica la sigue reconociendo looksBlank (slideshow).
export const isFlat = (bytes, width, height) => bytes < width * height * 0.01;

// Busca la compresión que deja la foto dentro del peso. encode(q) devuelve { size, ... }.
// canRaise: si se puede subir la calidad cuando pesa menos de lo buscado.
export const fitWeight = async (encode, { compress, minBytes, maxBytes }, canRaise, first) => {
  let low = LOWEST, high = HIGHEST, quality = compress, triedHigh = false, best = null;
  for (let i = 0; i < MAX_TRIES; i++) {
    const result = i === 0 && first ? first : await encode(quality);
    if (maxBytes && result.size > maxBytes) {
      if (!best) best = result;                                         // por si ninguna cabe
      else if (best.size > maxBytes && result.size < best.size) best = result;
      if (quality <= LOWEST) break;
      high = quality; triedHigh = true;
    } else {
      if (!best || best.size > maxBytes || result.size > best.size) best = result;
      if (!minBytes || result.size >= minBytes || !canRaise || quality >= HIGHEST) break;
      low = quality;
    }
    quality = !triedHigh ? HIGHEST : i === MAX_TRIES - 2 && best.size > maxBytes ? LOWEST : (low + high) / 2;
  }
  return best;
};

// ── Álbumes y permisos ──────────────────────────────────────────────────────
export const parseJson = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (_) { return null; }
};

export const albumFromRow = (row) => ({
  id: row.id,
  name: row.name || 'Sin nombre',
  emoji: row.emoji || '📸',
  ownerId: row.owner_id || null,
  coverPath: row.cover_url || null,
  startDate: row.start_date || null,
  endDate: row.end_date || null,
  dateFilter: row.date_filter !== false,
  zones: parseJson(row.zones),
  zoneType: row.zone_type || 'circle',
  polygonPoints: parseJson(row.polygon),
  lat: row.lat ?? null,
  lon: row.lon ?? null,
  radiusKm: row.radius_km ?? 10,
  uploadQuality: QUALITY[row.upload_quality] ? row.upload_quality : 'media',
  allowDownload: row.allow_download !== false,
  isActive: row.is_active !== false,
  isLocked: row.is_locked === true,
  createdAt: row.created_at || null,
});

// role: 'owner' | 'editor' | 'collab' | 'view' | null (no es miembro)
export const roleFor = (album, userId, collabRole) => {
  if (album.ownerId && album.ownerId === userId) return 'owner';
  if (collabRole === undefined) return null;
  if (collabRole === 'view' || collabRole === 'viewer') return 'view';
  if (collabRole === 'editor' || collabRole === 'admin') return 'editor';
  return 'collab';
};
export const canUpload = (role) => role === 'owner' || role === 'editor' || role === 'collab';
export const canDownload = (role, album) => role === 'owner' || role === 'editor' || album.allowDownload;

// ── Archivos ────────────────────────────────────────────────────────────────
export const isVideoName = (name) => /\.(mp4|mov|avi|3gp|webm|mkv|m4v)(\?|$)/i.test(String(name || ''));

export const extensionOf = (name) => {
  const m = String(name || '').match(/\.([a-z0-9]{2,5})$/i);
  return m ? m[1].toLowerCase() : '';
};

// Acepta la ruta guardada o una URL pública antigua, y devuelve la ruta en el bucket.
export const storagePathOf = (value) => {
  if (!value || typeof value !== 'string') return null;
  const marker = '/' + PHOTO_BUCKET + '/';
  const i = value.indexOf(marker);
  if (i !== -1) return decodeURIComponent(value.slice(i + marker.length).split('?')[0]);
  return value.startsWith('http') ? null : value;
};

// Los nombres del computador traen tildes, ñ y símbolos que el almacenamiento rechaza.
export const safeStorageName = (name) => {
  const base = String(name || '').replace(/\.[^.]+$/, '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
  return base || 'foto';
};

// Nombre válido para un archivo o carpeta en Windows y Mac.
export const safeDownloadName = (name) =>
  String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80) || 'alboom';

// Nombre con el que se descarga una foto: sin el número que se agrega al subirla.
export const downloadNameOf = (photo) => {
  const stored = photo.file_name || String(photo.storage_path || '').split('/').pop() || 'foto.jpg';
  return safeDownloadName(stored.replace(/^\d{13}_/, ''));
};

// Dentro de un ZIP no puede haber dos archivos con el mismo nombre.
export const uniqueNames = (names) => {
  const used = new Set();
  return names.map((name) => {
    const ext = extensionOf(name);
    const base = ext ? name.slice(0, -(ext.length + 1)) : name;
    let candidate = name;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = base + ' (' + n + ')' + (ext ? '.' + ext : '');
    used.add(candidate.toLowerCase());
    return candidate;
  });
};

// Parte una descarga grande en varios ZIP para no agotar la memoria del navegador.
export const splitBySize = (photos, maxBytes) => {
  const parts = [];
  let current = [];
  let size = 0;
  for (const p of photos) {
    const bytes = Number(p.file_size) || 0;
    if (current.length > 0 && size + bytes > maxBytes) { parts.push(current); current = []; size = 0; }
    current.push(p);
    size += bytes;
  }
  if (current.length > 0) parts.push(current);
  return parts;
};

export const formatBytes = (bytes) => {
  const n = Number(bytes) || 0;
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1048576).toFixed(1).replace('.', ',') + ' MB';
  return (n / 1073741824).toFixed(1).replace('.', ',') + ' GB';
};

// ── Zonas (mismo cálculo que src/utils/geo.js) ──────────────────────────────
export const distanceKm = (lat1, lon1, lat2, lon2) => {
  const rad = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * rad / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

export const inPolygon = (lat, lon, pts) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const yi = pts[i].latitude, xi = pts[i].longitude, yj = pts[j].latitude, xj = pts[j].longitude;
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

export const zonesOf = (album) => {
  if (Array.isArray(album.zones) && album.zones.length > 0) return album.zones;
  if (album.zoneType === 'polygon' && Array.isArray(album.polygonPoints) && album.polygonPoints.length >= 3) {
    return [{ type: 'polygon', points: album.polygonPoints }];
  }
  if (album.lat !== null && album.lon !== null) return [{ type: 'circle', lat: album.lat, lon: album.lon, radius_km: album.radiusKm }];
  return [];
};

export const isInAlbumZone = (coords, album) => zonesOf(album).some((z) => {
  if (z.type === 'polygon' && Array.isArray(z.points) && z.points.length >= 3) return inPolygon(coords.latitude, coords.longitude, z.points);
  if (z.lat === null || z.lat === undefined || z.lon === null || z.lon === undefined) return false;
  return distanceKm(coords.latitude, coords.longitude, z.lat, z.lon) <= (z.radius_km ?? 10);
});

// Aviso para una foto que se va a subir a mano, o null si todo calza con el álbum.
export const uploadNotice = (file, album) => {
  if (album.dateFilter && album.startDate && album.endDate) {
    const start = new Date(album.startDate); start.setHours(0, 0, 0, 0);
    const end = new Date(album.endDate); end.setHours(23, 59, 59, 999);
    if (file.takenAt < start || file.takenAt > end) return 'Fuera de las fechas';
  }
  if (!file.isVideo && file.coords && zonesOf(album).length > 0 && !isInAlbumZone(file.coords, album)) return 'Fuera de la zona';
  return null;
};

export const centroid = (points) => ({
  latitude: points.reduce((s, p) => s + p.latitude, 0) / points.length,
  longitude: points.reduce((s, p) => s + p.longitude, 0) / points.length,
});

export const formatRadius = (km) => (km < 1 ? Math.round(km * 1000) + ' m' : String(+Number(km).toFixed(1)).replace('.', ',') + ' km');

// ── Crear álbum ─────────────────────────────────────────────────────────────
// Por qué todavía no se puede crear (null = se puede)
export const albumFormProblem = (form) => {
  if (form.name.trim().length < 2) return 'Escribe un nombre para el álbum.';
  if (form.dateFilter && (!form.start || !form.end)) return 'Elige las fechas de inicio y término.';
  if (form.dateFilter && form.end < form.start) return 'La fecha de término es anterior a la de inicio.';
  if (form.zones.length === 0) return 'Haz clic en el mapa para marcar la zona del álbum.';
  return null;
};

// 'AAAA-MM-DD' (campo de fecha) → instante local. Abarca el día completo.
export const dayStart = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(y, m - 1, d, 0, 0, 0, 0); };
export const dayEnd = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59, 999); };

// Fila de la tabla albums, con las mismas columnas que saveAlbumToSupabase en app.js.
export const buildAlbumRow = (form, userId, code) => {
  const name = form.name.trim().replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 80);
  const zones = form.zones.map((z, i) => ({ ...z, name: (z.name || '').trim() || 'Zona ' + (i + 1) }));
  const first = zones[0];
  const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').slice(0, 30);
  const preset = PRESETS.find((p) => p.id === form.preset);
  return {
    name,
    emoji: preset ? preset.emoji : '📸',
    owner_id: userId,
    lat: first.lat,
    lon: first.lon,
    radius_km: first.type === 'circle' ? first.radius_km : null,
    polygon: first.type === 'polygon' ? JSON.stringify(first.points) : null,
    zone_type: first.type,
    zones: JSON.stringify(zones),
    start_date: form.dateFilter ? dayStart(form.start).toISOString() : null,
    end_date: form.dateFilter ? dayEnd(form.end).toISOString() : null,
    date_filter: form.dateFilter,
    privacy: 'privado',
    invite_link: 'alubum://join/' + slug + '-' + code, // provisional: luego se cambia por el id real
    plan: 'Free',
    max_photos_per_user: form.maxPhotos || null,
    upload_quality: QUALITY[form.quality] ? form.quality : 'media',
    allow_collab_invites: form.allowInvites === true,
    allow_download: form.allowDownload !== false,
  };
};
