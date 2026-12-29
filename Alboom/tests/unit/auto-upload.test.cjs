const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule, root } = require('../helpers/loadModule.cjs');

const { decideAutoUpload, getAssetKey, getAssetCoords } = loadModule('src/utils/autoUploadDecision.js');
const { dbToAlbum } = loadModule('src/utils/album.js');
const { getDistance } = loadModule('src/utils/geo.js');

const HOUR = 3600000;
const T = (s) => new Date(s).getTime();
// Triángulo: su esquina noreste queda dentro del círculo de la geocerca, pero fuera de la zona.
const points = [[-33.50, -70.70], [-33.50, -70.60], [-33.42, -70.70]].map(([latitude, longitude]) => ({ latitude, longitude }));
const center = { lat: -33.4733, lon: -70.6667 };
const row = {
  id: 'album1', name: 'Matrimonio', emoji: '💍', owner_id: 'ana', auto_upload: true, is_active: true, upload_quality: 'alta',
  zone_type: 'polygon', lat: center.lat, lon: center.lon, radius_km: null, polygon: JSON.stringify(points),
  zones: JSON.stringify([{ id: '1', type: 'polygon', ...center, points }]),
  date_filter: true, start_date: '2026-12-10T15:00:00', end_date: '2026-12-12T15:00:00',
};
const album = dbToAlbum(row);
const inside = { latitude: -33.48, longitude: -70.68 };
const photo = (extra) => ({
  id: '1', uri: 'file:///storage/emulated/0/DCIM/Camera/20261211_120000.jpg', filename: '20261211_120000.jpg',
  mediaType: 'photo', creationTime: T('2026-12-11T12:00:00'), location: inside, ...extra,
});
const video = (extra) => photo({ filename: 'VID_1.mp4', uri: 'file:///storage/emulated/0/DCIM/Camera/VID_1.mp4', mediaType: 'video', location: null, ...extra });
const ok = { album, member: { role: 'collab', paused: false }, enabledAt: '2026-12-01T00:00:00Z' };
const decide = (asset, extra) => decideAutoUpload({ ...ok, asset, ...extra });
const rejected = (reason, asset, extra) => { const d = decide(asset, extra); assert.equal(d.upload, false); assert.equal(d.reason, reason); };

test('subida automática: caso feliz, para dueño, editor y colaborador', () => {
  for (const role of ['owner', 'editor', 'collab']) assert.equal(decide(photo(), { member: { role } }).upload, true);
});

test('subida automática: apagada hasta que la persona la activa, y solo desde ese momento', () => {
  rejected('sin_activar', photo(), { enabledAt: null });
  rejected('sin_activar', photo(), { enabledAt: undefined });
  rejected('anterior_a_la_activacion', photo(), { enabledAt: '2026-12-11T20:00:00Z' });
  rejected('apagada_en_perfil', photo(), { globalEnabled: false });
});

test('subida automática: respeta rol, pausa y álbum apagado', () => {
  rejected('sin_permiso', photo(), { member: { role: 'view' } });
  rejected('sin_permiso', photo(), { member: null });
  rejected('pausada', photo(), { member: { role: 'collab', paused: true } });
  rejected('album_apagado', photo(), { album: dbToAlbum({ ...row, auto_upload: false }) });
  rejected('album_apagado', photo(), { album: dbToAlbum({ ...row, is_active: false }) });
});

test('subida automática: una foto sin GPS propio no se sube sola', () => {
  rejected('sin_gps', photo({ location: null }));
  rejected('sin_gps', photo({ location: null }), { visits: [{ enteredAt: T('2026-12-11T10:00:00'), exitedAt: T('2026-12-11T14:00:00') }] });
});

test('subida automática: manda la zona real, no el círculo de la geocerca', () => {
  const corner = { latitude: -33.44, longitude: -70.62 };
  const radius = Math.max(...points.map((p) => getDistance(center.lat, center.lon, p.latitude, p.longitude)));
  assert.ok(getDistance(center.lat, center.lon, corner.latitude, corner.longitude) < radius, 'el punto está dentro del círculo');
  rejected('fuera_de_zona', photo({ location: corner }));
  rejected('fuera_de_zona', photo({ location: { latitude: -34, longitude: -71 } }));
  assert.equal(decide(photo({ location: { latitude: String(inside.latitude), longitude: String(inside.longitude) } })).upload, true, 'iPhone entrega texto');
});

