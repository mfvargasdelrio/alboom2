const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('../helpers/loadModule.cjs');

const { canManagePhoto } = loadModule('src/utils/album.js');
const { loadMoveAlbums, movePhotos, deletePhotos, deleteOnePhoto, deleteWholeAlbum, moveMessage, notYours, deleteQuestion, deleteMessage, storagePathOf } = loadModule('src/services/photoFiles.js');

// Base y archivos de mentira. `fail(op, info)` devuelve el error de ese paso, o
// { lost: true } para "se hizo, pero la respuesta no llegó".
function fakeDb({ photos, albums = [{ id: 'A', cover_url: null }, { id: 'B', cover_url: null }], sql = null, fail = () => null, denyFile = () => false, ...tables }) {
  const state = { photo_comments: [], notifications: [], album_collaborators: [], ...tables, photos, albums, files: new Set(photos.map((p) => p.storage_path)), log: [] };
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
      like: (k, v) => { q.where.push((r) => String(r[k]).startsWith(v.replace('%', ''))); return api; },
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
    list: async (folder, { limit, offset }) => {
      const err = fail('list', { folder });
      if (err) return { data: null, error: err };
      const names = [...new Set([...state.files].filter((p) => p.startsWith(folder + '/')).map((p) => p.slice(folder.length + 1).split('/')[0]))];
      return { data: names.slice(offset, offset + limit).map((name) => ({ name })), error: null };
    },
    remove: async (paths) => {
      const err = fail('remove', { paths });
      if (err) return { data: null, error: err };
      state.log.push('remove');
      return { data: paths.filter((p) => !denyFile(p) && state.files.delete(p)).map((name) => ({ name })), error: null };
    },
  };
  // sql: null = la propuesta no se ejecutó; si no, el usuario que llama
  const rpc = async (name, a) => {
    const err = fail(name, a);
    if (err && !err.lost) return { data: null, error: err };
    if (!sql) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    const mayMove = state.albums.find((x) => x.id === a.p_from)?.owner_id === sql;
    if (name === 'can_move_photos') return { data: mayMove, error: null };
    assert.equal(name, 'move_photo');
    if (!mayMove || !a.p_path.startsWith(`${a.p_to}/${sql}/`) || !state.files.has(a.p_path)) return { data: null, error: { code: '42501' } };
    const row = state.photos.find((p) => p.id === a.p_photo && p.album_id === a.p_from);
    if (row) Object.assign(row, { album_id: a.p_to, storage_path: a.p_path, public_url: null });
    return err ? { data: null, error: { message: 'Network request failed' } } : { data: !!row, error: null };
  };
  return { state, rpc, from: query, storage: { from: (b) => { assert.equal(b, 'alubum-photos'); return bucket; } } };
}

const photo = (n, extra) => ({ id: 'p' + n, album_id: 'A', uploaded_by: 'yo', storage_path: `A/yo/${n}.jpg`, public_url: 'x', ...extra });
const move = (db, ids, extra) => movePhotos(db, { ids, userId: 'yo', fromAlbumId: 'A', toAlbumId: 'B', ...extra });
const remove = (db, ids, userId = 'yo', ownerId = 'jefa') => deletePhotos(db, { photos: db.state.photos.filter((p) => ids.includes(p.id)), albumId: 'A', userId, ownerId });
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
  assert.equal(m.title, 'Se movieron algunas'); assert.match(m.body, /1 foto movida a "Playa"/); assert.match(m.body, /1 foto de otra persona: solo puede moverla quien la subió o quien creó el álbum\./);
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

test('eliminar: si Storage no deja borrar el archivo, se informa', async () => {
  const db = fakeDb({ photos: [photo(1)], denyFile: () => true });
  const r = await remove(db, ['p1']);
  assert.equal(r.deletedIds.length, 1); assert.equal(r.filesLeft, 1);
  assert.match(deleteMessage(r).body, /El archivo de una foto sigue ocupando espacio/); nothingBroken(db);
});

const deAna = (n) => photo(n, { uploaded_by: 'ana', storage_path: `A/ana/${n}.jpg` });

