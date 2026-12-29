// Qué álbumes muestra Buscar. Las fechas, los grupos y el orden son los del inicio.
// Función pura; pruebas en tests/unit/album-search.test.cjs.
import { splitHomeAlbums } from './homeAlbums';

// owner: 'todos' | 'mios' | 'colaborando' · state: 'todos' | 'active' | 'upcoming' | 'finished'
// Devuelve [{ album, dateText }] ya ordenado.
export const searchAlbums = (albums, { term = '', owner = 'todos', state = 'todos', userId } = {}, now = new Date()) => {
  const text = term.trim().toLowerCase();
  const groups = splitHomeAlbums(albums.filter((a) =>
    (owner === 'todos' || (a.ownerId === userId) === (owner === 'mios')) &&
    a.name.toLowerCase().includes(text)), now);
  return state === 'todos' ? [...groups.active, ...groups.upcoming, ...groups.finished] : groups[state];
};

// "146 fotos · Hasta el 10 ene". Si no se pudieron contar (null), no se inventa un cero.
export const albumMetaLine = ({ album, dateText }) => [
  album.photos === null ? null : album.photos + (album.photos === 1 ? ' foto' : ' fotos'),
  dateText,
].filter(Boolean).join(' · ');

const STATE_WORD = { active: 'activos', upcoming: 'próximos', finished: 'terminados' };

// Título cuando no hay nada que mostrar y no se está buscando por nombre
export const emptyTitle = (albums, { owner, state, userId }) => {
  const ofOwner = searchAlbums(albums, { owner, userId });
  if (ofOwner.length === 0 || state === 'todos') {
    return owner === 'mios' ? 'No has creado álbumes aún'
      : owner === 'colaborando' ? 'No colaboras en ningún álbum'
      : 'Aún no tienes álbumes';
  }
  return owner === 'mios' ? 'No tienes álbumes propios ' + STATE_WORD[state]
    : owner === 'colaborando' ? 'No colaboras en álbumes ' + STATE_WORD[state]
    : 'No hay álbumes ' + STATE_WORD[state];
};
