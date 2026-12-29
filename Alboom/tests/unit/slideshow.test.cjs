const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('../helpers/loadModule.cjs');

const { slidesOf, looksBlank } = loadModule('src/utils/slideshow.js');
const foto = (id, extra) => ({ id, media_type: 'photo', storage_path: `A/yo/${id}.jpg`, width: 3000, height: 4000, file_size: 220 * 1024, ...extra });
const ids = (list, failed) => slidesOf(list, failed).map((p) => p.id).join();

test('slideshow: salta los cuadros negros, los videos y lo que no cargó', () => {
  const list = [foto('negra', { file_size: 14 * 1024 }), foto('a'), foto('v', { media_type: 'video' }),
    foto('v2', { storage_path: 'A/yo/v2.MP4' }), foto('negra2', { file_size: 16 * 1024 }), foto('b'), foto('sin', { storage_path: null })];
  assert.equal(ids(list), 'a,b');
  assert.equal(ids(list, ['a']), 'b');
  assert.equal(ids(list.slice(0, 1)), '');
});

test('slideshow: una foto oscura, una chica o una sin datos no se toman por negras', () => {
  assert.equal(looksBlank(foto('oscura', { file_size: 61 * 1024 })), false);
  assert.equal(looksBlank(foto('chica', { width: 300, height: 300, file_size: 9 * 1024 })), false);
  assert.equal(looksBlank(foto('vieja', { file_size: null })), false);
  assert.equal(looksBlank(foto('vieja', { width: null, height: null, file_size: 9 * 1024 })), false);
});
