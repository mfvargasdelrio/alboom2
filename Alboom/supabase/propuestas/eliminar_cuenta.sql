-- SIN EJECUTAR. Va junto con la función delete-account: no activar una sin la otra.
-- Crear esta función no borra nada. Solo la puede llamar delete-account, no la app.
--
-- Borra una cuenta y todos sus datos en un solo paso: si algo falla, no se borra nada.
-- No toca los archivos de las fotos. Devuelve las rutas de los que ya nadie usa, para que
-- delete-account los borre después.
begin;

create or replace function public.delete_account(p_user uuid)
returns text[]
language plpgsql security definer set search_path = ''
as $$
declare
  v_albums uuid[];
  v_photos uuid[];
  v_paths text[];
  t text;
begin
  if not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'Esa cuenta no existe';
  end if;

  select coalesce(array_agg(a.id), '{}') into v_albums from public.albums a where a.owner_id = p_user;
  select coalesce(array_agg(p.id), '{}') into v_photos
  from public.photos p where p.album_id = any(v_albums) or p.uploaded_by = p_user;

  -- 1. Anotar los archivos antes de borrar nada: los de esas fotos y los que haya en las
  --    carpetas de sus álbumes ({álbum}/{persona}/{archivo}) o en las suyas de otros álbumes
  select coalesce(array_agg(f.path), '{}') into v_paths
  from (
    select p.storage_path as path from public.photos p where p.id = any(v_photos)
    union
    select o.name from storage.objects o
    where o.bucket_id = 'alubum-photos'
      and (split_part(o.name, '/', 1) = any(v_albums::text[]) or split_part(o.name, '/', 2) = p_user::text)
  ) f
  where f.path <> '';

  -- 2. Borrar los datos. Un álbum de otra persona no se queda con una foto suya de portada
  update public.albums a set cover_url = null
  where a.owner_id <> p_user and exists (
    select 1 from public.photos p
    where p.id = any(v_photos) and p.storage_path <> '' and strpos(a.cover_url, p.storage_path) > 0);
  delete from public.notifications n
  where n.user_id = p_user
     or n.data ->> 'by' = p_user::text
     or n.data ->> 'album_id' = any(v_albums::text[])
     or n.data ->> 'photo_id' = any(v_photos::text[]);
  delete from public.photo_comments c where c.user_id = p_user or c.photo_id = any(v_photos);
  delete from public.photo_likes l where l.user_id = p_user or l.photo_id = any(v_photos);
  delete from public.pending_uploads q where q.user_id = p_user or q.album_id = any(v_albums);
  delete from public.auto_upload_optins o where o.user_id = p_user or o.album_id = any(v_albums);
  delete from public.photos p where p.id = any(v_photos);
  delete from public.album_collaborators c where c.user_id = p_user or c.album_id = any(v_albums);
  delete from public.albums a where a.id = any(v_albums);
  foreach t in array array['push_tokens', 'notification_settings', 'user_album_locks'] loop
    if to_regclass('public.' || t) is not null then
      execute format('delete from public.%I where user_id = $1', t) using p_user;
    end if;
  end loop;
  delete from public.profiles p where p.id = p_user;
  delete from auth.users u where u.id = p_user;

  -- 3. Un archivo que todavía usa la foto o la portada de otra persona se queda
  return (
    select coalesce(array_agg(f.path), '{}') from unnest(v_paths) as f(path)
    where not exists (select 1 from public.photos p where strpos(p.storage_path, f.path) > 0 or strpos(p.public_url, f.path) > 0)
      and not exists (select 1 from public.albums a where strpos(a.cover_url, f.path) > 0)
  );
end;
$$;

revoke all on function public.delete_account(uuid) from public, anon, authenticated;
grant execute on function public.delete_account(uuid) to service_role;

commit;

notify pgrst, 'reload schema';

-- Para deshacerlo: drop function if exists public.delete_account(uuid);
