// Mover y eliminar fotos, según canManagePhoto. Cada foto es una fila en `photos` y un archivo en
// '{álbum}/{persona}/{archivo}'; las reglas de Storage dan acceso según esa carpeta.
// Regla que manda en todo el archivo: ante la duda sobra un archivo, nunca falta.

import { canManagePhoto, normalizeRole, roleCanUpload } from '../utils/album';

export const PHOTO_BUCKET = 'alubum-photos';

// Acepta un storage_path crudo o una URL (pública antigua o firmada) y devuelve el path limpio.
export function storagePathOf(value) {
  if (!value || typeof value !== 'string') return null;
  const marker = '/' + PHOTO_BUCKET + '/';
  const i = value.indexOf(marker);
  if (i !== -1) return decodeURIComponent(value.slice(i + marker.length).split('?')[0]);
  if (value.startsWith('http')) return null; // URL de otro bucket / desconocida
  return value;
}

const pathOf = (photo) => storagePathOf(photo.storage_path || photo.public_url);

// Una caída de red llega a veces como error y a veces como excepción: aquí, siempre error.
const run = async (query) => { try { return await query; } catch (error) { return { data: null, error }; } };
// La base respondió que no, con su código. Cualquier otro error (sin red, tiempo agotado) deja
// la duda: el cambio pudo quedar hecho.
const refused = (error) => /^(PGRST\d+|(?!08)(?=.*\d)[0-9A-Z]{5})$/.test(String(error?.code || ''));

const chunks = (list, size) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

// De a pocas a la vez: una por una tarda demasiado, todas juntas saturan la conexión
async function eachOf(list, atOnce, work) {
  let next = 0;
  const worker = async () => { while (next < list.length) await work(list[next++]); };
  await Promise.all(Array.from({ length: Math.min(atOnce, list.length) }, worker));
}

// Un nombre nuevo cada vez evita chocar con lo que ya haya en el destino. La extensión se
// conserva porque de ella depende reconocer los videos.
const newPathFor = (path, albumId, userId) => {
  const ext = (path.split('/').pop().match(/\.[A-Za-z0-9]+$/) || ['.jpg'])[0];
  const unique = Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
  return albumId + '/' + userId + '/' + unique + ext;
};

// Quita las portadas que usan archivos por borrar (sin portada, el inicio muestra la primera
// foto). Devuelve los paths que hay que conservar (keep): los que siguen siendo portada porque
// no se pudo cambiar (covers) y los que no se pudo revisar.
async function releaseCovers(db, albumId, paths) {
  // Una foto movida con el error antiguo guarda su archivo en la carpeta de otro álbum
  const albumIds = [...new Set([albumId, ...paths.map((p) => p.split('/')[0])])];
  const { data, error } = await run(db.from('albums').select('id, cover_url').in('id', albumIds));
  if (error || !data) return { keep: new Set(paths), covers: 0 };
  const seen = new Set(data.map((a) => a.id));
  const keep = new Set(paths.filter((p) => !seen.has(p.split('/')[0]) || !seen.has(albumId)));
  let covers = 0;
  for (const a of data) {
    const cover = storagePathOf(a.cover_url);
    if (!cover || !paths.includes(cover)) continue;
    const res = await run(db.from('albums').update({ cover_url: null })
      .eq('id', a.id).eq('cover_url', a.cover_url).select('id'));
    if (res.error || !res.data?.length) { keep.add(cover); covers++; }
  }
  return { keep, covers };
}

// Storage no avisa si una regla impide borrar: solo devuelve lo que sí borró.
async function removeFiles(db, paths) {
  let removed = 0;
  for (const group of chunks(paths, 100)) {
    const { data, error } = await run(db.storage.from(PHOTO_BUCKET).remove(group));
    if (!error) removed += data?.length || 0;
  }
  return paths.length - removed; // los que quedaron ocupando espacio
}

// Álbumes a los que esta persona puede mover fotos: los suyos y los compartidos donde puede
// subir. null si no se pudieron cargar, que no es lo mismo que no tener ninguno.
export const loadMoveAlbums = async (db, { userId, exceptId }) => {
  const [own, shared] = await Promise.all([
    run(db.from('albums').select('id, name, emoji, created_at').eq('owner_id', userId)),
    run(db.from('album_collaborators').select('role, albums(id, name, emoji, created_at)').eq('user_id', userId)),
  ]);
  if (own.error || shared.error || !own.data || !shared.data) return null;
  const all = [
    ...own.data,
    ...shared.data.filter((r) => r.albums && roleCanUpload(normalizeRole(r.role))).map((r) => r.albums),
  ];
  const byId = new Map(all.filter((a) => a.id !== exceptId).map((a) => [a.id, a]));
  return [...byId.values()].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
};

