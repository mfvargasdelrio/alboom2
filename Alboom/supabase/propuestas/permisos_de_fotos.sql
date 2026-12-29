-- PROPUESTA PENDIENTE DE APROBACIÓN, SIN EJECUTAR.
-- Antes corre consultas/reglas_mover_y_eliminar.sql: la primera fila tiene que decir "SÍ".
--
-- Regla: quien creó el álbum puede eliminar y mover las fotos de todos. Los demás, también los
-- editores, solo las que subieron. Son tres permisos y se aplican juntos: si algo falla, no
-- cambia nada. No borra ninguna regla existente; al final está cómo deshacerlo.
begin;

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.photos'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass) then
    raise exception 'No se aplicó nada: las reglas de fotos o de archivos están apagadas';
  end if;
end $$;

-- ── 1. Eliminar fotos ───────────────────────────────────────────────────────
-- La restrictiva se exige siempre, además de las que ya existan: así los editores dejan de
-- poder eliminar las de otros sin tener que conocer el nombre de las reglas actuales. La
-- permisiva asegura que el dueño y quien subió la foto sí puedan. Eliminar el álbum completo
-- sigue igual, porque el dueño puede eliminar todas.
drop policy if exists uploader_or_owner_deletes_only on public.photos;
create policy uploader_or_owner_deletes_only on public.photos as restrictive for delete
  using (uploaded_by = auth.uid() or exists (
    select 1 from public.albums a where a.id = photos.album_id and a.owner_id = auth.uid()));

drop policy if exists uploader_or_owner_deletes on public.photos;
create policy uploader_or_owner_deletes on public.photos for delete to authenticated
  using (uploaded_by = auth.uid() or exists (
    select 1 from public.albums a where a.id = photos.album_id and a.owner_id = auth.uid()));

-- ── 2. Mover fotos que subieron otras personas ──────────────────────────────
-- Son funciones y no una regla de UPDATE, porque una regla dejaría al dueño cambiar cualquier
-- dato de la foto, incluso quién la subió. Estas solo cambian el álbum y el archivo.
create or replace function public.can_move_photos(p_from uuid, p_to uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and p_from <> p_to
    and exists (select 1 from public.albums a where a.id = p_from and a.owner_id = auth.uid())
    and (exists (select 1 from public.albums a where a.id = p_to and a.owner_id = auth.uid())
      or exists (select 1 from public.album_collaborators c
        where c.album_id = p_to and c.user_id = auth.uid() and c.role in ('collab', 'editor')));
$$;

create or replace function public.move_photo(p_photo uuid, p_from uuid, p_to uuid, p_path text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if public.can_move_photos(p_from, p_to) is not true then
    raise exception 'No puedes mover fotos entre estos álbumes' using errcode = '42501';
  end if;
  -- El archivo nuevo va en '{destino}/{quien mueve}/', ya existe y no es de otra foto
  if p_path is null
     or p_path !~ ('^' || p_to::text || '/' || auth.uid()::text || '/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'alubum-photos' and o.name = p_path)
     or exists (select 1 from public.photos p where p.storage_path = p_path) then
    raise exception 'El archivo de destino no es válido' using errcode = '22023';
  end if;
  update public.photos set album_id = p_to, storage_path = p_path, public_url = null
  where id = p_photo and album_id = p_from;
  return found;
end;
$$;

-- ── 3. Borrar archivos que ya nadie usa ─────────────────────────────────────
-- Hoy cada persona solo puede borrar sus propios archivos. Sin esto, cuando el dueño elimina o
-- mueve la foto de otra persona, el archivo original queda guardado ocupando espacio.
create or replace function public.photo_file_in_use(p_path text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.photos p
    where p.storage_path = p_path
       or (p.storage_path is null and right(p.public_url, length(p_path) + 1) = '/' || p_path));
$$;

drop policy if exists alboom_owner_deletes_unused_files on storage.objects;
create policy alboom_owner_deletes_unused_files on storage.objects for delete to authenticated
  using (
    bucket_id = 'alubum-photos'
    and (storage.foldername(name))[1] in (
      select a.id::text from public.albums a where a.owner_id = auth.uid())
    and not public.photo_file_in_use(name));

revoke execute on function public.can_move_photos(uuid, uuid),
  public.move_photo(uuid, uuid, uuid, text), public.photo_file_in_use(text) from public, anon;
grant execute on function public.can_move_photos(uuid, uuid),
  public.move_photo(uuid, uuid, uuid, text), public.photo_file_in_use(text) to authenticated;

commit;

notify pgrst, 'reload schema';

-- ── Para deshacerlo todo ────────────────────────────────────────────────────
-- begin;
-- drop policy if exists uploader_or_owner_deletes_only on public.photos;
-- drop policy if exists uploader_or_owner_deletes on public.photos;
-- drop policy if exists alboom_owner_deletes_unused_files on storage.objects;
-- drop function if exists public.move_photo(uuid, uuid, uuid, text);
-- drop function if exists public.can_move_photos(uuid, uuid);
-- drop function if exists public.photo_file_in_use(text);
-- commit;
-- notify pgrst, 'reload schema';
