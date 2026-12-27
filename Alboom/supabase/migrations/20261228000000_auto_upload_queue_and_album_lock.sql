-- ===========================================================================
-- Subida automática (activación por persona y álbum + cola por teléfono)
-- clave de álbumes privados, y entrar a un álbum con el link de invitación.
--
-- Cómo ejecutarlo: Supabase → SQL Editor → pegar todo → Run. Se puede repetir.
-- Si algo falla no queda nada a medias (todo va en una transacción). Al final
-- muestra una tabla de comprobación: todas las filas deben decir "ok".
--
-- Reemplaza a 20260425000300_pending_uploads_queue.sql y a
-- 20260601000000_album_lock.sql, que nunca se aplicaron: NO ejecutar esos dos.
-- No toca planes ni límites (plan_limits), ni las reglas de acceso existentes.
-- ===========================================================================

begin;

-- ── 1. Fotos: identificador del archivo de origen ───────────────────────────
-- Evita guardar dos veces el mismo archivo en un álbum, también tras reinstalar
-- la app. Las fotos anteriores quedan en null y no se ven afectadas.
alter table public.photos add column if not exists asset_key text;
alter table public.photos alter column public_url drop not null; -- el bucket es privado: basta storage_path
create unique index if not exists photos_asset_key_once
  on public.photos (album_id, uploaded_by, asset_key) where asset_key is not null;

-- ── 2. Activación: una fila por persona y álbum ─────────────────────────────
-- Sin fila = apagada. Por eso todos los álbumes existentes parten apagados.
create table if not exists public.auto_upload_optins (
  user_id uuid not null references auth.users(id) on delete cascade,
  album_id uuid not null references public.albums(id) on delete cascade,
  enabled boolean not null default false,
  enabled_at timestamptz,           -- solo se suben archivos tomados después de esto
  updated_at timestamptz not null default now(),
  primary key (user_id, album_id)
);
alter table public.auto_upload_optins enable row level security;
drop policy if exists auto_upload_optins_select on public.auto_upload_optins;
create policy auto_upload_optins_select on public.auto_upload_optins
  for select to authenticated using (user_id = auth.uid());
revoke all on public.auto_upload_optins from anon, authenticated;
grant select on public.auto_upload_optins to authenticated; -- se escribe solo con set_auto_upload()

-- ── 3. Cola: archivos que cada teléfono todavía tiene que subir ─────────────
create table if not exists public.pending_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  album_id uuid not null references public.albums(id) on delete cascade,
  device_id text not null,
  asset_id text not null,
  dedupe_key text not null,
  file_name text,
  media_type text not null default 'photo' check (media_type in ('photo', 'video')),
  taken_at timestamptz,
  lat double precision,
  lon double precision,
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'uploaded', 'retrying', 'failed', 'skipped', 'cancelled')),
  attempt_count integer not null default 0,
  max_attempts integer not null default 10,
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  storage_path text,
  photo_id uuid references public.photos(id) on delete set null,
  queued_at timestamptz not null default now(),
  uploaded_at timestamptz,
  unique (user_id, album_id, dedupe_key)
);
create index if not exists pending_uploads_claim_idx
  on public.pending_uploads (user_id, device_id, status, next_attempt_at);
create index if not exists pending_uploads_photo_idx
  on public.pending_uploads (photo_id) where photo_id is not null;

alter table public.pending_uploads enable row level security;
drop policy if exists pending_uploads_select on public.pending_uploads;
create policy pending_uploads_select on public.pending_uploads
  for select to authenticated using (user_id = auth.uid());
drop policy if exists pending_uploads_update on public.pending_uploads;
create policy pending_uploads_update on public.pending_uploads
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- La app no puede insertar directo: solo por enqueue_auto_uploads(), que exige la activación.
revoke all on public.pending_uploads from anon, authenticated;
grant select on public.pending_uploads to authenticated;
grant update (status, photo_id, storage_path, uploaded_at, locked_at, last_error, next_attempt_at)
  on public.pending_uploads to authenticated;