// Mueve las fotos que `userId` puede gestionar (ownerId: dueño del álbum de origen). Por foto:
// copiar el archivo, cambiar la fila y, solo si la fila cambió, borrar el original. La foto
// sigue siendo de quien la subió.
// Las de otra persona se cambian con la función move_photo de la base: si todavía no está
// instalada, no se copia nada (failed.blocked).
// → { movedIds, failed: { other, blocked, repeated, gone, error }, coverKept, filesLeft }
export const movePhotos = async (db, { ids, userId, ownerId, fromAlbumId, toAlbumId, onProgress }) => {
  const movedIds = [];
  const failed = { other: 0, blocked: 0, repeated: 0, gone: 0, error: 0 };
  const originals = [];
  let done = 0;

  const rows = [];
  for (const group of chunks(ids, 100)) {
    const { data, error } = await run(db.from('photos')
      .select('id, uploaded_by, storage_path, public_url').in('id', group).eq('album_id', fromAlbumId));
    if (error || !data) { failed.error += group.length; continue; }
    failed.gone += group.length - data.length;
    rows.push(...data);
  }
  let mine = rows.filter((r) => canManagePhoto(r, userId, ownerId));
  failed.other = rows.length - mine.length;
  const foreign = mine.filter((r) => r.uploaded_by !== userId).length;
  if (foreign) {
    const allowed = await run(db.rpc('can_move_photos', { p_from: fromAlbumId, p_to: toAlbumId }));
    if (allowed.data !== true) {
      failed[allowed.error && !refused(allowed.error) ? 'error' : 'blocked'] += foreign;
      mine = mine.filter((r) => r.uploaded_by === userId);
    }
  }

  const moveOne = async (row) => {
    const from = pathOf(row);
    if (!from) return 'error';
    const files = db.storage.from(PHOTO_BUCKET);
    const to = newPathFor(from, toAlbumId, userId);
    const copy = await run(files.copy(from, to));
    if (copy.error) {
      await run(files.remove([to])); // por si la copia se hizo y se perdió la respuesta
      return 'error';
    }
    const { data, error } = await run(row.uploaded_by === userId
      ? db.from('photos').update({ album_id: toAlbumId, storage_path: to, public_url: null })
        .eq('id', row.id).eq('uploaded_by', userId).eq('album_id', fromAlbumId).select('id')
      : db.rpc('move_photo', { p_photo: row.id, p_from: fromAlbumId, p_to: toAlbumId, p_path: to }));
    let moved = !error && (data === true || data?.length > 0);
    if (error && !refused(error)) {
      const now = await run(db.from('photos').select('storage_path').eq('id', row.id).maybeSingle());
      moved = now.data?.storage_path === to;
      // El cambio todavía podría llegar: la copia se queda para no dejar la foto sin archivo
      if (!moved) return 'error';
    }
    if (!moved) {
      await run(files.remove([to]));
      return error?.code === '23505' ? 'repeated' : 'error';
    }
    movedIds.push(row.id);
    originals.push(from);
    return null;
  };
  await eachOf(mine, 4, async (row) => {
    const reason = await moveOne(row);
    if (reason) failed[reason]++;
    onProgress?.(++done, mine.length);
  });

  if (!originals.length) return { movedIds, failed, coverKept: 0, filesLeft: 0 };
  const { keep, covers } = await releaseCovers(db, fromAlbumId, originals);
  const notRemoved = await removeFiles(db, originals.filter((p) => !keep.has(p)));
  return { movedIds, failed, coverKept: covers, filesLeft: keep.size - covers + notRemoved };
};