test('eliminar: en una selección mixta solo salen las propias, y se dice antes y después', async () => {
  const db = fakeDb({ photos: [photo(1), deAna(2), photo(3), deAna(4)] });
  const r = await remove(db, ['p1', 'p2', 'p3', 'p4']);
  assert.equal(r.deletedIds.join(), 'p1,p3'); assert.equal(r.other, 2); assert.equal(r.failed, 0);
  assert.equal([...db.state.files].join(), 'A/ana/2.jpg,A/ana/4.jpg');
  const before = deleteQuestion(2, 2); assert.match(before.body, /Solo puede eliminarlas quien las subió o quien creó el álbum\./);
  assert.equal(before.title, 'Eliminar 2 fotos'); assert.match(before.body, /2 fotos son de otras personas y no se eliminarán/);
  assert.match(deleteQuestion(1, 1).body, /1 foto es de otra persona y no se eliminará/);
  assert.equal(deleteQuestion(1, 0).body, 'Esta acción no se puede deshacer.');
  assert.match(deleteMessage(r).body, /2 fotos eliminadas\. 2 fotos de otras personas siguen en el álbum/); nothingBroken(db);
});

test('permiso: quien creó el álbum gestiona todas; los demás, solo las suyas', () => {
  assert.ok(canManagePhoto(deAna(1), 'ana', 'jefa')); assert.ok(canManagePhoto(deAna(1), 'jefa', 'jefa'));
  assert.ok(!canManagePhoto(deAna(1), 'yo', 'jefa'));
  // Mientras no se sabe quién es la persona o el dueño, nada
  assert.ok(!canManagePhoto(deAna(1), null, null)); assert.ok(!canManagePhoto({}, undefined, undefined)); assert.ok(!canManagePhoto(null, 'yo', null));
});

test('eliminar: quien creó el álbum elimina las de todos, en selección y en el visor', async () => {
  const db = fakeDb({ photos: [deAna(1), photo(2), deAna(3)] });
  const r = await remove(db, ['p1', 'p2'], 'yo', 'yo');
  assert.equal(r.deletedIds.join(), 'p1,p2'); assert.equal(r.other, 0); assert.equal(deleteMessage(r), null);
  const v = await deleteOnePhoto(db, { photo: db.state.photos[0], userId: 'yo', ownerId: 'yo' });
  assert.equal(v.deletedIds.join(), 'p3'); assert.equal(db.state.files.size, 0); nothingBroken(db);
});

test('eliminar: editores y colaboradores no pueden con una ajena, ni en el visor', async () => {
  const db = fakeDb({ photos: [deAna(1)] });
  for (const user of ['yo', null, undefined]) {
    const r = await remove(db, ['p1'], user);
    assert.equal(r.deletedIds.length, 0); assert.equal(r.other, 1);
    assert.equal(deleteMessage(r).title, 'No se eliminó la foto');
  }
  assert.equal((await deleteOnePhoto(db, { photo: db.state.photos[0], userId: 'yo', ownerId: 'jefa' })).deletedIds.length, 0);
  assert.equal(db.state.log.length, 0, 'ni siquiera lo intenta'); nothingBroken(db);
});

const mine = () => [{ id: 'A', owner_id: 'yo', cover_url: null }, { id: 'B', cover_url: null }];

