const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('../helpers/loadModule.cjs');

const format = loadModule('src/utils/format.js');

test('formato: el radio se muestra en metros bajo 1 km y en km desde 1 km', () => {
  assert.equal(format.formatRadiusKm(0.1), '100 m');
  assert.equal(format.formatRadiusKm(0.5), '500 m');
  assert.equal(format.formatRadiusKm(0.6), '600 m');
  assert.equal(format.formatRadiusKm(1), '1 km');
  assert.equal(format.formatRadiusKm(1.5), '1,5 km');
  assert.equal(format.formatRadiusKm(10), '10 km');
  // Valores que vienen de la base como texto o vacíos no deben romper la pantalla
  assert.equal(format.formatRadiusKm('0.5'), '500 m');
  assert.equal(format.formatRadiusKm(null), '0 m');
});

test('formato: el día va en minúsculas y sin día de la semana', () => {
  assert.equal(format.fmtDay('2026-08-11T15:00:00Z'), '11 de agosto de 2026');
  assert.equal(format.fmtDay(null), '');
  // Tarde en la noche: el día es el del teléfono, no el de UTC
  const noche = new Date(2026, 7, 11, 23, 30).toISOString();
  assert.equal(format.localDayKey(noche), '2026-8-11');
  assert.equal(format.fmtDay(noche), '11 de agosto de 2026');
  assert.equal(format.localDayKey(null), '');
});

test('encabezado del álbum: el dueño primero y nadie repetido', () => {
  assert.equal(format.albumPeopleIds('dueno', ['ana', 'dueno', 'ana', 'luis']).join(), 'dueno,ana,luis');
  assert.equal(format.albumPeopleIds('dueno', []).join(), 'dueno');
  assert.equal(format.albumPeopleIds('dueno', null).join(), 'dueno');
  assert.equal(format.albumPeopleIds(null, ['ana']).join(), 'ana');
});

test('encabezado del álbum: cuenta personas distintas y nunca dice 0 colaboradores', () => {
  const line = format.albumCountLine;
  assert.equal(line(146, 'dueno', []), '146 fotos'); // solo el dueño
  assert.equal(line(146, 'dueno', ['dueno']), '146 fotos'); // el dueño también está en la lista
  assert.equal(line(146, 'dueno', ['ana', 'luis']), '146 fotos · tú y 2 más');
  assert.equal(line(146, 'dueno', ['ana', 'dueno', 'luis', 'ana']), '146 fotos · tú y 2 más');
  assert.equal(line(146, 'dueno', null), '146 fotos'); // todavía cargando o sin red
  assert.equal(line(1, 'dueno', ['ana']), '1 foto · tú y 1 más');
  assert.equal(line(0, 'dueno', []), '0 fotos');
});
