export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB por foto
export const MAX_INPUT_LENGTH    = { name: 80, comment: 500, bio: 200, search: 100 };
export const UUID_REGEX          = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/heic', 'image/webp'];

// Limpia y acota texto de entrada
export const sanitizeText = (str, field = 'name') => {
  if (typeof str !== 'string') return '';
  return str
    .trim()
    .replace(/[\u0000-\u001F\u007F]/g, '') // quitar caracteres de control
    .slice(0, MAX_INPUT_LENGTH[field] || 200);
};

// Valida que un ID sea UUID valido (evita inyeccion en queries)
export const isValidUUID = (id) => typeof id === 'string' && UUID_REGEX.test(id);

// Valida tamano y tipo de archivo antes de subir
export const validateImageBuffer = (arrayBuffer, mimeType = 'image/jpeg') => {
  if (!arrayBuffer || arrayBuffer.byteLength === 0) {
    return 'El archivo está vacío.';
  }
  if (arrayBuffer.byteLength > MAX_FILE_SIZE_BYTES) {
    return 'La foto supera el límite de 20 MB.';
  }
  if (!ALLOWED_IMAGE_TYPES.includes(mimeType)) {
    return 'Tipo de archivo no permitido.';
  }
  return null; // sin error
};

// Valida URL de deep link para evitar open redirect / inyeccion
export const validateDeepLinkId = (rawId) => {
  if (!rawId || typeof rawId !== 'string') return null;
  const clean = rawId.trim().replace(/[^a-zA-Z0-9\-]/g, '');
  return clean.length > 0 ? clean : null;
};
