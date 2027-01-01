import { supabase } from '../../supabase';

export const FREE_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB del plan Gratis

// Bytes de las fotos de los álbumes que creó esta persona, sumados en la base. null si no se
// sabe (sin conexión, o falta propuestas/avisos_y_espacio.sql): entonces no se muestra un número.
export const loadUsedBytes = async () => {
  const { data, error } = await supabase.rpc('my_storage_used');
  return error || data == null ? null : Number(data);
};
