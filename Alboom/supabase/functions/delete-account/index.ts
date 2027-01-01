/**
 * delete-account — Supabase Edge Function (Deno). SIN ACTIVAR.
 *
 * Elimina para siempre la cuenta de quien llama.
 *   1. La base anota los archivos y borra la cuenta y sus datos, todo o nada
 *      (propuestas/eliminar_cuenta.sql, que hay que ejecutar antes).
 *   2. Solo si eso resultó, se borran los archivos. Si falla antes, las fotos siguen ahí.
 *
 * Al activarla, el botón vuelve a Perfil. La confirmación tiene que decir que se borran sus
 * álbumes completos, también las fotos que subieron otras personas.
 *
 * POST /functions/v1/delete-account
 * Auth: Bearer <user_jwt>
 */

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  try {
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return reply(401, { error: 'Missing Authorization header' });

    // Se elimina la cuenta de la sesión: nunca una que venga en el mensaje
    const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await asCaller.auth.getUser();
    if (authError || !user) return reply(401, { error: 'Unauthorized' });

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
    const { data: paths, error } = await admin.rpc('delete_account', { p_user: user.id });
    if (error) throw error;

    // Desde aquí la cuenta ya no existe. Un archivo que no se pueda borrar queda sin dueño ni
    // acceso desde la app: se anota en el registro y no cambia la respuesta.
    const files: string[] = paths ?? [];
    let left = 0;
    for (let i = 0; i < files.length; i += 100) {
      const group = files.slice(i, i + 100);
      const removed = await admin.storage.from('alubum-photos').remove(group).catch((e: unknown) => ({ error: e }));
      if (removed.error) {
        left += group.length;
        console.error('delete-account: archivos sin borrar', group);
      }
    }
    await admin.storage.from('avatars').remove([`${user.id}_avatar.jpg`]).catch(() => {});

    return reply(200, { success: true, files_left: left });
  } catch (err) {
    console.error('delete-account error:', err);
    return reply(500, { error: 'No se pudo eliminar la cuenta.' });
  }
});
