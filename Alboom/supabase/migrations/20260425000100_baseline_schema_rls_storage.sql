-- alboom baseline schema, RLS, indexes and Storage policies.
-- Apply this to a fresh Supabase project, or review carefully before applying
-- to an existing project with production data.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.safe_uuid(value text)
returns uuid
language plpgsql
immutable
as $$
begin
  return value::uuid;
exception
  when others then
    return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique,
  full_name text,
  avatar_url text,
  bio text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  emoji text not null default '📸',
  owner_id uuid not null references auth.users(id) on delete cascade,
  lat double precision,
  lon double precision,
  radius_km numeric(8, 2),
  polygon text,
  zone_type text not null default 'circle' check (zone_type in ('circle', 'polygon')),
  zones jsonb,
  start_date timestamptz,
  end_date timestamptz,
  date_filter boolean not null default true,
  privacy text not null default 'privado' check (privacy in ('privado', 'publico')),
  invite_link text unique,
  plan text not null default 'Free' check (plan in ('Free', 'Personal', 'Premium', 'Business')),
  photo_count integer not null default 0 check (photo_count >= 0),
  collaborators uuid[] not null default '{}',
  auto_upload boolean not null default true,
  is_active boolean not null default true,
  max_photos_per_user integer check (max_photos_per_user is null or max_photos_per_user >= 0),
  upload_quality text not null default 'media' check (upload_quality in ('baja', 'media', 'alta')),
  allow_collab_invites boolean not null default false,
  cover_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.album_collaborators (
  album_id uuid not null references public.albums(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'viewer' check (role in ('viewer', 'editor', 'admin')),
  invited_by uuid references auth.users(id) on delete set null,
  joined_at timestamptz not null default now(),
  upload_paused boolean not null default false,
  primary key (album_id, user_id)
);

create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references public.albums(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  storage_path text,
  public_url text,
  url text,
  taken_at timestamptz,
  created_at timestamptz not null default now(),
  lat double precision,
  lon double precision,
  latitude double precision generated always as (lat) stored,
  longitude double precision generated always as (lon) stored,
  file_name text,
  width integer,
  height integer,
  file_size bigint not null default 0 check (file_size >= 0),
  media_type text not null default 'photo' check (media_type in ('photo', 'video')),
  updated_at timestamptz not null default now()
);

create table if not exists public.photo_comments (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.photos(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  user_initials text,
  text text not null check (char_length(text) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.photo_likes (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.photos(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reaction_type text not null default '❤️',
  created_at timestamptz not null default now(),
  unique (photo_id, user_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  title text not null default '',
  body text not null default '',
  album_id uuid references public.albums(id) on delete cascade,
  photo_id uuid references public.photos(id) on delete cascade,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.push_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token text not null,
  platform text,
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  push_enabled boolean not null default true,
  new_photos boolean not null default true,
  comments boolean not null default true,
  new_collaborators boolean not null default true,
  geo_nearby boolean not null default false,
  weekly_summary boolean not null default true,
  email_digest boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Compatibility view for the current weekly-summary read path in app.js.
create or replace view public.notif_settings
with (security_invoker = true)
as
select * from public.notification_settings;

-- ---------------------------------------------------------------------------
-- Auth profile bootstrap
-- ---------------------------------------------------------------------------

create or replace function public.sync_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url, updated_at)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url',
    now()
  )
  on conflict (id) do update
  set email = excluded.email,
      full_name = excluded.full_name,
      avatar_url = excluded.avatar_url,
      updated_at = now();

  insert into public.notification_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists sync_auth_user_profile on auth.users;
create trigger sync_auth_user_profile
after insert or update of email, raw_user_meta_data on auth.users
for each row execute function public.sync_auth_user_profile();

-- ---------------------------------------------------------------------------
-- Authorization helpers used by RLS and Edge Functions
-- ---------------------------------------------------------------------------

create or replace function public.is_album_owner(album_id uuid, user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.albums a
    where a.id = album_id
      and a.owner_id = user_id
  );
$$;

create or replace function public.is_album_member(album_id uuid, user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.albums a
    where a.id = album_id
      and a.owner_id = user_id
  )
  or exists (
    select 1
    from public.album_collaborators ac
    where ac.album_id = album_id
      and ac.user_id = user_id
  );
$$;

create or replace function public.can_invite_to_album(album_id uuid, user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_album_owner(album_id, user_id)
  or exists (
    select 1
    from public.album_collaborators ac
    join public.albums a on a.id = ac.album_id
    where ac.album_id = album_id
      and ac.user_id = user_id
      and ac.role in ('editor', 'admin')
      and a.allow_collab_invites = true
  );
$$;

create or replace function public.can_access_photo(photo_id uuid, user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.photos p
    join public.albums a on a.id = p.album_id
    where p.id = photo_id
      and (
        a.privacy = 'publico'
        or public.is_album_member(p.album_id, user_id)
      )
  );
$$;

create or replace function public.can_send_notification(target_user_id uuid, album_id uuid, user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when target_user_id = user_id then true
      when album_id is null then false
      else public.is_album_member(album_id, user_id)
        and public.is_album_member(album_id, target_user_id)
    end;
$$;

create or replace function public.protect_album_collaborator_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Service-role/admin maintenance has no end-user JWT in auth.uid().
  if auth.uid() is null then
    return new;
  end if;

  if public.is_album_owner(old.album_id, auth.uid())
     or public.can_invite_to_album(old.album_id, auth.uid()) then
    return new;
  end if;

  if old.album_id is distinct from new.album_id
     or old.user_id is distinct from new.user_id
     or old.role is distinct from new.role
     or old.invited_by is distinct from new.invited_by
     or old.joined_at is distinct from new.joined_at then
    raise exception 'Only album owners or authorized inviters can change collaborator identity or role';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists albums_set_updated_at on public.albums;
create trigger albums_set_updated_at
before update on public.albums
for each row execute function public.set_updated_at();

drop trigger if exists photos_set_updated_at on public.photos;
create trigger photos_set_updated_at
before update on public.photos
for each row execute function public.set_updated_at();

drop trigger if exists photo_comments_set_updated_at on public.photo_comments;
create trigger photo_comments_set_updated_at
before update on public.photo_comments
for each row execute function public.set_updated_at();

drop trigger if exists notification_settings_set_updated_at on public.notification_settings;
create trigger notification_settings_set_updated_at
before update on public.notification_settings
for each row execute function public.set_updated_at();

drop trigger if exists push_tokens_set_updated_at on public.push_tokens;
create trigger push_tokens_set_updated_at
before update on public.push_tokens
for each row execute function public.set_updated_at();

drop trigger if exists protect_album_collaborator_update on public.album_collaborators;
create trigger protect_album_collaborator_update
before update on public.album_collaborators
for each row execute function public.protect_album_collaborator_update();

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists profiles_full_name_trgm_idx on public.profiles using gin (full_name gin_trgm_ops);
create index if not exists profiles_email_trgm_idx on public.profiles using gin (email gin_trgm_ops);

create index if not exists albums_owner_created_idx on public.albums (owner_id, created_at desc);
create index if not exists albums_invite_link_idx on public.albums (invite_link);
create index if not exists albums_active_idx on public.albums (is_active, start_date, end_date);

create index if not exists album_collaborators_user_idx on public.album_collaborators (user_id, album_id);
create index if not exists album_collaborators_album_idx on public.album_collaborators (album_id, user_id);

create index if not exists photos_album_taken_idx on public.photos (album_id, taken_at desc nulls last, created_at desc);
create index if not exists photos_album_created_idx on public.photos (album_id, created_at desc);
create index if not exists photos_uploaded_by_idx on public.photos (uploaded_by, created_at desc);
create index if not exists photos_geo_idx on public.photos (album_id, lat, lon) where lat is not null and lon is not null;
create unique index if not exists photos_storage_path_unique_idx on public.photos (storage_path) where storage_path is not null;

create index if not exists photo_comments_photo_created_idx on public.photo_comments (photo_id, created_at);
create index if not exists photo_comments_user_idx on public.photo_comments (user_id, created_at desc);

create index if not exists photo_likes_photo_idx on public.photo_likes (photo_id);
create index if not exists photo_likes_user_idx on public.photo_likes (user_id);

create index if not exists notifications_user_read_created_idx on public.notifications (user_id, read, created_at desc);
create index if not exists notifications_album_idx on public.notifications (album_id);
create index if not exists notifications_photo_idx on public.notifications (photo_id);

create index if not exists push_tokens_updated_idx on public.push_tokens (updated_at desc);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.albums enable row level security;
alter table public.album_collaborators enable row level security;
alter table public.photos enable row level security;
alter table public.photo_comments enable row level security;
alter table public.photo_likes enable row level security;
alter table public.notifications enable row level security;
alter table public.push_tokens enable row level security;
alter table public.notification_settings enable row level security;

drop policy if exists "profiles are readable by authenticated users" on public.profiles;
create policy "profiles are readable by authenticated users"
on public.profiles for select
to authenticated
using (true);

drop policy if exists "users can insert own profile" on public.profiles;
create policy "users can insert own profile"
on public.profiles for insert
to authenticated
with check (id = auth.uid());

drop policy if exists "users can update own profile" on public.profiles;
create policy "users can update own profile"
on public.profiles for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

drop policy if exists "albums visible to members or public" on public.albums;
create policy "albums visible to members or public"
on public.albums for select
to authenticated
using (privacy = 'publico' or public.is_album_member(id));

drop policy if exists "users can create own albums" on public.albums;
create policy "users can create own albums"
on public.albums for insert
to authenticated
with check (owner_id = auth.uid());

drop policy if exists "owners can update albums" on public.albums;
create policy "owners can update albums"
on public.albums for update
to authenticated
using (owner_id = auth.uid())
with check (owner_id = auth.uid());

drop policy if exists "owners can delete albums" on public.albums;
create policy "owners can delete albums"
on public.albums for delete
to authenticated
using (owner_id = auth.uid());

drop policy if exists "collaborators visible to album members" on public.album_collaborators;
create policy "collaborators visible to album members"
on public.album_collaborators for select
to authenticated
using (public.is_album_member(album_id));

drop policy if exists "members can join or invite collaborators" on public.album_collaborators;
create policy "members can join or invite collaborators"
on public.album_collaborators for insert
to authenticated
with check (
  user_id = auth.uid()
  or public.can_invite_to_album(album_id)
);

drop policy if exists "collaborators can update own upload pause" on public.album_collaborators;
create policy "collaborators can update own upload pause"
on public.album_collaborators for update
to authenticated
using (user_id = auth.uid() or public.is_album_owner(album_id))
with check (user_id = auth.uid() or public.is_album_owner(album_id));

drop policy if exists "owners can remove collaborators" on public.album_collaborators;
create policy "owners can remove collaborators"
on public.album_collaborators for delete
to authenticated
using (public.is_album_owner(album_id) or user_id = auth.uid());

drop policy if exists "photos visible to members or public albums" on public.photos;
create policy "photos visible to members or public albums"
on public.photos for select
to authenticated
using (
  public.is_album_member(album_id)
  or exists (
    select 1 from public.albums a
    where a.id = photos.album_id and a.privacy = 'publico'
  )
);

drop policy if exists "members can upload own photos" on public.photos;
create policy "members can upload own photos"
on public.photos for insert
to authenticated
with check (uploaded_by = auth.uid() and public.is_album_member(album_id));

drop policy if exists "uploaders can move or update own photos" on public.photos;
create policy "uploaders can move or update own photos"
on public.photos for update
to authenticated
using (uploaded_by = auth.uid())
with check (uploaded_by = auth.uid() and public.is_album_member(album_id));

drop policy if exists "uploaders or album owners can delete photos" on public.photos;
create policy "uploaders or album owners can delete photos"
on public.photos for delete
to authenticated
using (uploaded_by = auth.uid() or public.is_album_owner(album_id));

drop policy if exists "comments visible to photo viewers" on public.photo_comments;
create policy "comments visible to photo viewers"
on public.photo_comments for select
to authenticated
using (public.can_access_photo(photo_id));

drop policy if exists "members can comment on visible photos" on public.photo_comments;
create policy "members can comment on visible photos"
on public.photo_comments for insert
to authenticated
with check (user_id = auth.uid() and public.can_access_photo(photo_id));

drop policy if exists "users can update own comments" on public.photo_comments;
create policy "users can update own comments"
on public.photo_comments for update
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "users or album owners can delete comments" on public.photo_comments;
create policy "users or album owners can delete comments"
on public.photo_comments for delete
to authenticated
using (
  user_id = auth.uid()
  or exists (
    select 1
    from public.photos p
    where p.id = photo_comments.photo_id
      and public.is_album_owner(p.album_id)
  )
);

drop policy if exists "likes visible to photo viewers" on public.photo_likes;
create policy "likes visible to photo viewers"
on public.photo_likes for select
to authenticated
using (public.can_access_photo(photo_id));

drop policy if exists "members can react to visible photos" on public.photo_likes;
create policy "members can react to visible photos"
on public.photo_likes for insert
to authenticated
with check (user_id = auth.uid() and public.can_access_photo(photo_id));

drop policy if exists "users can delete own reactions" on public.photo_likes;
create policy "users can delete own reactions"
on public.photo_likes for delete
to authenticated
using (user_id = auth.uid());

drop policy if exists "users can read own notifications" on public.notifications;
create policy "users can read own notifications"
on public.notifications for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "album members can create notifications" on public.notifications;
create policy "album members can create notifications"
on public.notifications for insert
to authenticated
with check (public.can_send_notification(user_id, album_id));

drop policy if exists "users can mark own notifications" on public.notifications;
create policy "users can mark own notifications"
on public.notifications for update
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "users can delete own notifications" on public.notifications;
create policy "users can delete own notifications"
on public.notifications for delete
to authenticated
using (user_id = auth.uid());

drop policy if exists "users can manage own push token" on public.push_tokens;
create policy "users can manage own push token"
on public.push_tokens for all
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "users can manage own notification settings" on public.notification_settings;
create policy "users can manage own notification settings"
on public.notification_settings for all
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Grants. Keep default authenticated behavior, but narrow high-risk updates.
-- ---------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.notif_settings to authenticated;
grant execute on function public.is_album_owner(uuid, uuid) to authenticated;
grant execute on function public.is_album_member(uuid, uuid) to authenticated;
grant execute on function public.can_invite_to_album(uuid, uuid) to authenticated;
grant execute on function public.can_access_photo(uuid, uuid) to authenticated;
grant execute on function public.can_send_notification(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage buckets and policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('alubum-photos', 'alubum-photos', true, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'video/mp4', 'video/quicktime']),
  ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('photos', 'photos', true, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "avatars are publicly readable" on storage.objects;
create policy "avatars are publicly readable"
on storage.objects for select
using (bucket_id = 'avatars');

drop policy if exists "users manage own avatar" on storage.objects;
create policy "users manage own avatar"
on storage.objects for all
to authenticated
using (
  bucket_id = 'avatars'
  and name = auth.uid()::text || '_avatar.jpg'
)
with check (
  bucket_id = 'avatars'
  and name = auth.uid()::text || '_avatar.jpg'
);

drop policy if exists "album photos readable by album members" on storage.objects;
create policy "album photos readable by album members"
on storage.objects for select
to authenticated
using (
  bucket_id = 'alubum-photos'
  and public.is_album_member(public.safe_uuid((storage.foldername(name))[1]))
);

drop policy if exists "members upload photos into own folder" on storage.objects;
create policy "members upload photos into own folder"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'alubum-photos'
  and public.safe_uuid((storage.foldername(name))[1]) is not null
  and (storage.foldername(name))[2] = auth.uid()::text
  and public.is_album_member(public.safe_uuid((storage.foldername(name))[1]))
);

drop policy if exists "uploaders or owners delete album photo objects" on storage.objects;
create policy "uploaders or owners delete album photo objects"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'alubum-photos'
  and public.safe_uuid((storage.foldername(name))[1]) is not null
  and (
    (storage.foldername(name))[2] = auth.uid()::text
    or public.is_album_owner(public.safe_uuid((storage.foldername(name))[1]))
  )
);

-- Legacy bucket used by the currently disabled auto-upload path:
-- path shape is {user_id}/{album_id}/{file}.
drop policy if exists "legacy photos readable by album members" on storage.objects;
create policy "legacy photos readable by album members"
on storage.objects for select
to authenticated
using (
  bucket_id = 'photos'
  and public.is_album_member(public.safe_uuid((storage.foldername(name))[2]))
);

drop policy if exists "legacy members upload photos into own folder" on storage.objects;
create policy "legacy members upload photos into own folder"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'photos'
  and public.safe_uuid((storage.foldername(name))[2]) is not null
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.is_album_member(public.safe_uuid((storage.foldername(name))[2]))
);

drop policy if exists "legacy uploaders or owners delete photo objects" on storage.objects;
create policy "legacy uploaders or owners delete photo objects"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'photos'
  and public.safe_uuid((storage.foldername(name))[2]) is not null
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_album_owner(public.safe_uuid((storage.foldername(name))[2]))
  )
);

-- ---------------------------------------------------------------------------
-- Realtime publication for app subscriptions.
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'photos'
  ) then
    alter publication supabase_realtime add table public.photos;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
