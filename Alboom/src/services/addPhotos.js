import { DeviceEventEmitter } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as MediaLibrary from 'expo-media-library';
import { deleteAsync, getInfoAsync } from 'expo-file-system/legacy';
import { supabase } from '../../supabase';
import { dbToAlbum, normalizeRole, roleCanUpload } from '../utils/album';
import { albumNames, albumsForPhoto, exifTime, failReason, uniqueFiles } from '../utils/addPhotos';
import { getAssetCoords, getAssetKey, isVideoAsset } from '../utils/autoUploadDecision';
import { loadMyAlbums } from './albumList';
import { uploadToAlbum } from './albumUpload';
import { AUTO_UPLOAD_ENABLED_KEY, MAX_VIDEO_BYTES, describe, finishAlbum, loadAutoUploadTargets } from './autoUpload';
import { deletePhotos } from './photoFiles';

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
// progress: { n, total, text } · placing: fotos buscando su álbum · failed: [item]
// done: { text, undo } · held: fotos tomadas que esperan un álbum: [{ asset, takenAt, coords, reason, problem }]
const EMPTY = { progress: null, placing: 0, failed: [], done: null, held: [] };
let state = EMPTY;
const listeners = new Set();
const set = (patch) => { state = { ...state, ...patch }; listeners.forEach((fn) => fn()); };
export const getAddPhotosState = () => state;
export const subscribeAddPhotos = (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

let queue = [];    // tandas por subir: { items, undo }
let running = [];  // lo que falta de la tanda en curso
let after = null;  // lo recién subido que todavía se puede deshacer: { items, gone, done, user }
let busy = false;
let session = 0;   // cambia al cerrar sesión: lo pendiente no pasa a la cuenta siguiente
let nextId = 1;

// La cámara y el selector dejan una copia de cada archivo en la app. Solo se borra esa copia, y
// cuando nadie más la espera: una misma foto puede ir a varios álbumes, o fallar en uno.
const dropUnused = (items) => {
  const waiting = [...queue.flatMap((b) => b.items), ...running, ...state.failed, ...state.held, ...(after?.items || [])];
  const inUse = new Set(waiting.map((i) => i.asset.uri));
  for (const uri of new Set(items.map((i) => i.asset.uri))) {
    if (/\/ImagePicker\//.test(uri || '') && !inUse.has(uri)) deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
};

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
      item.upload = { path: album.id + '/' + userId + '/' + now + '_' + item.id + '_cam.jpg', takenAt: item.takenAt };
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

// ── Una tanda a la vez ──────────────────────────────────────────────────────
const doneText = (added, repeated) => {
  if (added.length === 0) return (repeated.length === 1 ? 'Eso ya estaba en ' : 'Todo eso ya estaba en ') + albumNames(repeated);
  const { amount, done } = describe(uniqueFiles(added).map((i) => ({ media_type: i.video ? 'video' : 'photo' })));
  const n = repeated.length;
  return amount + ' ' + done + ' a ' + albumNames(added) + (n ? '. ' + n + (n === 1 ? ' ya estaba' : ' ya estaban') : '');
};

const albumsOf = (items) => [...new Map(items.map((i) => [i.album.id, i.album])).values()];

// Contador, portada y aviso a los demás: uno por álbum
const tellOthers = (user, items) => {
  for (const album of albumsOf(items)) {
    const rows = items.filter((i) => i.album.id === album.id).map((i) => ({ media_type: i.video ? 'video' : 'photo' }));
    finishAlbum(user, album, rows, false).catch((e) => console.log('finishAlbum:', e?.message));
  }
};

// Se fue el aviso de "subida": ya no se puede deshacer, y recién ahí se avisa a los demás
const settle = () => {
  const last = after;
  after = null;
  if (state.done) set({ done: null });
  if (!last) return;
  tellOthers(last.user, last.items.filter((i) => !last.gone.has(i.album.id)));
  dropUnused(last.items);
};
export const clearDone = settle;

const runBatch = async ({ items, undo }) => {
  const mine = session;
  const added = [], repeated = [], failed = [];
  const files = uniqueFiles(items), names = albumNames(items);
  const show = (item) => {
    const n = files.findIndex((f) => f.asset.uri === item.asset.uri) + 1, total = files.length;
    set({ progress: { n, total, text: (total === 1 ? 'Subiendo a ' : 'Subiendo ' + n + ' de ' + total + ' a ') + names + '…' } });
  };
  let user = null, noUser = null;
  settle();
  running = [...running, ...items];
  show(items[0]);
  try {
    const { data, error } = await supabase.auth.getUser();
    user = data?.user;
    if (!user) noUser = error || new Error('Vuelve a entrar a tu cuenta.');
  } catch (e) { noUser = e; }
  for (const item of items) {
    if (mine !== session) break;
    show(item);
    try {
      if (noUser) throw noUser;
      (await send(item, user.id) === 'added' ? added : repeated).push(item);
      if (undo) continue; // se guarda hasta que ya no se pueda deshacer
      running = running.filter((i) => i !== item);
      dropUnused([item]);
    } catch (e) {
      failed.push(Object.assign(item, { reason: failReason(e), fatal: !!e?.fatal }));
    }
  }
  running = running.filter((i) => !items.includes(i));
  if (mine !== session) { dropUnused(items); return; }
  const done = added.length || repeated.length ? { text: doneText(added, repeated), undo: !!undo && added.length > 0 } : null;
  if (done?.undo) after = { items: added, gone: new Set(), done, user };
  set({ progress: null, failed: [...state.failed, ...failed], done });
  if (undo) dropUnused(items);
  for (const album of albumsOf(added)) DeviceEventEmitter.emit('photosChanged', { albumId: album.id });
  if (!done?.undo && added.length) tellOthers(user, added);
};

const run = async () => {
  if (busy) return;
  busy = true;
  try { while (queue.length > 0) await runBatch(queue.shift()); } finally { busy = false; }
};

const cameraItem = (photo, album) => ({ id: nextId++, album, asset: photo.asset, takenAt: photo.takenAt, camera: true, video: false });

// A un álbum ya elegido. assets: los que entrega la cámara o el selector del teléfono
export const addPhotos = (album, assets, { camera = false } = {}) => {
  if (!assets?.length) return Promise.resolve();
  const takenAt = Date.now();
  queue.push({ items: assets.map((asset) => (camera ? cameraItem({ asset, takenAt }, album) : {
    id: nextId++, album, asset, camera, video: isVideoAsset({ mediaType: asset.type, filename: asset.fileName }),
  })) });
  settle();
  return run();
};

export const retryFailed = () => {
  const items = state.failed.filter((f) => !f.fatal), lost = state.failed.filter((f) => f.fatal);
  if (items.length) queue.push({ items });
  set({ failed: [] });
  dropUnused(lost);
  settle();
  return run();
};

export const discardFailed = () => { const items = state.failed; set({ failed: [] }); dropUnused(items); };

// ── Foto de la cámara: busca sola su álbum ──────────────────────────────────
// where(takenAt): dónde se tomó, o null. Devuelve true si hay que preguntarle a la persona.
const place = async (photos, where) => {
  const mine = session;
  let ask = false;
  const hold = (photo, patch) => set({ held: [...state.held, { ...photo, problem: null, ...patch }] });
  settle();
  set({ placing: state.placing + 1 });
  for (const photo of photos) {
    let targets = [], problem = null;
    try {
      const { data, error } = await supabase.auth.getUser();
      if (!data?.user) throw error || new Error('Vuelve a entrar a tu cuenta.');
      if ((await AsyncStorage.getItem(AUTO_UPLOAD_ENABLED_KEY)) !== 'false') targets = await loadAutoUploadTargets(data.user.id);
    } catch (e) { problem = failReason(e); }
    // Sin conexión también se anota el lugar: al reintentar se puede estar en otra parte
    if (photo.coords === undefined && (problem || targets.length)) photo.coords = await where(photo.takenAt);
    if (mine !== session) { dropUnused(photos); return false; }
    const albums = problem || !photo.coords ? [] : albumsForPhoto(targets, photo);
    if (albums.length) queue.push({ items: albums.map((album) => cameraItem(photo, album)), undo: true });
    else if (problem) hold(photo, { problem });
    else { hold(photo, { reason: !targets.length ? 'off' : photo.coords ? 'none' : 'gps' }); ask = true; }
  }
  set({ placing: state.placing - 1 });
  run();
  return ask;
};
export const placePhoto = (asset, takenAt, where) => place([{ asset, takenAt }], where);

// Las que no se pudieron ubicar por falta de conexión. El lugar ya quedó anotado.
export const retryHeld = () => {
  const photos = state.held.filter((p) => p.problem);
  set({ held: state.held.filter((p) => !p.problem) });
  return place(photos, async () => null);
};

// La persona eligió el álbum de las que esperaban
export const sendHeld = (album) => {
  const photos = state.held.filter((p) => !p.problem);
  if (!photos.length) return Promise.resolve();
  queue.push({ items: photos.map((p) => cameraItem(p, album)) });
  set({ held: state.held.filter((p) => p.problem) });
  settle();
  return run();
};

export const discardHeld = (photos) => { set({ held: state.held.filter((p) => !photos.includes(p)) }); dropUnused(photos); };

// Saca de los álbumes la foto que entró sola. No la pierde: queda esperando que le elijan uno.
// Devuelve false si no se pudo; entonces se puede volver a intentar.
export const undoLast = async () => {
  const last = after, mine = session;
  if (!last) return true;
  after = null;
  running = [...running, ...last.items]; // mientras tanto, que nadie borre la copia
  const release = () => { running = running.filter((i) => !last.items.includes(i)); };
  set({ done: null, progress: { n: 1, total: 1, text: 'Deshaciendo…' } });
  try {
    const rows = must(await supabase.from('photos').select('id, album_id, uploaded_by, storage_path').in('storage_path', last.items.map((i) => i.upload.path)));
    for (const album of albumsOf(last.items)) {
      const photos = rows.filter((r) => r.album_id === album.id);
      const { failed } = photos.length ? await deletePhotos(supabase, { photos, albumId: album.id, userId: last.user.id, ownerId: album.ownerId }) : { failed: 0 };
      if (failed) throw new Error('No se pudo eliminar');
      last.gone.add(album.id);
      DeviceEventEmitter.emit('photosChanged', { albumId: album.id });
    }
  } catch (e) {
    release();
    if (mine !== session) { dropUnused(last.items); return true; }
    after = last;
    set({ progress: null, done: { ...last.done } });
    return false;
  }
  release();
  if (mine !== session) { dropUnused(last.items); return true; }
  const { asset, takenAt } = last.items[0];
  set({ progress: null, held: [...state.held, { asset, takenAt, reason: 'undo', problem: null }] });
  return true;
};

export const clearAddPhotos = () => {
  const items = [...queue.flatMap((b) => b.items), ...state.failed, ...state.held, ...(after?.items || [])];
  session++;
  queue = [];
  after = null;
  set({ ...EMPTY, placing: state.placing });
  dropUnused(items);
};
