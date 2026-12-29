-- PROPUESTA, SIN EJECUTAR. Requiere la aprobación del dueño del proyecto.
--
-- Motivo: la regla actual de Storage solo deja borrar los archivos propios. Cuando el dueño
-- elimina del álbum una foto que subió otra persona, la foto desaparece pero su archivo queda
-- guardado para siempre, ocupando espacio.
--
-- Qué agrega: el dueño y los editores (los mismos que ya pueden eliminar cualquier foto del
-- álbum) pueden borrar también el archivo, y solo si ninguna foto lo está usando. No cambia
-- ni quita ninguna regla existente.
begin;

create or replace function public.photo_file_in_use(p_path text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.photos p
    where p.storage_path = p_path
       or (p.storage_path is null and right(p.public_url, length(p_path) + 1) = '/' || p_path)
  );
$$;
revoke execute on function public.photo_file_in_use(text) from public, anon;
grant execute on function public.photo_file_in_use(text) to authenticated;

drop policy if exists alboom_admins_delete_unused_files on storage.objects;
create policy alboom_admins_delete_unused_files on storage.objects for delete to authenticated
using (
  bucket_id = 'alubum-photos'
  and (storage.foldername(name))[1] in (
    select a.id::text from public.albums a where a.owner_id = auth.uid()
    union
    select c.album_id::text from public.album_collaborators c
    where c.user_id = auth.uid() and c.role = 'editor'
  )
  and not public.photo_file_in_use(name)
);

commit;

-- Para deshacerla:
--   drop policy if exists alboom_admins_delete_unused_files on storage.objects;
--   drop function if exists public.photo_file_in_use(text);
