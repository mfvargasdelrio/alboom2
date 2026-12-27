import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import * as MediaLibrary from 'expo-media-library';
import * as ImageManipulator from 'expo-image-manipulator';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../supabase';
import { getDistance } from '../utils/geo';
import { classifyMedia } from '../utils/cameraMedia';

// Geofencing en segundo plano: al SALIR de la zona de un álbum, sube las fotos
// que el usuario tomó durante la visita. El evento Exit despierta la app aunque
// esté cerrada. Las subidas en background son best-effort (el SO limita el tiempo).

export const GEOFENCE_TASK = 'alboom-geofence';
const ENTER_KEY = (id) => 'geofenceEnter:' + id;
const PENDING_KEY = (id) => 'pendingGeoUpload:' + id;
const PENDING_PREFIX = 'pendingGeoUpload:';
const PENDING_NOTIF_KEY = (id) => 'pendingGeoNotifId:' + id;
const UPLOADED_ASSETS_KEY = 'alboom_uploaded_assets'; // mismo key que el escáner foreground
const MAX_REGIONS = 20;       // límite de iOS para regiones monitoreadas
const MAX_DETECTED = 60;      // tope de fotos detectadas por salida

// ── Cache local de assets ya subidos ─────────────────────────────────────────
async function loadUploadedSet() {
  try {
    const raw = await AsyncStorage.getItem(UPLOADED_ASSETS_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch { return new Set(); }
}
async function addUploadedIds(ids) {
  if (!ids.length) return;
  try {
    const set = await loadUploadedSet();
    for (const id of ids) if (id) set.add(String(id));
    await AsyncStorage.setItem(UPLOADED_ASSETS_KEY, JSON.stringify(Array.from(set).slice(-5000)));
  } catch {}
}

// ── Programación de notificación "al terminar el día" ────────────────────────
// 20:00 local del mismo día, o 09:00 del día siguiente si ya pasaron las 20.
function endOfDayDate() {
  const now = new Date();
  const target = new Date(now);
  target.setHours(20, 0, 0, 0);
  if (target.getTime() <= now.getTime() + 5 * 60 * 1000) {
    target.setDate(target.getDate() + 1);
    target.setHours(9, 0, 0, 0);
  }
  return target;
}

async function scheduleEndOfDayNotif(albumId, content) {
  // Cancelar notif previa para este álbum (si exits varias veces el mismo día)
  try {
    const prevId = await AsyncStorage.getItem(PENDING_NOTIF_KEY(albumId));
    if (prevId) await Notifications.cancelScheduledNotificationAsync(prevId);
  } catch {}
  try {
    const id = await Notifications.scheduleNotificationAsync({
      content,
      trigger: { date: endOfDayDate() },
    });
    await AsyncStorage.setItem(PENDING_NOTIF_KEY(albumId), id);
  } catch {}
}

async function cancelPendingNotif(albumId) {
  try {
    const prevId = await AsyncStorage.getItem(PENDING_NOTIF_KEY(albumId));
    if (prevId) await Notifications.cancelScheduledNotificationAsync(prevId);
    await AsyncStorage.removeItem(PENDING_NOTIF_KEY(albumId));
  } catch {}
}

// ── Convierte una fila de álbum en círculos de geofence ──────────────────────
function albumToCircles(row) {
  const circles = [];
  let zones = [];
  if (row.zones) {
    try { zones = typeof row.zones === 'string' ? JSON.parse(row.zones) : row.zones; } catch {}
  }
  if (Array.isArray(zones) && zones.length > 0) {
    for (const z of zones) {
      if (z.type === 'polygon' && Array.isArray(z.points) && z.points.length >= 3 && z.lat != null) {
        const r = Math.max(...z.points.map(p => getDistance(z.lat, z.lon, p.latitude, p.longitude))) * 1000;
        circles.push({ lat: z.lat, lon: z.lon, radius: r });
      } else if (z.lat != null && z.lon != null) {
        circles.push({ lat: z.lat, lon: z.lon, radius: (z.radius_km ?? 10) * 1000 });
      }
    }
  } else if (row.lat != null && row.lon != null) {
    circles.push({ lat: row.lat, lon: row.lon, radius: (row.radius_km ?? 10) * 1000 });
  }
  return circles;
}

// ── Sube un asset de la galería al álbum (acepta asset o id) ─────────────────
async function uploadAsset(assetOrId, albumId, userId) {
  let info;
  try { info = await MediaLibrary.getAssetInfoAsync(assetOrId); } catch { return false; }
  if (!info) return false;
  const uri = info.localUri || info.uri;
  if (!uri) return false;
  // Solo fotos de cámara (con la ruta real y el EXIF ya leídos). Protege también las
  // listas pendientes que guardó una versión anterior de la app, que no filtraba.
  if (classifyMedia({ ...info, uri }).verdict !== 'camera') return false;
  const creationTime = info.creationTime || Date.now();
  const manip = await ImageManipulator.manipulateAsync(uri, [], {
    compress: 0.8, format: ImageManipulator.SaveFormat.JPEG,
  });
  const arrayBuffer = await fetch(manip.uri).then(r => r.arrayBuffer());
  const fileName = Date.now() + '_geo.jpg';
  const path = albumId + '/' + userId + '/' + fileName;
  const { error: upErr } = await supabase.storage
    .from('alubum-photos')
    .upload(path, arrayBuffer, { contentType: 'image/jpeg', upsert: false });
  if (upErr) return false;
  const { data: { publicUrl } } = supabase.storage.from('alubum-photos').getPublicUrl(path);
  const { error: insErr } = await supabase.from('photos').insert({
    album_id: albumId,
    uploaded_by: userId,
    storage_path: path,
    public_url: publicUrl,
    file_size: arrayBuffer.byteLength,
    taken_at: new Date(creationTime).toISOString(),
  });
  return !insErr;
}

// ── Maneja la salida de una zona: detecta fotos y NOTIFICA (no sube) ─────────
async function handleExit(albumId) {
  try {
    const enterRaw = await AsyncStorage.getItem(ENTER_KEY(albumId));
    // Fallback de 6h por si el evento Enter se perdió
    const enterTime = enterRaw ? Number(enterRaw) : Date.now() - 6 * 3600 * 1000;
    await AsyncStorage.removeItem(ENTER_KEY(albumId));

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { data: album } = await supabase
      .from('albums')
      .select('id, name, emoji, auto_upload, is_active')
      .eq('id', albumId)
      .maybeSingle();
    if (!album || album.auto_upload === false || album.is_active === false) return;

    const perm = await MediaLibrary.getPermissionsAsync();
    if (perm.status !== 'granted') return;

    const result = await MediaLibrary.getAssetsAsync({
      mediaType: 'photo',
      sortBy: [[MediaLibrary.SortBy.creationTime, false]],
      createdAfter: enterTime,
      first: MAX_DETECTED,
    });
    const now = Date.now();
    // Solo fotos de cámara: fuera capturas de pantalla, descargas, WhatsApp, Instagram
    // y cualquier otra carpeta. (No cambia la lógica de zonas ni de fechas.)
    const assets = (result.assets || []).filter(
      (a) => a.creationTime >= enterTime && a.creationTime <= now
        && classifyMedia(a).verdict !== 'other'
    );
    if (assets.length === 0) return;

    // Dedup: cache local + timestamps ya en la BD
    const uploadedSet = await loadUploadedSet();
    const { data: dbPhotos } = await supabase
      .from('photos').select('taken_at').eq('uploaded_by', user.id);
    const dbTs = new Set(
      (dbPhotos || []).map((p) => Math.floor(new Date(p.taken_at).getTime() / 1000))
    );

    const pendingIds = [];
    for (const asset of assets) {
      const tsk = Math.floor(asset.creationTime / 1000);
      if (uploadedSet.has(String(asset.id)) || dbTs.has(tsk)) continue;
      pendingIds.push(String(asset.id));
    }
    if (pendingIds.length === 0) return;

    // Guardar pendiente y notificar — el usuario decide en la app si subir todo o elegir
    await AsyncStorage.setItem(PENDING_KEY(albumId), JSON.stringify({
      assetIds: pendingIds,
      albumName: album.name,
      albumEmoji: album.emoji || '📸',
      detectedAt: now,
    }));

    // Programar notificación para el fin del día (20:00 local).
    // Si vuelves a entrar/salir el mismo día, se reprograma con la cuenta actualizada.
    await scheduleEndOfDayNotif(albumId, {
      title: (album.emoji || '📸') + ' ' + album.name,
      body: 'Tomaste ' + pendingIds.length + ' foto' + (pendingIds.length !== 1 ? 's' : '') +
        ' en este lugar. Toca para subirlas al álbum.',
      data: { kind: 'geofence-pending', albumId },
    });
  } catch {}
}

// ── Tarea de geofencing (corre headless en background) ───────────────────────
TaskManager.defineTask(GEOFENCE_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const { eventType, region } = data;
  if (!region?.identifier) return;
  const albumId = String(region.identifier).split('::')[0];
  if (eventType === Location.GeofencingEventType.Enter) {
    try { await AsyncStorage.setItem(ENTER_KEY(albumId), String(Date.now())); } catch {}
  } else if (eventType === Location.GeofencingEventType.Exit) {
    await handleExit(albumId);
  }
});

// ── Registra las zonas de los álbumes del usuario como geofences ─────────────
export async function registerGeofences() {
  try {
    const bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted') return false;

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;

    const { data: owned } = await supabase.from('albums').select('*').eq('owner_id', user.id);
    const { data: collabRows } = await supabase
      .from('album_collaborators').select('album_id').eq('user_id', user.id);
    let collab = [];
    if (collabRows?.length) {
      const ids = collabRows.map((r) => r.album_id);
      const { data } = await supabase.from('albums').select('*').in('id', ids);
      collab = data || [];
    }
    const seen = new Set();
    const all = [...(owned || []), ...collab].filter((a) => {
      if (seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    });

    const regions = [];
    for (const album of all) {
      if (album.auto_upload === false || album.is_active === false) continue;
      for (const c of albumToCircles(album)) {
        if (regions.length >= MAX_REGIONS) break;
        regions.push({
          identifier: album.id + '::' + regions.length,
          latitude: c.lat,
          longitude: c.lon,
          radius: Math.min(Math.max(c.radius, 100), 50000),
          notifyOnEnter: true,
          notifyOnExit: true,
        });
      }
    }

    const started = await Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false);
    if (started) await Location.stopGeofencingAsync(GEOFENCE_TASK).catch(() => {});
    if (regions.length === 0) return false;
    await Location.startGeofencingAsync(GEOFENCE_TASK, regions);
    return true;
  } catch {
    return false;
  }
}

// ── Pide permiso de ubicación "siempre" y registra los geofences ─────────────
export async function enableBackgroundUpload() {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return { ok: false, reason: 'foreground' };
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') return { ok: false, reason: 'background' };
  const ok = await registerGeofences();
  return { ok, reason: ok ? null : 'no-zones' };
}

// ── Pendientes detectados por geofencing ─────────────────────────────────────
// Devuelve [{ albumId, assetIds, albumName, albumEmoji, detectedAt }]
export async function getPendingGeoUploads() {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const pendingKeys = (keys || []).filter((k) => k.startsWith(PENDING_PREFIX));
    if (pendingKeys.length === 0) return [];
    const entries = await AsyncStorage.multiGet(pendingKeys);
    const out = [];
    for (const [k, v] of entries) {
      if (!v) continue;
      try {
        const data = JSON.parse(v);
        out.push({ albumId: k.slice(PENDING_PREFIX.length), ...data });
      } catch {}
    }
    return out.sort((a, b) => (b.detectedAt || 0) - (a.detectedAt || 0));
  } catch { return []; }
}