// Elimina las fotos que `userId` puede gestionar; las demás (other) no se tocan. Primero las
// filas y después solo los archivos de las que de verdad se eliminaron.
// → { deletedIds, failed, other, filesLeft }
export const deletePhotos = async (db, { photos: chosen, albumId, userId, ownerId }) => {
  const photos = chosen.filter((p) => canManagePhoto(p, userId, ownerId));
  const deletedIds = [];
  const paths = [];
  const pathById = new Map(photos.map((p) => [p.id, pathOf(p)]));

  const deleteRows = async (ids) => {
    let query = db.from('photos').delete().in('id', ids).eq('album_id', albumId);
    if (userId !== ownerId) query = query.eq('uploaded_by', userId);
    const { data, error } = await run(query.select('id, storage_path, public_url'));
    let gone = data || [];
    if (error && refused(error)) {
      if (ids.length === 1) return;
      for (const id of ids) await deleteRows([id]); // que una con problemas no frene al resto
      return;
    }
    if (error) { // se perdió la respuesta: vale lo que diga la base
      const now = await run(db.from('photos').select('id').in('id', ids));
      if (now.error || !now.data) return;
      const alive = new Set(now.data.map((r) => r.id));
      gone = ids.filter((id) => !alive.has(id)).map((id) => ({ id, storage_path: pathById.get(id) }));
    }
    for (const row of gone) {
      deletedIds.push(row.id);
      const path = pathOf(row);
      if (path) paths.push(path);
    }
  };
  for (const group of chunks(photos.map((p) => p.id), 100)) await deleteRows(group);

  let filesLeft = 0;
  if (paths.length) {
    const { keep } = await releaseCovers(db, albumId, paths);
    filesLeft = keep.size + await removeFiles(db, paths.filter((p) => !keep.has(p)));
  }
  return { deletedIds, failed: photos.length - deletedIds.length, other: chosen.length - photos.length, filesLeft };
};

// Desde el visor: además limpia comentarios y avisos, pero solo si la foto se eliminó.
export const deleteOnePhoto = async (db, { photo, userId, ownerId }) => {
  const result = await deletePhotos(db, { photos: [photo], albumId: photo.album_id, userId, ownerId });
  if (result.deletedIds.length) {
    await run(db.from('photo_comments').delete().eq('photo_id', photo.id));
    await run(db.from('notifications').delete().eq('data->>photo_id', photo.id));
  }
  return result;
};

// Todos los archivos de la carpeta de un álbum, o null si no se pudo leer completa.
// Storage entrega la lista por páginas.
async function albumFiles(db, albumId) {
  const listAll = async (folder) => {
    const names = [];
    for (;;) {
      const { data, error } = await run(db.storage.from(PHOTO_BUCKET).list(folder, { limit: 1000, offset: names.length }));
      if (error || !data) return null;
      names.push(...data.map((f) => f.name));
      if (data.length < 1000) return names;
    }
  };
  const people = await listAll(albumId);
  if (!people) return null;
  const paths = [];
  for (const person of people) {
    const files = await listAll(albumId + '/' + person);
    if (!files) return null;
    paths.push(...files.map((name) => albumId + '/' + person + '/' + name));
  }
  return paths;
}

// Elimina el álbum con las fotos de todos. La base solo deja eliminar un álbum sin fotos, y
// Storage solo deja al dueño borrar archivos de otros si ninguna foto los usa y mientras el
// álbum existe: por eso el orden es fotos, archivos, álbum. Si se corta a la mitad se puede
// repetir. → true si el álbum ya no está
export const deleteWholeAlbum = async (db, albumId) => {
  const files = await albumFiles(db, albumId); // antes de tocar nada
  if (!files) return false;
  const photos = await run(db.from('photos').delete().eq('album_id', albumId));
  if (photos.error) return false;

  // Una foto que hoy está en otro álbum puede guardar aquí su archivo: ese se conserva
  const others = await run(db.from('photos').select('storage_path').like('storage_path', albumId + '/%'));
  if (others.error || !others.data) return false;
  const inUse = new Set(others.data.map((p) => p.storage_path));
  for (const group of chunks(files.filter((p) => !inUse.has(p)), 100)) {
    const { error } = await run(db.storage.from(PHOTO_BUCKET).remove(group));
    if (error) return false;
  }

  await run(db.from('album_collaborators').delete().eq('album_id', albumId));
  const album = await run(db.from('albums').delete().eq('id', albumId).select('id'));
  if (album.error || !album.data?.length) {
    const now = await run(db.from('albums').select('id').eq('id', albumId));
    if (now.error || !now.data || now.data.length) return false; // sigue ahí, o no se sabe
  }
  await run(db.from('notifications').delete().eq('data->>album_id', albumId));
  return true;
};