test('subida automática: una foto a 7 km y otra de cinco meses después no entran, ni con la fila cruda', () => {
  const small = [[0, 0], [0, 0.01], [0.01, 0.01], [0.01, 0]].map(([latitude, longitude]) => ({ latitude, longitude }));
  const raw = { ...row, lat: 0.005, lon: 0.005, polygon: JSON.stringify(small), zones: JSON.stringify([{ type: 'polygon', lat: 0.005, lon: 0.005, points: small }]) };
  const far = { latitude: 0.05, longitude: 0.05 };
  assert.ok(Math.abs(getDistance(0.005, 0.005, far.latitude, far.longitude) - 7) < 0.2);
  const near = { latitude: 0.005, longitude: 0.005 };
  const late = photo({ location: near, creationTime: T('2027-05-11T12:00:00') });
  const converted = dbToAlbum(raw);
  assert.equal(decide(photo({ location: near }), { album: converted }).upload, true);
  rejected('fuera_de_zona', photo({ location: far }), { album: converted });
  rejected('fuera_de_fechas', late, { album: converted });
  // La fila sin convertir se rechaza siempre: sus campos tienen otros nombres.
  for (const asset of [photo({ location: far }), late, photo({ location: near })]) rejected('album_sin_convertir', asset, { album: raw });
});

test('subida automática: fechas del álbum, con días completos', () => {
  rejected('fuera_de_fechas', photo({ creationTime: T('2026-12-09T23:59:00') }));
  assert.equal(decide(photo({ creationTime: T('2026-12-12T23:30:00') })).upload, true);
  rejected('fuera_de_fechas', photo({ creationTime: T('2026-12-13T00:10:00') }));
  assert.equal(decide(photo({ creationTime: T('2027-05-11T12:00:00') }), { album: dbToAlbum({ ...row, date_filter: false }) }).upload, true);
  rejected('sin_fecha', photo({ creationTime: 0 }));
});

test('subida automática: capturas y archivos de otras apps no', () => {
  rejected('no_es_de_camara', photo({ uri: 'file:///storage/emulated/0/DCIM/Screenshots/Screenshot_1.jpg', filename: 'Screenshot_1.jpg' }));
  rejected('no_es_de_camara', photo({ uri: 'file:///storage/emulated/0/WhatsApp/IMG-20261211-WA0001.jpg', filename: 'IMG-20261211-WA0001.jpg' }));
});

test('subida automática: video sin GPS solo entre la entrada y la salida de la zona', () => {
  const at = T('2026-12-11T12:00:00');
  assert.equal(decide(video(), { visits: [{ enteredAt: at - HOUR, exitedAt: at + HOUR }] }).upload, true);
  rejected('video_sin_gps_fuera_de_visita', video());
  rejected('video_sin_gps_fuera_de_visita', video(), { visits: [{ enteredAt: at + HOUR, exitedAt: at + 2 * HOUR }] });
  rejected('esperando_salida', video(), { visits: [{ enteredAt: at - HOUR, exitedAt: null }], now: at + HOUR });
  rejected('video_sin_gps_fuera_de_visita', video(), { visits: [{ enteredAt: at - HOUR, exitedAt: at + 48 * HOUR }] });
  rejected('fuera_de_zona', video({ location: { latitude: -34, longitude: -71 } }), { visits: [{ enteredAt: at - HOUR, exitedAt: at + HOUR }] });
});

test('subida automática: la marca del archivo no depende del id de la galería', () => {
  assert.equal(getAssetKey(photo({ id: '1' })), getAssetKey(photo({ id: '99', filename: '20261211_120000.JPG' })));
  assert.notEqual(getAssetKey(photo()), getAssetKey(photo({ filename: '20261211_120000(1).jpg' })), 'dos fotos del mismo segundo son distintas');
  assert.equal(getAssetKey(photo({ creationTime: 0 })), null);
  assert.equal(getAssetCoords({ location: { latitude: 'x', longitude: 1 } }), null);
});

