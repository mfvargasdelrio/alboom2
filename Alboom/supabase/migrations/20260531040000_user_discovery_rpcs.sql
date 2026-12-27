-- ===========================================================================
-- Hardening parte 4 — cierra el hueco (8): email harvesting.
-- La policy profiles_select usaba `using (true)`: cualquier usuario autenticado
-- podía leer full_name + email de TODOS los usuarios (incl. barridos masivos).
--
-- Solución (Opción B): mover el descubrimiento de usuarios a RPCs SECURITY
-- DEFINER controladas, y restringir la lectura directa de profiles a:
--   • uno mismo, o
--   • co-miembros de algún álbum (dueño/colaborador en común).
--
-- Los dos flujos que necesitaban leer profiles ajenos:
--   • Buscar usuarios para invitar  → search_users(search_term)
--   • Cruzar contactos del teléfono  → match_contacts(emails)
-- search_users NO devuelve email (anti-harvest); match_contacts sí, porque el
-- que llama YA tiene esos emails (vienen de su agenda).
-- ===========================================================================

-- ── (8a) Buscar usuarios por nombre o email, sin exponer emails ──────────────
create or replace function public.search_users(search_term text)
returns table (id uuid, full_name text, avatar_url text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.full_name, p.avatar_url
  from public.profiles p
  where char_length(btrim(coalesce(search_term, ''))) >= 2
    and p.id <> auth.uid()
    and (
      p.full_name ilike '%' || search_term || '%'
      or p.email ilike '%' || search_term || '%'
    )
  order by p.full_name
  limit 20;
$$;

-- ── (8b) Cruzar contactos: solo confirma coincidencias de emails que ya tenés ─
create or replace function public.match_contacts(emails text[])
returns table (id uuid, full_name text, email text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.full_name, p.email
  from public.profiles p
  where p.id <> auth.uid()
    and lower(p.email) = any (
      select lower(e) from unnest(coalesce(emails, '{}'::text[])) as e
    )
  limit 2000;
$$;

grant execute on function public.search_users(text) to authenticated;
grant execute on function public.match_contacts(text[]) to authenticated;

-- ── (8c) Lectura directa de profiles: solo uno mismo o co-miembros ──────────
drop policy if exists profiles_select on public.profiles;
create policy profiles_select
on public.profiles for select
to authenticated
using (
  id = auth.uid()
  or exists (
    select 1 from public.albums a
    where (
        a.owner_id = auth.uid()
        or exists (
          select 1 from public.album_collaborators ac
          where ac.album_id = a.id and ac.user_id = auth.uid()
        )
      )
      and (
        a.owner_id = profiles.id
        or exists (
          select 1 from public.album_collaborators ac2
          where ac2.album_id = a.id and ac2.user_id = profiles.id
        )
      )
  )
);
