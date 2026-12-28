// Filas de la grilla del álbum: un título por día y, debajo, sus fotos de a `columns`.
// Con una sola columna es el timeline. Funciones puras; pruebas en tests/unit/photo-rows.test.cjs.
import { localDayKey } from './format';

const time = (photo) => (photo.taken_at ? new Date(photo.taken_at).getTime() : -Infinity);

// Más nuevas primero según cuándo se tomaron; las que no tienen fecha, al final.
export const sortByTakenAt = (photos) => photos
  .map((photo) => ({ photo, at: time(photo) }))
  .sort((a, b) => (a.at === b.at ? 0 : b.at - a.at))
  .map(({ photo }) => photo);

// photos ya ordenadas → [{ type: 'day', id, date }, { type: 'photos', id, photos }]
// El día es el del teléfono. date es null para las fotos sin fecha.
export const groupPhotosByDay = (photos, columns) => {
  const rows = [];
  let day = null;
  let row = null;
  for (const photo of photos) {
    const key = localDayKey(photo.taken_at);
    if (key !== day) {
      rows.push({ type: 'day', id: 'd_' + key, date: photo.taken_at || null });
      day = key;
      row = null;
    }
    if (!row || row.photos.length === columns) {
      row = { type: 'photos', id: 'r_' + photo.id, photos: [] };
      rows.push(row);
    }
    row.photos.push(photo);
  }
  return rows;
};

// Alto y posición de cada fila: con esto la lista no mide nada mientras se desliza.
export const rowLayouts = (rows, dayHeight, photosHeight) => {
  let offset = 0;
  return rows.map(({ type }, index) => {
    const length = type === 'day' ? dayHeight : photosHeight;
    const layout = { length, offset, index };
    offset += length;
    return layout;
  });
};
