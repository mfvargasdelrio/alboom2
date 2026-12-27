-- NO EJECUTAR: nunca se aplicó y la reemplaza 20261228000000_auto_upload_queue_and_album_lock.sql

-- Reliable client-side upload queue.
-- Rows represent local device assets that still need to be uploaded by the app.
-- The unique dedupe key prevents duplicate uploads for the same asset/album.

create table if not exists public.pending_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  album_id uuid not null references public.albums(id) on delete cascade,
  asset_id text not null,
  asset_hash text not null,
  dedupe_key text not null,
  asset_uri text,
  file_name text,
  source_file_size bigint check (source_file_size is null or source_file_size >= 0),
  width integer,
  height integer,
  duration_ms bigint check (duration_ms is null or duration_ms >= 0),
  media_type text not null default 'photo' check (media_type in ('photo', 'video')),
  mime_type text,
  taken_at timestamptz,
  lat double precision,
  lon double precision,
  source text not null default 'auto' check (source in ('auto', 'manual', 'retry', 'background')),
  status text not null default 'queued' check (status in ('queued', 'processing', 'uploaded', 'retrying', 'failed', 'skipped', 'cancelled')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  max_attempts integer not null default 5 check (max_attempts > 0),
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by uuid,
  last_error text,
  storage_path text,
  photo_id uuid references public.photos(id) on delete set null,
  queued_at timestamptz not null default now(),
  uploaded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, album_id, dedupe_key)
);

create index if not exists pending_uploads_user_status_next_idx
on public.pending_uploads (user_id, status, next_attempt_at, queued_at);

create index if not exists pending_uploads_album_status_idx
on public.pending_uploads (album_id, status, queued_at);

create index if not exists pending_uploads_photo_idx
on public.pending_uploads (photo_id) where photo_id is not null;

drop trigger if exists pending_uploads_set_updated_at on public.pending_uploads;
create trigger pending_uploads_set_updated_at
before update on public.pending_uploads
for each row execute function public.set_updated_at();

create or replace function public.protect_pending_upload_identity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if old.user_id is distinct from new.user_id
     or old.album_id is distinct from new.album_id
     or old.asset_id is distinct from new.asset_id
     or old.asset_hash is distinct from new.asset_hash
     or old.dedupe_key is distinct from new.dedupe_key then
    raise exception 'Pending upload identity cannot be changed.';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_pending_upload_identity on public.pending_uploads;
create trigger protect_pending_upload_identity
before update on public.pending_uploads
for each row execute function public.protect_pending_upload_identity();

create or replace function public.claim_pending_uploads(batch_size integer default 5)
returns setof public.pending_uploads
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;

  batch_size := greatest(1, least(coalesce(batch_size, 5), 25));

  return query
  update public.pending_uploads pu
  set status = 'processing',
      locked_at = now(),
      locked_by = auth.uid(),
      attempt_count = pu.attempt_count + 1,
      last_error = null
  where pu.id in (
    select q.id
    from public.pending_uploads q
    where q.user_id = auth.uid()
      and q.status in ('queued', 'retrying')
      and q.next_attempt_at <= now()
    order by q.queued_at asc, q.created_at asc
    limit batch_size
    for update skip locked
  )
  returning pu.*;
end;
$$;

create or replace function public.retry_stale_pending_uploads(lock_timeout interval default interval '15 minutes')
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  changed integer;
begin
  if auth.uid() is null then
    return 0;
  end if;

  update public.pending_uploads
  set status = 'retrying',
      next_attempt_at = now(),
      locked_at = null,
      locked_by = null,
      last_error = coalesce(last_error, 'Upload lock expired')
  where user_id = auth.uid()
    and status = 'processing'
    and locked_at < now() - lock_timeout;

  get diagnostics changed = row_count;
  return changed;
end;
$$;

alter table public.pending_uploads enable row level security;

drop policy if exists "users can read own pending uploads" on public.pending_uploads;
create policy "users can read own pending uploads"
on public.pending_uploads for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "members can queue own uploads" on public.pending_uploads;
create policy "members can queue own uploads"
on public.pending_uploads for insert
to authenticated
with check (
  user_id = auth.uid()
  and public.is_album_member(album_id)
);

drop policy if exists "users can update own pending uploads" on public.pending_uploads;
create policy "users can update own pending uploads"
on public.pending_uploads for update
to authenticated
using (user_id = auth.uid())
with check (
  user_id = auth.uid()
  and public.is_album_member(album_id)
);

drop policy if exists "users can delete own pending uploads" on public.pending_uploads;
create policy "users can delete own pending uploads"
on public.pending_uploads for delete
to authenticated
using (user_id = auth.uid());

grant select, insert, update, delete on public.pending_uploads to authenticated;
revoke execute on function public.claim_pending_uploads(integer) from public, anon, authenticated;
revoke execute on function public.retry_stale_pending_uploads(interval) from public, anon, authenticated;
revoke execute on function public.protect_pending_upload_identity() from public, anon, authenticated;
grant execute on function public.claim_pending_uploads(integer) to authenticated;
grant execute on function public.retry_stale_pending_uploads(interval) to authenticated;