// ── Servicio completo con teléfono y servidor simulados ─────────────────────
function phone({ assets, optins = [{ album_id: 'album1', enabled_at: '2026-12-01T00:00:00Z', enabled: true }], fail = {} }) {
  const storage = new Map();
  const log = { queue: [], uploads: [], photos: [], notices: [], removed: [] };
  const server = { user: { id: 'beto', email: 'beto@x.cl' }, fail, queue: log.queue };
  const answer = (data) => Promise.resolve({ data, error: null });
  const query = (table) => {
    let op = 'select', value, one = false, filters = {};
    const q = {
      select: () => q, order: () => q, limit: () => q, neq: () => q, in: () => q,
      eq: (k, v) => { filters[k] = v; return q; },
      single: () => { one = true; return q; }, maybeSingle: () => { one = true; return q; },
      insert: (v) => { op = 'insert'; value = v; return q; }, update: (v) => { op = 'update'; value = v; return q; },
      then: (a, b) => run().then(a, b),
    };
    const run = async () => {
      if (table === 'auto_upload_optins') return fail.sql ? { data: null, error: { code: 'PGRST205' } } : { data: optins, error: null };
      if (table === 'albums') return { data: one ? row : [row], error: null };
      if (table === 'album_collaborators') return { data: [{ album_id: 'album1', user_id: 'caro', role: 'collab', upload_paused: false }], error: null };
      if (table === 'pending_uploads' && op === 'update') { Object.assign(log.queue.find((r) => r.id === filters.id), value); return { data: null, error: null }; }
      if (table === 'photos' && op === 'insert') {
        if (log.photos.some((p) => p.asset_key === value.asset_key)) return { data: null, error: { code: '23505' } };
        log.photos.push(value); return { data: { id: 'f' + log.photos.length }, error: null };
      }
      return { data: one ? null : [], error: null, count: log.photos.length };
    };
    return q;
  };
  const supabase = {
    auth: { getUser: () => answer({ user: server.user }) },
    from: query,
    functions: { invoke: () => answer(null) },
    rpc: async (name, args) => {
      if (fail.offline) return { data: null, error: { message: 'Network request failed' } };
      if (name === 'enqueue_auto_uploads') {
        const fresh = args.p_items.filter((i) => !log.queue.some((r) => r.dedupe_key === i.dedupe_key));
        fresh.forEach((i) => log.queue.push({ ...i, id: 'fila' + (log.queue.length + 1), device_id: args.p_device_id, status: 'queued', attempt_count: 0, max_attempts: 10 }));
        return { data: fresh.length, error: null };
      }
      const rows = log.queue.filter((r) => r.status === 'queued' && r.device_id === args.p_device_id).slice(0, args.p_batch);
      rows.forEach((r) => { r.status = 'processing'; r.attempt_count += 1; });
      return { data: rows.map((r) => ({ ...r })), error: null };
    },
    storage: { from: () => ({
      upload: async (p) => { if (fail.upload) return { error: { message: 'sin señal' } }; log.uploads.push(p); return { error: null }; },
      remove: async (p) => { log.removed.push(...p); return { error: null }; },
    }) },
  };
  const mocks = {
    '../../supabase': { supabase },
    '@react-native-async-storage/async-storage': { default: {
      getItem: async (k) => storage.get(k) ?? null, setItem: async (k, v) => { storage.set(k, v); }, multiSet: async (kv) => { kv.forEach(([k, v]) => storage.set(k, v)); },
      removeItem: async (k) => { storage.delete(k); }, multiRemove: async (ks) => { ks.forEach((k) => storage.delete(k)); }, getAllKeys: async () => [...storage.keys()],
    } },
    'expo-media-library': {
      SortBy: { creationTime: 'creationTime' }, getPermissionsAsync: async () => ({ status: 'granted' }),
      getAssetsAsync: async ({ createdAfter }) => ({ assets: assets.filter((a) => a.creationTime > createdAfter).map(({ location, ...a }) => a), hasNextPage: false }),
      getAssetInfoAsync: async (a) => assets.find((x) => x.id === String(a.id ?? a)) || null,
    },
    'expo-notifications': { scheduleNotificationAsync: async (n) => { log.notices.push(n.content.body); }, cancelScheduledNotificationAsync: async (id) => { log.removed.push(id); } },
    'expo-file-system/legacy': { getInfoAsync: async (uri) => ({ size: /grande/.test(uri) ? 200 * 1024 * 1024 : 1000 }) },
    './imageCompression': { compressedBuffer: async (uri, quality) => { log.quality = quality; return new ArrayBuffer(50); } },
    './pushNotifications': { sendPushBatch: async (m) => { log.push = m; } },
    fetch: async () => ({ arrayBuffer: async () => new ArrayBuffer(50) }),
  };
  return { ...loadModule('src/services/autoUpload.js', mocks), log, storage, server, fail };
}

test('servicio: sube solo lo que corresponde, con la calidad del álbum, y avisa una vez', async () => {
  const p = phone({ assets: [photo({ id: '1' }), photo({ id: '2', filename: 'b.jpg', location: null }), photo({ id: '3', filename: 'Screenshot_1.jpg' }), photo({ id: '4', filename: 'c.jpg', location: { latitude: -34, longitude: -71 } }), video({ id: '5', location: inside })] });
  const result = await p.runAutoUpload();
  assert.equal(result.uploaded, 2);
  assert.deepEqual(p.log.photos.map((x) => x.media_type), ['photo', 'video']);
  assert.deepEqual(p.log.uploads, ['album1/beto/fila1.jpg', 'album1/beto/fila2.mp4']);
  assert.ok(p.log.photos.every((x) => !('public_url' in x) && x.asset_key));
  assert.equal(p.log.quality, 'alta');
  assert.deepEqual(p.log.notices, ['2 fotos y videos subidos a Matrimonio']);
  await p.runAutoUpload();
  assert.equal(p.log.photos.length, 2, 'una segunda pasada no repite');
  assert.equal(p.log.notices.length, 1, 'sin novedades, silencio');
});

