import { supabase } from '../../supabase';

// ── Tolerancia a infraestructura faltante ─────────────────────────────────
// El sistema de cola requiere una tabla `pending_uploads` y dos RPCs
// (`claim_pending_uploads`, `retry_stale_pending_uploads`) en Supabase.
// Si no están desplegadas, todas las funciones de cola se vuelven no-ops
// silenciosos para que el flujo directo de subida (executeUpload) siga
// funcionando sin mostrar errores al usuario.
const isMissingInfraError = (error) => {
  if (!error) return false;
  const msg = String(error.message || error.details || error.hint || '').toLowerCase();
  const code = String(error.code || '');
  return (
    msg.includes('could not find the function') ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    code === '42883' ||         // undefined_function
    code === '42P01' ||         // undefined_table
    code === 'PGRST202' ||      // function not found
    code === 'PGRST205'         // table not found
  );
};

export const PENDING_UPLOAD_STATUSES = {
  queued: 'queued',
  processing: 'processing',
  uploaded: 'uploaded',
  retrying: 'retrying',
  failed: 'failed',
  skipped: 'skipped',
  cancelled: 'cancelled',
};

const MAX_ERROR_LENGTH = 500;

export const hashString = (value = '') => {
  let hash = 2166136261;
  const input = String(value);
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
};

export const getAssetMediaType = (asset = {}) => {
  const mediaType = String(asset.mediaType || asset.type || '').toLowerCase();
  const name = String(asset.filename || asset.fileName || asset.uri || '');
  if (mediaType.includes('video') || /\.(mp4|mov|avi|3gp|webm|mkv)$/i.test(name)) return 'video';
  return 'photo';
};

const getAssetDurationMs = (asset = {}) => {
  const duration = Number(asset.duration || asset.durationMillis || asset.durationMs || 0);
  if (!Number.isFinite(duration) || duration <= 0) return null;
  return duration > 10000 ? Math.round(duration) : Math.round(duration * 1000);
};

export const getAssetFingerprint = (asset = {}) => {
  const creationTime = Number(asset.creationTime || asset.modificationTime || 0);
  const parts = [
    asset.id || asset.assetId || '',
    asset.filename || asset.fileName || '',
    creationTime || '',
    asset.width || '',
    asset.height || '',
    asset.fileSize || '',
    getAssetDurationMs(asset) || '',
    getAssetMediaType(asset),
  ];
  return parts.join('|');
};

export const getAssetHash = (asset = {}) => hashString(getAssetFingerprint(asset));

export const buildPendingUploadRows = ({ userId, candidates, source = 'auto' }) => {
  if (!userId || !Array.isArray(candidates)) return [];

  return candidates.flatMap(candidate => {
    const asset = candidate.asset || candidate;
    const targetAlbums = candidate.targetAlbums || [];
    if (!asset || targetAlbums.length === 0) return [];

    const assetHash = getAssetHash(asset);
    const creationTime = Number(asset.creationTime || Date.now());
    const mediaType = getAssetMediaType(asset);
    const gps = candidate.gpsCoords || asset._exifLocation || null;

    return targetAlbums.map(album => ({
      user_id: userId,
      album_id: album.id,
      asset_id: String(asset.id || asset.assetId || asset.uri || assetHash),
      asset_hash: assetHash,
      dedupe_key: assetHash,
      asset_uri: asset.uri || null,
      file_name: asset.filename || asset.fileName || null,
      source_file_size: asset.fileSize || null,
      width: asset.width || null,
      height: asset.height || null,
      duration_ms: getAssetDurationMs(asset),
      media_type: mediaType,
      mime_type: mediaType === 'video' ? null : 'image/jpeg',
      taken_at: Number.isFinite(creationTime) ? new Date(creationTime).toISOString() : null,
      lat: gps?.latitude ?? null,
      lon: gps?.longitude ?? null,
      source,
      status: PENDING_UPLOAD_STATUSES.queued,
      next_attempt_at: new Date().toISOString(),
    }));
  });
};

export const enqueuePendingUploads = async ({ userId, candidates, source = 'auto' }) => {
  const rows = buildPendingUploadRows({ userId, candidates, source });
  if (rows.length === 0) return { rows: [], inserted: 0 };

  const dedupeKeys = [...new Set(rows.map(row => row.dedupe_key))];
  const albumIds = [...new Set(rows.map(row => row.album_id))];
  const now = new Date().toISOString();

  try {
    const { data: requeuedRows, error: requeueError } = await supabase
      .from('pending_uploads')
      .update({
        status: PENDING_UPLOAD_STATUSES.queued,
        attempt_count: 0,
        next_attempt_at: now,
        locked_at: null,
        locked_by: null,
        last_error: null,
      })
      .eq('user_id', userId)
      .in('dedupe_key', dedupeKeys)
      .in('album_id', albumIds)
      .in('status', [
        PENDING_UPLOAD_STATUSES.failed,
        PENDING_UPLOAD_STATUSES.skipped,
        PENDING_UPLOAD_STATUSES.cancelled,
      ])
      .select('*');

    if (requeueError) {
      if (isMissingInfraError(requeueError)) return { rows: [], inserted: 0, skipped: true };
      throw requeueError;
    }

    const { data, error } = await supabase
      .from('pending_uploads')
      .upsert(rows, {
        onConflict: 'user_id,album_id,dedupe_key',
        ignoreDuplicates: true,
      })
      .select('*');

    if (error) {
      if (isMissingInfraError(error)) return { rows: [], inserted: 0, skipped: true };
      throw error;
    }
    return {
      rows: [...(data || []), ...(requeuedRows || [])],
      inserted: (data || []).length,
      requeued: (requeuedRows || []).length,
      requested: rows.length,
    };
  } catch (e) {
    if (isMissingInfraError(e)) return { rows: [], inserted: 0, skipped: true };
    throw e;
  }
};

