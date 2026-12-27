-- ===========================================================================
-- Quién puede llegar a las fotos: solo miembros, o quien tenga el link VIGENTE.
--
-- Cómo ejecutarlo: Supabase → SQL Editor → pegar todo → Run. Se puede repetir.
-- Si algo falla no queda nada a medias. Al final, todas las filas deben decir "ok".
-- Requiere 20261228000000_auto_upload_queue_and_album_lock.sql (ya aplicado).
--
-- Qué cambia:
--  1. El link de invitación usa un código propio, que se puede cambiar o apagar.
--     ⚠️ Los links enviados antes dejan de servir. Quien ya es miembro sigue adentro.
--  2. Quitar a alguien del álbum cambia el link: no puede volver con el antiguo.
--  3. Se acaba el álbum "Público" (cualquier cuenta veía las fotos): pasan a privados.
--  4. Nadie se agrega solo a un álbum: se entra con el link o porque te agregan.
--
-- Las reglas nuevas son RESTRICTIVE: se exigen ADEMÁS de las que ya existen, así que
-- solo pueden cerrar accesos, nunca abrirlos. No se borra ninguna regla anterior.
-- ===========================================================================

begin;

-- ── 1. Mis álbumes: soy dueño o miembro ─────────────────────────────────────
create or replace function public.my_album_ids()
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select id from public.albums where owner_id = auth.uid()
  union
  select album_id from public.album_collaborators where user_id = auth.uid();
$$;

-- ¿Puedo invitar? El dueño siempre; un miembro que sube fotos, si el dueño lo permite.
create or replace function public.can_invite_people(p_album uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.albums a
    where a.id = p_album and not a.is_locked and (
      a.owner_id = auth.uid()
      or (a.allow_collab_invites and exists (
        select 1 from public.album_collaborators c
        where c.album_id = a.id and c.user_id = auth.uid() and coalesce(c.role, 'collab') not in ('view', 'viewer')
      ))
    )
  );
$$;

-- ── 2. Código de invitación ─────────────────────────────────────────────────
create table if not exists public.album_invites (
  album_id uuid primary key references public.albums(id) on delete cascade,
  code uuid not null unique default gen_random_uuid(),
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.album_invites enable row level security;
revoke all on public.album_invites from public, anon, authenticated; -- solo por las funciones
grant select on public.album_invites to service_role;                -- función album-web

create or replace function public.get_invite_code(p_album uuid)
returns table (code uuid, enabled boolean)
language plpgsql security definer set search_path = public
as $$
begin
  if not public.can_invite_people(p_album) then
    return;
  end if;
  insert into public.album_invites (album_id) values (p_album) on conflict (album_id) do nothing;
  return query select i.code, i.enabled from public.album_invites i where i.album_id = p_album;
end;
$$;

-- Cambia el link (el anterior deja de servir) y lo deja encendido o apagado. Solo el dueño.
create or replace function public.reset_invite_code(p_album uuid, p_enabled boolean default true)
returns table (code uuid, enabled boolean)
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.albums a where a.id = p_album and a.owner_id = auth.uid()) then
    raise exception 'Solo quien creó el álbum puede cambiar el link';
  end if;
  return query
  insert into public.album_invites as i (album_id, enabled) values (p_album, coalesce(p_enabled, true))
  on conflict (album_id) do update set code = gen_random_uuid(), enabled = excluded.enabled, updated_at = now()
  returning i.code, i.enabled;
end;
$$;

create or replace function public.renew_invite_on_removal()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and old.user_id <> auth.uid() then
    update public.album_invites set code = gen_random_uuid(), updated_at = now() where album_id = old.album_id;
  end if;
  return old;
end;
$$;
drop trigger if exists renew_invite_on_removal on public.album_collaborators;
create trigger renew_invite_on_removal after delete on public.album_collaborators
  for each row execute function public.renew_invite_on_removal();

-- ── 3. Entrar con el link ───────────────────────────────────────────────────
-- El parámetro conserva su nombre para no romper la app instalada, pero ahora recibe el
-- CÓDIGO del link. El identificador del álbum solo sirve a quien ya es miembro.
create or replace function public.get_album_invite(p_album uuid)
returns table (album_id uuid, album_name text, album_emoji text, is_member boolean)
language sql stable security definer set search_path = public
as $$
  select a.id, a.name::text, a.emoji::text, m.is_member
  from public.albums a
  left join public.album_invites i on i.album_id = a.id and i.code = p_album
  cross join lateral (select a.id in (select public.my_album_ids()) as is_member) m
  where auth.uid() is not null
    and (a.id = p_album or i.code = p_album)
    and (m.is_member or (i.enabled and not a.is_locked));
$$;

