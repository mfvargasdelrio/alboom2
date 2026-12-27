// ¿Este archivo de la galería es una foto o video TOMADO CON LA CÁMARA del teléfono?
//
// Los caminos automáticos (geofencing, cola de subida, análisis de la galería) solo
// aceptan fotos y videos de cámara: quedan fuera capturas de pantalla, descargas,
// WhatsApp, Instagram y cualquier carpeta que no sea la de cámara.
//
// Señales, en este orden:
//   1. Captura de pantalla (por subtipo, carpeta, álbum o nombre)  → no es de cámara.
//   2. Nombre típico de otra app (WhatsApp, Facebook, etc.)        → no es de cámara.
//   3. Carpeta de origen, si se conoce la ruta real (Android)      → decide.
//      (En iPhone la ruta es siempre DCIM/1xxAPPLE y no distingue nada: pasa al 5.)
//   4. Álbum de origen, si se informa                              → decide.
//   5. Respaldo (iPhone, donde no hay ruta): datos de cámara en el EXIF.
//
// Sin dependencias: se prueba en tests/unit/camera-media.test.cjs.

const VIDEO_RE = /\.(mp4|mov|avi|3gp|webm|mkv|m4v)$/i;

// Capturas y grabaciones de pantalla (carpeta, álbum o nombre de archivo)
const SCREEN_RE = /screen[ _-]?shots?|screen[ _-]?captures?|screen[ _-]?record|scrnshot|capturas?([ _-]de[ _-]pantalla)?|grabaci[oó]n(es)?[ _-]de[ _-]pantalla|^rpreplay/i;

// Nombres que ponen otras apps al guardar en la galería
const OTHER_APP_NAME_RE = /^(img|vid|aud|ptt|stk|doc)-\d{8}-wa\d+|^fb_img_|^received_|^signal-|^telegram|^snapchat|^inshot|^tiktok|^instagram|^twitter|^download/i;

// Álbumes que no son de cámara / que sí lo son (cuando no hay ruta de archivo)
const OTHER_ALBUM_RE = /whatsapp|telegram|instagram|facebook|messenger|snapchat|tiktok|twitter|signal|downloads?|descargas|bluetooth|pinterest/i;
const CAMERA_ALBUM_RE = /^(camera|c[aá]mara|dcim|samsung camera|fotos c[aá]mara)$/i;

// Subcarpeta de DCIM que usa la cámara: "Camera"/"Cámara" (y apps de cámara como
// "OpenCamera"), o un nombre estándar DCF: 3 dígitos + 5 caracteres (100ANDRO, 100MEDIA).
const CAMERA_FOLDER_RE = /camera|c[aá]mara/i;
const DCF_FOLDER_RE = /^\d{3}[a-z0-9_]{5}$/i;
// En iPhone toda la fototeca vive en DCIM/1xxAPPLE, también lo guardado desde otras
// apps: ahí la carpeta no sirve como señal, así que se ignora y decide el EXIF.
const APPLE_LIBRARY_FOLDER_RE = /^\d{3}apple$/i;

const safeDecode = (s) => { try { return decodeURIComponent(s); } catch (_) { return s; } };

// Carpetas de la ruta real del archivo, sin el nombre: ['storage','emulated','0','DCIM','Camera'].
// Devuelve null si la URI no es una ruta de archivo (iPhone usa ph://; algunas apps, content://).
export const getSourceFolders = (uri) => {
  if (typeof uri !== 'string' || uri === '') return null;
  const m = uri.match(/^(?:file:\/\/)?(\/.*)$/);
  if (!m) return null;
  const parts = safeDecode(m[1]).split('/').filter(Boolean);
  parts.pop();
  return parts;
};

// La carpeta de cámara es DCIM (directo) o su subcarpeta de cámara. Todo lo demás no lo es:
// DCIM/Screenshots, DCIM/Facebook, Pictures/…, Download/…, WhatsApp/…
export const isCameraFolder = (folders) => {
  if (!Array.isArray(folders)) return false;
  const i = folders.findIndex((f) => String(f).toLowerCase() === 'dcim');
  if (i === -1) return false;
  const sub = folders[i + 1];
  if (sub === undefined) return true;
  return CAMERA_FOLDER_RE.test(sub) || DCF_FOLDER_RE.test(sub);
};

