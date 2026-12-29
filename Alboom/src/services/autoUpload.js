import AsyncStorage from '@react-native-async-storage/async-storage';
import * as MediaLibrary from 'expo-media-library';
import * as Notifications from 'expo-notifications';
import { getInfoAsync } from 'expo-file-system/legacy';
import { supabase } from '../../supabase';
import { dbToAlbum, normalizeRole } from '../utils/album';
import { classifyMedia } from '../utils/cameraMedia';
import { decideAutoUpload, getAssetKey, isVideoAsset } from '../utils/autoUploadDecision';
import { validateImageBuffer } from '../utils/security';
import { compressedBuffer } from './imageCompression';
import { sendPushBatch } from './pushNotifications';
import {
  claimPendingUploads, enqueueAutoUploads, isMissingInfraError,
  markPendingUploadFailed, markPendingUploadSkipped, markPendingUploadSucceeded,
} from './uploadQueue';

// Subida automática: el único camino. Corre sin pantalla, desde la geocerca (al salir de
// una zona, con la app cerrada) y al abrir la app.
//   1. buscar archivos nuevos → 2. decideAutoUpload → 3. encolar → 4. subir la cola
// No pregunta nada, y solo avisa cuando algo se subió de verdad.

export const AUTO_UPLOAD_ENABLED_KEY = 'autoUploadEnabled'; // interruptor general, en Perfil
const UPLOADED_ASSETS_KEY = 'alboom_uploaded_assets';
const VISITS_KEY = (albumId) => 'autoUploadVisits:' + albumId;
const SCANNED_KEY = (userId, albumId) => 'autoUploadScanned:' + userId + ':' + albumId;

const BUCKET = 'alubum-photos';
const MAX_SCAN = 1000;                     // archivos por pasada; el resto, en la siguiente
const SCAN_OVERLAP_MS = 60 * 60 * 1000;    // la galería puede registrar un archivo con retraso
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // se lee completo en memoria: más cerraría la app

const must = ({ data, error }) => { if (error) throw error; return data; };
const readJson = async (key, fallback) => {
  try { return JSON.parse(await AsyncStorage.getItem(key)) ?? fallback; } catch (_) { return fallback; }
};

// ── Activación por persona y álbum (vive en el servidor) ────────────────────
// asked: ya respondió alguna vez. available: false si falta ejecutar el SQL.
export const getAutoUploadState = async (albumId) => {
  const { data, error } = await supabase.from('auto_upload_optins').select('enabled').eq('album_id', albumId).maybeSingle();
  if (error) return { available: false, asked: false, enabled: false };
  return { available: true, asked: !!data, enabled: data?.enabled === true };
};

export const setAutoUpload = async (albumId, enabled) =>
  must(await supabase.rpc('set_auto_upload', { p_album: albumId, p_enabled: enabled }));

// Álbumes donde esta persona la activó: [{ album, member, enabledAt }]
export const loadAutoUploadTargets = async (userId) => {
  const { data: optins, error } = await supabase.from('auto_upload_optins')
    .select('album_id, enabled_at').eq('user_id', userId).eq('enabled', true);
  if (error) { if (isMissingInfraError(error)) return []; throw error; }
  if (!optins?.length) return [];
  const ids = optins.map((o) => o.album_id);
  const [albums, members] = await Promise.all([
    supabase.from('albums').select('*').in('id', ids).then(must),
    supabase.from('album_collaborators').select('album_id, role, upload_paused').eq('user_id', userId).in('album_id', ids).then(must),
  ]);
  return albums.map((row) => {
    const mine = members.find((m) => m.album_id === row.id);
    return {
      album: dbToAlbum(row),
      member: row.owner_id === userId ? { role: 'owner', paused: false }
        : mine ? { role: normalizeRole(mine.role), paused: mine.upload_paused === true } : null,
      enabledAt: optins.find((o) => o.album_id === row.id).enabled_at,
    };
  });
};

