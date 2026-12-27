/**
 * delete-account — Supabase Edge Function (Deno)
 *
 * Elimina permanentemente la cuenta del usuario autenticado:
 *   1. Archivos de Storage (fotos de álbumes + avatar)
 *   2. Registros en la base de datos (photos, albums, collaborators, notifications, push_tokens, profiles)
 *   3. Usuario en Supabase Auth (via admin API)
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

serve(async (req) => {
  // Preflight CORS
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    // ── 1. Verificar JWT del llamante ──────────────────────────────────────────
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUser = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: authError } = await supabaseUser.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ── 2. Cliente admin con service-role ─────────────────────────────────────
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    );

    // ── 3. Eliminar archivos de Storage — álbumes del usuario ─────────────────
    const { data: ownedAlbums } = await supabaseAdmin
      .from('albums')
      .select('id')
      .eq('owner_id', user.id);

    if (ownedAlbums && ownedAlbums.length > 0) {
      for (const album of ownedAlbums) {
        try {
          const { data: folders } = await supabaseAdmin.storage
            .from('alubum-photos')
            .list(album.id);
          if (folders && folders.length > 0) {
            for (const folder of folders) {
              const { data: files } = await supabaseAdmin.storage
                .from('alubum-photos')
                .list(`${album.id}/${folder.name}`);
              if (files && files.length > 0) {
                const paths = files.map((f: { name: string }) => `${album.id}/${folder.name}/${f.name}`);
                await supabaseAdmin.storage.from('alubum-photos').remove(paths);
              }
            }
          }
        } catch (_) { /* continuar aunque falle un álbum */ }
      }
    }

    // ── 4. Eliminar avatar del Storage ────────────────────────────────────────
    await supabaseAdmin.storage
      .from('avatars')
      .remove([`${user.id}_avatar.jpg`])
      .catch(() => {});

    // ── 5. Eliminar registros en la BD ────────────────────────────────────────
    const ownedAlbumIds = (ownedAlbums || []).map((a: { id: string }) => a.id);

    if (ownedAlbumIds.length > 0) {
      await supabaseAdmin.from('photos').delete().in('album_id', ownedAlbumIds).catch(() => {});
      await supabaseAdmin.from('album_collaborators').delete().in('album_id', ownedAlbumIds).catch(() => {});
      await supabaseAdmin.from('notifications').delete().in('album_id', ownedAlbumIds).catch(() => {});
      await supabaseAdmin.from('albums').delete().in('id', ownedAlbumIds).catch(() => {});
    }

    // Registros del usuario en otros álbumes
    await supabaseAdmin.from('photos').delete().eq('uploaded_by', user.id).catch(() => {});
    await supabaseAdmin.from('album_collaborators').delete().eq('user_id', user.id).catch(() => {});
    await supabaseAdmin.from('notifications').delete().eq('user_id', user.id).catch(() => {});
    await supabaseAdmin.from('push_tokens').delete().eq('user_id', user.id).catch(() => {});
    await supabaseAdmin.from('profiles').delete().eq('id', user.id).catch(() => {});

    // ── 6. Eliminar el usuario de Supabase Auth ───────────────────────────────
    const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(user.id);
    if (deleteError) throw deleteError;

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('delete-account error:', err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
