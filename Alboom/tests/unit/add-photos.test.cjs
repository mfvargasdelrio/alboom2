const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule, root } = require('../helpers/loadModule.cjs');

const { albumIdOnTop, albumChoices, exifTime, failReason, failedText } = loadModule('src/utils/addPhotos.js');
const { getAssetKey } = loadModule('src/utils/autoUploadDecision.js');
const { dbToAlbum } = loadModule('src/utils/album.js');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

const NOW = new Date('2026-12-29T15:00:00');
const make = (id, extra) => dbToAlbum({ id, name: id, owner_id: 'yo', date_filter: false, created_at: '2026-01-01', ...extra });
const dates = (start, end) => ({ date_filter: true, start_date: start + 'T12:00:00', end_date: end + 'T12:00:00' });

test('agregar fotos: usa el álbum que está a la vista, por dentro o en una de sus fotos', () => {
  const tab = (...routes) => ({ name: 'Inicio', state: { index: routes.length - 1, routes } });
  const home = { name: 'HomeMain' }, album = { name: 'AlbumDetail', params: { album: { id: 'a' } } };
  assert.equal(albumIdOnTop(tab(home, album)), 'a');
  assert.equal(albumIdOnTop(tab(home, album, { name: 'PhotoDetail', params: { photo: { album_id: 'a' } } })), 'a');
  assert.equal(albumIdOnTop(tab(home)), null);
  assert.equal(albumIdOnTop(tab(home, album, { name: 'NewAlbum' })), null, 'solo cuenta lo que está encima');
  for (const none of [undefined, { name: 'Buscar' }, tab({ name: 'PhotoDetail' })]) assert.equal(albumIdOnTop(none), null);
});

test('agregar fotos: la cámara solo ofrece activos, los de hoy primero; la galería, los tres grupos', () => {
  const albums = [make('casa'), make('futuro', dates('2027-01-10', '2027-01-12')), make('viejo', dates('2026-11-01', '2026-11-02')),
    make('hoy', dates('2026-12-29', '2026-12-30')), make('pausado', { is_active: false })];
  const names = (kind) => albumChoices(albums, kind, NOW).map((g) => g.title + ': ' + g.items.map((i) => i.album.id).join(',')).join(' | ');
  assert.equal(names('camera').split(',')[0], 'Activos: hoy');
  assert.doesNotMatch(names('camera'), /futuro|viejo/);
  assert.match(names('gallery'), /^Activos: hoy,.* \| Próximos: futuro \| Terminados: viejo$/);
  const paused = albumChoices(albums, 'camera', NOW)[0].items.find((i) => i.album.id === 'pausado');
  assert.equal(paused.dateText, 'Pausado');
  assert.equal(albumChoices([albums[2]], 'camera', NOW).length, 0);
});

test('agregar fotos: lee la fecha de la foto y explica por qué falló', () => {
  assert.equal(exifTime({ DateTimeOriginal: '2026:12:24 21:05:09' }), new Date(2026, 11, 24, 21, 5, 9).getTime());
  for (const none of [null, {}, { DateTimeOriginal: '0000:00:00 00:00:00' }, { DateTime: '2026:12:24 21:05:09' }]) assert.equal(exifTime(none), 0);
  assert.equal(failReason(new Error('Network request failed')), 'Revisa tu conexión.');
  assert.match(failReason({ message: 'new row violates row-level security policy' }), /No tienes permiso/);
  const a = { id: 'a', name: 'Casa' }, b = { id: 'b', name: 'Boda' };
  assert.equal(failedText([{ album: a, reason: 'x' }]).title, 'No se pudo subir la foto a Casa');
  assert.equal(failedText([{ album: a, video: true, reason: 'x' }]).title, 'No se pudo subir el video a Casa');
  assert.equal(failedText([{ album: a, reason: 'x' }, { album: b, reason: 'x' }]).title, 'No se pudieron subir 2 fotos');
});

