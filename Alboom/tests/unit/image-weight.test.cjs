const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('../helpers/loadModule.cjs');

// Teléfono simulado: bytesOf(lado más largo, compresión) da el peso del JPG
const phone = ({ width, height, bytesOf, fails }) => {
  const log = { saves: [], deleted: [], released: 0, made: 0, resizes: [] };
  const sizes = {};
  const image = (w, h) => { log.made++; return {
    width: w, height: h, release: () => { log.released++; },
    saveAsync: async ({ compress }) => {
      const uri = `tmp${log.saves.length}.jpg`;
      sizes[uri] = bytesOf(Math.max(w, h), compress);
      log.saves.push({ side: Math.max(w, h), compress, size: sizes[uri], uri });
      return { uri };
    } }; };
  const mod = loadModule('src/services/imageCompression.js', {
    'expo-image-manipulator': { SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: { manipulate: () => {
      if (fails) throw new Error('no abre');
      log.made++;
      let w = width, h = height;
      const ctx = {
        release: () => { log.released++; }, renderAsync: async () => image(w, h),
        resize: (s) => { log.resizes.push(s); const k = s.width ? s.width / w : s.height / h; w = Math.round(w * k); h = Math.round(h * k); return ctx; },
      };
      return ctx;
    } } },
    'expo-file-system/legacy': { getInfoAsync: async (u) => ({ size: sizes[u] }), deleteAsync: async (u) => { log.deleted.push(u); } },
    fetch: async (u) => ({ arrayBuffer: async () => ({ from: u }) }),
  });
  return { ...mod, log, size: (u) => sizes[u] };
};

// Pesos en KB medidos con fotos reales a 0.5, 0.6, 0.7, 0.8, 0.85, 0.9 y 0.95
const Q = [0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95];
const REAL = {
  simple: { 2560: [103, 120, 152, 215, 281, 423, 781], 4000: [228, 278, 372, 563, 761, 1131, 1928] },
  normal: { 2560: [169, 203, 266, 378, 485, 697, 1199], 4000: [463, 585, 789, 1139, 1468, 2048, 3319] },
  detalle: { 2560: [667, 761, 904, 1136, 1338, 1686, 2391], 4000: [1367, 1562, 1862, 2327, 2732, 3427, 4828] },
};
const curve = (table) => (side, q) => {
  const row = table[side], i = Math.min(Q.length - 2, Math.max(0, Q.findIndex((x) => x >= q) - 1));
  return Math.round((row[i] + (row[i + 1] - row[i]) * (q - Q[i]) / (Q[i + 1] - Q[i])) * 1024);
};

test('peso: Media queda entre 0,6 y 1 MB y Alta entre 2 y 3 MB', async () => {
  for (const [name, table] of Object.entries(REAL)) {
    for (const [preset, min, max] of [['media', 600000, 1000000], ['alta', name === 'simple' ? 1900000 : 2000000, 3000000]]) {
      const p = phone({ width: 3024, height: 4032, bytesOf: curve(table) });
      const size = p.size(await p.compressImage('orig', preset));
      assert.ok(size >= min && size <= max, `${name} en ${preset}: ${size}`);
      assert.ok(p.log.saves.length <= 5);
    }
  }
});

test('peso: limita el lado más largo, vertical u horizontal', async () => {
  const flat = () => 800000;
  const v = phone({ width: 3000, height: 4000, bytesOf: flat });
  await v.compressImage('o', 'media');
  assert.equal(JSON.stringify(v.log.resizes), '[{"height":2560}]');
  const h = phone({ width: 4000, height: 3000, bytesOf: flat });
  await h.compressImage('o', 'media');
  assert.equal(JSON.stringify(h.log.resizes), '[{"width":2560}]');
});

test('peso: una foto que ya venía chica no se agranda ni se infla', async () => {
  const p = phone({ width: 1600, height: 1200, bytesOf: () => 250000 });
  await p.compressImage('o', 'alta');
  assert.equal(p.log.resizes.length, 0);
  assert.equal(p.log.saves.length, 1);
});

test('peso: si ni la compresión máxima alcanza, queda la más liviana', async () => {
  const p = phone({ width: 4000, height: 3000, bytesOf: (s, q) => Math.round(9000000 * q) });
  assert.equal(p.size(await p.compressImage('o', 'media')), 4500000);
});

test('peso: una foto negra se guarda chica y el slideshow la sigue reconociendo', async () => {
  const { looksBlank } = loadModule('src/utils/slideshow.js');
  for (const preset of ['media', 'alta', 'baja']) {
    const p = phone({ width: 3000, height: 4000, bytesOf: (s) => Math.round(s * s * 0.75 * 0.006) });
    const size = p.size(await p.compressImage('o', preset));
    assert.equal(looksBlank({ width: 3000, height: 4000, file_size: size }), true, preset + ' ' + size);
  }
});

test('peso: no deja copias ni imágenes abiertas, y si falla sube el original sin borrarlo', async () => {
  const p = phone({ width: 3024, height: 4032, bytesOf: curve(REAL.normal) });
  const buffer = await p.compressedBuffer('orig', 'alta');
  assert.equal(p.log.deleted.slice().sort().join(), p.log.saves.map((s) => s.uri).sort().join());
  assert.ok(p.log.saves.some((s) => s.uri === buffer.from));
  assert.equal(p.log.released, p.log.made);
  const bad = phone({ width: 1, height: 1, bytesOf: () => 1, fails: true });
  assert.equal((await bad.compressedBuffer('orig', 'alta')).from, 'orig');
  assert.equal(bad.log.deleted.length, 0);
});
