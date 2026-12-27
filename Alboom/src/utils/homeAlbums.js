// Qué álbumes van primero en el inicio, y qué fecha muestra cada uno.
// Usa el día completo, igual que la regla que decide si una foto entra (dateFilters.js).
// Función pura; pruebas en tests/unit/home-albums.test.cjs.
import { albumDateEnd, albumDateStart } from './dateFilters';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const month = (date) => MONTHS[date.getMonth()];
const dayText = (date) => date.getDate() + ' ' + month(date);

// { start, end } en días completos, o null si el álbum no tiene fechas
export const albumDates = (album) => (album.dateFilter && album.startDate && album.endDate
  ? { start: albumDateStart(album.startDate), end: albumDateEnd(album.endDate) }
  : null);

// ¿Terminó? Solo cuando pasó su último día: pausarlo no lo termina.
// La usan el inicio y el álbum por dentro.
export const isAlbumFinished = (album, now = new Date()) => {
  const dates = albumDates(album);
  return !!dates && now > dates.end;
};

const createdAt = (album) => new Date(album.created_at || 0).getTime();
const newestFirst = (a, b) => createdAt(b.album) - createdAt(a.album);

const dateTextOf = (dates, now) => {
  if (!dates) return null;
  const { start, end } = dates;
  if (start.toDateString() === end.toDateString()) return dayText(start);
  if (now >= start) return 'Hasta el ' + dayText(end);
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  return (sameMonth ? start.getDate() : dayText(start)) + '–' + dayText(end);
};

// Devuelve { active, upcoming, finished }: listas ordenadas de { album, dateText }.
// Un álbum pausado se queda en su sección y dice "Pausado" en vez de la fecha.
// dateText es null cuando el álbum no lleva línea de fecha.
export const splitHomeAlbums = (albums, now = new Date()) => {
  const running = [], upcoming = [], undated = [], finished = [];
  for (const album of albums) {
    const dates = albumDates(album);
    if (isAlbumFinished(album, now)) { finished.push({ album, dateText: 'Terminó', dates }); continue; }
    const item = { album, dateText: album.isActive === false ? 'Pausado' : dateTextOf(dates, now), dates };
    if (!dates) undated.push(item);
    else if (now >= dates.start) running.push(item);
    else upcoming.push(item);
  }
  running.sort((a, b) => a.dates.end - b.dates.end || newestFirst(a, b));
  upcoming.sort((a, b) => a.dates.start - b.dates.start || newestFirst(a, b));
  undated.sort(newestFirst);
  finished.sort((a, b) => b.dates.end - a.dates.end || newestFirst(a, b));

  const clean = ({ album, dateText }) => ({ album, dateText });
  return { active: [...running, ...undated].map(clean), upcoming: upcoming.map(clean), finished: finished.map(clean) };
};
