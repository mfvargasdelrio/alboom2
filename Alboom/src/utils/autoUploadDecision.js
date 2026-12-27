// ¿Este archivo entra solo en este álbum? Única regla de la subida automática.
//
// "Si esta persona activó la subida automática en ese álbum, una foto o video de la
// cámara, tomado después de activarla, dentro de la zona real y dentro de las fechas
// del álbum, se encola y se sube solo. Si no, no se toca."
//
// Función pura: sin React Native ni Supabase. Pruebas: tests/unit/auto-upload.test.cjs.
import { isInZone } from './geo';
import { passesDateFilter } from './dateFilters';
import { classifyMedia } from './cameraMedia';

// Una "visita" más larga que esto no sirve como prueba para un video sin GPS: lo más
// probable es que el teléfono no haya avisado la salida.
export const MAX_VISIT_MS = 24 * 60 * 60 * 1000;

export const isVideoAsset = (asset) =>
  String(asset?.mediaType || '').toLowerCase().includes('video')
  || /\.(mp4|mov|avi|3gp|webm|mkv|m4v)$/i.test(String(asset?.filename || ''));

// GPS propio del archivo, o null. iPhone entrega las coordenadas como texto.
export const getAssetCoords = (asset) => {
  const loc = asset?.location?.coords || asset?.location || asset?._exifLocation;
  if (loc?.latitude == null || loc?.longitude == null) return null;
  const latitude = Number(loc.latitude);
  const longitude = Number(loc.longitude);
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
};

// Identificador del archivo que sobrevive a reinstalar la app (no usa el id de la
// galería, que cambia). Se guarda en el servidor para no repetir subidas.
export const getAssetKey = (asset) => {
  const time = Math.round(Number(asset?.creationTime) || 0);
  const name = String(asset?.filename || '').trim().toLowerCase();
  if (time <= 0 || !name) return null;
  return ['v1', isVideoAsset(asset) ? 'video' : 'photo', time, name].join('|');
};

// El álbum tiene que venir de dbToAlbum. Con la fila cruda de la base, isInZone y
// passesDateFilter no encuentran los campos y dejan pasar fotos de otros lugares y fechas.
export const isConvertedAlbum = (album) =>
  !!album && 'dateFilter' in album && 'zones' in album
  && !('date_filter' in album) && !('owner_id' in album) && typeof album.zones !== 'string';

const no = (reason) => ({ upload: false, reason });

// asset:     archivo con uri, filename, mediaType, creationTime y location/exif ya leídos
// album:     convertido con dbToAlbum
// member:    { role: 'owner' | 'editor' | 'collab' | 'view', paused }
// enabledAt: momento en que esta persona activó la subida automática en este álbum
// visits:    [{ enteredAt, exitedAt | null }] entradas y salidas de la zona
export const decideAutoUpload = ({ asset, album, member, enabledAt, visits = [], globalEnabled = true, now = Date.now() }) => {
  if (!isConvertedAlbum(album)) return no('album_sin_convertir');
  if (!globalEnabled) return no('apagada_en_perfil');
  const since = enabledAt ? new Date(enabledAt).getTime() : NaN;
  if (!Number.isFinite(since)) return no('sin_activar');
  if (album.autoUpload === false || album.isActive === false) return no('album_apagado');
  if (!member || !['owner', 'editor', 'collab'].includes(member.role)) return no('sin_permiso');
  if (member.role !== 'owner' && member.paused) return no('pausada');

  const takenAt = Number(asset?.creationTime);
  if (!Number.isFinite(takenAt) || takenAt <= 0) return no('sin_fecha');
  if (takenAt <= since) return no('anterior_a_la_activacion');
  if (!passesDateFilter(asset, album)) return no('fuera_de_fechas');
  if (classifyMedia(asset).verdict !== 'camera') return no('no_es_de_camara');

  const coords = getAssetCoords(asset);
  if (coords) return isInZone(coords, album) ? { upload: true, reason: 'en_zona', coords } : no('fuera_de_zona');
  if (!isVideoAsset(asset)) return no('sin_gps');

  // Video sin GPS: solo si cayó entre una entrada y una salida de la zona.
  const inVisit = (end) => (v) => v.enteredAt && takenAt >= v.enteredAt && takenAt <= end(v) && end(v) - v.enteredAt <= MAX_VISIT_MS;
  if (visits.some((v) => v.exitedAt && inVisit((x) => x.exitedAt)(v))) return { upload: true, reason: 'durante_la_visita', coords: null };
  if (visits.some((v) => !v.exitedAt && inVisit(() => now)(v))) return no('esperando_salida');
  return no('video_sin_gps_fuera_de_visita');
};
