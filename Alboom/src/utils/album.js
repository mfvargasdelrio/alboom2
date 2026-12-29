// Permisos de colaborador. 3 roles + dueño:
//   'view'   → ver, reaccionar y comentar
//   'collab' → + subir fotos y borrar las propias
//   'editor' → + editar zona/fechas y portada
//   'owner'  → control total (resuelto aparte comparando con owner_id)
// Las fotos de otras personas solo las gestiona el dueño: ver canManagePhoto.
// Normaliza valores históricos ('viewer' y 'editor' se usaban sin aplicarse).
export const normalizeRole = (r) => {
  if (r === 'view' || r === 'viewer') return 'view';
  if (r === 'editor' || r === 'admin') return 'editor';
  return 'collab'; // default seguro: coincide con el comportamiento previo (subir + borrar propias)
};
export const roleCanUpload = (role) => role === 'owner' || role === 'editor' || role === 'collab';
export const roleIsEditor = (role) => role === 'owner' || role === 'editor';

// Quién puede eliminar, mover (o editar, si algún día existe) una foto: quien creó el álbum,
// todas; los demás, también los editores, solo las que subieron.
export const canManagePhoto = (photo, userId, ownerId) =>
  !!userId && (photo?.uploaded_by === userId || ownerId === userId);

// Convierte una fila de Supabase al formato interno del app
export const dbToAlbum = (row) => {
  let polygonPoints = null;
  if (row.polygon) {
    try { polygonPoints = JSON.parse(row.polygon); } catch { polygonPoints = null; }
  }
  return {
    id: row.id,
    name: row.name || 'Sin nombre',
    emoji: row.emoji || '📸',
    photos: row.photo_count ?? 0,
    plan: row.plan || 'Free',
    collaborators: row.collaborators || [],
    lat: row.lat ?? null,
    lon: row.lon ?? null,
    radiusKm: row.radius_km ?? 10,
    zone_type: row.zone_type || 'circle',   // 'circle' | 'polygon'
    polygonPoints,                           // [{latitude, longitude}] | null
    startDate: row.start_date || null,
    endDate: row.end_date || null,
    dateFilter: row.date_filter !== false,
    zones: row.zones
      ? (typeof row.zones === 'string' ? JSON.parse(row.zones) : row.zones)
      : null,
    autoUpload: row.auto_upload !== false,
    maxPhotosPerUser: row.max_photos_per_user ?? null,
    uploadQuality: row.upload_quality || 'media',
    allowCollabInvites: row.allow_collab_invites === true,
    allowDownload: row.allow_download !== false, // default: descargas permitidas
    ownerId: row.owner_id || null,
    isActive: row.is_active !== false,
    privacy: row.privacy || 'privado',
    isLocked: row.is_locked === true,
    invite_link: row.invite_link || '',
    created_at: row.created_at,
    cover_url: row.cover_url || null,
  };
};
