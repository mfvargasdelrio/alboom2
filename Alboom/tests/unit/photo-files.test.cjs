const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('../helpers/loadModule.cjs');

const { movePhotos, deletePhotos, moveMessage, deleteMessage, storagePathOf } = loadModule('src/services/photoFiles.js');

// Base y archivos de mentira. `fail(op, info)` devuelve el error de ese paso, o
// { lost: true } para "se hizo, pero la respuesta no llegó".
function fakeDb({ photos, albums = [{ id: 'A', cover_url: null }, { id: 'B', cover_url: null }], fail = () => null, denyFile = () => false }) {
  const state = { photos, albums, files: new Set(photos.map((p) => p.storage_path)), log: [] };
  const query = (table) => {
    const q = { op: 'select', where: [] };
    const exec = () => {
      const hit = state[table].filter((r) => q.where.every((f) => f(r)));
      const err = fail(table + '.' + q.op, { rows: hit, patch: q.patch });
      if (err && !err.lost) return { data: null, error: err };
      state.log.push(table + '.' + q.op);
      const data = hit.map((r) => ({ ...r }));
      if (q.op === 'update') hit.forEach((r) => Object.assign(r, q.patch));
      if (q.op === 'delete') state[table] = state[table].filter((r) => !hit.includes(r));
      if (err) return { data: null, error: { message: 'Network request failed' } };
      return { data: q.single ? data[0] || null : data, error: null };
    };
    const api = {
      select: () => api,
      update: (patch) => { q.op = 'update'; q.patch = patch; return api; },
      delete: () => { q.op = 'delete'; return api; },
      in: (k, list) => { q.where.push((r) => list.includes(r[k])); return api; },
      eq: (k, v) => { q.where.push((r) => r[k] === v); return api; },
      maybeSingle: () => { q.single = true; return api; },
      then: (ok, no) => Promise.resolve().then(exec).then(ok, no),
    };
    return api;
  };
  const bucket = {
    copy: async (from, to) => {
      const err = fail('copy', { from, to });
      if (err && !err.lost) return { data: null, error: err };
      if (!state.files.has(from)) return { data: null, error: { message: 'not found' } };
      assert.ok(!state.files.has(to), 'nunca pisa un archivo');
      state.files.add(to); state.log.push('copy');
      return err ? { data: null, error: { message: 'Network request failed' } } : { data: { path: to }, error: null };
    },
    remove: async (paths) => {
      const err = fail('remove', { paths });
      if (err) return { data: null, error: err };
      state.log.push('remove');
      return { data: paths.filter((p) => !denyFile(p) && state.files.delete(p)).map((name) => ({ name })), error: null };
    },
  };
  return { state, from: query, storage: { from: (b) => { assert.equal(b, 'alubum-photos'); return bucket; } } };
}

const photo = (n, extra) => ({ id: 'p' + n, album_id: 'A', uploaded_by: 'yo', storage_path: `A/yo/${n}.jpg`, public_url: 'x', ...extra });
const move = (db, ids, extra) => movePhotos(db, { ids, userId: 'yo', fromAlbumId: 'A', toAlbumId: 'B', ...extra });
const remove = (db, ids) => deletePhotos(db, { photos: db.state.photos.filter((p) => ids.includes(p.id)), albumId: 'A' });
// Lo que nunca puede pasar: una foto o una portada que apunta a un archivo que no existe
const nothingBroken = ({ state }) => {
  for (const p of state.photos) assert.ok(state.files.has(p.storage_path), p.id + ' quedó sin archivo');
  for (const a of state.albums) if (a.cover_url) assert.ok(state.files.has(storagePathOf(a.cover_url)), 'portada de ' + a.id + ' rota');
};
const refusedBy = (code) => ({ code, message: 'no' });

test('mover: el archivo cambia de carpeta junto con la fila', async () => {
  const db = fakeDb({ photos: [photo(1), photo(2, { storage_path: 'A/yo/2.mp4' })] });
  const seen = [];
  const r = await move(db, ['p1', 'p2'], { onProgress: (n, total) => seen.push(n + '/' + total) });
  assert.equal(r.movedIds.length, 2);
  assert.equal(db.state.files.size, 2);
  for (const p of db.state.photos) {
    assert.equal(p.album_id, 'B'); assert.equal(p.public_url, null);
    assert.match(p.storage_path, /^B\/yo\/[a-z0-9]+_[a-z0-9]+\.(jpg|mp4)$/);
  }
  assert.ok(db.state.photos[1].storage_path.endsWith('.mp4'), 'un video sigue siendo video');
  assert.equal(seen.join(), '1/2,2/2');
  assert.equal(moveMessage(r, 'Casa', 'Playa').title, '✅ Fotos movidas');
  nothingBroken(db);
});