-- ── 4. ¿Esta persona puede subir solo a este álbum? ─────────────────────────
create or replace function public.can_auto_upload(p_user uuid, p_album uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.albums a
    join public.auto_upload_optins o on o.album_id = a.id and o.user_id = p_user and o.enabled
    where a.id = p_album
      and coalesce(a.auto_upload, true)
      and coalesce(a.is_active, true)
      and (
        a.owner_id = p_user
        or exists (
          select 1 from public.album_collaborators c
          where c.album_id = a.id and c.user_id = p_user
            and coalesce(c.role, 'collab') not in ('view', 'viewer')
            and not coalesce(c.upload_paused, false)
        )
      )
  );
$$;

-- ── 5. Activar o apagar ─────────────────────────────────────────────────────
create or replace function public.set_auto_upload(p_album uuid, p_enabled boolean)
returns timestamptz
language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  since timestamptz;
begin
  if me is null then
    raise exception 'Inicia sesión para cambiar la subida automática';
  end if;
  if not exists (
    select 1 from public.albums a
    where a.id = p_album and (
      a.owner_id = me
      or exists (select 1 from public.album_collaborators c where c.album_id = a.id and c.user_id = me)
    )
  ) then
    raise exception 'No eres parte de este álbum';
  end if;

  insert into public.auto_upload_optins as o (user_id, album_id, enabled, enabled_at)
  values (me, p_album, p_enabled, case when p_enabled then now() end)
  on conflict (user_id, album_id) do update
    set enabled = excluded.enabled,
        -- volver a activar parte de cero; repetir "activar" no mueve la fecha
        enabled_at = case when excluded.enabled and not o.enabled then now() else o.enabled_at end,
        updated_at = now()
  returning enabled_at into since;

  if not p_enabled then
    update public.pending_uploads
    set status = 'cancelled', locked_at = null
    where user_id = me and album_id = p_album and status in ('queued', 'retrying');
    return null;
  end if;
  return since;
end;
$$;

-- ── 6. Encolar ──────────────────────────────────────────────────────────────
-- p_items: [{album_id, asset_id, dedupe_key, file_name, media_type, taken_at, lat, lon}]
-- Devuelve cuántos quedaron por subir. Un archivo ya subido no vuelve a entrar.
create or replace function public.enqueue_auto_uploads(p_device_id text, p_items jsonb)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  added integer;
begin
  if me is null or coalesce(p_device_id, '') = '' or jsonb_typeof(p_items) is distinct from 'array' then
    return 0;
  end if;

  insert into public.pending_uploads as p
    (user_id, album_id, device_id, asset_id, dedupe_key, file_name, media_type, taken_at, lat, lon)
  select distinct on (i.album_id, i.dedupe_key)
    me, i.album_id, p_device_id, i.asset_id, i.dedupe_key, i.file_name,
    case when i.media_type = 'video' then 'video' else 'photo' end, i.taken_at, i.lat, i.lon
  from jsonb_to_recordset(p_items) as i(
    album_id uuid, asset_id text, dedupe_key text, file_name text,
    media_type text, taken_at timestamptz, lat double precision, lon double precision)
  join public.auto_upload_optins o on o.user_id = me and o.album_id = i.album_id
  where i.asset_id is not null
    and i.dedupe_key is not null
    and i.taken_at > o.enabled_at
    and public.can_auto_upload(me, i.album_id)
  on conflict (user_id, album_id, dedupe_key) do update
    -- El archivo está en este teléfono: si la fila había quedado en otro (o en una
    -- instalación anterior) sin terminar, la toma este.
    set device_id = excluded.device_id, asset_id = excluded.asset_id, status = 'queued',
        attempt_count = 0, next_attempt_at = now(), locked_at = null, last_error = null
    where p.status in ('queued', 'retrying', 'failed')
      and (p.device_id <> excluded.device_id or p.status = 'failed');

  get diagnostics added = row_count;
  return added;
end;
$$;

