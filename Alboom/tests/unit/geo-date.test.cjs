const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('../helpers/loadModule.cjs');

const geo = loadModule('src/utils/geo.js');
const dates = loadModule('src/utils/dateFilters.js');

test('geofiltros: distancia Haversine es razonable', () => {
  const km = geo.getDistance(0, 0, 0, 1);
  assert.ok(km > 110);
  assert.ok(km < 112);
});

test('geofiltros: album circular acepta puntos dentro y rechaza fuera', () => {
  const album = { lat: -33.45, lon: -70.66, radiusKm: 2, zone_type: 'circle' };
  assert.equal(geo.isInZone({ latitude: -33.451, longitude: -70.661 }, album), true);
  assert.equal(geo.isInZone({ latitude: -33.55, longitude: -70.80 }, album), false);
});

test('poligonos: bounding box y ray casting detectan interior/exterior', () => {
  const points = [
    { latitude: 0, longitude: 0 },
    { latitude: 0, longitude: 10 },
    { latitude: 10, longitude: 10 },
    { latitude: 10, longitude: 0 },
  ];

  assert.equal(geo.pointInBoundingBox(5, 5, points), true);
  assert.equal(geo.pointInBoundingBox(15, 5, points), false);
  assert.equal(geo.isPointInPolygon(5, 5, points), true);
  assert.equal(geo.isPointInPolygon(11, 5, points), false);
});

test('poligonos: isInZone soporta album legacy con polygonPoints', () => {
  const album = {
    zone_type: 'polygon',
    polygonPoints: [
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: 4 },
      { latitude: 4, longitude: 4 },
      { latitude: 4, longitude: 0 },
    ],
  };

  assert.equal(geo.isInZone({ latitude: 2, longitude: 2 }, album), true);
  assert.equal(geo.isInZone({ latitude: 5, longitude: 2 }, album), false);
});

test('geofiltros: zonas multiples aceptan cualquiera de sus zonas', () => {
  const album = {
    zones: [
      { type: 'circle', lat: 0, lon: 0, radius_km: 1 },
      {
        type: 'polygon',
        points: [
          { latitude: 10, longitude: 10 },
          { latitude: 10, longitude: 12 },
          { latitude: 12, longitude: 12 },
          { latitude: 12, longitude: 10 },
        ],
      },
    ],
  };

  assert.equal(geo.isInZone({ latitude: 11, longitude: 11 }, album), true);
  assert.equal(geo.isInZone({ latitude: 20, longitude: 20 }, album), false);
});

test('geofiltros: albumHasZone distingue albumes configurados', () => {
  assert.equal(geo.albumHasZone({}), false);
  assert.equal(geo.albumHasZone({ lat: -33, lon: -70 }), true);
  assert.equal(geo.albumHasZone({ zone_type: 'polygon', polygonPoints: [{}, {}, {}] }), true);
  assert.equal(geo.albumHasZone({ zones: [{ type: 'circle' }] }), true);
});

test('fechas: filtro desactivado o album sin fechas siempre pasa', () => {
  const asset = { creationTime: new Date(2026, 3, 25, 12).getTime() };

  assert.equal(dates.passesDateFilter(asset, { dateFilter: true }, true), true);
  assert.equal(dates.passesDateFilter(asset, { dateFilter: true, startDate: '2026-04-24', endDate: '2026-04-24' }, false), true);
  assert.equal(dates.passesDateFilter(asset, { dateFilter: false, startDate: '2026-04-24', endDate: '2026-04-24' }, true), true);
});

test('fechas: rango es inclusivo por dia local completo', () => {
  const album = {
    dateFilter: true,
    startDate: new Date(2026, 3, 25, 8).toISOString(),
    endDate: new Date(2026, 3, 25, 10).toISOString(),
  };

  assert.equal(dates.passesDateFilter({ creationTime: new Date(2026, 3, 25, 0, 1).getTime() }, album, true), true);
  assert.equal(dates.passesDateFilter({ creationTime: new Date(2026, 3, 25, 23, 58).getTime() }, album, true), true);
  assert.equal(dates.passesDateFilter({ creationTime: new Date(2026, 3, 26, 0, 1).getTime() }, album, true), false);
});