// ── Servicio con teléfono y servidor simulados ──────────────────────────────
function phone({ gallery = {}, sizes = {}, saved = [], fail = {} } = {}) {
  const log = { photos: [...saved], uploads: [], removed: [], deleted: [], finished: [], events: [], buffers: [] };
  const query = (table) => {
    const w = []; let value = null, one = false;
    const q = { select: () => q, limit: () => q, order: () => q, range: () => q, insert: (v) => { value = v; return q; },
      eq: (k, v) => { w.push((r) => r[k] === v); return q; }, in: (k, v) => { w.push((r) => v.includes(r[k])); return q; },
      is: (k, v) => { w.push((r) => (r[k] ?? null) === v); return q; }, gte: (k, v) => { w.push((r) => r[k] >= v); return q; }, lt: (k, v) => { w.push((r) => r[k] < v); return q; },
      maybeSingle: () => { one = true; return q; },
      then: (a, b) => Promise.resolve().then(() => {
        if (fail.offline) return { data: null, error: { message: 'Network request failed' } };
        if (value) {
          if (value.asset_key && log.photos.some((p) => p.asset_key === value.asset_key && p.album_id === value.album_id)) return { data: null, error: { code: '23505' } };
          log.photos.push(value);
          return fail.lostAnswer ? { data: null, error: { message: 'Network request failed' } } : { data: null, error: null };
        }
        const rows = ({ photos: log.photos, albums: fail.albums, album_collaborators: fail.links }[table] || []).filter((r) => w.every((f) => f(r)));
        return { data: one ? rows[0] || null : rows, error: null };
      }).then(a, b) };
    return q;
  };
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: 'yo' } } }) }, from: query,
    storage: { from: () => ({
      upload: async (p) => { if (fail.upload) return { error: { message: 'Network request failed' } }; if (log.uploads.includes(p)) return { error: { message: 'The resource already exists' } }; log.uploads.push(p); return { error: null }; },
      remove: async (p) => { log.removed.push(...p); return { error: null }; },
    }) },
  };
  const auto = loadModule('src/services/autoUpload.js', { '../../supabase': { supabase }, './pushNotifications': {} });
  const m = loadModule('src/services/addPhotos.js', {
    '../../supabase': { supabase },
    'react-native': { DeviceEventEmitter: { emit: (name, data) => log.events.push(name + ':' + data.albumId) } },
    'expo-media-library': { getAssetInfoAsync: async (id) => { if (fail.permission) throw new Error('permission'); return gallery[id] || null; } },
    'expo-file-system/legacy': { getInfoAsync: async (uri) => ({ size: sizes[uri] ?? 1000 }), deleteAsync: async (uri) => { log.deleted.push(uri); } },
    './imageCompression': { compressedBuffer: async (uri, quality) => { log.quality = quality; return new ArrayBuffer(fail.huge ? 21 * 1024 * 1024 : 50); } },
    './autoUpload': { MAX_VIDEO_BYTES: auto.MAX_VIDEO_BYTES, describe: auto.describe, finishAlbum: async (user, album, rows, tellMe) => { log.finished.push([album.id, rows.length, tellMe].join(' ')); } },
    fetch: async (uri) => { log.buffers.push(uri); return { arrayBuffer: async () => new ArrayBuffer(50) }; },
  });
  return { ...m, log, fail };
}
const casa = make('casa', { name: 'Casa', upload_quality: 'alta' });
const copy = (name, extra) => ({ uri: 'file:///cache/ImagePicker/' + name, fileName: name, type: 'image', width: 10, height: 20, ...extra });
const TAKEN = new Date(2026, 11, 24, 21, 5, 9, 123).getTime();
const original = { id: '77', filename: 'IMG_1.jpg', localUri: 'file:///dcim/IMG_1.jpg', creationTime: TAKEN, mediaType: 'photo', location: { latitude: -33, longitude: -70 } };
const state = (p) => ({ ...p.getAddPhotosState() });

test('servicio: varias fotos a la vez avisan una sola vez y muestran el avance', async () => {
  const p = phone();
  const seen = []; p.subscribeAddPhotos(() => { const { progress } = p.getAddPhotosState(); if (progress) seen.push(progress.n + '/' + progress.total); });
  await p.addPhotos(casa, [copy('a.jpg'), copy('b.jpg'), copy('c.jpg')]);
  assert.deepEqual([...new Set(seen)], ['1/3', '2/3', '3/3']);
  assert.equal(state(p).done, '3 fotos subidas a Casa');
  assert.equal(state(p).progress, null);
  assert.deepEqual(p.log.finished, ['casa 3 false']);
  assert.deepEqual(p.log.events, ['photosAdded:casa']);
  assert.equal(p.log.quality, 'alta', 'usa la calidad del álbum');
  assert.equal(new Set(p.log.uploads).size, 3);
  assert.equal(p.log.deleted.length, 3, 'no deja copias en el teléfono');
});

