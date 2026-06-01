-- ===========================================================================
-- Bug funcional (10): los álbumes públicos no funcionaban.
--
-- La policy SELECT de albums ("usuarios ven sus albums") solo permitía leer
-- al dueño o a colaboradores; no contemplaba privacy='publico'. Resultado: un
-- usuario nuevo que abría el deep link alubum://join/{id} de un álbum PÚBLICO
-- no podía siquiera LEER el álbum → "Link inválido". Y aunque lo leyera, el
-- self-join (collabs_insert) exige album_allows_invites (allow_collab_invites),
-- que por defecto es false, así que tampoco podía unirse.
--
-- Los álbumes privados no se ven afectados: a esos el dueño agrega gente de
-- forma directa (su insert pasa por user_owns_album), y el colaborador queda
-- habilitado por la cláusula de membresía ya existente.
--
-- Fix no destructivo: dos policies permissive nuevas (se combinan con OR con
-- las existentes). No se tocan las policies actuales.
-- ===========================================================================

-- ── (10a) Leer álbumes públicos: cualquier autenticado ──────────────────────
drop policy if exists albums_select_public on public.albums;
create policy albums_select_public
on public.albums for select
to authenticated
using (privacy = 'publico');

-- ── (10b) Auto-unirse a un álbum público como colaborador ───────────────────
-- Solo puede insertar su propia fila (user_id = auth.uid()) y solo en álbumes
-- públicos. El trigger protect_collaborator_role ya degrada el rol a 'collab'/
-- 'view' para no-dueños, así que no hay riesgo de auto-promoción a 'editor'.
drop policy if exists collabs_insert_public on public.album_collaborators;
create policy collabs_insert_public
on public.album_collaborators for insert
to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.albums a
    where a.id = album_collaborators.album_id
      and a.privacy = 'publico'
  )
);
