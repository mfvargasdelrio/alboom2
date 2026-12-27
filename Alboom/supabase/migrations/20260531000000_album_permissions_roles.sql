-- ===========================================================================
-- Permisos de álbum: 3 roles de colaborador + toggle de descargas
-- ===========================================================================
-- Roles (album_collaborators.role):
--   'view'   → ver, reaccionar y comentar
--   'collab' → + subir fotos y borrar las propias
--   'editor' → + borrar cualquier foto del álbum y editar zona/fechas/portada
--   (el dueño se resuelve por albums.owner_id, no necesita fila aquí)
--
-- albums.allow_download → si es false, solo dueño/editor pueden descargar.
--   La descarga se aplica en el cliente (ocultar "Guardar"). No se puede
--   bloquear vía Storage RLS sin bloquear también la *visualización*, porque las
--   fotos se ven con la misma URL pública.
--
-- NOTA: esta base se creó SIN las funciones helper del baseline
-- (is_album_owner, etc.) y con políticas de nombres propios
-- (photos_insert / photos_delete / albums_update). Por eso esta migración es
-- autocontenida: chequea propiedad/rol con subconsultas inline y reescribe las
-- políticas existentes en lugar de crear nuevas con otros nombres.
-- ===========================================================================

-- ── albums: permitir/bloquear descargas ────────────────────────────────────
alter table public.albums
  add column if not exists allow_download boolean not null default true;

-- ── album_collaborators: migrar vocabulario de roles ───────────────────────
-- Quitar CUALQUIER check constraint previo sobre el rol (nombre desconocido)
-- para no chocar con el vocabulario nuevo.
do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
    where conrelid = 'public.album_collaborators'::regclass
      and contype = 'c'
  loop
    execute format('alter table public.album_collaborators drop constraint %I', r.conname);
  end loop;
end $$;

-- Todos los colaboradores existentes → 'collab' (preserva el comportamiento
-- real: hasta ahora cualquier colaborador podía subir). El dueño promueve a
-- 'editor' o degrada a 'view' manualmente cuando lo decida.
update public.album_collaborators
  set role = 'collab'
  where role is null or role <> 'view';

alter table public.album_collaborators
  alter column role set default 'collab';

alter table public.album_collaborators
  add constraint album_collaborators_role_check
  check (role in ('view', 'collab', 'editor'));

-- ── Photos: subir requiere rol con permiso (no 'view') ─────────────────────
drop policy if exists photos_insert on public.photos;
create policy photos_insert
on public.photos for insert
to authenticated
with check (
  auth.uid() = uploaded_by
  and (
    exists (
      select 1 from public.albums a
      where a.id = photos.album_id and a.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.album_collaborators ac
      where ac.album_id = photos.album_id
        and ac.user_id = auth.uid()
        and ac.role in ('collab', 'editor')
    )
  )
);

-- ── Photos: borrar — autor, dueño o editor ─────────────────────────────────
drop policy if exists photos_delete on public.photos;
create policy photos_delete
on public.photos for delete
to authenticated
using (
  auth.uid() = uploaded_by
  or exists (
    select 1 from public.albums a
    where a.id = photos.album_id and a.owner_id = auth.uid()
  )
  or exists (
    select 1 from public.album_collaborators ac
    where ac.album_id = photos.album_id
      and ac.user_id = auth.uid()
      and ac.role = 'editor'
  )
);

-- ── Albums: dueño o editor pueden actualizar (portada, fechas, etc.) ────────
-- Las columnas sensibles quedan reservadas al dueño vía trigger (abajo).
drop policy if exists albums_update on public.albums;
create policy albums_update
on public.albums for update
to authenticated
using (
  owner_id = auth.uid()
  or exists (
    select 1 from public.album_collaborators ac
    where ac.album_id = albums.id
      and ac.user_id = auth.uid()
      and ac.role = 'editor'
  )
)
with check (
  owner_id = auth.uid()
  or exists (
    select 1 from public.album_collaborators ac
    where ac.album_id = albums.id
      and ac.user_id = auth.uid()
      and ac.role = 'editor'
  )
);

-- ── Trigger: un editor (no dueño) no puede tocar columnas de control ────────
create or replace function public.protect_album_owner_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Sin JWT (service role / mantenimiento) o si es el dueño: sin restricción.
  if auth.uid() is null or old.owner_id = auth.uid() then
    return new;
  end if;
  if old.owner_id is distinct from new.owner_id
     or old.privacy is distinct from new.privacy
     or old.allow_download is distinct from new.allow_download
     or old.allow_collab_invites is distinct from new.allow_collab_invites
     or old.max_photos_per_user is distinct from new.max_photos_per_user then
    raise exception 'Solo el dueño puede cambiar privacidad, descargas, invitaciones, límite de fotos o transferir propiedad';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_album_owner_fields on public.albums;
create trigger protect_album_owner_fields
before update on public.albums
for each row execute function public.protect_album_owner_fields();
