-- Enforce real plan limits in the database.
-- The app can still show friendly UI gates, but these triggers/policies are the
-- source of truth when clients call Supabase directly.

-- ---------------------------------------------------------------------------
-- Plan data
-- ---------------------------------------------------------------------------

alter table public.profiles
add column if not exists plan text not null default 'Free';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_plan_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
    add constraint profiles_plan_check
    check (plan in ('Free', 'Personal', 'Premium', 'Business'));
  end if;
end $$;

create table if not exists public.plan_limits (
  plan text primary key check (plan in ('Free', 'Personal', 'Premium', 'Business')),
  active_album_limit integer check (active_album_limit is null or active_album_limit >= 0),
  collaborator_limit integer check (collaborator_limit is null or collaborator_limit >= 0),
  storage_bytes_limit bigint not null check (storage_bytes_limit >= 0),
  max_upload_quality text not null check (max_upload_quality in ('baja', 'media', 'alta')),
  allow_polygon boolean not null default false,
  max_zones integer not null default 1 check (max_zones >= 1),
  updated_at timestamptz not null default now()
);

comment on table public.plan_limits is
  'Backend-enforced feature limits by billing plan. Change rows here to tune packaging without app changes.';

insert into public.plan_limits (
  plan,
  active_album_limit,
  collaborator_limit,
  storage_bytes_limit,
  max_upload_quality,
  allow_polygon,
  max_zones
)
values
  ('Free',        3,  10,   5::bigint   * 1024 * 1024 * 1024, 'media', false,  1),
  ('Personal', null,  50,  50::bigint   * 1024 * 1024 * 1024, 'alta',  true,   5),
  ('Premium',  null,  50,  50::bigint   * 1024 * 1024 * 1024, 'alta',  true,   5),
  ('Business', null, 500, 500::bigint   * 1024 * 1024 * 1024, 'alta',  true,  25)
on conflict (plan) do update
set active_album_limit = excluded.active_album_limit,
    collaborator_limit = excluded.collaborator_limit,
    storage_bytes_limit = excluded.storage_bytes_limit,
    max_upload_quality = excluded.max_upload_quality,
    allow_polygon = excluded.allow_polygon,
    max_zones = excluded.max_zones,
    updated_at = now();

alter table public.plan_limits enable row level security;

drop policy if exists "plan limits are readable" on public.plan_limits;
create policy "plan limits are readable"
on public.plan_limits for select
to authenticated
using (true);

drop trigger if exists plan_limits_set_updated_at on public.plan_limits;
create trigger plan_limits_set_updated_at
before update on public.plan_limits
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.quality_rank(upload_quality text)
returns integer
language sql
immutable
as $$
  select case upload_quality
    when 'baja' then 1
    when 'media' then 2
    when 'alta' then 3
    else 0
  end;
$$;

create or replace function public.get_user_plan(account_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.plan from public.profiles p where p.id = account_id),
    'Free'
  );
$$;

