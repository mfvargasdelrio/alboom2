import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../supabase';

// Cola de subida automática (tabla pending_uploads).
// Cada teléfono solo ve y toma sus propias filas, y solo entran archivos de álbumes
// donde la persona activó la subida automática: lo exige la base de datos, no la app.
// SQL: supabase/migrations/20261228000000_auto_upload_queue_and_album_lock.sql

const DEVICE_ID_KEY = 'autoUploadDeviceId';

// ¿Falta ejecutar el SQL en Supabase? Entonces la subida automática no está disponible.
export const isMissingInfraError = (error) =>
  ['42883', '42P01', '42703', 'PGRST202', 'PGRST204', 'PGRST205'].includes(String(error?.code || ''));

// Identificador de esta instalación. Cambia al reinstalar; lo ya subido no se repite
// porque eso lo recuerda el servidor (dedupe_key), no el teléfono.
let deviceId = null;
export const getDeviceId = async () => {
  if (deviceId) return deviceId;
  let id = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    const random = () => Math.random().toString(36).slice(2, 12);
    id = 'tel-' + Date.now().toString(36) + '-' + random() + random();
    await AsyncStorage.setItem(DEVICE_ID_KEY, id);
  }
  deviceId = id;
  return id;
};

const must = ({ data, error }) => { if (error) throw error; return data; };

// items: [{ album_id, asset_id, dedupe_key, file_name, media_type, taken_at, lat, lon }]
// Devuelve cuántos quedaron por subir. Lanza error si no se pudo (sin red, falta SQL).
export const enqueueAutoUploads = async (items) => {
  const device = await getDeviceId();
  let added = 0;
  for (let i = 0; i < items.length; i += 200) {
    added += must(await supabase.rpc('enqueue_auto_uploads', { p_device_id: device, p_items: items.slice(i, i + 200) })) || 0;
  }
  return added;
};

// De a pocas: si el sistema cierra la app, quedan pocas a medias.
export const claimPendingUploads = async (batch = 3) =>
  must(await supabase.rpc('claim_pending_uploads', { p_device_id: await getDeviceId(), p_batch: batch })) || [];

export const getRetryDelayMs = (attempts = 1) =>
  Math.min(60 * 1000 * 2 ** Math.min(Math.max(1, Number(attempts) || 1) - 1, 5), 30 * 60 * 1000);

const update = async (id, values) => must(await supabase.from('pending_uploads').update({ locked_at: null, ...values }).eq('id', id));
const text = (e) => String(e?.message || e || 'Error desconocido').slice(0, 500);

export const markPendingUploadSucceeded = (row, { photoId = null, storagePath = null } = {}) =>
  update(row.id, { status: 'uploaded', photo_id: photoId, storage_path: storagePath, uploaded_at: new Date().toISOString(), last_error: null });

export const markPendingUploadSkipped = (row, reason) =>
  update(row.id, { status: 'skipped', last_error: text(reason) });

export const markPendingUploadFailed = (row, error) => {
  const exhausted = row.attempt_count >= row.max_attempts;
  return update(row.id, {
    status: exhausted ? 'failed' : 'retrying',
    next_attempt_at: new Date(Date.now() + (exhausted ? 0 : getRetryDelayMs(row.attempt_count))).toISOString(),
    last_error: text(error),
  });
};

// Resumen y lista para la pantalla Subir: solo lo de este teléfono.
export const getPendingUploads = async (limit = 12) => {
  const summary = { queued: 0, processing: 0, retrying: 0, failed: 0, total: 0, lastError: null };
  const { data, error } = await supabase.from('pending_uploads')
    .select('id, album_id, file_name, status, attempt_count, max_attempts, last_error, queued_at')
    .eq('device_id', await getDeviceId())
    .in('status', ['queued', 'processing', 'retrying', 'failed'])
    .order('queued_at', { ascending: false });
  if (error) {
    if (isMissingInfraError(error)) return { summary, items: [] };
    throw error;
  }
  for (const row of data || []) {
    summary[row.status] += 1;
    summary.total += 1;
    if (!summary.lastError) summary.lastError = row.last_error;
  }
  return { summary, items: (data || []).slice(0, limit) };
};
