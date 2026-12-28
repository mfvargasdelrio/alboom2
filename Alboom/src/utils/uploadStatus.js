// Qué dice la línea bajo "Subida automática" de un álbum: solo habla cuando algo no anda.
// Solo informa: no decide qué se sube.
// Función pura; pruebas en tests/unit/upload-status.test.cjs.

const line = (text, toSettings = false) => ({ text, toSettings });

// enabled:   mi subida automática en este álbum; null si no se pudo saber
// paused:    yo pausé mis subidas en este álbum
// albumOn:   el álbum recibe fotos y su dueño no apagó la subida para todos
// profileOn: interruptor general, en Perfil
// allPhotos: acceso a toda la galería (con "solo algunas" las fotos nuevas no se ven)
// always:    ubicación permitida todo el tiempo
// offline:   falló la consulta a la cola
// ended, pending: el álbum terminó, y si quedan fotos por subir desde este teléfono
// Devuelve { text, toSettings }, o null si todo va bien o no hay nada que mostrar.
export const uploadStatusLine = ({ enabled, paused, albumOn, profileOn, allPhotos, always, offline, ended, pending }) => {
  if (ended && (!pending || enabled === false)) return null;
  if (paused) return line('Pausada');
  if (!albumOn) return line('Subida apagada en este álbum');
  if (!profileOn) return line('Subida apagada en tu Perfil');
  if (enabled === false) return line('Apagada: tú eliges qué subir');
  if (enabled === null) return offline ? line('Sin conexión: no podemos revisar la subida') : null;
  if (!allPhotos) return line('Falta permiso de fotos', true);
  if (!always) return line('Se suben al abrir alboom. Toca para que sea siempre', true);
  if (offline) return line('Sin conexión: no podemos revisar la subida');
  return pending ? line('Quedan fotos por subir') : null;
};

// ¿Está apagada, por mí, por el álbum o en Perfil? Entonces "Subir fotos" queda a la vista.
// Sin datos (enabled null) no se da por apagada.
export const isUploadOff = ({ enabled, paused, albumOn, profileOn }) =>
  enabled === false || paused || !albumOn || !profileOn;