// ── Entradas y salidas de la zona (solo sirven para videos sin GPS) ─────────
export const recordZoneEnter = async (albumId, zone, at = Date.now()) => {
  const visits = await readJson(VISITS_KEY(albumId), []);
  const open = visits.find((v) => v.zone === zone && !v.exitedAt);
  // Al volver a registrar las geocercas, el sistema repite "entró": vale la primera.
  if (open && at - open.enteredAt < 24 * 60 * 60 * 1000) return;
  const kept = visits.filter((v) => v !== open).slice(-29);
  await AsyncStorage.setItem(VISITS_KEY(albumId), JSON.stringify([...kept, { zone, enteredAt: at, exitedAt: null }]));
};

export const recordZoneExit = async (albumId, zone, at = Date.now()) => {
  const visits = await readJson(VISITS_KEY(albumId), []);
  const open = visits.find((v) => v.zone === zone && !v.exitedAt);
  if (!open) return; // no se registró la entrada: no se inventa una
  open.exitedAt = at;
  await AsyncStorage.setItem(VISITS_KEY(albumId), JSON.stringify(visits));
};

// ── 1 y 2. Buscar y decidir ─────────────────────────────────────────────────
const readAsset = async (asset) => {
  const info = await MediaLibrary.getAssetInfoAsync(asset);
  if (!info) return null;
  return { ...asset, ...info, uri: info.localUri || info.uri, filename: info.filename || asset.filename, creationTime: info.creationTime || asset.creationTime };
};

const scan = async (userId, targets) => {
  const startedAt = Date.now();
  for (const t of targets) {
    const scanned = Number(await AsyncStorage.getItem(SCANNED_KEY(userId, t.album.id))) || 0;
    t.since = Math.max(new Date(t.enabledAt).getTime(), scanned - SCAN_OVERLAP_MS);
    t.visits = await readJson(VISITS_KEY(t.album.id), []);
    t.scannedTo = startedAt;
  }
  const items = [];
  let after, seen = 0, reached = startedAt;
  for (;;) {
    const page = await MediaLibrary.getAssetsAsync({
      mediaType: ['photo', 'video'], createdAfter: Math.min(...targets.map((t) => t.since)),
      sortBy: [[MediaLibrary.SortBy.creationTime, true]], first: 100, after,
    });
    for (const asset of page.assets) {
      if (classifyMedia(asset).verdict === 'other') continue; // sin leer el archivo: es lo lento
      const candidates = targets.filter((t) => asset.creationTime > t.since);
      if (candidates.length === 0) continue;
      let full = null;
      try { full = await readAsset(asset); } catch (e) {
        // Sin permiso para leer el GPS no se puede decidir: se vuelve a mirar otro día.
        if (/ACCESS_MEDIA_LOCATION|permission/i.test(e?.message || '')) candidates.forEach((t) => { t.scannedTo = Math.min(t.scannedTo, asset.creationTime - 1); });
      }
      const key = full && getAssetKey(full);
      if (!key) continue;
      for (const t of candidates) {
        const decision = decideAutoUpload({ ...t, asset: full });
        if (decision.reason === 'esperando_salida') t.scannedTo = Math.min(t.scannedTo, asset.creationTime - 1);
        if (!decision.upload) continue;
        items.push({
          album_id: t.album.id, asset_id: String(asset.id), dedupe_key: key, file_name: full.filename,
          media_type: isVideoAsset(full) ? 'video' : 'photo', taken_at: new Date(full.creationTime).toISOString(),
          lat: decision.coords?.latitude ?? null, lon: decision.coords?.longitude ?? null,
        });
      }
    }
    seen += page.assets.length;
    after = page.endCursor;
    if (!page.hasNextPage || page.assets.length === 0) break;
    if (seen >= MAX_SCAN) { reached = page.assets[page.assets.length - 1].creationTime; break; }
  }
  // 3. Encolar. La marca de "revisado hasta aquí" avanza solo si se pudo: sin señal al
  // salir de la zona, la próxima pasada vuelve a encontrar los mismos archivos.
  if (items.length > 0) await enqueueAutoUploads(items);
  await AsyncStorage.multiSet(targets.map((t) => [SCANNED_KEY(userId, t.album.id), String(Math.min(t.scannedTo, reached))]));
};

