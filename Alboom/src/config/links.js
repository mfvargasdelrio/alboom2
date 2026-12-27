export const STORE_LINKS = {
  android: 'https://play.google.com/store/apps/details?id=app.alboom',
  // ⚠️ Este id NO es válido: no corresponde a esta app. Reemplazarlo al publicar en App Store.
  ios:     'https://apps.apple.com/app/alboom/id6744942741',
};

// La app aún NO está publicada en las tiendas: con false, los mensajes y la página
// de invitación no muestran links de tienda.
// Al publicarla: poner los links reales en STORE_LINKS (el id de iOS actual NO
// corresponde a esta app) y cambiar esto a true; hacer lo mismo en
// landing/assets/stores.js y volver a poner los enlaces en landing/index.html.
export const STORES_PUBLISHED = false;

// Correo de contacto que muestra la app (soporte y privacidad).
// Es PROVISIONAL: cuando haya dominio propio, se cambia aquí y en ningún otro lugar.
export const SUPPORT_EMAIL = 'mfvargasdelrio@gmail.com';

// Dominios que sirven la página de invitación (Android App Links / iOS Universal Links).
// El PRIMERO es el que la app comparte; los demás se siguen aceptando para que
// los links ya enviados no se rompan.
// Para cambiar de dominio: agregar el nuevo AL PRINCIPIO (sin borrar el anterior)
// y sumarlo también en app.json (android.intentFilters + ios.associatedDomains).
// tests/unit/links.test.cjs falla si app.json y esta lista no coinciden.
export const JOIN_HOSTS = ['alboom.pages.dev'];

export const JOIN_URL_BASE = `https://${JOIN_HOSTS[0]}/join/`;

// Único lugar donde se arma el link de invitación que se MUESTRA o COMPARTE.
// albums.invite_link sigue guardando `alubum://join/<uuid>` (compatibilidad con
// links antiguos); parseJoinUrl acepta ambos formatos.
export const buildJoinUrl = (albumId) => `${JOIN_URL_BASE}${albumId || ''}`;

// Extrae el id de un link de la app del tipo `kind` ('join' o 'photo'), o null.
// Acepta alubum://<kind>/<id>, alboom://<kind>/<id> y https://<JOIN_HOSTS>/<kind>/<id>.
const parseAppUrl = (kind, url) => {
  if (typeof url !== 'string') return null;
  const hosts = JOIN_HOSTS.map((h) => h.replace(/\./g, '\\.')).join('|');
  const m = url.match(new RegExp(`^(?:alubum://${kind}/|alboom://${kind}/|https://(?:${hosts})/${kind}/)([^?#]+)`, 'i'));
  if (!m) return null;
  return m[1].replace(/\/+$/, '').trim() || null;
};

// Devuelve el id de un link de invitación, o null si la URL no es una invitación.
export const parseJoinUrl = (url) => parseAppUrl('join', url);

// La página web de invitación agrega ?unirme=1 cuando la persona ya tocó "Unirme y
// subir fotos": la app entra directo, sin volver a preguntar. Solo con el esquema de
// la app; un link https abierto en la app sigue preguntando.
export const choseToJoin = (url) => /^(alubum|alboom):\/\/join\/[^?#]+\?unirme=1$/i.test(url || '');

// Link de una foto que se MUESTRA o COMPARTE: https://<dominio>/photo/<uuid>.
// Solo la puede abrir quien ya tiene acceso al álbum; lo decide el RLS de la base
// de datos (según las migraciones del repo: los miembros y, si el álbum es público,
// cualquier usuario con sesión).
export const buildPhotoUrl = (photoId) => `https://${JOIN_HOSTS[0]}/photo/${photoId || ''}`;

// Devuelve el id de un link de foto, o null si la URL no es de una foto.
export const parsePhotoUrl = (url) => parseAppUrl('photo', url);

// Con STORES_PUBLISHED en false el mensaje termina en el link de invitación.
export const buildInviteMessage = (albumName, inviteLink) =>
  `¡Te invito al álbum "${albumName}" en alboom 📸!\n\n` +
  `Para unirte toca este link:\n${inviteLink}` +
  (STORES_PUBLISHED
    ? `\n\n¿No tienes la app? Descárgala gratis:\n` +
      `🤖 Android: ${STORE_LINKS.android}\n` +
      `🍎 iPhone: ${STORE_LINKS.ios}`
    : '');
