-- NO EJECUTAR: nunca se aplicó y la reemplaza 20261228000000_auto_upload_queue_and_album_lock.sql

-- ===========================================================================
-- Feature: "Álbumes privados" con clave (estilo Carpeta bloqueada de Google Fotos)
--
-- Modelo:
--   • UNA clave por usuario (no por álbum), seteada desde el perfil.
--   • El dueño marca un álbum como is_locked = true → la app lo oculta del
--     listado y exige la clave para abrirlo.
--   • La clave se guarda HASHEADA (bcrypt, pgcrypto) en una tabla aparte que el
--     cliente NO puede leer (RLS sin policies). Solo las RPCs SECURITY DEFINER
--     la tocan, así el hash nunca viaja al cliente.
--
-- Nota de alcance: el bloqueo es una compuerta de UI respaldada por verificación
-- en servidor (como Google Fotos). No es cifrado E2E: el dueño autenticado
-- igual puede leer sus propias fotos por API. Apropiado para foto de consumo.
-- ===========================================================================

create extension if not exists pgcrypto with schema extensions;

-- ── Marca de álbum bloqueado ────────────────────────────────────────────────
alter table public.albums
  add column if not exists is_locked boolean not null default false;

-- ── Tabla privada con el hash de la clave (1 por usuario) ────────────────────
-- RLS activada y SIN policies: nadie accede directo; solo las RPCs definer.
create table if not exists public.user_album_locks (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  lock_hash  text not null,
  updated_at timestamptz not null default now()
);
alter table public.user_album_locks enable row level security;

-- ── ¿El usuario ya tiene clave configurada? ─────────────────────────────────
create or replace function public.has_album_lock()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.user_album_locks where user_id = auth.uid());
$$;

-- ── Setear / cambiar la clave ───────────────────────────────────────────────
-- Si ya existe, exige la clave actual (salvo que no haya ninguna todavía).
create or replace function public.set_album_lock(new_password text, current_password text default null)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  existing text;
begin
  if auth.uid() is null then
    return false;
  end if;
  if new_password is null or char_length(new_password) < 4 then
    raise exception 'La clave debe tener al menos 4 caracteres';
  end if;

  select lock_hash into existing from public.user_album_locks where user_id = auth.uid();

  -- Si ya hay clave, validar la actual antes de cambiarla.
  if existing is not null then
    if current_password is null
       or existing <> extensions.crypt(current_password, existing) then
      raise exception 'La clave actual no es correcta';
    end if;
  end if;

  insert into public.user_album_locks (user_id, lock_hash, updated_at)
  values (auth.uid(), extensions.crypt(new_password, extensions.gen_salt('bf')), now())
  on conflict (user_id)
  do update set lock_hash = excluded.lock_hash, updated_at = now();

  return true;
end;
$$;

-- ── Verificar la clave (para desbloquear la sesión) ─────────────────────────
create or replace function public.verify_album_lock(password text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.user_album_locks
    where user_id = auth.uid()
      and lock_hash = extensions.crypt(password, lock_hash)
  );
$$;

-- ── Quitar la clave (exige la clave actual) y desbloquear los álbumes ────────
create or replace function public.clear_album_lock(current_password text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  ok boolean;
begin
  select public.verify_album_lock(current_password) into ok;
  if not ok then
    return false;
  end if;
  delete from public.user_album_locks where user_id = auth.uid();
  -- Al quitar la clave, los álbumes dejan de estar bloqueados.
  update public.albums set is_locked = false
    where owner_id = auth.uid() and is_locked = true;
  return true;
end;
$$;

grant execute on function public.has_album_lock() to authenticated;
grant execute on function public.set_album_lock(text, text) to authenticated;
grant execute on function public.verify_album_lock(text) to authenticated;
grant execute on function public.clear_album_lock(text) to authenticated;