// ¿El EXIF trae datos que solo escribe una cámara? (formato Android y formato iPhone)
export const hasCameraExif = (exif) => {
  if (!exif || typeof exif !== 'object') return false;
  const tiff = exif['{TIFF}'] || {};
  const inner = exif['{Exif}'] || {};
  const has = (v) => v !== undefined && v !== null && v !== '' && v !== 0;
  return [
    exif.Make, exif.Model, exif.LensModel, exif.FocalLength, exif.FNumber,
    exif.ExposureTime, exif.ISOSpeedRatings, exif.ISO,
    tiff.Make, tiff.Model,
    inner.LensModel, inner.FocalLength, inner.FNumber, inner.ExposureTime, inner.ISOSpeedRatings,
  ].some(has);
};

// Clasifica un archivo de la galería. Acepta un asset de expo-media-library, el resultado
// de getAssetInfoAsync o una fila de la cola; usa los campos que encuentre:
//   uri / localUri, filename, mediaType, mediaSubtypes, albumTitle, exif.
// Devuelve { verdict, screenshot, reason }:
//   verdict 'camera'  → tomado con la cámara
//   verdict 'other'   → captura, descarga, otra app u otra carpeta
//   verdict 'unknown' → no hay ruta ni álbum y todavía no se leyó el EXIF (pasa `exif`)
export const classifyMedia = (input) => {
  const it = input || {};
  const uri = String(it.localUri || it.uri || it.asset_uri || '');
  const filename = String(it.filename || it.fileName || it.file_name || (uri ? safeDecode(uri).split('/').pop() : '') || '');
  const subtypes = Array.isArray(it.mediaSubtypes) ? it.mediaSubtypes.map((s) => String(s).toLowerCase()) : [];
  const isVideo = String(it.mediaType || it.media_type || '').toLowerCase().includes('video') || VIDEO_RE.test(filename);
  const rawFolders = getSourceFolders(uri);
  const inAppleLibrary = !!rawFolders && rawFolders.some(
    (f, i) => String(f).toLowerCase() === 'dcim' && APPLE_LIBRARY_FOLDER_RE.test(String(rawFolders[i + 1] || ''))
  );
  const folders = inAppleLibrary ? null : rawFolders;
  const albumTitle = String(it.albumTitle || '').trim();

  const inScreenFolder = !!folders && folders.slice(-2).some((f) => SCREEN_RE.test(f));
  if (subtypes.includes('screenshot') || inScreenFolder || SCREEN_RE.test(albumTitle) || SCREEN_RE.test(filename)) {
    return { verdict: 'other', screenshot: true, reason: 'captura de pantalla' };
  }
  if (OTHER_APP_NAME_RE.test(filename)) {
    return { verdict: 'other', screenshot: false, reason: 'archivo de otra app' };
  }
  if (folders) {
    return isCameraFolder(folders)
      ? { verdict: 'camera', screenshot: false, reason: 'carpeta de cámara' }
      : { verdict: 'other', screenshot: false, reason: 'carpeta: ' + (folders[folders.length - 1] || '/') };
  }
  if (albumTitle) {
    if (OTHER_ALBUM_RE.test(albumTitle)) return { verdict: 'other', screenshot: false, reason: 'álbum: ' + albumTitle };
    if (CAMERA_ALBUM_RE.test(albumTitle)) return { verdict: 'camera', screenshot: false, reason: 'álbum de cámara' };
  }
  // Sin ruta ni álbum (iPhone): el respaldo es el EXIF. Los videos no traen EXIF.
  if (isVideo) return { verdict: 'camera', screenshot: false, reason: 'video sin otra señal' };
  if (it.exif === undefined) return { verdict: 'unknown', screenshot: false, reason: 'falta leer el EXIF' };
  return hasCameraExif(it.exif)
    ? { verdict: 'camera', screenshot: false, reason: 'EXIF de cámara' }
    : { verdict: 'other', screenshot: false, reason: 'sin datos de cámara en el EXIF' };
};

// Regla de los caminos automáticos: solo se sube lo que con certeza es de cámara.
export const isCameraMedia = (input) => classifyMedia(input).verdict === 'camera';