test('mover: dos archivos con el mismo nombre no chocan', async () => {
  const db = fakeDb({ photos: [photo(1), photo(2, { album_id: 'B', storage_path: 'B/yo/1.jpg' })] });
  assert.equal((await move(db, ['p1'])).movedIds.length, 1);
  assert.equal(db.state.files.size, 2); nothingBroken(db);
});

test('mover: las de otra persona y las que ya no están se quedan, y se explica', async () => {
  const db = fakeDb({ photos: [photo(1), photo(2, { uploaded_by: 'ana', storage_path: 'A/ana/2.jpg' })] });
  const r = await move(db, ['p1', 'p2', 'p9']);
  assert.equal(r.movedIds.join(), 'p1'); assert.equal(r.failed.other, 1); assert.equal(r.failed.gone, 1);
  assert.equal(db.state.photos[1].album_id, 'A');
  const m = moveMessage(r, 'Casa', 'Playa');
  assert.equal(m.title, 'Se movieron algunas'); assert.match(m.body, /1 foto movida a "Playa"/); assert.match(m.body, /1 foto de otra persona/);
  nothingBroken(db);
});

test('mover: si falla la copia, la fila no se toca', async () => {
  for (const err of [{ message: 'no' }, { lost: true }]) {
    const db = fakeDb({ photos: [photo(1), photo(2)], fail: (op, i) => op === 'copy' && i.from === 'A/yo/1.jpg' && err });
    const r = await move(db, ['p1', 'p2']);
    assert.equal(r.movedIds.join(), 'p2'); assert.equal(r.failed.error, 1);
    assert.equal(db.state.photos[0].storage_path, 'A/yo/1.jpg');
    assert.equal(db.state.files.size, 2, 'sin copias sueltas'); nothingBroken(db);
  }
});

test('mover: si la base rechaza el cambio, se borra la copia', async () => {
  const db = fakeDb({ photos: [photo(1)], fail: (op) => op === 'photos.update' && refusedBy('42501') });
  const r = await move(db, ['p1']);
  assert.equal(r.movedIds.length, 0); assert.equal([...db.state.files].join(), 'A/yo/1.jpg');
  assert.equal(moveMessage(r, 'Casa', 'Playa').title, 'No se movió ninguna foto'); nothingBroken(db);

  const twice = fakeDb({ photos: [photo(1)], fail: (op) => op === 'photos.update' && refusedBy('23505') });
  const t = await move(twice, ['p1']);
  assert.equal(t.failed.repeated, 1); assert.match(moveMessage(t, 'Casa', 'Playa').body, /ya estaba en "Playa"/); nothingBroken(twice);
});

test('mover: si una regla impide el cambio sin dar error, tampoco dice que se movió', async () => {
  const db = fakeDb({ photos: [photo(1)] });
  const from = db.from;
  db.from = (t) => { const q = from(t); const up = q.update; q.update = (x) => up(x).eq('id', 'nadie'); return q; };
  const r = await move(db, ['p1']);
  assert.equal(r.movedIds.length, 0); assert.equal(r.failed.error, 1); assert.equal(db.state.files.size, 1); nothingBroken(db);
});

test('mover: si se corta la conexión al cambiar la fila, nunca queda una foto sin archivo', async () => {
  const landed = fakeDb({ photos: [photo(1)], fail: (op) => op === 'photos.update' && { lost: true } });
  assert.equal((await move(landed, ['p1'])).movedIds.length, 1, 'el cambio sí llegó'); nothingBroken(landed);

  const missed = fakeDb({ photos: [photo(1)], fail: (op) => op === 'photos.update' && { message: 'Network request failed' } });
  assert.equal((await move(missed, ['p1'])).failed.error, 1);
  assert.equal(missed.state.files.size, 2, 'conserva las dos copias por si el cambio llega tarde'); nothingBroken(missed);
});

test('mover: si no se puede borrar el original, la foto queda movida y se avisa', async () => {
  for (const opts of [{ denyFile: () => true }, { fail: (op) => op === 'remove' && { message: 'no' } }]) {
    const db = fakeDb({ photos: [photo(1)], ...opts });
    const r = await move(db, ['p1']);
    assert.equal(r.movedIds.length, 1); assert.equal(r.filesLeft, 1);
    assert.match(moveMessage(r, 'Casa', 'Playa').body, /Quedó una copia guardada en "Casa"/); nothingBroken(db);
  }
});