create or replace function public.join_album(p_album uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  invite record;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para unirte';
  end if;
  select * into invite from public.get_album_invite(p_album);
  if not found then
    raise exception 'Este link ya no sirve';
  end if;
  if not invite.is_member then -- quien ya es parte conserva su rol
    insert into public.album_collaborators (album_id, user_id, role) values (invite.album_id, auth.uid(), 'collab');
  end if;
end;
$$;

-- ── 4. Sin álbumes abiertos a cualquier cuenta ──────────────────────────────
update public.albums set privacy = 'privado' where privacy = 'publico';

-- ── 5. Reglas que se exigen siempre, además de las existentes ───────────────
alter table public.albums enable row level security;
alter table public.photos enable row level security;
alter table public.album_collaborators enable row level security;
alter table public.photo_comments enable row level security;
alter table public.photo_likes enable row level security;

drop policy if exists only_members_read on public.albums;
create policy only_members_read on public.albums as restrictive for select
  using (owner_id = auth.uid() or id in (select public.my_album_ids()));

-- Quien se va de un álbum conserva el acceso a las fotos que subió
drop policy if exists only_members_read on public.photos;
create policy only_members_read on public.photos as restrictive for select
  using (uploaded_by = auth.uid() or album_id in (select public.my_album_ids()));
-- Una foto nueva solo puede apuntar a un archivo de quien la sube
drop policy if exists only_members_add on public.photos;
create policy only_members_add on public.photos as restrictive for insert
  with check (uploaded_by = auth.uid() and album_id in (select public.my_album_ids())
    and (storage_path is null or split_part(storage_path, '/', 2) = auth.uid()::text));
drop policy if exists only_members_move on public.photos;
create policy only_members_move on public.photos as restrictive for update
  using (true) with check (album_id in (select public.my_album_ids()));

drop policy if exists only_members_read on public.album_collaborators;
create policy only_members_read on public.album_collaborators as restrictive for select
  using (user_id = auth.uid() or album_id in (select public.my_album_ids()));
-- Agregar a otra persona: solo quien puede invitar. A uno mismo: solo con join_album().
drop policy if exists nobody_adds_themselves on public.album_collaborators;
create policy nobody_adds_themselves on public.album_collaborators as restrictive for insert
  with check (user_id <> auth.uid() and public.can_invite_people(album_id));
drop policy if exists stay_in_album on public.album_collaborators;
create policy stay_in_album on public.album_collaborators as restrictive for update
  using (true) with check (album_id in (select public.my_album_ids()));

-- Reaccionar, comentar y leer comentarios: solo en fotos que la persona puede ver
drop policy if exists only_visible_photos_read on public.photo_comments;
create policy only_visible_photos_read on public.photo_comments as restrictive for select
  using (exists (select 1 from public.photos p where p.id = photo_id));
drop policy if exists only_visible_photos_add on public.photo_comments;
create policy only_visible_photos_add on public.photo_comments as restrictive for insert
  with check (user_id = auth.uid() and exists (select 1 from public.photos p where p.id = photo_id));
drop policy if exists only_visible_photos_read on public.photo_likes;
create policy only_visible_photos_read on public.photo_likes as restrictive for select
  using (exists (select 1 from public.photos p where p.id = photo_id));
drop policy if exists only_visible_photos_add on public.photo_likes;
create policy only_visible_photos_add on public.photo_likes as restrictive for insert
  with check (user_id = auth.uid() and exists (select 1 from public.photos p where p.id = photo_id));

-- Archivos: '{álbum}/{persona}/{archivo}'. Las fotos de perfil se siguen viendo por su
-- dirección; lo que se cierra es poder pedir la lista de todas.
update storage.buckets set public = false where id in ('alubum-photos', 'photos');
drop policy if exists alboom_only_members_read on storage.objects;
create policy alboom_only_members_read on storage.objects as restrictive for select
  using (case
    when bucket_id in ('alubum-photos', 'photos') then
      (storage.foldername(name))[2] = auth.uid()::text
      or (storage.foldername(name))[1] in (select m::text from public.my_album_ids() m)
    when bucket_id = 'avatars' then name = auth.uid()::text || '_avatar.jpg'
    else true end);
drop policy if exists alboom_only_members_add on storage.objects;
create policy alboom_only_members_add on storage.objects as restrictive for insert
  with check (bucket_id not in ('alubum-photos', 'photos') or (
    (storage.foldername(name))[2] = auth.uid()::text
    and (storage.foldername(name))[1] in (select m::text from public.my_album_ids() m)));

-- ── 6. Quién puede llamar a cada función ────────────────────────────────────
revoke execute on function
  public.my_album_ids(), public.can_invite_people(uuid), public.get_invite_code(uuid),
  public.reset_invite_code(uuid, boolean), public.renew_invite_on_removal(),
  public.get_album_invite(uuid), public.join_album(uuid)
from public, anon, authenticated;
grant execute on function
  public.my_album_ids(), public.can_invite_people(uuid), public.get_invite_code(uuid),
  public.reset_invite_code(uuid, boolean), public.get_album_invite(uuid), public.join_album(uuid)
to authenticated;
-- Las reglas de arriba la consultan también sin sesión: ahí no devuelve ningún álbum
grant execute on function public.my_album_ids() to anon;

commit;

notify pgrst, 'reload schema';

-- ── Comprobación: todas las filas deben decir "ok" ──────────────────────────
select revision, case when detalle is null then 'ok' else 'REVISAR: ' || detalle end as resultado
from (values
  ('Tablas sin reglas de acceso', (select string_agg(c.relname, ', ') from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity)),
  ('Archivos abiertos a internet', (select string_agg(id, ', ') from storage.buckets where public and id <> 'avatars')),
  ('Álbumes públicos', (select count(*) || ' álbumes' from public.albums where privacy = 'publico' having count(*) > 0)),
  ('Reglas nuevas activas', (select 'hay ' || count(*) || ' de 13' from pg_policies
    where permissive = 'RESTRICTIVE' and policyname in ('only_members_read', 'only_members_add', 'only_members_move',
      'nobody_adds_themselves', 'stay_in_album', 'only_visible_photos_read', 'only_visible_photos_add',
      'alboom_only_members_read', 'alboom_only_members_add') having count(*) <> 13)),
  ('Códigos de invitación protegidos', case when has_table_privilege('anon', 'public.album_invites', 'select')
    or has_table_privilege('authenticated', 'public.album_invites', 'select') then 'se pueden leer' end)
) as t(revision, detalle);
