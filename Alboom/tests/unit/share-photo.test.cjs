const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('../helpers/loadModule.cjs');

const load = ({ status = 200, shareFails } = {}) => {
  const log = [];
  const mod = loadModule('src/services/sharePhoto.js', {
    'expo-file-system/legacy': {
      cacheDirectory: 'cache/',
      deleteAsync: async (p) => { log.push('borra ' + p); },
      makeDirectoryAsync: async () => {},
      downloadAsync: async (url, to) => { log.push('baja ' + url); return { status, uri: to }; },
    },
    'expo-sharing': { shareAsync: async (uri, o) => { log.push(`comparte ${uri} ${Object.keys(o)} ${o.mimeType}`); if (shareFails) throw new Error('x'); } },
  });
  return { ...mod, log };
};
const foto = { id: 'f1', media_type: 'photo', storage_path: 'A/yo/1.jpg' };

test('compartir: el archivo solo sale en fotos y con permiso de descarga confirmado', () => {
  const { sharesFile } = load();
  assert.equal(sharesFile(foto, true), true);
  for (const no of [false, null, undefined]) assert.equal(sharesFile(foto, no), false);
  assert.equal(sharesFile({ ...foto, media_type: 'video' }, true), false);
  assert.equal(sharesFile({ ...foto, storage_path: 'A/yo/1.MOV' }, true), false, 'un video mal anotado también va con link');
  assert.equal(sharesFile(null, true), false);
});

test('compartir: baja la foto y entrega la imagen sin texto', async () => {
  const s = load();
  await s.sharePhotoFile(foto, 'https://x/1.jpg?token=secreto');
  assert.equal(s.log.join(' | '), 'borra cache/compartir/ | baja https://x/1.jpg?token=secreto | comparte cache/compartir/alboom_f1.jpg mimeType image/jpeg');
  const png = load();
  await png.sharePhotoFile({ id: 'f2', storage_path: 'A/yo/2.PNG' }, 'https://x/2');
  assert.match(png.log[2], /alboom_f2\.png mimeType image\/png/);
});

test('compartir: si no se pudo descargar, no se comparte nada', async () => {
  const s = load({ status: 400 });
  await assert.rejects(s.sharePhotoFile(foto, 'https://x/1.jpg'));
  assert.ok(!s.log.some((l) => l.startsWith('comparte')));
});
