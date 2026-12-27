/** Detecta si una URL o filename corresponde a un video */
export const isVideoFile = (urlOrName) => /\.(mp4|mov|avi|3gp|webm|mkv)/i.test(urlOrName || '');

/** Iniciales de un nombre o email: "Juan Pérez" -> "JP" */
export const getInitials = (nameOrEmail, fallbackEmail) => {
  const src = nameOrEmail || fallbackEmail || '?';
  return src.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
};

/** Fecha corta: Date | ISO string -> "12 ene 2024" */
export const fmtDate = (val) => {
  if (!val) return '';
  return new Date(val).toLocaleDateString('es-CL', {day: 'numeric', month: 'short', year: 'numeric'});
};

/** Fecha + hora larga -> "12 de enero de 2024, 15:30" */
export const fmtDateTime = (val) => {
  if (!val) return '';
  return new Date(val).toLocaleDateString('es-CL', {day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'});
};

/** Tiempo relativo enriquecido: "ahora", "5 min", "2 h", "Ayer", "lun 14 ene", "14 ene" */
export const fmtRelative = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1)  return 'ahora';
  if (diffMin < 60) return diffMin + ' min';
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24)   return diffH + ' h';
  const diffD = Math.floor(diffH / 24);
  if (diffD === 1)  return 'Ayer';
  if (diffD < 7)    return d.toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' });
  return d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' });
};

// Formatea bytes a string legible (KB / MB)
export const formatBytes = (bytes) => {
  if (!bytes || bytes === 0) return '0 KB';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

// Radio de una zona, siempre con el mismo criterio en toda la app:
// metros bajo 1 km y kilómetros desde 1 km → "500 m", "1 km", "1,5 km" (nunca "0.5 km").
export const formatRadiusKm = (km) => {
  const n = Number(km) || 0;
  if (n < 1) return Math.round(n * 1000) + ' m';
  return String(+n.toFixed(1)).replace('.', ',') + ' km';
};
