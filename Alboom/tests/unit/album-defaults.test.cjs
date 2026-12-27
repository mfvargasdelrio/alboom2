const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule, root } = require('../helpers/loadModule.cjs');

const { defaultsFor, stepRadius, rangeFor, WHEN_OPTIONS } = loadModule('src/utils/albumDefaults.js');
const { qrPath } = loadModule('src/utils/qr.js', { 'qrcode-generator': { default: require('qrcode-generator') } });
const day = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-');
const range = (options) => { const r = rangeFor(options); return r && [day(r.start), day(r.end)]; };
const WEDNESDAY = new Date(2026, 11, 30, 18, 0);
const SUNDAY = new Date(2027, 0, 3, 23, 0);

test('crear álbum: cada tipo propone lo suyo', () => {
  assert.equal(defaultsFor('cumple').radiusKm, 0.25);
  assert.equal(defaultsFor('casa').radiusKm, 0.25);
  assert.equal(defaultsFor('casa').when, 'always');
  assert.equal(defaultsFor('boda').quality, 'alta');
  assert.ok(defaultsFor('viaje').radiusKm > 1 && defaultsFor('viaje').severalPlaces);
  assert.ok(!defaultsFor('cumple').severalPlaces);
  assert.ok(defaultsFor('').when, 'sin tipo elegido también hay una propuesta');
  assert.deepEqual(Array.from(WHEN_OPTIONS, (o) => o.id), ['today', 'weekend', 'day', 'always']);
});

test('crear álbum: "Hoy" llega hasta mañana, y el fin de semana va de viernes a domingo', () => {
  assert.deepEqual(range({ when: 'today', now: WEDNESDAY }), ['2026-12-30', '2026-12-31']);
  assert.deepEqual(range({ when: 'weekend', now: WEDNESDAY }), ['2027-1-1', '2027-1-3']);
  assert.deepEqual(range({ when: 'weekend', now: SUNDAY }), ['2027-1-1', '2027-1-3'], 'el domingo sigue siendo este fin de semana');
  assert.equal(range({ when: 'always', now: WEDNESDAY }), null);
  const { start, end } = rangeFor({ when: 'today', now: WEDNESDAY });
  assert.deepEqual([start.getHours(), end.getHours(), end.getMinutes()], [0, 23, 59]);
});

test('crear álbum: "Otro día" sirve para un evento que es en semanas', () => {
  const saturday = new Date(2027, 2, 20, 9, 0);
  assert.deepEqual(range({ when: 'day', type: 'boda', day: saturday }), ['2027-3-19', '2027-3-21']);
  assert.deepEqual(range({ when: 'day', type: 'boda', day: new Date(2027, 2, 17) }), ['2027-3-17', '2027-3-18']);
  assert.deepEqual(range({ when: 'day', type: 'cumple', day: saturday }), ['2027-3-20', '2027-3-21']);
  assert.deepEqual(range({ when: 'day', type: 'viaje', day: saturday }), ['2027-3-20', '2027-3-26']);
  assert.deepEqual(range({ when: 'day', type: 'viaje', day: saturday, lastDay: new Date(2027, 3, 2) }), ['2027-3-20', '2027-4-2']);
  assert.deepEqual(range({ when: 'day', type: 'viaje', day: saturday, lastDay: new Date(2027, 0, 1) }), ['2027-3-20', '2027-3-26'], 'un término anterior no vale');
});

test('crear álbum: el radio se achica y agranda de a pasos, con límites', () => {
  assert.equal(stepRadius(0.25, -1), 0.2);
  assert.equal(stepRadius(0.25, 1), 0.3);
  assert.equal(stepRadius(0.6, 1), 0.75, 'un radio antiguo cae al paso siguiente');
  assert.equal(stepRadius(0.1, -1), 0.1);
  assert.equal(stepRadius(50, 1), 50);
});

test('QR: se dibuja en el teléfono y contiene el link', () => {
  const { size, path: d } = qrPath('https://alboom.pages.dev/join/4f9df2ff-1c2d-4e5f-8a9b-0123456789ab');
  assert.ok(size >= 21);
  assert.match(d, /^(M\d+ \d+h\d+v1h-\d+z)+$/);
  assert.notEqual(d, qrPath('https://alboom.pages.dev/join/otro').path);
});

test('pantallas: el link no se envía a servicios de QR, y crear no muestra lo que se quitó', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.doesNotMatch(app, /qrserver|chart\.googleapis|create-qr-code/i);
  const create = app.slice(app.indexOf('function NewAlbumScreen('), app.indexOf('// ─── Skeleton: una sola animación compartida'));
  assert.doesNotMatch(create.replace(/^\s*(\/\/|\{\/\*).*$/gm, ''), /['">]\s*[^'"<]*(Polígono|polígono|Limitar por fecha)/);
  assert.match(create, /<QrCode /);
});