create or replace function public.normalize_album_zones(raw_zones jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  parsed jsonb;
begin
  if raw_zones is null or raw_zones = 'null'::jsonb then
    return '[]'::jsonb;
  end if;

  if jsonb_typeof(raw_zones) = 'array' then
    return raw_zones;
  end if;

  -- app.js currently sends JSON.stringify(zones) to a jsonb column in some
  -- paths, so the DB can receive either an array or a JSON string containing it.
  if jsonb_typeof(raw_zones) = 'string' then
    begin
      parsed := (raw_zones #>> '{}')::jsonb;
    exception
      when others then
        raise exception 'Formato de zonas invalido';
    end;

    if parsed is null or parsed = 'null'::jsonb then
      return '[]'::jsonb;
    end if;

    if jsonb_typeof(parsed) = 'array' then
      return parsed;
    end if;
  end if;

  raise exception 'Formato de zonas invalido';
end;
$$;

create or replace function public.album_zone_count(
  zone_type text,
  lat double precision,
  lon double precision,
  polygon text,
  zones jsonb
)
returns integer
language plpgsql
immutable
as $$
declare
  normalized_zones jsonb;
begin
  normalized_zones := public.normalize_album_zones(zones);

  if jsonb_array_length(normalized_zones) > 0 then
    return jsonb_array_length(normalized_zones);
  end if;

  if zone_type = 'polygon' and nullif(trim(coalesce(polygon, '')), '') is not null then
    return 1;
  end if;

  if lat is not null and lon is not null then
    return 1;
  end if;

  return 0;
end;
$$;

create or replace function public.album_uses_polygon(
  zone_type text,
  polygon text,
  zones jsonb
)
returns boolean
language plpgsql
immutable
as $$
declare
  normalized_zones jsonb;
begin
  if zone_type = 'polygon' or nullif(trim(coalesce(polygon, '')), '') is not null then
    return true;
  end if;

  normalized_zones := public.normalize_album_zones(zones);

  return exists (
    select 1
    from jsonb_array_elements(normalized_zones) as zone(value)
    where lower(coalesce(zone.value ->> 'type', '')) = 'polygon'
  );
end;
$$;

create or replace function public.storage_object_size(object_metadata jsonb)
returns bigint
language plpgsql
immutable
as $$
declare
  raw_size text;
begin
  raw_size := coalesce(
    object_metadata ->> 'size',
    object_metadata ->> 'contentLength',
    object_metadata ->> 'content_length'
  );

  if raw_size is null or raw_size = '' then
    return 0;
  end if;

  return greatest(raw_size::bigint, 0);
exception
  when others then
    return 0;
end;
$$;

create or replace function public.owner_storage_used_bytes(
  account_id uuid,
  excluded_photo_id uuid default null
)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(p.file_size), 0)::bigint
  from public.photos p
  join public.albums a on a.id = p.album_id
  where a.owner_id = account_id
    and (excluded_photo_id is null or p.id <> excluded_photo_id);
$$;

create or replace function public.can_upload_album_media(
  target_album_id uuid,
  uploader_id uuid,
  incoming_bytes bigint default 0
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  album_owner uuid;
  account_plan text;
  storage_limit bigint;
  used_bytes bigint;
begin
  if target_album_id is null or uploader_id is null then
    return false;
  end if;

  if not public.is_album_member(target_album_id, uploader_id) then
    return false;
  end if;

  select a.owner_id
  into album_owner
  from public.albums a
  where a.id = target_album_id;

  if album_owner is null then
    return false;
  end if;

  account_plan := public.get_user_plan(album_owner);

  select pl.storage_bytes_limit
  into storage_limit
  from public.plan_limits pl
  where pl.plan = account_plan;

  if storage_limit is null then
    select pl.storage_bytes_limit
    into storage_limit
    from public.plan_limits pl
    where pl.plan = 'Free';
  end if;

  incoming_bytes := greatest(coalesce(incoming_bytes, 0), 0);

  if incoming_bytes = 0 then
    return true;
  end if;

  used_bytes := public.owner_storage_used_bytes(album_owner, null);
  return used_bytes + incoming_bytes <= storage_limit;
end;
$$;

-- ---------------------------------------------------------------------------
-- Trigger functions
-- ---------------------------------------------------------------------------

create or replace function public.enforce_profile_plan_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.plan := coalesce(new.plan, 'Free');

  -- End users may edit profile fields, but billing/plan changes must come from
  -- service-role backend code (auth.uid() is null there).
  if auth.uid() is not null then
    if tg_op = 'INSERT' and new.plan <> 'Free' then
      raise exception 'Plan changes must be handled by backend billing.';
    end if;

    if tg_op = 'UPDATE' and old.plan is distinct from new.plan then
      raise exception 'Plan changes must be handled by backend billing.';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.sync_owned_album_plan()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.plan is distinct from new.plan then
    update public.albums
    set plan = new.plan
    where owner_id = new.id
      and plan is distinct from new.plan;
  end if;

  return new;
end;
$$;

create or replace function public.enforce_album_plan_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  account_plan text;
  limits public.plan_limits%rowtype;
  active_count integer;
  zone_count integer;
  collaborator_count integer;
begin
  if new.owner_id is null then
    raise exception 'Album owner is required.';
  end if;

  account_plan := public.get_user_plan(new.owner_id);

  select *
  into limits
  from public.plan_limits pl
  where pl.plan = account_plan;

  if not found then
    account_plan := 'Free';
    select *
    into limits
    from public.plan_limits pl
    where pl.plan = 'Free';
  end if;

  -- Keep album.plan as a display/cache copy of the owner account plan.
  new.plan := account_plan;
  new.upload_quality := coalesce(new.upload_quality, 'media');

  if tg_op = 'INSERT'
     or new.upload_quality is distinct from old.upload_quality then
    if public.quality_rank(new.upload_quality) = 0 then
      raise exception 'Calidad de subida invalida.';
    end if;

    if public.quality_rank(new.upload_quality) > public.quality_rank(limits.max_upload_quality) then
      raise exception 'Tu plan % permite calidad maxima %.', account_plan, limits.max_upload_quality;
    end if;
  end if;

  if tg_op = 'INSERT'
     or new.zone_type is distinct from old.zone_type
     or new.polygon is distinct from old.polygon
     or new.zones is distinct from old.zones then
    zone_count := public.album_zone_count(new.zone_type, new.lat, new.lon, new.polygon, new.zones);

    if public.album_uses_polygon(new.zone_type, new.polygon, new.zones)
       and not limits.allow_polygon then
      raise exception 'Tu plan % no permite zonas con poligono.', account_plan;
    end if;

    if zone_count > limits.max_zones then
      raise exception 'Tu plan % permite hasta % zona(s) por album.', account_plan, limits.max_zones;
    end if;
  end if;

  if coalesce(new.is_active, true)
     and limits.active_album_limit is not null
     and (
       tg_op = 'INSERT'
       or new.is_active is distinct from old.is_active
       or new.owner_id is distinct from old.owner_id
     ) then
    select count(*)
    into active_count
    from public.albums a
    where a.owner_id = new.owner_id
      and a.is_active = true
      and a.id <> new.id;

    if active_count >= limits.active_album_limit then
      raise exception 'Tu plan % permite hasta % album(es) activos.', account_plan, limits.active_album_limit;
    end if;
  end if;

  if limits.collaborator_limit is not null
     and (
       tg_op = 'INSERT'
       or new.collaborators is distinct from old.collaborators
     ) then
    select count(distinct collaborator_id)::integer
    into collaborator_count
    from unnest(coalesce(new.collaborators, '{}'::uuid[])) as c(collaborator_id)
    where c.collaborator_id <> new.owner_id;

    if collaborator_count > limits.collaborator_limit then
      raise exception 'Tu plan % permite hasta % colaborador(es) por album.', account_plan, limits.collaborator_limit;
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.enforce_album_collaborator_plan_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  album_owner uuid;
  account_plan text;
  collaborator_limit integer;
  existing_count integer;
begin
  select a.owner_id
  into album_owner
  from public.albums a
  where a.id = new.album_id;

  if album_owner is null then
    raise exception 'Album not found.';
  end if;

  -- The owner may appear in album_collaborators for compatibility; do not count
  -- that row against collaborator seats.
  if new.user_id = album_owner then
    return new;
  end if;

  account_plan := public.get_user_plan(album_owner);

  select pl.collaborator_limit
  into collaborator_limit
  from public.plan_limits pl
  where pl.plan = account_plan;

  if collaborator_limit is null then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    select count(*)
    into existing_count
    from public.album_collaborators ac
    where ac.album_id = new.album_id
      and ac.user_id <> album_owner
      and not (ac.album_id = old.album_id and ac.user_id = old.user_id);
  else
    select count(*)
    into existing_count
    from public.album_collaborators ac
    where ac.album_id = new.album_id
      and ac.user_id <> album_owner;
  end if;

  if existing_count + 1 > collaborator_limit then
    raise exception 'Tu plan % permite hasta % colaborador(es) por album.', account_plan, collaborator_limit;
  end if;

  return new;
end;
$$;

create or replace function public.enforce_photo_plan_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  album_record public.albums%rowtype;
  account_plan text;
  storage_limit bigint;
  used_bytes bigint;
  existing_count integer;
  actual_storage_size bigint;
  excluded_photo_id uuid;
begin
  select *
  into album_record
  from public.albums a
  where a.id = new.album_id;

  if album_record.id is null then
    raise exception 'Album not found.';
  end if;

  if new.storage_path is not null then
    select public.storage_object_size(o.metadata)
    into actual_storage_size
    from storage.objects o
    where o.name = new.storage_path
      and o.bucket_id in ('alubum-photos', 'photos')
    order by o.updated_at desc nulls last
    limit 1;

    if coalesce(actual_storage_size, 0) > 0 then
      new.file_size := actual_storage_size;
    end if;
  end if;

  new.file_size := greatest(coalesce(new.file_size, 0), 0);
  excluded_photo_id := case when tg_op = 'UPDATE' then old.id else null end;

  if album_record.max_photos_per_user is not null
     and (
       tg_op = 'INSERT'
       or new.album_id is distinct from old.album_id
       or new.uploaded_by is distinct from old.uploaded_by
     ) then
    select count(*)
    into existing_count
    from public.photos p
    where p.album_id = new.album_id
      and p.uploaded_by = new.uploaded_by
      and (excluded_photo_id is null or p.id <> excluded_photo_id);

    if existing_count >= album_record.max_photos_per_user then
      raise exception 'Este album permite hasta % foto(s) por colaborador.', album_record.max_photos_per_user;
    end if;
  end if;

  if tg_op = 'INSERT'
     or new.album_id is distinct from old.album_id
     or new.file_size is distinct from old.file_size then
    account_plan := public.get_user_plan(album_record.owner_id);

    select pl.storage_bytes_limit
    into storage_limit
    from public.plan_limits pl
    where pl.plan = account_plan;

    if storage_limit is null then
      account_plan := 'Free';
      select pl.storage_bytes_limit
      into storage_limit
      from public.plan_limits pl
      where pl.plan = 'Free';
    end if;

    used_bytes := public.owner_storage_used_bytes(album_record.owner_id, excluded_photo_id);

    if used_bytes + new.file_size > storage_limit then
      raise exception 'Tu plan % supero el limite de almacenamiento.', account_plan;
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

drop trigger if exists enforce_profile_plan_integrity on public.profiles;
create trigger enforce_profile_plan_integrity
before insert or update on public.profiles
for each row execute function public.enforce_profile_plan_integrity();

drop trigger if exists sync_owned_album_plan on public.profiles;
create trigger sync_owned_album_plan
after update of plan on public.profiles
for each row execute function public.sync_owned_album_plan();

drop trigger if exists enforce_album_plan_limits on public.albums;
create trigger enforce_album_plan_limits
before insert or update on public.albums
for each row execute function public.enforce_album_plan_limits();

drop trigger if exists enforce_album_collaborator_plan_limits on public.album_collaborators;
create trigger enforce_album_collaborator_plan_limits
before insert or update on public.album_collaborators
for each row execute function public.enforce_album_collaborator_plan_limits();

drop trigger if exists enforce_photo_plan_limits on public.photos;
create trigger enforce_photo_plan_limits
before insert or update on public.photos
for each row execute function public.enforce_photo_plan_limits();

-- Sync current album plan cache without forcing old albums through new geo or
-- collaborator validations.
update public.albums a
set plan = public.get_user_plan(a.owner_id)
where a.plan is distinct from public.get_user_plan(a.owner_id);

-- ---------------------------------------------------------------------------
-- Storage insert policies with quota checks
-- ---------------------------------------------------------------------------

drop policy if exists "members upload photos into own folder" on storage.objects;
create policy "members upload photos into own folder"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'alubum-photos'
  and public.safe_uuid((storage.foldername(name))[1]) is not null
  and (storage.foldername(name))[2] = auth.uid()::text
  and public.can_upload_album_media(
    public.safe_uuid((storage.foldername(name))[1]),
    auth.uid(),
    public.storage_object_size(metadata)
  )
);

drop policy if exists "legacy members upload photos into own folder" on storage.objects;
create policy "legacy members upload photos into own folder"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'photos'
  and public.safe_uuid((storage.foldername(name))[2]) is not null
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.can_upload_album_media(
    public.safe_uuid((storage.foldername(name))[2]),
    auth.uid(),
    public.storage_object_size(metadata)
  )
);

