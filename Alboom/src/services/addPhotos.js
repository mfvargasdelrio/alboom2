import { DeviceEventEmitter } from 'react-native';
import * as MediaLibrary from 'expo-media-library';
import { deleteAsync, getInfoAsync } from 'expo-file-system/legacy';
import { supabase } from '../../supabase';
import { dbToAlbum, normalizeRole, roleCanUpload } from '../utils/album';
import { exifTime, failReason } from '../utils/addPhotos';
import { getAssetCoords, getAssetKey, isVideoAsset } from '../utils/autoUploadDecision';
import { loadMyAlbums } from './albumList';
import { uploadToAlbum } from './albumUpload';
import { MAX_VIDEO_BYTES, describe, finishAlbum } from './autoUpload';

// Lo que hay detrás de "Agregar fotos". La lista vive fuera de las pantallas: lo que falla
// se puede reintentar mientras la app siga abierta, aunque la persona cambie de lugar.

const must = ({ data, error }) => { if (error) throw error; return data; };

// ── A qué álbumes puedo subir ───────────────────────────────────────────────
export const loadUploadAlbums = async (userId) => {
  const [albums, links] = await Promise.all([
    loadMyAlbums(supabase, userId),
    supabase.from('album_collaborators').select('album_id, role').eq('user_id', userId).then(must),
  ]);
  const roles = new Map((links || []).map((l) => [l.album_id, normalizeRole(l.role)]));
  return albums.filter((a) => roleCanUpload(a.ownerId === userId ? 'owner' : roles.get(a.id)));
};

export const loadUploadAlbum = async (userId, albumId) => {
  const [row, link] = await Promise.all([
    supabase.from('albums').select('*').eq('id', albumId).maybeSingle().then(must),
    supabase.from('album_collaborators').select('role').eq('album_id', albumId).eq('user_id', userId).maybeSingle().then(must),
  ]);
  if (!row) return { album: null, canUpload: false };
  return { album: dbToAlbum(row), canUpload: row.owner_id === userId || (!!link && roleCanUpload(normalizeRole(link.role))) };
};

