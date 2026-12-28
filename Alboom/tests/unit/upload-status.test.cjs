const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule, root } = require('../helpers/loadModule.cjs');

const { uploadStatusLine, isUploadOff } = loadModule('src/utils/uploadStatus.js');
const fine = { enabled: true, paused: false, albumOn: true, profileOn: true, allPhotos: true, always: true, offline: false, ended: false, pending: false };
const text = (extra) => uploadStatusLine({ ...fine, ...extra })?.text ?? null;

test('estado de subida: se muestra el primer motivo, en el orden acordado', () => {
  const steps = [
    [{ paused: true }, 'Pausada'],
    [{ albumOn: false }, 'Subida apagada en este álbum'],
    [{ profileOn: false }, 'Subida apagada en tu Perfil'],
    [{ allPhotos: false }, 'Falta permiso de fotos'],
    [{ always: false }, 'Se suben al abrir alboom. Toca para que sea siempre'],
    [{ offline: true }, 'Sin conexión: no podemos revisar la subida'],
    [{ pending: true }, 'Quedan fotos por subir'],
  ];
  assert.equal(text({}), null, 'si todo va bien no dice nada');
  steps.forEach(([problem, expected], i) => {
    assert.equal(text(problem), expected);
    assert.equal(text(Object.assign({}, ...steps.slice(i).map(([p]) => p))), expected, 'gana sobre los siguientes');
  });
});

test('estado de subida: solo los permisos llevan a los ajustes', () => {
  const tap = (extra) => uploadStatusLine({ ...fine, ...extra })?.toSettings ?? false;
  assert.deepEqual([{ allPhotos: false }, { always: false }].map(tap), [true, true]);
  assert.deepEqual([{}, { paused: true }, { albumOn: false }, { profileOn: false }, { enabled: false }, { offline: true }].map(tap), Array(6).fill(false));
});

test('estado de subida: apagada por mí no reclama permisos; sin saberlo no afirma nada', () => {
  assert.equal(text({ enabled: false, allPhotos: false, always: false }), 'Apagada: tú eliges qué subir');
  assert.equal(text({ enabled: null }), null);
  assert.equal(text({ enabled: null, offline: true, always: false }), 'Sin conexión: no podemos revisar la subida');
});

test('estado de subida: álbum terminado, solo si quedan fotos por subir', () => {
  assert.equal(text({ ended: true }), null);
  assert.equal(text({ ended: true, allPhotos: false }), null);
  assert.equal(text({ ended: true, pending: true, enabled: false }), null);
  assert.equal(text({ ended: true, pending: true }), 'Quedan fotos por subir');
  assert.equal(text({ ended: true, pending: true, allPhotos: false }), 'Falta permiso de fotos');
});

test('estado de subida: "Subir fotos" queda a la vista solo si está apagada', () => {
  const off = (extra) => isUploadOff({ ...fine, ...extra });
  assert.deepEqual([{ enabled: false }, { paused: true }, { albumOn: false }, { profileOn: false }].map(off), Array(4).fill(true));
  assert.deepEqual([{}, { enabled: null }, { allPhotos: false }, { always: false }, { offline: true }, { pending: true }].map(off), Array(6).fill(false));
});

// Lee los datos con un teléfono y una base simulados
const readFacts = async ({ media = { status: 'granted', accessPrivileges: 'all' }, location = 'granted', profile = null, album = { data: { auto_upload: true } }, queue = { data: [] } }) => {
  const asked = [];
  const from = (table) => {
    const query = { then: (ok, fail) => Promise.resolve(table === 'albums' ? album : queue).then(ok, fail) };
    for (const m of ['select', 'eq', 'in', 'limit', 'maybeSingle']) query[m] = (...args) => { asked.push([table, m, ...args]); return query; };
    return query;
  };
  const storage = { default: { getItem: async (key) => (key === 'autoUploadEnabled' ? profile : 'telefono-1'), setItem: async () => {} } };
  const { readUploadFacts } = loadModule('src/services/uploadStatus.js', {
    react: { default: {} }, 'react-native': {}, '../../supabase': { supabase: { from } }, '@react-native-async-storage/async-storage': storage,
    'expo-media-library': { getPermissionsAsync: async () => media }, 'expo-location': { getBackgroundPermissionsAsync: async () => ({ status: location }) },
    './autoUpload': { AUTO_UPLOAD_ENABLED_KEY: 'autoUploadEnabled' }, './geofencing': {},
  });
  return { facts: await readUploadFacts('album1'), asked };
};

test('estado de subida: lee permisos, Perfil, álbum y la cola de este teléfono', async () => {
  const { facts, asked } = await readFacts({});
  assert.deepEqual({ ...facts }, { profileOn: true, allPhotos: true, always: true, ownerOn: true, pending: false, offline: false });
  assert.ok(asked.some((a) => a.join() === 'pending_uploads,eq,device_id,telefono-1'));
  assert.ok(asked.some((a) => a.join() === 'pending_uploads,eq,album_id,album1'));
  assert.equal((await readFacts({ media: { status: 'granted', accessPrivileges: 'limited' } })).facts.allPhotos, false, 'solo algunas fotos');
  assert.equal((await readFacts({ media: { status: 'denied' } })).facts.allPhotos, false);
  const off = (await readFacts({ location: 'denied', profile: 'false', album: { data: { auto_upload: false } }, queue: { data: [{ id: 1 }] } })).facts;
  assert.deepEqual([off.always, off.profileOn, off.ownerOn, off.pending], [false, false, false, true]);
});

test('estado de subida: sin red es "sin conexión"; un error de la base, no', async () => {
  const noNetwork = { data: null, error: { message: 'TypeError: Network request failed', code: '' } };
  assert.equal((await readFacts({ queue: noNetwork })).facts.offline, true);
  assert.equal((await readFacts({ album: noNetwork })).facts.ownerOn, null);
  assert.equal((await readFacts({ queue: { data: null, error: { code: '42P01' } } })).facts.offline, false);
});

test('estado de subida: el álbum usa una sola línea y ya no promete de más', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.doesNotMatch(app, /Tus fotos tomadas en la zona se suben solas/);
  assert.equal(app.split('uploadStatusLine(').length, 2);
});