-- ── 7. Tomar trabajo: solo filas de ESTE teléfono ───────────────────────────
create or replace function public.claim_pending_uploads(p_device_id text, p_batch integer default 3)
returns setof public.pending_uploads
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or coalesce(p_device_id, '') = '' then
    return;
  end if;

  -- Lo que quedó a medias porque el sistema cerró la app se vuelve a intentar.
  update public.pending_uploads
  set status = 'retrying', locked_at = null, next_attempt_at = now()
  where user_id = auth.uid() and device_id = p_device_id
    and status = 'processing' and locked_at < now() - interval '10 minutes';

  return query
  update public.pending_uploads p
  set status = 'processing', locked_at = now(), attempt_count = p.attempt_count + 1, last_error = null
  where p.id in (
    select q.id from public.pending_uploads q
    where q.user_id = auth.uid()
      and q.device_id = p_device_id
      and q.status in ('queued', 'retrying')
      and q.next_attempt_at <= now()
      and public.can_auto_upload(q.user_id, q.album_id)
    order by q.queued_at, q.id
    limit greatest(1, least(coalesce(p_batch, 3), 10))
    for update skip locked
  )
  returning p.*;
end;
$$;

-- ── 8. Memoria de lo ya subido (automático o a mano) ────────────────────────
-- Queda aunque después se borre la foto del álbum: así no vuelve a subirse sola.
create or replace function public.remember_uploaded_asset()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.pending_uploads
    (user_id, album_id, device_id, asset_id, dedupe_key, file_name, media_type, status, storage_path, photo_id, uploaded_at)
  values
    (new.uploaded_by, new.album_id, 'servidor', new.asset_key, new.asset_key, new.file_name,
     case when new.media_type = 'video' then 'video' else 'photo' end, 'uploaded', new.storage_path, new.id, now())
  on conflict (user_id, album_id, dedupe_key) do update
    set status = 'uploaded', storage_path = excluded.storage_path, photo_id = excluded.photo_id,
        uploaded_at = now(), locked_at = null, last_error = null;
  return new;
end;
$$;
drop trigger if exists remember_uploaded_asset on public.photos;
create trigger remember_uploaded_asset
  after insert on public.photos
  for each row when (new.asset_key is not null)
  execute function public.remember_uploaded_asset();

-- ── 9. Álbumes privados con clave ───────────────────────────────────────────
-- Una clave por persona, guardada con hash. La app no puede leer la tabla: solo
-- usa las funciones. Es un candado de pantalla, no cifrado.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

alter table public.albums add column if not exists is_locked boolean not null default false;

create table if not exists public.user_album_locks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  lock_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.user_album_locks enable row level security;
revoke all on public.user_album_locks from anon, authenticated;

create or replace function public.has_album_lock()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.user_album_locks where user_id = auth.uid());
$$;

create or replace function public.verify_album_lock(password text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.user_album_locks
    where user_id = auth.uid() and lock_hash = extensions.crypt(password, lock_hash)
  );
$$;

create or replace function public.set_album_lock(new_password text, current_password text default null)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    return false;
  end if;
  if new_password is null or char_length(new_password) < 4 then
    raise exception 'La clave debe tener al menos 4 caracteres';
  end if;
  if public.has_album_lock() and not public.verify_album_lock(coalesce(current_password, '')) then
    raise exception 'La clave actual no es correcta';
  end if;
  insert into public.user_album_locks (user_id, lock_hash)
  values (auth.uid(), extensions.crypt(new_password, extensions.gen_salt('bf')))
  on conflict (user_id) do update set lock_hash = excluded.lock_hash, updated_at = now();
  return true;
end;
$$;

create or replace function public.clear_album_lock(current_password text)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if not public.verify_album_lock(current_password) then
    return false;
  end if;
  delete from public.user_album_locks where user_id = auth.uid();
  update public.albums set is_locked = false where owner_id = auth.uid() and is_locked;
  return true;
end;
$$;

-- Ocultar guarda un solo valor por álbum, así que en uno compartido lo escondería a
-- todos. Hasta que sea por persona, la base no lo permite en álbumes compartidos.
create or replace function public.guard_album_lock()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_table_name = 'albums' then
    if new.is_locked and (new.privacy = 'publico' or exists (
      select 1 from public.album_collaborators c where c.album_id = new.id and c.user_id <> new.owner_id
    )) then
      raise exception 'Un álbum compartido no se puede ocultar con clave';
    end if;
  elsif exists (select 1 from public.albums a where a.id = new.album_id and a.is_locked and a.owner_id <> new.user_id) then
    raise exception 'Este álbum no está recibiendo invitados';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_album_lock on public.albums;
create trigger guard_album_lock before insert or update of is_locked, privacy on public.albums
  for each row when (new.is_locked) execute function public.guard_album_lock();
