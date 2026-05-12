export const STORE_LINKS = {
  android: 'https://play.google.com/store/apps/details?id=com.marcelov77.alubum4',
  ios:     'https://apps.apple.com/app/alboom/id6744942741',
};

export const buildInviteMessage = (albumName, inviteLink) =>
  `¡Te invito al álbum "${albumName}" en alboom 📸!\n\n` +
  `Para unirte toca este link:\n${inviteLink}\n\n` +
  `¿No tienes la app? Descárgala gratis:\n` +
  `🤖 Android: ${STORE_LINKS.android}\n` +
  `🍎 iPhone: ${STORE_LINKS.ios}`;
