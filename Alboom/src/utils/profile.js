// Textos y cuentas de Perfil.

// Zonas de un álbum (fila de `albums`): las de su lista; si solo tiene un punto, una.
export const zoneCountOf = (row) => {
  let zones = row.zones;
  if (typeof zones === 'string') { try { zones = JSON.parse(zones); } catch (_) { zones = null; } }
  if (Array.isArray(zones) && zones.length > 0) return zones.length;
  return row.lat != null ? 1 : 0;
};

// settings: fila de notification_settings, o null si nunca guardó ajustes (todo encendido)
export const noticesLabel = (settings) => {
  if (settings?.push_enabled === false) return 'Desactivadas';
  const all = ['new_photos', 'comments', 'new_collaborators'].every((k) => settings?.[k] !== false);
  return all ? 'Activadas' : 'Personalizado';
};
