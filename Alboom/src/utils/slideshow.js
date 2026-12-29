import { isVideoFile } from './format';

// Una foto completamente negra (o de un solo color) casi no pesa: 14 KB en vez de los 60 KB
// o más de cualquier otra. Las imágenes chicas pesan poco sin estar vacías, así que no cuentan.
export const looksBlank = (photo) =>
  Math.max(photo?.width || 0, photo?.height || 0) >= 1000 && photo.file_size > 0 && photo.file_size < 20 * 1024;

// Lo que el slideshow puede mostrar: ni videos, ni fotos negras, ni las que no cargaron
export const slidesOf = (photos, failed = []) => photos.filter((p) =>
  !!(p.storage_path || p.public_url) && p.media_type !== 'video' &&
  !isVideoFile(p.storage_path || p.public_url) && !looksBlank(p) && !failed.includes(p.id));
