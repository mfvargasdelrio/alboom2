// Aviso "Matrimonio Pedro terminó. Mira todas las fotos", a las 10:00 del día siguiente.
// Decide qué avisos programar y cuáles cancelar. Función pura; pruebas en
// tests/unit/album-end.test.cjs. Quien los programa es src/services/albumEndNotices.js.
import { albumDates, isAlbumFinished } from './homeAlbums';

export const NOTICE_PREFIX = 'album-termino:';
const MAX_NOTICES = 20; // iOS guarda pocos avisos programados por app: van los más próximos

export const endNoticeAt = (album) => {
  const dates = albumDates(album);
  if (!dates) return null;
  const at = new Date(dates.end);
  at.setDate(at.getDate() + 1);
  at.setHours(10, 0, 0, 0);
  return at.getTime();
};

// albums:    todos los álbumes de la persona, convertidos con dbToAlbum
// scheduled: avisos ya programados, [{ identifier, title, at }]
export const planEndNotices = (albums, scheduled, now = new Date()) => {
  const mine = new Map(scheduled.filter((n) => n.identifier.startsWith(NOTICE_PREFIX)).map((n) => [n.identifier, n]));
  const wanted = [];
  for (const album of albums) {
    const identifier = NOTICE_PREFIX + album.id;
    const at = endNoticeAt(album);
    if (!at || at <= now.getTime()) continue;
    if (album.isLocked) continue; // oculto con clave: su nombre no se muestra en la pantalla bloqueada
    // Si ya terminó, solo sigue el aviso que venía de antes: nunca se crea uno nuevo.
    if (isAlbumFinished(album, now) && !mine.has(identifier)) continue;
    wanted.push({ identifier, title: album.name + ' terminó', body: 'Mira todas las fotos', at, albumId: album.id });
  }
  wanted.sort((a, b) => a.at - b.at);
  const keep = wanted.slice(0, MAX_NOTICES);
  const same = (n) => mine.get(n.identifier)?.at === n.at && mine.get(n.identifier)?.title === n.title;
  const staying = new Set(keep.filter(same).map((n) => n.identifier));
  return {
    cancel: [...mine.keys()].filter((identifier) => !staying.has(identifier)),
    schedule: keep.filter((n) => !same(n)),
  };
};