export async function clearPendingGeoUpload(albumId) {
  try { await AsyncStorage.removeItem(PENDING_KEY(albumId)); } catch {}
  await cancelPendingNotif(albumId);
}

// Sube todas las fotos pendientes de un álbum en primer plano. Notifica al final.
export async function uploadPendingForAlbum(albumId, userId) {
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY(albumId));
    if (!raw) return { uploaded: 0, total: 0 };
    const pending = JSON.parse(raw);
    const ids = pending.assetIds || [];
    let uploaded = 0;
    const successIds = [];
    for (const id of ids) {
      try {
        const ok = await uploadAsset(id, albumId, userId);
        if (ok) { uploaded++; successIds.push(id); }
      } catch {}
    }
    if (successIds.length) await addUploadedIds(successIds);
    await AsyncStorage.removeItem(PENDING_KEY(albumId));
    await cancelPendingNotif(albumId);
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: (pending.albumEmoji || '📸') + ' ' + (pending.albumName || 'Álbum'),
          body: '✓ ' + uploaded + ' foto' + (uploaded !== 1 ? 's' : '') +
            ' subida' + (uploaded !== 1 ? 's' : '') + ' al álbum',
        },
        trigger: null,
      });
    } catch {}
    return { uploaded, total: ids.length };
  } catch { return { uploaded: 0, total: 0 }; }
}

// ── Estado actual ────────────────────────────────────────────────────────────
export async function isBackgroundUploadEnabled() {
  try {
    const bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted') return false;
    return await Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false);
  } catch {
    return false;
  }
}