test('mover: quien creó el álbum mueve las de todos, y siguen siendo de quien las subió', async () => {
  const db = fakeDb({ photos: [deAna(1), photo(2)], albums: mine(), sql: 'yo' });
  const r = await move(db, ['p1', 'p2'], { ownerId: 'yo' });
  assert.equal(r.movedIds.length, 2); assert.equal(r.failed.other + r.failed.blocked, 0);
  assert.equal(db.state.photos[0].uploaded_by, 'ana'); assert.match(db.state.photos[0].storage_path, /^B\/yo\//);
  assert.equal(db.state.files.size, 2); nothingBroken(db);
});

test('mover: sin el permiso en la base no se copia nada ajeno, se avisa, y las propias sí se mueven', async () => {
  const db = fakeDb({ photos: [deAna(1), photo(2)], albums: mine() });
  const copied = []; const from = db.storage.from;
  db.storage.from = (b) => ({ ...from(b), copy: (x, y) => { copied.push(x); return from(b).copy(x, y); } });
  const r = await move(db, ['p1', 'p2'], { ownerId: 'yo' });
  assert.equal(r.movedIds.join(), 'p2'); assert.equal(r.failed.blocked, 1); assert.equal(copied.join(), 'A/yo/2.jpg');
  assert.match(moveMessage(r, 'Casa', 'Playa').body, /mover fotos que subieron los demás todavía no está activado/); nothingBroken(db);

  const offline = fakeDb({ photos: [deAna(1)], albums: mine(), sql: 'yo', fail: (op) => op === 'can_move_photos' && { message: 'sin red' } });
  assert.equal((await move(offline, ['p1'], { ownerId: 'yo' })).failed.error, 1); nothingBroken(offline);
});

test('mover: si falla el cambio de una ajena, vale lo mismo que con las propias', async () => {
  const make = (err) => fakeDb({ photos: [deAna(1)], albums: mine(), sql: 'yo', fail: (op) => op === 'move_photo' && err });
  const no = make(refusedBy('42501'));
  assert.equal((await move(no, ['p1'], { ownerId: 'yo' })).failed.error, 1); assert.equal(no.state.files.size, 1); nothingBroken(no);
  const landed = make({ lost: true });
  assert.equal((await move(landed, ['p1'], { ownerId: 'yo' })).movedIds.length, 1); nothingBroken(landed);
});

test('mover: editores y colaboradores no mueven ajenas aunque el permiso exista', async () => {
  const db = fakeDb({ photos: [deAna(1), photo(2), deAna(3)], sql: 'jefa' });
  const r = await move(db, ['p1', 'p2', 'p3'], { ownerId: 'jefa' });
  assert.equal(r.movedIds.join(), 'p2'); assert.equal(r.failed.other, 2); nothingBroken(db);
  assert.equal(notYours(2, 'moverá', 'moverla'), '2 fotos son de otras personas y no se moverán. Solo puede moverlas quien las subió o quien creó el álbum.');
  assert.equal(notYours(0, 'moverá', 'moverla'), '');
});

test('eliminar: la base también filtra por quien subió, aunque la pantalla se equivoque', async () => {
  const db = fakeDb({ photos: [deAna(1)] });
  const r = await deletePhotos(db, { photos: [{ ...db.state.photos[0], uploaded_by: 'yo' }], albumId: 'A', userId: 'yo' });
  assert.equal(r.deletedIds.length, 0); assert.equal(r.failed, 1); nothingBroken(db); assert.equal(db.state.photos.length, 1);
});

test('visor: comentarios y avisos se limpian solo si la foto se eliminó', async () => {
  const extras = () => ({ photo_comments: [{ photo_id: 'p1' }, { photo_id: 'p2' }], notifications: [{ 'data->>photo_id': 'p1' }] });
  const ok = fakeDb({ photos: [photo(1), photo(2)], ...extras() });
  const r = await deleteOnePhoto(ok, { photo: ok.state.photos[0], userId: 'yo' });
  assert.equal(r.deletedIds.join(), 'p1'); assert.equal(deleteMessage(r), null);
  assert.equal(ok.state.photo_comments.length, 1); assert.equal(ok.state.notifications.length, 0);
  assert.ok(ok.state.log.indexOf('photos.delete') < ok.state.log.indexOf('remove')); nothingBroken(ok);

  for (const err of [refusedBy('42501'), { message: 'sin red' }]) {
    const no = fakeDb({ photos: [photo(1)], ...extras(), fail: (op) => op === 'photos.delete' && err });
    const f = await deleteOnePhoto(no, { photo: no.state.photos[0], userId: 'yo' });
    assert.equal(f.deletedIds.length, 0); assert.equal(deleteMessage(f).title, 'No se eliminó la foto');
    assert.equal(no.state.photo_comments.length, 2); assert.equal(no.state.notifications.length, 1); nothingBroken(no);
  }
});

test('visor: si falla borrar el archivo, los comentarios o los avisos, la foto igual cuenta como eliminada', async () => {
  for (const step of ['remove', 'photo_comments.delete', 'notifications.delete']) {
    const db = fakeDb({ photos: [photo(1)], fail: (op) => op === step && { message: 'no' } });
    const r = await deleteOnePhoto(db, { photo: db.state.photos[0], userId: 'yo' });
    assert.equal(r.deletedIds.length, 1, step); assert.equal(r.filesLeft, step === 'remove' ? 1 : 0); nothingBroken(db);
  }
});

test('mover: ofrece los álbumes propios y los compartidos donde se puede subir', async () => {
  const alb = (id, owner, day) => ({ id, name: id, emoji: '', owner_id: owner, created_at: '2026-01-0' + day });
  const [A, B, C, D, E] = [alb('A', 'yo', 1), alb('B', 'yo', 2), alb('C', 'ana', 3), alb('D', 'ana', 4), alb('E', 'ana', 5)];
  const member = (a, role) => ({ user_id: 'yo', role, albums: a });
  const make = (fail) => fakeDb({ photos: [], albums: [A, B, C, D, E], fail,
    album_collaborators: [member(C, 'collab'), member(D, 'view'), member(E, 'editor'), member(B, 'view'), member(null, 'collab'), { user_id: 'otro', role: 'editor', albums: D }] });
  const list = await loadMoveAlbums(make(), { userId: 'yo', exceptId: 'A' });
  assert.equal(list.map((a) => a.id).join(), 'E,C,B', 'sin el actual, sin repetir y sin donde solo puede mirar');
  for (const step of ['albums.select', 'album_collaborators.select']) {
    assert.equal(await loadMoveAlbums(make((op) => op === step && { message: 'sin red' }), { userId: 'yo', exceptId: 'A' }), null);
  }
});

const whole = (extra) => fakeDb({
  photos: [...Array.from({ length: 1205 }, (_, i) => photo(i)), deAna('x'), photo('b', { album_id: 'B', storage_path: 'B/yo/b.jpg' })],
  album_collaborators: [{ album_id: 'A', user_id: 'ana' }, { album_id: 'B', user_id: 'ana' }], ...extra,
});

test('álbum completo: se van las fotos de todos, todos sus archivos y el álbum, y nada de los otros', async () => {
  const db = whole();
  assert.equal(await deleteWholeAlbum(db, 'A'), true);
  assert.equal([...db.state.files].join(), 'B/yo/b.jpg'); assert.equal(db.state.photos.length, 1);
  assert.equal(db.state.albums.map((a) => a.id).join(), 'B'); assert.equal(db.state.album_collaborators.length, 1);
  const order = ['photos.delete', 'remove', 'albums.delete'].map((s) => db.state.log.indexOf(s));
  assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], 'fotos, archivos, álbum'); nothingBroken(db);
});

