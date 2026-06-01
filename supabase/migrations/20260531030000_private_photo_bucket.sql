-- ===========================================================================
-- Hardening parte 3 — cierra el hueco (1): fotos de álbumes privados accesibles
-- por URL pública. El bucket 'alubum-photos' era public:true, así que cualquiera
-- con el link de una foto podía verla aunque el álbum fuera "Solo invitados".
--
-- Solución: bucket privado + lectura solo para miembros del álbum. El cliente
-- pasa a usar URLs firmadas (createSignedUrl), que SOLO puede generar quien tiene
-- permiso de SELECT vía esta RLS. Los álbumes públicos siguen siendo legibles por
-- cualquier usuario autenticado (se ven dentro de la app, no en web anónima: el
-- link compartido es un deep link alubum://join/ID).
--
-- Convención de ruta de los objetos: '{album_id}/{user_id}/{archivo}'.
--   foldername(name)[1] = album_id  ·  foldername(name)[2] = user_id
-- ===========================================================================

-- ── Bucket a privado ────────────────────────────────────────────────────────
update storage.buckets set public = false where id = 'alubum-photos';

-- ── Lectura: solo miembros del álbum (o álbum público) ──────────────────────
-- Reemplaza la policy "Public read access" que permitía leer a {public}.
drop policy if exists "Public read access" on storage.objects;
drop policy if exists "Album members can read" on storage.objects;
create policy "Album members can read"
on storage.objects for select
to authenticated
using (
  bucket_id = 'alubum-photos'
  -- Guarda anti-error: solo intentar el cast a uuid si el 1er segmento es un uuid.
  and (storage.foldername(name))[1] ~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and exists (
    select 1 from public.albums a
    -- OJO: calificar storage.objects.name. Sin calificar, `name` se resuelve a
    -- albums.name dentro de este subquery (shadowing) y la policy nunca matchea.
    where a.id = ((storage.foldername(storage.objects.name))[1])::uuid
      and (
        a.privacy = 'publico'
        or a.owner_id = auth.uid()
        or exists (
          select 1 from public.album_collaborators ac
          where ac.album_id = a.id and ac.user_id = auth.uid()
        )
      )
  )
);