// ── 4. Subir una fila de la cola ────────────────────────────────────────────
// Devuelve true si la foto quedó en el álbum en esta pasada.
const uploadRow = async (row, userId, targets) => {
  const target = targets.find((t) => t.album.id === row.album_id);
  if (!target) { await markPendingUploadSkipped(row, 'La subida automática está apagada en este álbum'); return false; }
  let asset = null;
  try { asset = await readAsset(row.asset_id); } catch (e) {
    if (/ACCESS_MEDIA_LOCATION|permission/i.test(e?.message || '')) throw e;
  }
  if (!asset?.uri) { await markPendingUploadSkipped(row, 'El archivo ya no está en el teléfono'); return false; }
  // Se decide de nuevo: el álbum pudo cambiar de zona o de fechas mientras esperaba.
  const decision = decideAutoUpload({ ...target, asset });
  if (!decision.upload) { await markPendingUploadSkipped(row, decision.reason); return false; }

  const isVideo = row.media_type === 'video';
  let buffer, ext = 'jpg', contentType = 'image/jpeg';
  if (isVideo) {
    const file = await getInfoAsync(asset.uri);
    if (file.size > MAX_VIDEO_BYTES) { await markPendingUploadSkipped(row, 'Video de más de 100 MB: es demasiado pesado'); return false; }
    ext = (asset.filename.match(/\.([a-z0-9]{2,4})$/i)?.[1] || 'mp4').toLowerCase();
    contentType = ext === 'mov' ? 'video/quicktime' : 'video/mp4';
    buffer = await fetch(asset.uri).then((r) => r.arrayBuffer());
  } else {
    buffer = await compressedBuffer(asset.uri, target.album.uploadQuality);
  }
  if (!isVideo) {
    const problem = validateImageBuffer(buffer, contentType);
    if (problem) { await markPendingUploadSkipped(row, problem); return false; }
  }

  // La ruta sale del id de la fila: si la app se cerró a mitad, el reintento usa la misma.
  const storagePath = row.album_id + '/' + userId + '/' + row.id + '.' + ext;
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(storagePath, buffer, { contentType, upsert: false });
  if (uploadError && !/already exists|duplicate/i.test(uploadError.message || '')) throw uploadError;

  const { data: photo, error } = await supabase.from('photos').insert({
    album_id: row.album_id, uploaded_by: userId, storage_path: storagePath, asset_key: row.dedupe_key,
    media_type: isVideo ? 'video' : 'photo', taken_at: new Date(row.taken_at).toISOString(), lat: row.lat, lon: row.lon,
    file_name: row.file_name, width: asset.width || null, height: asset.height || null, file_size: buffer.byteLength,
  }).select('id').single();
  if (error?.code === '23505') { // ya estaba en el álbum: lo guardó un intento anterior, u otra subida
    const { data: same } = await supabase.from('photos').select('id').eq('storage_path', storagePath).maybeSingle();
    if (!same) await supabase.storage.from(BUCKET).remove([storagePath]);
    await markPendingUploadSucceeded(row, { photoId: same?.id, storagePath: same ? storagePath : null });
    return false;
  }
  if (error) throw error;
  await markPendingUploadSucceeded(row, { photoId: photo.id, storagePath });
  return true;
};

const rememberUploaded = async (ids) => {
  const all = new Set(await readJson(UPLOADED_ASSETS_KEY, []));
  ids.forEach((id) => all.add(String(id)));
  await AsyncStorage.setItem(UPLOADED_ASSETS_KEY, JSON.stringify([...all].slice(-5000)));
};

// "3 fotos", "1 video", "4 fotos y videos", y si va en femenino ("subidas") o no
export const describe = (rows) => {
  const n = rows.length;
  const videos = rows.filter((r) => r.media_type === 'video').length;
  const what = videos > 0 && videos < n ? ' fotos y videos' : (videos ? ' video' : ' foto') + (n !== 1 ? 's' : '');
  return { amount: n + what, done: (videos ? 'subido' : 'subida') + (n !== 1 ? 's' : '') };
};

