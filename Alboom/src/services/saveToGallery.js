import * as FileSystem from 'expo-file-system/legacy'; // el módulo nuevo desactivó downloadAsync
import * as MediaLibrary from 'expo-media-library';

import { isVideoPhoto } from './sharePhoto';

// Guarda en la galería el archivo exacto del álbum, sin volver a procesarlo.
// photo.public_url ya es la URL firmada. Lanza un error si no se pudo.
export const saveToDeviceGallery = async (photo) => {
  const name = (photo.storage_path || photo.public_url).split('?')[0];
  const ext = (name.match(/\.([a-z0-9]{2,4})$/i)?.[1] || (isVideoPhoto(photo) ? 'mp4' : 'jpg')).toLowerCase();
  const file = FileSystem.cacheDirectory + 'alboom_' + photo.id + '.' + ext;
  try {
    const { status } = await FileSystem.downloadAsync(photo.public_url, file);
    if (status !== 200) throw new Error('No se pudo descargar el archivo (' + status + ')');
    await MediaLibrary.saveToLibraryAsync(file);
  } finally {
    FileSystem.deleteAsync(file, { idempotent: true }).catch(() => {});
  }
};
