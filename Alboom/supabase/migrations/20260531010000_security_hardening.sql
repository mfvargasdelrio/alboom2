-- ===========================================================================
-- Hardening de seguridad — cierra 3 huecos detectados en la base real:
--   (2) Escalada de privilegios a 'editor' al auto-unirse a un álbum.
--   (4) Cualquiera podía sobrescribir el avatar de cualquier usuario.
--   (5) Cualquiera podía insertar notificaciones para cualquier usuario.
-- ===========================================================================

-- ── (2) Rol de colaborador: solo el dueño puede otorgar 'editor' ────────────
-- La policy collabs_insert permite auto-unirse cuando el álbum tiene
-- invitaciones abiertas, pero NO limita el valor de 'role'. Un no-dueño podía
-- insertarse (o luego actualizar su fila) con role='editor'. Este trigger:
--   • degrada a 'collab' cualquier auto-inserción que pida 'editor';
--   • bloquea cambios de rol/identidad por parte de no-dueños en UPDATE.
-- El dueño del álbum conserva control total.
create or replace function public.protect_collaborator_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Mantenimiento service-role (sin JWT de usuario): sin restricción.
  if auth.uid() is null then
    return new;
  end if;

  -- El dueño puede asignar/cambiar cualquier rol.
  if public.user_owns_album(new.album_id) then
    return new;
  end if;

  -- No-dueño: auto-unión solo como 'view' o 'collab' (nunca 'editor').
  if tg_op = 'INSERT' then
    if new.role is null or new.role not in ('view', 'collab') then
      new.role := 'collab';
    end if;
    return new;
  end if;

  -- UPDATE: un no-dueño no puede cambiar rol ni identidad
  -- (sí puede tocar columnas propias como upload_paused).
  if old.role is distinct from new.role
     or old.user_id is distinct from new.user_id
     or old.album_id is distinct from new.album_id then
    raise exception 'Solo el dueño del álbum puede cambiar el rol de un colaborador';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_collaborator_role on public.album_collaborators;
create trigger protect_collaborator_role
before insert or update on public.album_collaborators
for each row execute function public.protect_collaborator_role();

-- ── (4) Storage avatars: cada quien solo escribe su propio avatar ───────────
-- La app sube siempre a '{user_id}_avatar.jpg' (upsert). Restringimos
-- insert/update a ese nombre. La lectura pública se mantiene.
drop policy if exists "Avatar upload" on storage.objects;
create policy "Avatar upload"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'avatars'
  and name = auth.uid()::text || '_avatar.jpg'
);

drop policy if exists "Avatar update" on storage.objects;
create policy "Avatar update"
on storage.objects for update
to authenticated
using (
  bucket_id = 'avatars'
  and name = auth.uid()::text || '_avatar.jpg'
)
with check (
  bucket_id = 'avatars'
  and name = auth.uid()::text || '_avatar.jpg'
);

-- ── (5) Notificaciones: solo a sí mismo o a co-miembros de un álbum ─────────
-- Antes el check era 'authenticated', así que cualquiera podía spamear/forjar
-- notificaciones a cualquier user_id. Ahora se exige que emisor y destinatario
-- compartan el álbum (o que el destinatario sea uno mismo).
-- NOTA: la tabla notifications NO tiene columna album_id; el contexto del álbum
-- vive en data->>'album_id' (jsonb). La app inserta { album_id, photo_id } ahí.
create or replace function public.can_send_app_notification(target_user_id uuid, album uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when target_user_id = auth.uid() then true
    when album is null then false
    else
      exists (
        select 1 from public.albums a
        where a.id = album
          and (
            a.owner_id = auth.uid()
            or exists (
              select 1 from public.album_collaborators ac
              where ac.album_id = a.id and ac.user_id = auth.uid()
            )
          )
      )
      and exists (
        select 1 from public.albums a
        where a.id = album
          and (
            a.owner_id = target_user_id
            or exists (
              select 1 from public.album_collaborators ac
              where ac.album_id = a.id and ac.user_id = target_user_id
            )
          )
      )
  end;
$$;

drop policy if exists notif_insert on public.notifications;
create policy notif_insert
on public.notifications for insert
to authenticated
with check (public.can_send_app_notification(user_id, (data->>'album_id')::uuid));
