import * as Location from 'expo-location';

// Dónde se tomó una foto con la cámara de alboom: donde está el teléfono en ese momento.
// Mismos límites que al marcar la zona de un álbum: con más margen de error no se adivina.
const MAX_ERROR_M = 150;
const MAX_WAIT_MS = 12000;
const MAX_AGE_MS = 2 * 60 * 1000; // se pudo quedar con la cámara abierta mientras caminaba

const read = async () => {
  let timer;
  try {
    return await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), MAX_WAIT_MS); }),
    ]);
  } catch (_) { return null; } // sin permiso, o con la ubicación apagada
  finally { clearTimeout(timer); }
};
const isGood = (loc) => !!loc?.coords && !(loc.coords.accuracy > MAX_ERROR_M);

// Empieza a leer al abrir la cámara, para no hacer esperar después. Devuelve una función que,
// ya con la foto tomada, entrega { latitude, longitude }, o null si no se sabe con certeza.
export const startLocating = () => {
  const early = read();
  return async (takenAt) => {
    let loc = await early;
    if (!isGood(loc) || Math.abs(takenAt - loc.timestamp) > MAX_AGE_MS) loc = await read();
    return isGood(loc) ? { latitude: loc.coords.latitude, longitude: loc.coords.longitude } : null;
  };
};
