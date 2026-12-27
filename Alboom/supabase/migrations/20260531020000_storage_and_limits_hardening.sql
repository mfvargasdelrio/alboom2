-- ===========================================================================
-- Hardening parte 2 — cierra 2 huecos más detectados en la base real:
--   (3) Cualquier usuario autenticado podía subir a CUALQUIER ruta del bucket
--       de fotos (incl. la carpeta de otro usuario) o sobrescribir archivos.
--   (6) El límite max_photos_per_user solo se validaba en el cliente; un usuario
--       podía saltarlo escribiendo directo contra la API.
-- ===========================================================================

-- ── (3) Storage: cada quien solo sube a su propia carpeta ───────────────────
-- La app sube siempre a '{album_id}/{user_id}/{archivo}'. La policy vieja solo
-- chequeaba el bucket, sin restringir la ruta. Replicamos la simetría de la
-- policy de DELETE ya existente, que usa foldername(name)[2] = auth.uid().
-- La lectura pública (Public read access) se mantiene sin cambios.
drop policy if exists "Authenticated users can upload" on storage.objects;
create policy "Authenticated users can upload"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'alubum-photos'
  and (storage.foldername(name))[2] = auth.uid()::text
);

-- ── (6) Límite de fotos por usuario aplicado en la base ─────────────────────
-- Espeja la lógica del cliente: si el álbum tiene max_photos_per_user (no null),
-- se cuenta cuántas fotos subió ese usuario y se bloquea al alcanzar el tope.
-- null = ilimitado. Sin exención para el dueño (igual que el cliente).
create or replace function public.enforce_photo_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  lim integer;
  cnt integer;
begin
  -- Mantenimiento service-role (sin JWT de usuario): sin restricción.
  if auth.uid() is null then
    return new;
  end if;

  select max_photos_per_user into lim
  from public.albums
  where id = new.album_id;

  if lim is null then
    return new; -- álbum sin límite
  end if;

  select count(*) into cnt
  from public.photos
  where album_id = new.album_id
    and uploaded_by = new.uploaded_by;

  if cnt >= lim then
    raise exception 'Alcanzaste el límite de % fotos para este álbum', lim
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_photo_limit on public.photos;
create trigger enforce_photo_limit
before insert on public.photos
for each row execute function public.enforce_photo_limit();
