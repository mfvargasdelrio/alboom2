const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('../helpers/loadModule.cjs');

const load = (status = 200) => {
  const log = [];
  const mod = loadModule('src/services/saveToGallery.js', {
    'expo-file-system/legacy': {
      cacheDirectory: 'cache/', deleteAsync: async (p) => { log.push('borra ' + p); },
      downloadAsync: async (url, to) => { log.push('baja ' + url); return { status, uri: to }; },
    },
    'expo-media-library': { saveToLibraryAsync: async (f) => { log.push('guarda ' + f); } },
  });
  return { ...mod, log };
};

test('descargar: guarda en la galería el archivo exacto del álbum', async () => {
  const s = load();
  await s.saveToDeviceGallery({ id: 'f1', storage_path: 'A/yo/1.jpg', public_url: 'https://x/1.jpg?token=t' });
  assert.equal(s.log.join(' | '), 'baja https://x/1.jpg?token=t | guarda cache/alboom_f1.jpg | borra cache/alboom_f1.jpg');
  const v = load();
  await v.saveToDeviceGallery({ id: 'v1', media_type: 'video', storage_path: 'A/yo/2.MOV', public_url: 'https://x/2' });
  assert.match(v.log[1], /alboom_v1\.mov$/);
});

test('descargar: si falla, avisa y no guarda nada', async () => {
  const s = load(400);
  await assert.rejects(s.saveToDeviceGallery({ id: 'f1', storage_path: 'A/yo/1.jpg', public_url: 'https://x/1' }));
  assert.ok(!s.log.some((l) => l.startsWith('guarda')));
});