-- ---------------------------------------------------------------------------
-- Read API for the app UI
-- ---------------------------------------------------------------------------

create or replace function public.get_my_plan_usage()
returns table (
  plan text,
  active_album_limit integer,
  active_album_count integer,
  collaborator_limit integer,
  storage_bytes_limit bigint,
  storage_bytes_used bigint,
  max_upload_quality text,
  allow_polygon boolean,
  max_zones integer
)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select auth.uid() as id
  ),
  profile as (
    select coalesce(p.plan, 'Free') as plan
    from me
    left join public.profiles p on p.id = me.id
    where me.id is not null
  ),
  limits as (
    select pl.*
    from profile p
    join public.plan_limits pl on pl.plan = p.plan
  )
  select
    limits.plan,
    limits.active_album_limit,
    (
      select count(*)::integer
      from public.albums a
      join me on me.id = a.owner_id
      where a.is_active = true
    ) as active_album_count,
    limits.collaborator_limit,
    limits.storage_bytes_limit,
    public.owner_storage_used_bytes((select id from me), null) as storage_bytes_used,
    limits.max_upload_quality,
    limits.allow_polygon,
    limits.max_zones
  from limits;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

grant select on public.plan_limits to authenticated;

revoke execute on function public.quality_rank(text) from public, anon, authenticated;
revoke execute on function public.get_user_plan(uuid) from public, anon, authenticated;
revoke execute on function public.normalize_album_zones(jsonb) from public, anon, authenticated;
revoke execute on function public.album_zone_count(text, double precision, double precision, text, jsonb) from public, anon, authenticated;
revoke execute on function public.album_uses_polygon(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.storage_object_size(jsonb) from public, anon, authenticated;
revoke execute on function public.owner_storage_used_bytes(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.can_upload_album_media(uuid, uuid, bigint) from public, anon, authenticated;
revoke execute on function public.enforce_profile_plan_integrity() from public, anon, authenticated;
revoke execute on function public.sync_owned_album_plan() from public, anon, authenticated;
revoke execute on function public.enforce_album_plan_limits() from public, anon, authenticated;
revoke execute on function public.enforce_album_collaborator_plan_limits() from public, anon, authenticated;
revoke execute on function public.enforce_photo_plan_limits() from public, anon, authenticated;
revoke execute on function public.get_my_plan_usage() from public, anon, authenticated;

grant execute on function public.storage_object_size(jsonb) to authenticated;
grant execute on function public.can_upload_album_media(uuid, uuid, bigint) to authenticated;
grant execute on function public.get_my_plan_usage() to authenticated;
