const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule, root } = require('../helpers/loadModule.cjs');

const { searchAlbums, albumMetaLine, emptyTitle } = loadModule('src/utils/albumSearch.js');
const { splitHomeAlbums } = loadModule('src/utils/homeAlbums.js');

const now = new Date(2027, 0, 9, 12);
const day = (d, m = 0, y = 2027) => new Date(y, m, d, 12).toISOString();
const album = (id, ownerId, start, end, extra) => ({ id, name: id, ownerId, isActive: true, dateFilter: true, startDate: start, endDate: end, created_at: '2026-12-01T00:00:00Z', photos: 3, ...extra });
const list = [
  album('Fiesta vieja', 'yo', day(1), day(3)), album('Viaje', 'yo', day(20), day(25)), album('Boda Ana', 'ana', day(15), day(16)),
  album('Casa', 'yo', null, null), album('Asado', 'ana', day(8), day(10)), album('Pausa', 'yo', day(5), day(30), { isActive: false }),
];
const names = (opts) => Array.from(searchAlbums(list, { userId: 'yo', ...opts }, now), (x) => x.album.id).join();

test('buscar: sin filtros ordena como el inicio: activos, próximos y terminados', () => {
  assert.equal(names({}), 'Asado,Pausa,Casa,Boda Ana,Viaje,Fiesta vieja');
  const home = splitHomeAlbums(list, now);
  assert.equal(JSON.stringify(searchAlbums(list, {}, now)), JSON.stringify([...home.active, ...home.upcoming, ...home.finished]));
});

test('buscar: de quién es y en qué está se combinan', () => {
  assert.equal(names({ owner: 'mios', state: 'upcoming' }), 'Viaje');
  assert.equal(names({ owner: 'colaborando', state: 'upcoming' }), 'Boda Ana');
  assert.equal(names({ state: 'upcoming' }), 'Boda Ana,Viaje');
  assert.equal(names({ owner: 'mios' }), 'Pausa,Casa,Viaje,Fiesta vieja');
  assert.equal(names({ owner: 'colaborando', state: 'finished' }), '');
  assert.equal(names({ term: ' as ', owner: 'mios' }), 'Casa', 'el nombre también se combina');
  assert.equal(names({ term: '%' }), '', 'un símbolo se busca tal cual');
});

test('buscar: cada tarjeta dice las fotos y el mismo texto del inicio', () => {
  const line = (a, at = now) => albumMetaLine(searchAlbums([a], {}, at)[0]);
  assert.equal(line(album('a', 'yo', day(31, 11, 2026), day(15), { photos: 146 }), new Date(2026, 11, 20)), '146 fotos · 31 dic–15 ene');
  assert.equal(line(album('a', 'yo', day(1), day(10), { photos: 1 })), '1 foto · Hasta el 10 ene');
  assert.equal(line(album('a', 'yo', day(1), day(3), { photos: 0 })), '0 fotos · Terminó');
  assert.equal(line(album('a', 'yo', day(1), day(20), { isActive: false })), '3 fotos · Pausado');
  assert.equal(line(album('a', 'yo', null, null)), '3 fotos');
  assert.equal(line(album('a', 'yo', day(1), day(10), { photos: null })), 'Hasta el 10 ene', 'si no se pudo contar, no dice cero');
});

test('buscar: el vacío dice qué falta', () => {
  const title = (albums, owner, state) => emptyTitle(albums, { owner, state, userId: 'yo' });
  assert.equal(title([], 'todos', 'todos'), 'Aún no tienes álbumes');
  assert.equal(title([list[0]], 'colaborando', 'todos'), 'No colaboras en ningún álbum');
  assert.equal(title([list[0]], 'colaborando', 'active'), 'No colaboras en ningún álbum');
  assert.equal(title([list[2]], 'mios', 'upcoming'), 'No has creado álbumes aún');
  assert.equal(title([list[0]], 'mios', 'upcoming'), 'No tienes álbumes propios próximos');
  assert.equal(title([list[2]], 'colaborando', 'finished'), 'No colaboras en álbumes terminados');
  assert.equal(title([list[0]], 'todos', 'active'), 'No hay álbumes activos');
});

// Base simulada: entrega como máximo 1000 filas por consulta, igual que la real
const db = ({ albums = [], links = [], photos = [], fail } = {}) => ({ from: (table) => {
  const where = []; let range = [0, 999];
  const q = {
    select: () => q, order: () => q, range: (a, b) => { range = [a, b]; return q; },
    eq: (k, v) => { where.push((r) => r[k] === v); return q; }, in: (k, v) => { where.push((r) => v.includes(r[k])); return q; },
    then: (ok) => ok(fail === table ? { data: null, error: { message: 'sin red' } }
      : { data: { albums, album_collaborators: links, photos }[table].filter((r) => where.every((f) => f(r))).slice(range[0], Math.min(range[1] + 1, range[0] + 1000)), error: null }),
  };
  return q;
} });
const { loadMyAlbums } = loadModule('src/services/albumList.js');
const row = (id, owner_id, extra) => ({ id, name: id, owner_id, photo_count: null, created_at: '2026-12-01', ...extra });
const shot = (album_id, n) => ({ album_id, storage_path: `${album_id}/${n}.jpg`, taken_at: String(n).padStart(6, '0') });

test('buscar: cuenta las fotos de verdad, también si hay más de mil', async () => {
  const photos = [...Array.from({ length: 1400 }, (_, i) => shot('grande', i)), ...Array.from({ length: 146 }, (_, i) => shot('casa', 5000 + i))];
  const got = await loadMyAlbums(db({
    albums: [row('grande', 'yo'), row('casa', 'yo', { cover_url: 'casa/portada.jpg' }), row('ajeno', 'ana'), row('oculto', 'ana'), row('vacio', 'yo')],
    links: [{ album_id: 'ajeno', user_id: 'yo' }, { album_id: 'grande', user_id: 'yo' }, { album_id: 'oculto', user_id: 'otro' }], photos,
  }), 'yo');
  assert.equal(got.map((a) => `${a.id} ${a.photos} ${a.cover_url}`).join(' | '),
    'grande 1400 grande/0.jpg | casa 146 casa/portada.jpg | vacio 0 null | ajeno 0 null');
});

test('buscar: si la base falla no dice cero fotos ni que no hay álbumes', async () => {
  const [a] = await loadMyAlbums(db({ albums: [row('a', 'yo')], fail: 'photos' }), 'yo');
  assert.equal(a.photos, null);
  for (const fail of ['albums', 'album_collaborators']) await assert.rejects(loadMyAlbums(db({ albums: [row('a', 'yo')], fail }), 'yo'));
});

test('buscar: la pantalla no muestra el plan, el emoji ni otra regla de fechas', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const screen = app.slice(app.indexOf('function SearchScreen('), app.indexOf('// Devuelve "5 min"'));
  assert.doesNotMatch(screen, /album\.plan|album\.emoji|Polígono|[Aa]rchivados|toLocaleDateString|photo_count|new Date\(/);
  assert.match(screen, /album\.isLocked && !unlocked \? null/, 'un álbum oculto no muestra su portada');
});
