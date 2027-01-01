// Cómo se ve la lista de Avisos. Solo es presentación: en la base cada aviso sigue por separado.

// Recibo de las subidas propias que guardaban versiones anteriores: ni se muestra ni se cuenta
export const OWN_RECEIPT = 'upload_success';

const JOIN_WITHIN_MS = 60 * 60 * 1000;

// "Ana subió 3 fotos" + "Álbum: Casa" → sus partes, o null si no es un aviso de fotos
const photoParts = (n) => {
  const m = n.type === 'new_photo' && /^(.+) subió (\d+) (fotos y videos|fotos?|videos?)$/.exec(n.title || '');
  if (!m) return null;
  return { who: m[1], count: Number(m[2]), kind: m[3].replace(/^(foto|video)$/, '$1s'), album: (n.body || '').replace(/^[ÁA]lbum: ?/, '') };
};

const photoTitle = ({ who, count, kind, album }) =>
  who + ' subió ' + count + ' ' + (count === 1 ? kind.replace(/s$/, '') : kind) + (album ? ' a ' + album : '');

// Filas para mostrar, de la más nueva a la más antigua: { id, type, title, body, data, created_at,
// read, ids, readIds }. Las fotos de una persona en un álbum, con menos de una hora entre una
// tanda y la siguiente, son una sola fila. Está leída cuando lo están todas las que junta.
export const noticeRows = (notices) => {
  const rows = [];
  const last = new Map(); // persona y álbum → su fila más reciente
  const sorted = notices.filter((n) => n.type !== OWN_RECEIPT)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  for (const n of sorted) {
    const at = new Date(n.created_at).getTime();
    const photos = photoParts(n);
    const key = photos && n.data?.album_id ? (n.data.by || photos.who) + '|' + n.data.album_id : null;
    const row = key && last.get(key);
    if (row && row.oldest - at < JOIN_WITHIN_MS) {
      row.photos.count += photos.count;
      if (row.photos.kind !== photos.kind) row.photos.kind = 'fotos y videos';
      row.title = photoTitle(row.photos);
      row.oldest = at;
      row.ids.push(n.id);
      if (n.read) row.readIds.push(n.id); else row.read = false;
      continue;
    }
    const fresh = { ...n, read: !!n.read, ids: [n.id], readIds: n.read ? [n.id] : [], oldest: at, photos,
      ...(photos && { title: photoTitle(photos), body: '' }) };
    rows.push(fresh);
    if (key) last.set(key, fresh);
  }
  return rows;
};