// ── Estado para la pantalla ─────────────────────────────────────────────────
// progress: { album, n, total } · failed: [item] · done: texto de lo que se subió
let state = { progress: null, failed: [], done: null };
const listeners = new Set();
const set = (patch) => { state = { ...state, ...patch }; listeners.forEach((fn) => fn()); };
export const getAddPhotosState = () => state;
export const subscribeAddPhotos = (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

// ── Subir un archivo ────────────────────────────────────────────────────────
const fatal = (text) => Object.assign(new Error(text), { fatal: true }); // reintentar no sirve
const sizeOf = async (uri) => (await getInfoAsync(uri)).size || 0;

// La misma foto, en la galería del teléfono: ahí están su nombre y su fecha. En Android el
// selector solo da un número como nombre; se acepta si el archivo pesa exactamente lo mismo.
const findInGallery = async (asset) => {
  const id = asset.assetId || /^(\d+)\.\w+$/.exec(asset.fileName || '')?.[1];
  if (!id) return null;
  try {
    const info = await MediaLibrary.getAssetInfoAsync(id);
    if (!info || asset.assetId) return info || null;
    const size = await sizeOf(asset.uri);
    return size > 0 && size === await sizeOf(info.localUri || info.uri) ? info : null;
  } catch (_) { return null; } // sin permiso, o ya no está
};

const send = async (item, userId) => {
  const { album, asset, camera, video } = item;
  const size = await sizeOf(asset.uri);
  if (!size) throw fatal('El archivo ya no está en el teléfono.');
  if (video && size > MAX_VIDEO_BYTES) throw fatal('Un video de más de 100 MB es demasiado pesado.');
  if (!item.upload) {
    const now = Date.now();
    if (camera) {
      item.upload = { path: album.id + '/' + userId + '/' + now + '_cam.jpg', takenAt: now };
    } else {
      const info = await findInGallery(asset);
      const time = Number(info?.creationTime) || exifTime(asset.exif);
      const filename = info?.filename || asset.fileName || null;
      const coords = getAssetCoords(info);
      const ext = video ? (/\.([a-z0-9]{2,4})$/i.exec(filename || '')?.[1] || 'mp4').toLowerCase() : 'jpg';
      item.upload = {
        path: album.id + '/' + userId + '/' + now + '_' + item.id + '.' + ext,
        takenAt: time || now,
        key: getAssetKey({ creationTime: time, filename, mediaType: video ? 'video' : 'photo' }),
        contentType: !video ? 'image/jpeg' : ext === 'mov' ? 'video/quicktime' : 'video/mp4',
        extra: {
          file_name: filename, width: asset.width || null, height: asset.height || null,
          lat: coords?.latitude ?? null, lon: coords?.longitude ?? null,
        },
      };
    }
  }
  const retry = !!item.tried;
  item.tried = true;
  return uploadToAlbum({ ...item.upload, album, userId, uri: asset.uri, video, retry });
};

// El selector deja una copia de cada archivo en la app. Solo se borra esa copia.
const dropCopy = ({ asset }) => {
  if (/\/ImagePicker\//.test(asset.uri || '')) deleteAsync(asset.uri, { idempotent: true }).catch(() => {});
};

const doneText = (album, added, repeated) => {
  if (added.length === 0) return (repeated === 1 ? 'Eso ya estaba en ' : 'Todo eso ya estaba en ') + album.name;
  const { amount, done } = describe(added);
  return amount + ' ' + done + ' a ' + album.name + (repeated ? '. ' + repeated + (repeated === 1 ? ' ya estaba' : ' ya estaban') : '');
};

// ── Una tanda a la vez ──────────────────────────────────────────────────────
let queue = [];
let busy = false;
let session = 0; // cambia al cerrar sesión: lo pendiente no pasa a la cuenta siguiente
let nextId = 1;

const runBatch = async ({ album, items }) => {
  const mine = session;
  const added = [], failed = [];
  let repeated = 0, user = null, noUser = null;
  set({ progress: { album, n: 1, total: items.length } });
  try {
    const { data, error } = await supabase.auth.getUser();
    user = data?.user;
    if (!user) noUser = error || new Error('Vuelve a entrar a tu cuenta.');
  } catch (e) { noUser = e; }
  for (let i = 0; i < items.length; i++) {
    if (mine !== session) { items.slice(i).forEach(dropCopy); return; }
    const item = items[i];
    set({ progress: { album, n: i + 1, total: items.length } });
    try {
      if (noUser) throw noUser;
      if (await send(item, user.id) === 'added') added.push({ media_type: item.video ? 'video' : 'photo' });
      else repeated++;
      dropCopy(item);
    } catch (e) {
      failed.push(Object.assign(item, { reason: failReason(e), fatal: !!e?.fatal }));
    }
  }
  if (mine !== session) { failed.forEach(dropCopy); return; }
  set({ progress: null, failed: [...state.failed, ...failed], done: added.length || repeated ? doneText(album, added, repeated) : null });
  if (added.length === 0) return;
  DeviceEventEmitter.emit('photosAdded', { albumId: album.id });
  finishAlbum(user, album, added, false).catch((e) => console.log('finishAlbum:', e?.message));
};

const run = async () => {
  if (busy) return;
  busy = true;
  try { while (queue.length > 0) await runBatch(queue.shift()); } finally { busy = false; }
};

// assets: los que entrega la cámara o el selector del teléfono
export const addPhotos = (album, assets, { camera = false } = {}) => {
  if (!assets?.length) return Promise.resolve();
  queue.push({ album, items: assets.map((asset) => ({
    id: nextId++, album, asset, camera, video: isVideoAsset({ mediaType: asset.type, filename: asset.fileName }),
  })) });
  set({ done: null });
  return run();
};

export const retryFailed = () => {
  const again = state.failed.filter((f) => !f.fatal);
  state.failed.filter((f) => f.fatal).forEach(dropCopy);
  const albums = new Map();
  for (const item of again) albums.set(item.album.id, [...(albums.get(item.album.id) || []), item]);
  for (const items of albums.values()) queue.push({ album: items[0].album, items });
  set({ failed: [], done: null });
  return run();
};

export const discardFailed = () => { state.failed.forEach(dropCopy); set({ failed: [] }); };
export const clearDone = () => set({ done: null });

export const clearAddPhotos = () => {
  session++;
  queue.forEach((batch) => batch.items.forEach(dropCopy));
  queue = [];
  state.failed.forEach(dropCopy);
  set({ progress: null, failed: [], done: null });
};