const fotos = (n) => n + ' foto' + (n === 1 ? '' : 's');

const onlyWho = (n, action) => (n === 1
  ? `puede ${action} quien la subió o quien creó el álbum.`
  : `puede ${action}s quien las subió o quien creó el álbum.`);

// Las que no se tocarán por ser de otra persona, para avisarlo antes de confirmar
export function notYours(n, verb, action) {
  if (!n) return '';
  const which = n === 1 ? `1 foto es de otra persona y no se ${verb}.` : `${n} fotos son de otras personas y no se ${verb}n.`;
  return `${which} Solo ${onlyWho(n, action)}`;
}

export function moveMessage({ movedIds, failed, coverKept, filesLeft }, from, to) {
  const n = movedIds.length;
  const why = [
    failed.other && `${fotos(failed.other)} de ${failed.other === 1 ? 'otra persona' : 'otras personas'}: solo ${onlyWho(failed.other, 'moverla')}`,
    failed.blocked && `${fotos(failed.blocked)} de ${failed.blocked === 1 ? 'otra persona' : 'otras personas'}: mover fotos que subieron los demás todavía no está activado.`,
    failed.repeated && `${fotos(failed.repeated)} que ya estaba${failed.repeated === 1 ? '' : 'n'} en "${to}".`,
    failed.gone && `${fotos(failed.gone)} que ya no estaba${failed.gone === 1 ? '' : 'n'} en este álbum.`,
    failed.error && `${fotos(failed.error)} por un problema al moverla${failed.error === 1 ? '' : 's'}. Revisa tu conexión e intenta de nuevo.`,
  ].filter(Boolean);
  const notes = [
    coverKept && `Una sigue viéndose como portada de "${from}" hasta que alguien con permiso la cambie.`,
    filesLeft && `${filesLeft === 1 ? 'Quedó una copia guardada' : `Quedaron ${filesLeft} copias guardadas`} en "${from}" que no se ${filesLeft === 1 ? 'pudo' : 'pudieron'} borrar.`,
  ].filter(Boolean);
  if (!n) return { title: 'No se movió ninguna foto', body: why.join('\n') };
  const moved = `${fotos(n)} movida${n === 1 ? '' : 's'} a "${to}".`;
  if (!why.length) return { title: n === 1 ? '✅ Foto movida' : '✅ Fotos movidas', body: [moved, ...notes].join('\n') };
  return { title: 'Se movieron algunas', body: [moved, 'No se movieron:', ...why, ...notes].join('\n') };
}

// Lo que se confirma antes de eliminar
export function deleteQuestion(own, other) {
  return {
    title: `Eliminar ${fotos(own)}`,
    body: (other ? notYours(other, 'eliminará', 'eliminarla') + '\n\n' : '') + 'Esta acción no se puede deshacer.',
  };
}

// Si todo salió bien no hay nada que avisar: las fotos ya no están en pantalla.
export function deleteMessage({ deletedIds, failed, other, filesLeft }) {
  const n = deletedIds.length;
  const skipped = other > 0 && (other === 1
    ? '1 foto de otra persona sigue en el álbum.' : `${other} fotos de otras personas siguen en el álbum.`);
  if (!n) {
    return {
      title: failed + other === 1 ? 'No se eliminó la foto' : 'No se eliminó ninguna foto',
      body: [failed > 0 && 'Revisa tu conexión e intenta de nuevo.', skipped].filter(Boolean).join('\n'),
    };
  }
  const left = filesLeft > 0 && `${filesLeft === 1 ? 'El archivo de una foto sigue' : `Los archivos de ${filesLeft} fotos siguen`} ocupando espacio porque no se ${filesLeft === 1 ? 'pudo' : 'pudieron'} borrar.`;
  if (failed) {
    return {
      title: 'Se eliminaron algunas',
      body: [`${fotos(n)} eliminada${n === 1 ? '' : 's'}. ${fotos(failed)} no se ${failed === 1 ? 'pudo' : 'pudieron'} eliminar: intenta de nuevo.`, skipped, left].filter(Boolean).join('\n'),
    };
  }
  if (!skipped && !left) return null;
  return {
    title: n === 1 ? 'Foto eliminada' : 'Fotos eliminadas',
    body: [skipped && `${fotos(n)} eliminada${n === 1 ? '' : 's'}. ${skipped}`, left].filter(Boolean).join('\n'),
  };
}
