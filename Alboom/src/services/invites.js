// Link de invitación de un álbum. Lleva un código propio (no el identificador del álbum),
// así que se puede cambiar o apagar: el link anterior deja de servir al instante.
// Reglas en la base: supabase/migrations/20261230000000_close_photo_access.sql
import React from 'react';
import { supabase } from '../../supabase';
import { buildJoinUrl } from '../config/links';

// state: 'loading' | 'ready' | 'error' | 'denied' (no puede invitar a este álbum)
export const inviteFrom = ({ data, error }) => {
  if (error) return { state: 'error', enabled: false, link: null };
  const row = data?.[0];
  if (!row) return { state: 'denied', enabled: false, link: null };
  return { state: 'ready', enabled: row.enabled, link: row.enabled ? buildJoinUrl(row.code) : null };
};

export const useInvite = (albumId) => {
  const [invite, setInvite] = React.useState({ state: 'loading', enabled: false, link: null });
  const load = React.useCallback(async () => {
    if (!albumId) return;
    setInvite({ state: 'loading', enabled: false, link: null });
    setInvite(inviteFrom(await supabase.rpc('get_invite_code', { p_album: albumId })));
  }, [albumId]);
  React.useEffect(() => { load(); }, [load]);

  // Crea un link nuevo (enabled) o lo apaga. Devuelve true si quedó guardado.
  const reset = async (enabled) => {
    const next = inviteFrom(await supabase.rpc('reset_invite_code', { p_album: albumId, p_enabled: enabled }));
    if (next.state !== 'ready') return false;
    setInvite(next);
    return true;
  };
  return { ...invite, load, reset };
};
