import { dbToAlbum } from '../utils/album';

const PAGE = 1000; // lo más que entrega la base por consulta

const must = ({ data, error }) => { if (error) throw error; return data || []; };

// Cuenta las fotos de verdad (photo_count llega vacía) y usa la primera como portada si el
// álbum no tiene una. Si la consulta falla, photos queda en null: no se sabe, que no es cero.
export const withPhotoFacts = async (db, albums) => {
  if (!albums.length) return albums;
  const count = {}, first = {};
  try {
    for (let from = 0; ; from += PAGE) {
      const rows = must(await db.from('photos').select('album_id, storage_path, taken_at')
        .in('album_id', albums.map((a) => a.id))
        .order('taken_at', { ascending: true }).order('id', { ascending: true })
        .range(from, from + PAGE - 1));
      for (const p of rows) {
        count[p.album_id] = (count[p.album_id] || 0) + 1;
        if (!first[p.album_id] && p.storage_path) first[p.album_id] = p.storage_path;
      }
      if (rows.length < PAGE) break;
    }
  } catch (e) {
    console.log('No se pudieron contar las fotos:', e?.message || e);
    return albums.map((a) => ({ ...a, photos: null }));
  }
  return albums.map((a) => ({ ...a, photos: count[a.id] || 0, cover_url: a.cover_url || first[a.id] || null }));
};

// Los álbumes propios y donde la persona colabora. Lanza un error si no se pudieron leer.
export const loadMyAlbums = async (db, userId) => {
  const [owned, links] = (await Promise.all([
    db.from('albums').select('*').eq('owner_id', userId),
    db.from('album_collaborators').select('album_id').eq('user_id', userId),
  ])).map(must);
  const mine = new Set(owned.map((a) => a.id));
  const ids = links.map((r) => r.album_id).filter((id) => !mine.has(id));
  const shared = ids.length ? must(await db.from('albums').select('*').in('id', ids)) : [];
  return withPhotoFacts(db, [...owned, ...shared].map(dbToAlbum));
};
