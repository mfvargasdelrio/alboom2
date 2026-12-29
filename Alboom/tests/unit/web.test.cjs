const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule, root } = require('../helpers/loadModule.cjs');

const web = loadModule('web/logic.js');
const plain = (v) => JSON.parse(JSON.stringify(v)); // los objetos vienen de otro "realm" (vm)
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const form = (extra) => ({
  name: ' Cumpleaños de Sofía ', preset: 'cumple', dateFilter: true,
  start: '2026-12-27', end: '2026-12-31', maxPhotos: null, quality: 'media', allowInvites: false, allowDownload: true,
  zones: [{ id: '1', name: '', type: 'circle', lat: -33.4, lon: -70.6, radius_km: 0.5 }], ...extra,
});

test('web: usa el mismo dominio, calidades y clave pública que la app', () => {
  const links = loadModule('src/config/links.js');
  assert.equal(web.JOIN_URL_BASE, links.JOIN_URL_BASE);
  const app = loadModule('src/services/imageCompression.js');
  assert.deepEqual(plain(web.QUALITY), plain(app.COMPRESS_PRESETS));
  const code = (fn) => String(fn).replace(/\r/g, '');
  assert.equal(code(web.fitWeight), code(app.fitWeight));
  assert.equal(code(web.isFlat), code(app.isFlat));
  assert.equal(code(web.isCameraSize), code(app.isCameraSize));
  const key = read('supabase.js').match(/sb_publishable_[A-Za-z0-9_-]+/)[0];
  assert.ok(read('web/main.js').includes(`'${key}'`));
  assert.doesNotMatch(read('web/main.js'), /service_role|sb_secret_/);
});

test('web: el álbum se guarda con las mismas columnas que la app', () => {
  const row = plain(web.buildAlbumRow(form(), 'u1', 'ab12'));
  const app = read('app.js');
  const from = app.indexOf("from('albums').insert([{");
  const appCols = [...app.slice(from, app.indexOf('}]).select()', from)).matchAll(/^\s{8}([a-z_]+)[:,]/gm)].map((m) => m[1]);
  assert.ok(appCols.length > 15);
  assert.deepEqual(Object.keys(row).sort(), appCols.sort());
  assert.equal(row.name, 'Cumpleaños de Sofía');
  assert.equal(row.emoji, '🎂');
  assert.equal(row.radius_km, 0.5);
  assert.equal(row.polygon, null);
  assert.equal(JSON.parse(row.zones)[0].name, 'Zona 1');
  assert.equal(new Date(row.start_date).getHours(), 0);
  assert.equal(new Date(row.end_date).getDate(), 31);
  assert.equal(new Date(row.end_date).getHours(), 23);
});

test('web: álbum con área dibujada y sin fechas', () => {
  const points = [[0, 0], [0, 2], [2, 2]].map(([latitude, longitude]) => ({ latitude, longitude }));
  const row = web.buildAlbumRow(form({ dateFilter: false, zones: [{ id: '1', name: 'Parque', type: 'polygon', lat: 1, lon: 1, points }] }), 'u1', 'x');
  assert.equal(row.zone_type, 'polygon');
  assert.equal(row.radius_km, null);
  assert.deepEqual(JSON.parse(row.polygon), points);
  assert.equal(row.start_date, null);
  assert.equal(row.date_filter, false);
});

test('web: explica por qué todavía no se puede crear', () => {
  assert.equal(web.albumFormProblem(form()), null);
  assert.match(web.albumFormProblem(form({ name: ' a ' })), /nombre/);
  assert.match(web.albumFormProblem(form({ end: '2026-12-01' })), /anterior/);
  assert.match(web.albumFormProblem(form({ zones: [] })), /mapa/);
  assert.equal(web.albumFormProblem(form({ dateFilter: false, end: '' })), null);
});

test('web: permisos por rol', () => {
  const album = web.albumFromRow({ id: 'a', owner_id: 'yo', allow_download: false });
  assert.equal(web.roleFor(album, 'yo', undefined), 'owner');
  assert.equal(web.roleFor(album, 'otro', undefined), null);
  assert.equal(web.roleFor(album, 'otro', 'viewer'), 'view');
  assert.equal(web.roleFor(album, 'otro', null), 'collab');
  assert.deepEqual(['owner', 'editor', 'collab', 'view', null].map(web.canUpload), [true, true, true, false, false]);
  assert.deepEqual(['owner', 'editor', 'collab', 'view', null].map((r) => web.canDownload(r, album)), [true, true, false, false, false]);
});

test('web: el cálculo de zona da lo mismo que el de la app', () => {
  const geo = loadModule('src/utils/geo.js');
  const square = [[0, 0], [0, 2], [2, 2], [2, 0]].map(([latitude, longitude]) => ({ latitude, longitude }));
  const zones = [{ type: 'circle', lat: 10, lon: 10, radius_km: 50 }, { type: 'polygon', points: square }];
  for (const [latitude, longitude] of [[1, 1], [3, 3], [10, 10.4], [10, 10.6], [-1, 1]]) {
    assert.equal(web.isInAlbumZone({ latitude, longitude }, { zones }), geo.isInZone({ latitude, longitude }, { zones }));
  }
});

test('web: avisa si una foto no calza con las fechas o la zona', () => {
  const album = web.albumFromRow({ id: 'a', start_date: '2026-12-10T12:00:00', end_date: '2026-12-12T12:00:00', zones: '[{"type":"circle","lat":0,"lon":0,"radius_km":1}]' });
  const file = (extra) => ({ takenAt: new Date(2026, 11, 12, 23, 0), coords: { latitude: 0, longitude: 0 }, isVideo: false, ...extra });
  assert.equal(web.uploadNotice(file(), album), null);
  assert.equal(web.uploadNotice(file({ takenAt: new Date(2026, 11, 13, 1, 0) }), album), 'Fuera de las fechas');
  assert.equal(web.uploadNotice(file({ coords: { latitude: 5, longitude: 5 } }), album), 'Fuera de la zona');
  assert.equal(web.uploadNotice(file({ coords: null }), album), null);
});

test('web: nombres de archivo para guardar y descargar', () => {
  assert.equal(web.safeStorageName('Cumpleaños Sofía (1).JPG'), 'Cumpleanos_Sofia_1');
  assert.equal(web.safeStorageName('📸.png'), 'foto');
  assert.equal(web.downloadNameOf({ file_name: '1732412345678_IMG_1.jpg' }), 'IMG_1.jpg');
  assert.equal(web.safeDownloadName('Viaje: Roma/París?'), 'Viaje Roma París');
  assert.deepEqual(plain(web.uniqueNames(['a.jpg', 'A.jpg', 'a.jpg', 'a (2).jpg'])), ['a.jpg', 'A (2).jpg', 'a (3).jpg', 'a (2) (2).jpg']);
  assert.equal(web.storagePathOf('https://x.co/storage/v1/object/public/alubum-photos/a/b/c%20d.jpg?t=1'), 'a/b/c d.jpg');
  assert.equal(web.storagePathOf('https://x.co/otra.jpg'), null);
});

test('web: una descarga grande se parte en varios ZIP sin perder fotos', () => {
  const photos = [4, 4, 4, 20, 1].map((file_size, id) => ({ id, file_size }));
  assert.deepEqual(plain(web.splitBySize(photos, 10)).map((p) => p.map((x) => x.id)), [[0, 1], [2], [3], [4]]);
  assert.equal(web.splitBySize([], 10).length, 0);
});
