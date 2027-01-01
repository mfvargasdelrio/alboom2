-- SIN EJECUTAR. Supabase → SQL Editor → pegar todo → Run. Se puede repetir.
--
-- Agrega dos funciones que solo leen. No cambia tablas, reglas ni datos.
-- Mientras no estén, la app avisa a todos y muestra "5 GB gratis".
-- Para deshacerlo: las dos líneas del final.
begin;

-- ── 1. A quién avisar en un álbum ───────────────────────────────────────────
-- p_kind: 'new_photo', 'comment', 'new_collaborator' o 'like' (las reacciones no tienen
-- interruptor). p_push = false: a quién crearle la fila en Avisos; true: a quién, además,
-- mandarle el push. Devuelve solo ids, sin quien llama. Si quien llama no es del álbum,
-- no devuelve nada. Quien no guardó ajustes recibe todo.
create or replace function public.notice_recipients(p_album uuid, p_kind text, p_push boolean default false)
returns setof uuid
language sql stable security definer set search_path = public
as $$
  with people as (
    select a.owner_id as id from public.albums a where a.id = p_album
    union
    select c.user_id from public.album_collaborators c where c.album_id = p_album
  )
  select p.id
  from people p
  left join public.notification_settings s on s.user_id = p.id
  where p.id <> auth.uid()
    and exists (select 1 from people me where me.id = auth.uid())
    and case p_kind
          when 'new_photo' then coalesce(s.new_photos, true)
          when 'comment' then coalesce(s.comments, true)
          when 'new_collaborator' then coalesce(s.new_collaborators, true)
          else true
        end
    and (not coalesce(p_push, false) or coalesce(s.push_enabled, true));
$$;

-- ── 2. Espacio usado por quien llama ────────────────────────────────────────
-- Bytes de todas las fotos de los álbumes que creó, también las que subieron otros ahí.
create or replace function public.my_storage_used()
returns bigint
language sql stable security definer set search_path = public
as $$
  select coalesce(sum(p.file_size), 0)::bigint
  from public.photos p
  join public.albums a on a.id = p.album_id
  where a.owner_id = auth.uid();
$$;

revoke all on function public.notice_recipients(uuid, text, boolean), public.my_storage_used() from public, anon;
grant execute on function public.notice_recipients(uuid, text, boolean), public.my_storage_used() to authenticated;

commit;

notify pgrst, 'reload schema';

-- drop function if exists public.notice_recipients(uuid, text, boolean);
-- drop function if exists public.my_storage_used();