test('servicio: reconoce la foto de la galería y guarda su fecha, su nombre y la marca de la automática', async () => {
  const p = phone({ gallery: { 77: original } });
  await p.addPhotos(casa, [copy('77.jpg')]);
  const [row] = p.log.photos;
  assert.equal(row.taken_at, new Date(TAKEN).toISOString());
  assert.equal(row.asset_key, getAssetKey(original), 'la misma marca que pone la subida automática');
  assert.equal(row.file_name, 'IMG_1.jpg');
  assert.equal(row.media_type, 'photo');
  assert.equal(row.lat, -33);
  // Otra foto con ese número (por ejemplo, una de la nube) no pesa lo mismo: no se confunde
  const other = phone({ gallery: { 77: original }, sizes: { 'file:///dcim/IMG_1.jpg': 999 } });
  await other.addPhotos(casa, [copy('77.jpg', { exif: { DateTimeOriginal: '2026:12:01 10:00:00' } })]);
  assert.equal(other.log.photos[0].taken_at, new Date(2026, 11, 1, 10).toISOString());
  // Sin fecha (WhatsApp): la del momento, y sin marca inventada
  const whatsapp = phone({ fail: { permission: true } });
  await whatsapp.addPhotos(casa, [copy('5.jpg')]);
  assert.ok(Math.abs(new Date(whatsapp.log.photos[0].taken_at) - Date.now()) < 5000);
  assert.equal('asset_key' in whatsapp.log.photos[0], false);
});

test('servicio: las repetidas no se suben de nuevo ni avisan', async () => {
  const mine = { id: 'f', album_id: 'casa', uploaded_by: 'yo' };
  const p = phone({ gallery: { 77: original }, saved: [{ ...mine, asset_key: getAssetKey(original), taken_at: new Date(TAKEN).toISOString() }] });
  await p.addPhotos(casa, [copy('77.jpg')]);
  assert.equal(p.log.photos.length, 1);
  assert.equal(p.log.removed.length, 1, 'no deja el archivo suelto');
  assert.equal(p.log.finished.length, 0);
  assert.equal(state(p).done, 'Eso ya estaba en Casa');
  const older = phone({ gallery: { 77: original }, saved: [{ ...mine, taken_at: new Date(TAKEN + 300).toISOString() }] }); // de antes de la marca
  await older.addPhotos(casa, [copy('77.jpg'), copy('b.jpg')]);
  assert.equal(state(older).done, '1 foto subida a Casa. 1 ya estaba');
  const burst = phone({ gallery: { 77: original }, saved: [{ ...mine, asset_key: 'otra', taken_at: new Date(TAKEN + 300).toISOString() }] });
  await burst.addPhotos(casa, [copy('77.jpg')]);
  assert.equal(burst.log.photos.length, 2, 'dos fotos del mismo segundo son distintas');
});

test('servicio: si falla no dice que se subió, conserva la foto y reintenta la misma', async () => {
  const p = phone({ fail: { upload: true } });
  await p.addPhotos(casa, [{ uri: 'file:///cache/ImagePicker/cam.jpg', type: 'image' }], { camera: true });
  assert.equal(state(p).done, null);
  assert.equal(state(p).failed.length, 1);
  assert.equal(state(p).failed[0].reason, 'Revisa tu conexión.');
  assert.equal(p.log.deleted.length + p.log.finished.length, 0, 'la foto sigue en el teléfono');
  const taken = state(p).failed[0].upload.takenAt;
  p.fail.upload = false;
  await p.retryFailed();
  assert.equal(state(p).failed.length, 0);
  assert.equal(state(p).done, '1 foto subida a Casa');
  assert.equal(p.log.photos[0].taken_at, new Date(taken).toISOString(), 'con la hora en que se tomó');
});