drop trigger if exists guard_album_lock on public.album_collaborators;
create trigger guard_album_lock before insert on public.album_collaborators
  for each row execute function public.guard_album_lock();

-- ── 10. Entrar con el link de invitación ────────────────────────────────────
-- El link es la invitación: su identificador no se puede adivinar. Sin esto, el link
-- de un álbum privado le decía "Link inválido" a quien todavía no era miembro.
create or replace function public.get_album_invite(p_album uuid)
returns table (album_id uuid, album_name text, album_emoji text, is_member boolean)
language sql stable security definer set search_path = public
as $$
  select a.id, a.name::text, a.emoji::text, m.is_member
  from public.albums a
  cross join lateral (select a.owner_id = auth.uid() or exists (
    select 1 from public.album_collaborators c where c.album_id = a.id and c.user_id = auth.uid()
  ) as is_member) m
  where a.id = p_album and auth.uid() is not null and (m.is_member or not a.is_locked);
$$;

create or replace function public.join_album(p_album uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  owner uuid;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para unirte';
  end if;
  select a.owner_id into owner from public.albums a where a.id = p_album;
  if not found then
    raise exception 'Este álbum ya no existe';
  end if;
  -- Quien ya es parte conserva su rol
  if owner = auth.uid() or exists (
    select 1 from public.album_collaborators c where c.album_id = p_album and c.user_id = auth.uid()
  ) then
    return;
  end if;
  insert into public.album_collaborators (album_id, user_id, role) values (p_album, auth.uid(), 'collab');
end;
$$;

-- ── 11. Quién puede llamar a cada función ───────────────────────────────────
revoke execute on function
  public.can_auto_upload(uuid, uuid),
  public.remember_uploaded_asset(),
  public.guard_album_lock(),
  public.set_auto_upload(uuid, boolean),
  public.enqueue_auto_uploads(text, jsonb),
  public.claim_pending_uploads(text, integer),
  public.has_album_lock(),
  public.verify_album_lock(text),
  public.set_album_lock(text, text),
  public.clear_album_lock(text),
  public.get_album_invite(uuid),
  public.join_album(uuid)
from public, anon, authenticated;
grant execute on function
  public.set_auto_upload(uuid, boolean),
  public.enqueue_auto_uploads(text, jsonb),
  public.claim_pending_uploads(text, integer),
  public.has_album_lock(),
  public.verify_album_lock(text),
  public.set_album_lock(text, text),
  public.clear_album_lock(text),
  public.get_album_invite(uuid),
  public.join_album(uuid)
to authenticated;

commit;

notify pgrst, 'reload schema';

-- ── Comprobación: todas las filas deben decir "ok" ──────────────────────────
select revision, case when bien then 'ok' else 'REVISAR: ' || detalle end as resultado
from (values
  ('Cola por teléfono', to_regclass('public.pending_uploads') is not null
    and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pending_uploads' and column_name = 'device_id'),
    'la tabla pending_uploads no existe o es de una versión anterior'),
  ('Activación por persona', to_regclass('public.auto_upload_optins') is not null
    and to_regprocedure('public.set_auto_upload(uuid,boolean)') is not null, 'falta la tabla o la función'),
  ('Todos los álbumes parten apagados', not exists (select 1 from public.auto_upload_optins where enabled),
    'ya hay personas que la activaron (normal si repites este SQL más adelante)'),
  ('Sin fotos repetidas', to_regclass('public.photos_asset_key_once') is not null, 'falta el índice'),
  ('Fotos y videos aceptados', not exists (
      select 1 from pg_constraint c where c.conrelid = 'public.photos'::regclass and c.contype = 'c'
        and pg_get_constraintdef(c.oid) ilike '%media_type%'
        and not (pg_get_constraintdef(c.oid) like '%photo%' and pg_get_constraintdef(c.oid) like '%video%')),
    'photos.media_type no acepta photo o video'),
  ('Clave de álbumes privados', to_regprocedure('public.set_album_lock(text,text)') is not null
    and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'albums' and column_name = 'is_locked'),
    'falta la columna o la función'),
  ('Entrar con el link', to_regprocedure('public.join_album(uuid)') is not null, 'falta la función')
) as t(revision, bien, detalle);
