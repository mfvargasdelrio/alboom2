/**
 * album-web — Supabase Edge Function (Deno)
 *
 * Lo que ve en la web quien recibe un link de invitación, sin tener cuenta.
 * El link es la invitación: lleva un código (uuid) que no se puede adivinar y que el
 * dueño puede cambiar o apagar; el identificador del álbum no sirve aquí.
 *
 * - Es SOLO LECTURA y responde por un único álbum: el del link. No lista álbumes.
 * - No cambia el RLS ni las reglas de Storage: el bucket sigue privado y las fotos
 *   salen con enlaces firmados que vencen en una hora.
 * - No entrega correos, identificadores de personas, ubicaciones ni rutas de archivos.
 * - Un álbum con clave no entrega nada (ni su nombre) hasta recibir la correcta.
 *
 * POST /functions/v1/album-web
 *   { codigo, clave?, desde? }  → álbum y una página de fotos
 *   { codigo, clave?, foto }    → una foto con sus reacciones y comentarios
 *
 * Se publica SIN verificación de JWT ("Verify JWT" apagado): quien mira no tiene sesión.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';

const PAGE_SIZE = 30;
const SIGNED_SECONDS = 3600;
const BUCKET = 'alubum-photos';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });

// Nombre del archivo al descargar: sin el número que se agrega al subir
const downloadName = (photo) => {
  const stored = photo.file_name || String(photo.storage_path).split('/').pop();
  return stored.replace(/^\d{13}_/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim() || 'foto.jpg';
};

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const PHOTO_COLUMNS = 'id, storage_path, file_name, media_type, uploaded_by';

// Aquí se firma con permisos de servidor: solo archivos de la carpeta de quien subió la
// foto. Así nadie obtiene un archivo ajeno registrando una foto con una ruta falsa.
const ownFile = (photo) => String(photo.storage_path).split('/')[1] === photo.uploaded_by;

const toPhoto = (photo, url) => ({
  id: photo.id,
  url,
  video: photo.media_type === 'video' || /\.(mp4|mov|avi|3gp|webm|mkv|m4v)$/i.test(photo.storage_path),
});

const albumPage = async (db, album, from) => {
  const { data, count, error } = await db.from('photos')
    .select(PHOTO_COLUMNS, { count: 'exact' })
    .eq('album_id', album.id).not('storage_path', 'is', null)
    .order('taken_at', { ascending: false }).order('id')
    .range(from, from + PAGE_SIZE - 1);
  // PGRST103: se pidió una página más allá del final
  if (error && error.code !== 'PGRST103') throw error;
  const rows = data || [];
  const valid = rows.filter(ownFile);
  const signed = valid.length === 0 ? [] : must(await db.storage.from(BUCKET)
    .createSignedUrls(valid.map((p) => p.storage_path), SIGNED_SECONDS));
  const urls = new Map(signed.map((s) => [s.path, s.signedUrl]));
  return {
    nombre: album.name || 'Álbum',
    emoji: album.emoji || '📸',
    descargas: album.allow_download !== false,
    invitados: !album.is_locked, // la base no acepta invitados en un álbum con clave
    total: count || 0,
    siguiente: rows.length === PAGE_SIZE ? from + PAGE_SIZE : null,
    fotos: valid.filter((p) => urls.get(p.storage_path)).map((p) => toPhoto(p, urls.get(p.storage_path))),
  };
};

const onePhoto = async (db, album, photoId) => {
  // Se busca por foto Y álbum: el link de un álbum no abre fotos de otro
  const photo = must(await db.from('photos').select(PHOTO_COLUMNS)
    .eq('id', photoId).eq('album_id', album.id).not('storage_path', 'is', null).maybeSingle());
  if (!photo || !ownFile(photo)) return null;

  const files = db.storage.from(BUCKET);
  const [view, download, likes, comments] = await Promise.all([
    files.createSignedUrl(photo.storage_path, SIGNED_SECONDS),
    album.allow_download === false ? null
      : files.createSignedUrl(photo.storage_path, SIGNED_SECONDS, { download: downloadName(photo) }),
    db.from('photo_likes').select('reaction_type').eq('photo_id', photo.id),
    db.from('photo_comments').select('id, user_id, text, created_at').eq('photo_id', photo.id)
      .order('created_at', { ascending: true }).limit(200),
  ]);

  const reacciones = {};
  for (const like of must(likes)) {
    const emoji = like.reaction_type || '❤️';
    reacciones[emoji] = (reacciones[emoji] || 0) + 1;
  }
  const authors = [...new Set(must(comments).map((c) => c.user_id))];
  const profiles = authors.length === 0 ? [] : must(await db.from('profiles').select('id, full_name').in('id', authors));
  const names = new Map(profiles.map((p) => [p.id, p.full_name]));

  return {
    ...toPhoto(photo, must(view).signedUrl),
    descarga: download && must(download).signedUrl,
    reacciones,
    comentarios: comments.data.map((c) => ({ id: c.id, nombre: names.get(c.user_id) || 'Invitado', texto: c.text, fecha: c.created_at })),
  };
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply(405, { error: 'metodo' });

  try {
    const body = await req.json().catch(() => null);
    if (!body || !UUID.test(body.codigo)) return reply(404, { error: 'no_existe' });

    const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const invite = must(await db.from('album_invites').select('album_id, enabled').eq('code', body.codigo).maybeSingle());
    if (!invite || !invite.enabled) return reply(404, { error: 'no_existe' });
    const album = must(await db.from('albums')
      .select('id, name, emoji, is_locked, allow_download').eq('id', invite.album_id).maybeSingle());
    if (!album) return reply(404, { error: 'no_existe' });

    if (album.is_locked) {
      if (typeof body.clave !== 'string' || !body.clave || body.clave.length > 200) return reply(401, { error: 'clave' });
      const result = must(await db.rpc('check_web_album_key', { p_album: album.id, p_password: body.clave }));
      if (result === 'espera') return reply(429, { error: 'espera' });
      if (result !== 'ok') return reply(401, { error: 'clave_incorrecta' });
    }

    if (body.foto !== undefined) {
      const photo = UUID.test(body.foto) ? await onePhoto(db, album, body.foto) : null;
      return photo ? reply(200, photo) : reply(404, { error: 'no_existe' });
    }
    const from = Number.isInteger(body.desde) && body.desde > 0 ? body.desde : 0;
    return reply(200, await albumPage(db, album, from));
  } catch (e) {
    console.error('album-web', e);
    return reply(500, { error: 'servidor' });
  }
});