test('servicio: sin activar, o sin el SQL ejecutado, no toca nada', async () => {
  for (const options of [{ optins: [] }, { fail: { sql: true } }]) {
    const p = phone({ assets: [photo()], ...options });
    assert.equal((await p.runAutoUpload()).uploaded, 0);
    assert.equal(p.log.queue.length + p.log.uploads.length + p.log.notices.length, 0);
  }
  const off = phone({ assets: [photo()] });
  off.storage.set('autoUploadEnabled', 'false');
  assert.equal((await off.runAutoUpload()).uploaded, 0);
});

test('servicio: al salir de la zona sin señal no pierde las fotos', async () => {
  const p = phone({ assets: [photo()], fail: { offline: true } });
  await p.runAutoUpload();
  assert.equal(p.log.queue.length, 0);
  p.fail.offline = false;
  assert.equal((await p.runAutoUpload()).uploaded, 1);
});

test('servicio: si la subida falla queda en reintento y no avisa', async () => {
  const p = phone({ assets: [photo()], fail: { upload: true } });
  const result = await p.runAutoUpload();
  assert.equal(result.failed, 1);
  assert.equal(p.log.queue[0].status, 'retrying');
  assert.equal(p.log.notices.length, 0);
});

test('servicio: video sin GPS espera la salida de la zona y recién ahí se sube', async () => {
  const at = Date.now() - HOUR;
  const free = dbToAlbum({ ...row, date_filter: false });
  assert.equal(free.dateFilter, false);
  row.date_filter = false;
  try {
    const p = phone({ assets: [video({ creationTime: at })] });
    await p.recordZoneEnter('album1', '0', at - HOUR);
    await p.recordZoneEnter('album1', '0', at + 1000); // el sistema repite "entró"
    assert.equal((await p.runAutoUpload()).uploaded, 0);
    await p.recordZoneExit('album1', '0');
    assert.equal((await p.runAutoUpload()).uploaded, 1);
    assert.deepEqual(p.log.notices, ['1 video subido a Matrimonio']);
  } finally { row.date_filter = true; }
});

test('servicio: un video enorme no se carga en memoria; un archivo repetido no deja basura', async () => {
  const big = phone({ assets: [video({ location: inside, uri: 'file:///storage/emulated/0/DCIM/Camera/grande.mp4' })] });
  assert.equal((await big.runAutoUpload()).uploaded, 0);
  assert.equal(big.log.queue[0].status, 'skipped');
  const dup = phone({ assets: [photo()] });
  dup.log.photos.push({ asset_key: getAssetKey(photo()) }); // ya subida a mano
  assert.equal((await dup.runAutoUpload()).uploaded, 0);
  assert.equal(dup.log.queue[0].status, 'uploaded');
  assert.deepEqual(dup.log.removed, ['album1/beto/fila1.jpg']);
});

test('servicio: limpia los avisos y listas de la versión anterior', async () => {
  const p = phone({ assets: [] });
  p.storage.set('pendingGeoUpload:album1', '{}');
  p.storage.set('pendingGeoNotifId:album1', 'aviso-20h');
  await p.removeLegacyPending();
  assert.deepEqual(p.log.removed, ['aviso-20h']);
  assert.equal(p.storage.size, 0);
});

test('pantallas: no queda ningún aviso de "abre la app para subir" ni promesas falsas de los planes', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const geo = fs.readFileSync(path.join(root, 'src/services/geofencing.js'), 'utf8');
  assert.doesNotMatch(app + geo, /pendingGeoUpload:|title: .{1,4} Fotos listas|checkPendingPhotos|autoUploadCheck/);
  assert.doesNotMatch(app, /sin compresión|Colaboradores ilimitados|encriptado|fotos RAW|modo offline/i);
  const upload = fs.readFileSync(path.join(root, 'src/services/albumUpload.js'), 'utf8');
  const inserts = (app + upload).split("from('photos').insert(").slice(1);
  assert.equal(inserts.length, 1); // toda subida a mano pasa por el mismo lugar
  for (const block of inserts) assert.match(block.slice(0, 900), /media_type:/);
  assert.doesNotMatch(app, /\.update\(\{[^}]*\bplan:/);
});
