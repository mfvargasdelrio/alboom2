const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule, root } = require('../helpers/loadModule.cjs');

const { splitHomeAlbums } = loadModule('src/utils/homeAlbums.js');
const { passesDateFilter } = loadModule('src/utils/dateFilters.js');

// Enero de 2027. Las fechas guardadas llevan una hora cualquiera, como en la base.
const at = (day, hour = 12, month = 0) => new Date(2027, month, day, hour, 0);
const album = (id, start, end, extra) => ({
  id, isActive: true, dateFilter: true, startDate: start && start.toISOString(), endDate: end && end.toISOString(), created_at: '2026-12-01T00:00:00Z', ...extra,
});
const split = (albums, now) => {
  const { active, finished } = splitHomeAlbums(albums, now);
  return { active: Array.from(active, (x) => x.album.id), finished: Array.from(finished, (x) => x.album.id) };
};
const text = (a, now) => { const { active, finished } = splitHomeAlbums([a], now); return [...active, ...finished][0].dateText; };

test('inicio: en curso, después el que viene, y el terminado aparte', () => {
  const list = [album('terminado', at(1), at(3)), album('futuro', at(20), at(21)), album('en-curso', at(8), at(10))];
  assert.deepEqual(split(list, at(9)), { active: ['en-curso', 'futuro'], finished: ['terminado'] });
});

test('inicio: orden dentro de cada grupo', () => {
  const list = [
    album('sin-fecha-viejo', null, null, { created_at: '2026-01-01T00:00:00Z' }),
    album('futuro-lejano', at(28), at(29)), album('curso-largo', at(1), at(30)),
    album('sin-fecha-nuevo', null, null, { created_at: '2026-11-01T00:00:00Z' }),
    album('futuro-cercano', at(12), at(31)), album('curso-corto', at(5), at(10)),
    album('termino-antes', at(1), at(2)), album('termino-recien', at(1), at(8)),
    album('cerrado-sin-fecha', null, null, { isActive: false, created_at: '2025-01-01T00:00:00Z' }),
  ];
  const expected = {
    active: ['curso-corto', 'curso-largo', 'futuro-cercano', 'futuro-lejano', 'sin-fecha-nuevo', 'sin-fecha-viejo'],
    finished: ['termino-recien', 'termino-antes', 'cerrado-sin-fecha'],
  };
  assert.deepEqual(split(list, at(9)), expected);
  assert.deepEqual(split([...list].reverse(), at(9)), expected, 'no depende del orden en que llegan');
});

test('inicio: un álbum sin fechas nunca termina solo y no lleva línea de fecha', () => {
  for (const a of [album('a', null, null), album('b', at(1), null), album('c', null, at(1)), album('d', at(1), at(2), { dateFilter: false })]) {
    assert.deepEqual(split([a], at(9, 12, 6)), { active: [a.id], finished: [] });
    assert.equal(text(a, at(9, 12, 6)), null);
  }
});

test('inicio: un álbum pausado queda en terminados aunque su fecha no haya pasado', () => {
  const paused = album('a', at(8), at(20), { isActive: false });
  assert.deepEqual(split([paused], at(9)), { active: [], finished: ['a'] });
  assert.equal(text(paused, at(9)), 'Terminó');
});

test('inicio: el día de cierre cuenta completo, sin mirar la hora guardada', () => {
  const a = album('a', at(9, 18), at(10, 3)); // guardado: 9 ene 18:00 a 10 ene 03:00
  const active = (now) => split([a], now).active.length === 1;
  assert.equal(active(new Date(2027, 0, 10, 23, 59, 59)), true);
  assert.equal(active(new Date(2027, 0, 11, 0, 0, 0)), false);
  assert.equal(text(a, at(9, 1)), 'Hasta el 10 ene', 'el día de inicio también cuenta desde las 00:00');
  // Misma regla que decide si una foto entra
  for (const now of [at(8, 23), at(9, 0), at(10, 23), at(11, 0)]) {
    const running = active(now) && text(a, now).startsWith('Hasta');
    assert.equal(running, passesDateFilter({ creationTime: now.getTime() }, a));
  }
});

test('inicio: fechas cortas, y "Hasta el" solo cuando ya empezó', () => {
  const a = album('a', at(9), at(10));
  assert.equal(text(a, at(8)), '9–10 ene');
  assert.equal(text(a, at(9)), 'Hasta el 10 ene');
  assert.equal(text(a, at(10, 22)), 'Hasta el 10 ene');
  assert.equal(text(a, at(11)), 'Terminó');
  assert.equal(text(album('b', at(9, 10), at(9, 20)), at(5)), '9 ene');
  assert.equal(text(album('b', at(9, 10), at(9, 20)), at(9)), '9 ene');
  assert.equal(text(album('c', at(30), at(2, 12, 1)), at(5)), '30 ene–2 feb');
});

test('inicio: ya no usa la pastilla EN VIVO en las tarjetas ni corta a 6', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const card = app.slice(app.indexOf('function AlbumCardGrid('), app.indexOf('function HomeScreen('));
  const home = app.slice(app.indexOf('function HomeScreen('), app.indexOf('// ─── Slideshow Modal'));
  assert.doesNotMatch(card, /EN VIVO|isLive|railBadge/);
  assert.doesNotMatch(home, /slice\(0, 6\)/);
  assert.match(home, /splitHomeAlbums\(visibleAlbums/);
  assert.match(app, /function AlbumCardGrid\(/);
  assert.doesNotMatch(home, /<FlatList|horizontal/, 'grilla: sin deslizar de lado');
  // El botón de crear queda fuera de lo que se desplaza
  assert.ok(home.indexOf("navigate('NewAlbum')") > home.indexOf('</ScrollView>'));
});

test('álbum: la pastilla EN VIVO usa la misma regla de fechas que la subida', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8').replace(/\r\n/g, '\n');
  const source = app.match(/const isInDateRange = (\(\) => [\s\S]*?);\n/)[1];
  const live = (a, now) => new Function('album', 'assetPassesDateFilter', 'Date', 'return (' + source + ')()')(a, passesDateFilter, { now: () => now.getTime() });
  const a = album('a', at(9, 18), at(10, 3)); // guardado: 9 ene 18:00 a 10 ene 03:00
  assert.deepEqual([at(8, 23), at(9, 0), at(10, 23), at(11, 0)].map((now) => live(a, now)), [false, true, true, false]);
  assert.equal(live(album('b', null, null), at(9)), false, 'sin fechas no hay pastilla, igual que antes');
  assert.equal(live(album('c', at(9), at(10), { dateFilter: false }), at(9)), false);
  assert.match(app, /\{isActive && isInDateRange\(\) && \(/, 'pausado: sin pastilla');
});