test('álbum completo: una foto movida que guarda aquí su archivo no lo pierde', async () => {
  const db = fakeDb({ photos: [photo(1), photo(2, { album_id: 'B' })] });
  assert.equal(await deleteWholeAlbum(db, 'A'), true);
  assert.equal([...db.state.files].join(), 'A/yo/2.jpg'); nothingBroken(db);
});

test('álbum completo: si falla un paso lo dice, no rompe nada y se puede repetir', async () => {
  for (const step of ['list', 'photos.delete', 'photos.select', 'remove', 'albums.delete']) {
    let broken = true;
    const db = whole({ fail: (op) => broken && op === step && { message: 'sin red' } });
    assert.equal(await deleteWholeAlbum(db, 'A'), false, step); nothingBroken(db);
    assert.equal(db.state.albums.length, 2, step + ': el álbum sigue ahí');
    if (step === 'list' || step === 'photos.delete') assert.equal(db.state.photos.length, 1207, step + ': no se perdió nada');
    broken = false;
    assert.equal(await deleteWholeAlbum(db, 'A'), true, step + ': al repetir'); assert.equal(db.state.files.size, 1);
  }
});

test('álbum completo: si se pierde la última respuesta, vale lo que quedó en la base', async () => {
  const db = whole({ fail: (op) => op === 'albums.delete' && { lost: true } });
  assert.equal(await deleteWholeAlbum(db, 'A'), true);
});
