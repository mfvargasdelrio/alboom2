import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { deleteAsync, getInfoAsync } from 'expo-file-system/legacy';

// maxSide: lado más largo en píxeles. minBytes y maxBytes: el peso buscado; la misma compresión
// da pesos hasta 4 veces distintos según la foto, así que se ajusta en cada una.
// web/logic.js tiene una copia (la revisa una prueba).
export const COMPRESS_PRESETS = {
  alta:  { compress: 0.85, maxSide: 4000, minBytes: 2000000, maxBytes: 3000000 },
  media: { compress: 0.80, maxSide: 2560, minBytes: 600000, maxBytes: 1000000 },
  baja:  { compress: 0.50, maxSide: 1067 },
};
const LOWEST = 0.5, HIGHEST = 0.95, MAX_TRIES = 5;

// Las más chicas ya perdieron calidad antes (WhatsApp, redes): subirles el peso no la recupera
export const isCameraSize = (longest) => longest >= 2400;

// Una foto negra o de un solo color casi no pesa. Guardarla en grande no aporta nada, y
// chica la sigue reconociendo looksBlank (slideshow).
export const isFlat = (bytes, width, height) => bytes < width * height * 0.01;

// Busca la compresión que deja la foto dentro del peso. encode(q) devuelve { size, ... }.
// canRaise: si se puede subir la calidad cuando pesa menos de lo buscado.
export const fitWeight = async (encode, { compress, minBytes, maxBytes }, canRaise, first) => {
  let low = LOWEST, high = HIGHEST, quality = compress, triedHigh = false, best = null;
  for (let i = 0; i < MAX_TRIES; i++) {
    const result = i === 0 && first ? first : await encode(quality);
    if (maxBytes && result.size > maxBytes) {
      if (!best) best = result;                                         // por si ninguna cabe
      else if (best.size > maxBytes && result.size < best.size) best = result;
      if (quality <= LOWEST) break;
      high = quality; triedHigh = true;
    } else {
      if (!best || best.size > maxBytes || result.size > best.size) best = result;
      if (!minBytes || result.size >= minBytes || !canRaise || quality >= HIGHEST) break;
      low = quality;
    }
    quality = !triedHigh ? HIGHEST : i === MAX_TRIES - 2 && best.size > maxBytes ? LOWEST : (low + high) / 2;
  }
  return best;
};

// Devuelve la URI comprimida. Si falla, devuelve la original sin romper el flujo.
export const compressImage = async (uri, preset = 'media') => {
  const target = COMPRESS_PRESETS[preset] || COMPRESS_PRESETS.media;
  const refs = [], files = [];
  const keep = (ref) => { refs.push(ref); return ref; };
  let chosen = null;
  try {
    // El tamaño se lee de la imagen abierta: el que informa la galería puede venir girado
    const context = keep(ImageManipulator.manipulate(uri));
    const full = keep(await context.renderAsync());
    const longest = Math.max(full.width, full.height);
    const shrink = async (side) => (longest <= side ? full
      : keep(await context.resize(full.width >= full.height ? { width: side } : { height: side }).renderAsync()));
    const save = async (image, compress) => {
      const file = await image.saveAsync({ compress, format: SaveFormat.JPEG });
      files.push(file.uri);
      return { uri: file.uri, size: (await getInfoAsync(file.uri)).size || 0 };
    };

    const image = await shrink(target.maxSide);
    const first = await save(image, target.compress);
    if (target.minBytes && isFlat(first.size, image.width, image.height)) {
      chosen = (await save(await shrink(1280), 0.72)).uri;
    } else {
      chosen = (await fitWeight((q) => save(image, q), target, isCameraSize(longest), first)).uri;
    }
    return chosen;
  } catch (e) {
    console.log('compressImage error:', e.message);
    chosen = files[0] || uri; // lo que se alcanzó a comprimir, o el original
    return chosen;
  } finally {
    refs.forEach((r) => { try { r.release(); } catch (_) {} });
    files.forEach((f) => { if (f !== chosen) deleteAsync(f, { idempotent: true }).catch(() => {}); });
  }
};

// La foto comprimida, lista para subir. No deja copias en el teléfono.
export const compressedBuffer = async (uri, preset) => {
  const file = await compressImage(uri, preset);
  try {
    return await fetch(file).then((r) => r.arrayBuffer());
  } finally {
    if (file !== uri) deleteAsync(file, { idempotent: true }).catch(() => {});
  }
};
