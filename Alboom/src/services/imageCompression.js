import * as ImageManipulator from 'expo-image-manipulator';

// Presets: alta (mejor calidad), media (balance), baja (minimo peso)
export const COMPRESS_PRESETS = {
  alta:  { compress: 0.85, maxWidth: 1920 },
  media: { compress: 0.72, maxWidth: 1280 },
  baja:  { compress: 0.50, maxWidth:  800 },
};

// Devuelve la URI comprimida. Si falla, devuelve la original sin romper el flujo.
export const compressImage = async (uri, originalWidth, preset = 'media') => {
  const { compress, maxWidth } = COMPRESS_PRESETS[preset] || COMPRESS_PRESETS.media;
  const actions = [];
  // Solo redimensionar si la imagen es mas ancha que el limite del preset
  if (originalWidth && originalWidth > maxWidth) {
    actions.push({ resize: { width: maxWidth } });
  }
  try {
    const result = await ImageManipulator.manipulateAsync(
      uri,
      actions,
      { compress, format: ImageManipulator.SaveFormat.JPEG }
    );
    return result.uri;
  } catch (e) {
    console.log('compressImage error:', e.message);
    return uri; // fallback: sube el original
  }
};
