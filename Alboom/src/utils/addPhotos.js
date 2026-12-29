// "Agregar fotos", el botón del centro: a qué álbum van y qué se le dice a la persona.
// Funciones puras; pruebas en tests/unit/add-photos.test.cjs.
import { splitHomeAlbums } from './homeAlbums';

// El álbum que está a la vista en esa pestaña, por dentro o en una de sus fotos; si no, null
export const albumIdOnTop = (tabRoute) => {
  const stack = tabRoute?.state;
  const top = stack?.routes?.[stack.index ?? stack.routes.length - 1];
  if (top?.name === 'AlbumDetail') return top.params?.album?.id || null;
  if (top?.name === 'PhotoDetail') return top.params?.photo?.album_id || null;
  return null;
};

// Grupos para elegir, con el orden del inicio. La cámara solo ofrece los activos.
export const albumChoices = (albums, kind, now = new Date()) => {
  const { active, upcoming, finished } = splitHomeAlbums(albums, now);
  return [
    { title: 'Activos', items: active },
    ...(kind === 'camera' ? [] : [{ title: 'Próximos', items: upcoming }, { title: 'Terminados', items: finished }]),
  ].filter((group) => group.items.length > 0);
};

// Fecha en que se tomó, según los datos de la foto; 0 si no viene
export const exifTime = (exif) => {
  const m = /^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(String(exif?.DateTimeOriginal || exif?.DateTimeDigitized || ''));
  if (!m || Number(m[1]) < 1971) return 0;
  return new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() || 0;
};

export const failReason = (error) => {
  const text = String(error?.message || error || '');
  if (error?.fatal) return text;
  if (/network|fetch|timeout|timed out|connection/i.test(text)) return 'Revisa tu conexión.';
  if (error?.code === '42501' || /row-level security/i.test(text)) return 'No tienes permiso para subir a este álbum.';
  return text || 'Inténtalo de nuevo.';
};

// failed: [{ album, video, reason }]
export const failedText = (failed) => {
  const n = failed.length, videos = failed.filter((f) => f.video).length;
  const what = videos === n ? (n === 1 ? 'el video' : n + ' videos')
    : videos ? n + ' fotos y videos' : n === 1 ? 'la foto' : n + ' fotos';
  const same = failed.every((f) => f.album.id === failed[0].album.id);
  return {
    title: 'No se ' + (n === 1 ? 'pudo' : 'pudieron') + ' subir ' + what + (same ? ' a ' + failed[0].album.name : ''),
    reason: [...new Set(failed.map((f) => f.reason))].join(' '),
  };
};
