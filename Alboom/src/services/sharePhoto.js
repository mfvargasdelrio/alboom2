import * as FileSystem from 'expo-file-system/legacy'; // el módulo nuevo desactivó downloadAsync
import * as Sharing from 'expo-sharing';

import { isVideoFile } from '../utils/format';

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif' };

export const isVideoPhoto = (photo) =>
  photo?.media_type === 'video' || isVideoFile(photo?.storage_path || photo?.public_url);

// El archivo se entrega solo si es una foto y la persona puede descargarla. Todo lo demás, y
// mientras no se sabe si puede, va con el link.
export const sharesFile = (photo, canDownload) => canDownload === true && !!photo && !isVideoPhoto(photo);

// Descarga la foto y abre el menú de compartir con la imagen sola, sin texto. Lanza un error si
// no se pudo preparar.
export const sharePhotoFile = async (photo, url) => {
  const name = (photo.storage_path || url).split('?')[0];
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] || 'jpg').toLowerCase();
  // Se borra lo compartido antes y no lo recién compartido: la otra app puede seguir leyéndolo
  const folder = FileSystem.cacheDirectory + 'compartir/';
  await FileSystem.deleteAsync(folder, { idempotent: true }).catch(() => {});
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  const { status, uri } = await FileSystem.downloadAsync(url, folder + 'alboom_' + photo.id + '.' + ext);
  if (status !== 200) throw new Error('No se pudo descargar la foto');
  await Sharing.shareAsync(uri, { mimeType: MIME[ext] || 'image/jpeg' });
};