test('servicio: si llegó pero se perdió la respuesta, reintentar no la duplica', async () => {
  const p = phone({ fail: { lostAnswer: true } });
  await p.addPhotos(casa, [copy('cam.jpg')], { camera: true });
  assert.equal(state(p).failed.length, 1);
  p.fail.lostAnswer = false;
  await p.retryFailed();
  assert.equal(p.log.photos.length, 1);
  assert.equal(state(p).done, '1 foto subida a Casa');
});

test('servicio: un video de más de 100 MB no se lee ni se reintenta; uno normal sube como video', async () => {
  const p = phone({ sizes: { 'file:///cache/ImagePicker/grande.mp4': 101 * 1024 * 1024 } });
  await p.addPhotos(casa, [copy('grande.mp4', { type: 'video' }), copy('chico.mp4', { type: 'video' })]);
  assert.deepEqual(p.log.buffers, ['file:///cache/ImagePicker/chico.mp4']);
  assert.equal(p.log.photos[0].media_type, 'video');
  assert.match(p.log.uploads[0], /\.mp4$/);
  assert.equal(state(p).done, '1 video subido a Casa');
  assert.equal(state(p).failed[0].fatal, true);
  assert.match(state(p).failed[0].reason, /demasiado pesado/);
  const gone = phone({ sizes: { 'file:///cache/ImagePicker/a.jpg': 0 } });
  await gone.addPhotos(casa, [copy('a.jpg')]);
  assert.match(state(gone).failed[0].reason, /ya no está en el teléfono/, 'no culpa a la conexión');
  const photo = phone({ fail: { huge: true } });
  await photo.addPhotos(casa, [copy('a.jpg')]);
  assert.match(state(photo).failed[0].reason, /20 MB/);
  assert.equal(photo.log.uploads.length, 0);
});

test('servicio: al cerrar sesión no queda nada para la cuenta siguiente', async () => {
  const p = phone({ fail: { upload: true } });
  await p.addPhotos(casa, [copy('a.jpg')]);
  p.clearAddPhotos();
  assert.equal(state(p).failed.length, 0);
  const running = p.addPhotos(casa, [copy('b.jpg'), copy('c.jpg')]);
  p.clearAddPhotos();
  await running;
  assert.equal(state(p).failed.length, 0);
  assert.equal(p.log.photos.length, 0);
});

test('servicio: solo ofrece álbumes donde puedo subir; la automática apagada no bloquea', async () => {
  const row = (id, extra) => ({ id, name: id, owner_id: 'ana', ...extra });
  const p = phone({ fail: {
    albums: [row('mio', { owner_id: 'yo' }), row('ayudo', { auto_upload: false }), row('miro')],
    links: [{ album_id: 'ayudo', user_id: 'yo', role: 'collab' }, { album_id: 'miro', user_id: 'yo', role: 'view' }],
  } });
  assert.deepEqual([...(await p.loadUploadAlbums('yo'))].map((a) => a.id).sort(), ['ayudo', 'mio']);
  assert.equal((await p.loadUploadAlbum('yo', 'mio')).canUpload, true);
  assert.equal((await p.loadUploadAlbum('yo', 'ayudo')).canUpload, true);
  assert.equal((await p.loadUploadAlbum('yo', 'miro')).canUpload, false);
  assert.equal((await p.loadUploadAlbum('yo', 'ajeno')).album, null);
});

test('pantallas: el botón del centro abre la hoja y la pantalla técnica ya no existe', () => {
  const app = read('app.js');
  assert.doesNotMatch(app, /UploadScreen|navigate\('Subir'|Validar zona|Validar horario|Limpiar caché|Ver fotos a subir|Otras fotos/);
  assert.equal(app.split('openAddPhotos(album.id)').length - 1, 2, 'los dos "Subir fotos" del álbum');
  assert.match(read('src/components/animations/AnimatedTabBar.js'), /onPress=\{\(\) => onAdd\(state\.routes\[state\.index\]\)\}/);
  assert.doesNotMatch(read('src/services/autoUpload.js'), /s[uú]belo a mano/);
  const camera = app.slice(app.indexOf('const uploadCameraAsset'), app.indexOf('const launchCamera'));
  assert.match(camera, /uploadToAlbum\(/);
  assert.match(camera, /Nueva foto tomada desde la cámara/);
});