// Contador, portada y avisos de un álbum que recibió fotos.
// tellMe: avisar también a quien las subió (al agregar a mano ya lo ve en pantalla).
export const finishAlbum = async (user, album, rows, tellMe = true) => {
  const { count } = await supabase.from('photos').select('id', { count: 'exact', head: true }).eq('album_id', album.id);
  const updates = { photo_count: count };
  if (!album.cover_url) {
    const { data: first } = await supabase.from('photos').select('storage_path').eq('album_id', album.id)
      .order('taken_at', { ascending: true }).limit(1).maybeSingle();
    if (first?.storage_path) updates.cover_url = first.storage_path;
  }
  await supabase.from('albums').update(updates).eq('id', album.id);

  const { amount, done } = describe(rows);
  const data = { album_id: album.id, album_name: album.name, album_emoji: album.emoji };
  if (tellMe) await Notifications.scheduleNotificationAsync({
    content: { title: album.emoji + ' ' + album.name, body: amount + ' ' + done + ' a ' + album.name, data },
    trigger: null,
  }).catch(() => {});

  const { data: others } = await supabase.from('album_collaborators').select('user_id').eq('album_id', album.id).neq('user_id', user.id);
  if (!others?.length) return;
  const who = user.user_metadata?.full_name || user.email?.split('@')[0] || 'Alguien';
  const title = who + ' subió ' + amount;
  await supabase.from('notifications').insert(others.map((o) => ({
    user_id: o.user_id, type: 'new_photo', title, body: 'Álbum: ' + album.name, data: { album_id: album.id }, read: false,
  })));
  await sendPushBatch(others.map((o) => ({ userId: o.user_id, title, body: album.name, data })));
};

const processQueue = async (user, targets, onProgress) => {
  const done = [];
  let failed = 0, lastError = null;
  try {
    for (let rows = await claimPendingUploads(); rows.length > 0; rows = await claimPendingUploads()) {
      for (const row of rows) {
        if (onProgress) onProgress(done.length + failed + 1);
        try {
          if (await uploadRow(row, user.id, targets)) done.push(row);
        } catch (e) {
          failed++;
          lastError = e?.message || String(e);
          await markPendingUploadFailed(row, e);
        }
      }
    }
  } finally {
    // Aunque la cola se corte (por ejemplo, sin señal), avisar lo que sí se subió.
    if (done.length > 0) {
      await rememberUploaded(done.map((r) => r.asset_id));
      for (const { album } of targets) {
        const rows = done.filter((r) => r.album_id === album.id);
        if (rows.length > 0) await finishAlbum(user, album, rows).catch((e) => console.log('finishAlbum:', e?.message));
      }
    }
  }
  return { uploaded: done.length, failed, lastError };
};

// ── Punto de entrada único ──────────────────────────────────────────────────
const run = async (onProgress) => {
  const nothing = { uploaded: 0, failed: 0, lastError: null };
  if ((await AsyncStorage.getItem(AUTO_UPLOAD_ENABLED_KEY)) === 'false') return nothing;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return nothing;
  if ((await MediaLibrary.getPermissionsAsync()).status !== 'granted') return nothing;
  const targets = await loadAutoUploadTargets(user.id);
  if (targets.length === 0) return nothing;
  try { await scan(user.id, targets); } catch (e) { console.log('autoUpload scan:', e?.message || e); }
  return processQueue(user, targets, onProgress);
};

// Una pasada a la vez. Si piden otra mientras corre (salir de la zona con la app
// abierta), se repite al terminar para no perder ese aviso.
let current = null;
let again = false;
export const runAutoUpload = ({ onProgress } = {}) => {
  if (current) { again = true; return current; }
  current = (async () => {
    try {
      let result = await run(onProgress);
      while (again) { again = false; result = await run(onProgress); }
      return result;
    } catch (e) {
      console.log('autoUpload:', e?.message || e);
      return { uploaded: 0, failed: 0, lastError: e?.message || String(e) };
    } finally { current = null; again = false; }
  })();
  return current;
};

// Versiones anteriores guardaban una lista por confirmar y agendaban un aviso para las
// 20:00. Ese flujo ya no existe: se limpia lo que haya quedado en el teléfono.
export const removeLegacyPending = async () => {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => /^(pendingGeoUpload|pendingGeoNotifId|geofenceEnter):/.test(k));
    for (const key of keys.filter((k) => k.startsWith('pendingGeoNotifId:'))) {
      const id = await AsyncStorage.getItem(key);
      if (id) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
    }
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
  } catch (_) {}
};