export const retryStalePendingUploads = async () => {
  const { error } = await supabase.rpc('retry_stale_pending_uploads');
  if (error && !isMissingInfraError(error)) throw error;
};

export const claimPendingUploads = async (batchSize = 5) => {
  await retryStalePendingUploads().catch(() => {});
  const { data, error } = await supabase.rpc('claim_pending_uploads', { batch_size: batchSize });
  if (error) {
    if (isMissingInfraError(error)) return []; // sin infra → no hay nada que reclamar
    throw error;
  }
  return data || [];
};

export const getRetryDelayMs = (attemptCount = 1) => {
  const safeAttempt = Math.max(1, Number(attemptCount) || 1);
  const delay = 60 * 1000 * (2 ** Math.min(safeAttempt - 1, 5));
  return Math.min(delay, 30 * 60 * 1000);
};

const compactError = (error) => {
  const message = error?.message || error?.details || String(error || 'Error desconocido');
  return message.slice(0, MAX_ERROR_LENGTH);
};

export const markPendingUploadSucceeded = async (id, { photoId, storagePath } = {}) => {
  const { error } = await supabase
    .from('pending_uploads')
    .update({
      status: PENDING_UPLOAD_STATUSES.uploaded,
      photo_id: photoId || null,
      storage_path: storagePath || null,
      uploaded_at: new Date().toISOString(),
      locked_at: null,
      locked_by: null,
      last_error: null,
    })
    .eq('id', id);
  if (error && !isMissingInfraError(error)) throw error;
};

export const markPendingUploadFailed = async (row, error) => {
  const attempts = Number(row?.attempt_count || 1);
  const maxAttempts = Number(row?.max_attempts || 5);
  const exhausted = attempts >= maxAttempts;
  const { error: updateError } = await supabase
    .from('pending_uploads')
    .update({
      status: exhausted ? PENDING_UPLOAD_STATUSES.failed : PENDING_UPLOAD_STATUSES.retrying,
      next_attempt_at: exhausted ? new Date().toISOString() : new Date(Date.now() + getRetryDelayMs(attempts)).toISOString(),
      locked_at: null,
      locked_by: null,
      last_error: compactError(error),
    })
    .eq('id', row.id);
  if (updateError && !isMissingInfraError(updateError)) throw updateError;
};

export const markPendingUploadSkipped = async (row, reason = 'Skipped') => {
  const { error } = await supabase
    .from('pending_uploads')
    .update({
      status: PENDING_UPLOAD_STATUSES.skipped,
      locked_at: null,
      locked_by: null,
      last_error: compactError(reason),
    })
    .eq('id', row.id);
  if (error && !isMissingInfraError(error)) throw error;
};

export const getPendingUploadSummary = async () => {
  const summary = { queued: 0, processing: 0, retrying: 0, failed: 0, total: 0, lastError: null };
  try {
    const { data, error } = await supabase
      .from('pending_uploads')
      .select('status, attempt_count, max_attempts, last_error')
      .in('status', [
        PENDING_UPLOAD_STATUSES.queued,
        PENDING_UPLOAD_STATUSES.processing,
        PENDING_UPLOAD_STATUSES.retrying,
        PENDING_UPLOAD_STATUSES.failed,
      ]);
    if (error) {
      if (isMissingInfraError(error)) return summary;
      throw error;
    }
    for (const row of data || []) {
      if (summary[row.status] != null) summary[row.status] += 1;
      summary.total += 1;
      if (row.last_error) summary.lastError = row.last_error;
    }
  } catch (e) {
    if (!isMissingInfraError(e)) throw e;
  }
  return summary;
};

export const getPendingUploadItems = async (limit = 20) => {
  try {
    const { data, error } = await supabase
      .from('pending_uploads')
      .select('id, album_id, file_name, status, attempt_count, max_attempts, last_error, queued_at, updated_at')
      .in('status', [
        PENDING_UPLOAD_STATUSES.queued,
        PENDING_UPLOAD_STATUSES.processing,
        PENDING_UPLOAD_STATUSES.retrying,
        PENDING_UPLOAD_STATUSES.failed,
      ])
      .order('queued_at', { ascending: false })
      .limit(limit);
    if (error) {
      if (isMissingInfraError(error)) return [];
      throw error;
    }
    return data || [];
  } catch (e) {
    if (isMissingInfraError(e)) return [];
    throw e;
  }
};