test('mover: si no se pueden leer las fotos, no se hace nada', async () => {
  const db = fakeDb({ photos: [photo(1)], fail: (op) => op === 'photos.select' && { message: 'sin red' } });
  const r = await move(db, ['p1']);
  assert.equal(r.failed.error, 1); assert.equal(db.state.log.length, 0);
});

test('portada: se suelta antes de borrar su archivo; si no se puede, el archivo se conserva', async () => {
  const cover = [{ id: 'A', cover_url: 'https://x/storage/v1/object/public/alubum-photos/A/yo/1.jpg' }, { id: 'B', cover_url: null }];
  for (const act of [move, remove]) {
    const ok = fakeDb({ photos: [photo(1), photo(2)], albums: cover.map((a) => ({ ...a })) });
    await act(ok, ['p1']);
    assert.equal(ok.state.albums[0].cover_url, null); assert.ok(!ok.state.files.has('A/yo/1.jpg')); nothingBroken(ok);

    for (const step of ['albums.update', 'albums.select']) {
      const no = fakeDb({ photos: [photo(1), photo(2)], albums: cover.map((a) => ({ ...a })), fail: (op) => op === step && refusedBy('42501') });
      const r = await act(no, ['p1']);
      if (act === move) assert.equal([r.coverKept, r.filesLeft].join(), step === 'albums.update' ? '1,0' : '0,1');
      assert.ok(no.state.files.has('A/yo/1.jpg')); nothingBroken(no);
    }
  }
});

test('portada: también la del álbum donde quedó el archivo por el error antiguo', async () => {
  const db = fakeDb({ photos: [photo(1, { storage_path: 'C/yo/1.jpg' })], albums: [{ id: 'A', cover_url: null }, { id: 'B', cover_url: null }, { id: 'C', cover_url: 'C/yo/1.jpg' }] });
  await move(db, ['p1']);
  assert.equal(db.state.albums[2].cover_url, null); assert.ok(db.state.photos[0].storage_path.startsWith('B/yo/')); nothingBroken(db);
});

test('eliminar: primero las filas, después sus archivos, y sin avisos si todo salió bien', async () => {
  const db = fakeDb({ photos: [photo(1), photo(2), photo(3)] });
  const r = await remove(db, ['p1', 'p2']);
  assert.equal(r.deletedIds.join(), 'p1,p2'); assert.equal([...db.state.files].join(), 'A/yo/3.jpg');
  assert.ok(db.state.log.indexOf('photos.delete') < db.state.log.indexOf('remove'));
  assert.equal(deleteMessage(r), null); nothingBroken(db);
});

test('eliminar: una foto con problemas no frena a las demás ni pierde su archivo', async () => {
  const db = fakeDb({ photos: [photo(1), photo(2), photo(3)], fail: (op, i) => op === 'photos.delete' && i.rows.some((p) => p.id === 'p2') && refusedBy('23503') });
  const r = await remove(db, ['p1', 'p2', 'p3']);
  assert.equal(r.deletedIds.join(), 'p1,p3'); assert.equal(r.failed, 1); assert.equal([...db.state.files].join(), 'A/yo/2.jpg');
  assert.equal(deleteMessage(r).title, 'Se eliminaron algunas'); nothingBroken(db);
});

test('eliminar: si falla todo, no se borra ningún archivo y se avisa', async () => {
  for (const err of [refusedBy('42501'), { message: 'sin red' }]) {
    const db = fakeDb({ photos: [photo(1), photo(2)], fail: (op) => op === 'photos.delete' && err });
    const r = await remove(db, ['p1', 'p2']);
    assert.equal(r.deletedIds.length, 0); assert.equal(db.state.files.size, 2);
    assert.equal(deleteMessage(r).title, 'No se eliminó ninguna foto'); nothingBroken(db);
  }
});

test('eliminar: si se pierde la respuesta, vale lo que quedó en la base', async () => {
  const db = fakeDb({ photos: [photo(1), photo(2)], fail: (op) => op === 'photos.delete' && { lost: true } });
  const r = await remove(db, ['p1']);
  assert.equal(r.deletedIds.join(), 'p1'); assert.equal([...db.state.files].join(), 'A/yo/2.jpg'); nothingBroken(db);
});

test('eliminar: el archivo de otra persona que Storage no deja borrar se informa', async () => {
  const db = fakeDb({ photos: [photo(1), photo(2, { uploaded_by: 'ana', storage_path: 'A/ana/2.jpg' })], denyFile: (p) => !p.includes('/yo/') });
  const r = await remove(db, ['p1', 'p2']);
  assert.equal(r.deletedIds.length, 2); assert.equal(r.filesLeft, 1);
  assert.match(deleteMessage(r).body, /El archivo de una foto sigue ocupando espacio/); nothingBroken(db);
});
