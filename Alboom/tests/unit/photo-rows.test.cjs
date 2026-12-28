const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('../helpers/loadModule.cjs');

const format = loadModule('src/utils/format.js');
const { groupPhotosByDay, rowLayouts, sortByTakenAt } = loadModule('src/utils/photoRows.js', { './format': format });

// Horas locales a propósito: el día es el del teléfono
const at = (day, hour) => new Date(2026, 7, day, hour).toISOString();
const shape = (rows) => Array.from(rows).map((r) => (r.type === 'day' ? 'día ' + format.fmtDay(r.date) : r.photos.map((p) => p.id).join(' ')));

test('grilla: un título por día y las fotos de a 3', () => {
  const photos = [['a', 11, 23], ['b', 11, 20], ['c', 11, 9], ['d', 11, 0], ['e', 10, 23]].map(([id, d, h]) => ({ id, taken_at: at(d, h) }));
  assert.deepEqual(shape(groupPhotosByDay(photos, 3)), ['día 11 de agosto de 2026', 'a b c', 'd', 'día 10 de agosto de 2026', 'e']);
  assert.equal(groupPhotosByDay(photos, 1).filter((r) => r.type === 'photos').length, 5); // timeline
  assert.equal(groupPhotosByDay([], 3).length, 0);
});

test('grilla: ordena por cuándo se tomó, sin repetir días, y deja al final las sin fecha', () => {
  const photos = [{ id: 'sin', taken_at: null }, { id: 'ayer', taken_at: at(10, 12) }, { id: 'hoy', taken_at: at(11, 12) }, { id: 'ayer2', taken_at: at(10, 9) }];
  const sorted = sortByTakenAt(photos);
  assert.deepEqual(sorted.map((p) => p.id), ['hoy', 'ayer', 'ayer2', 'sin']);
  const rows = groupPhotosByDay(sorted, 3);
  assert.equal(rows.filter((r) => r.type === 'day').length, 3);
  assert.equal(rows.at(-2).date, null);
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length, 'claves únicas');
  assert.equal(groupPhotosByDay([photos[0]], 3)[0].type, 'day', 'una sola foto sin fecha también lleva título');
});

test('grilla: la posición de cada fila es la suma de las anteriores', () => {
  const photos = Array.from({ length: 146 }, (_, i) => ({ id: String(i), taken_at: new Date(2026, 7, 11, 12, -i * 30).toISOString() }));
  const rows = groupPhotosByDay(photos, 3);
  const layouts = rowLayouts(rows, 52, 110);
  layouts.reduce((offset, l, i) => { assert.equal(l.offset, offset); assert.equal(l.index, i); return offset + l.length; }, 0);
  assert.equal(rows.flatMap((r) => r.photos || []).length, 146);
});
