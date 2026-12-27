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
