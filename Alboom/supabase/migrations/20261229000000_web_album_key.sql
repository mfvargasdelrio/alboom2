-- ===========================================================================
-- Página web del link de invitación: comprobar la clave de un álbum con clave.
--
-- Cómo ejecutarlo: Supabase → SQL Editor → pegar todo → Run. Se puede repetir.
-- Requiere 20261228000000_auto_upload_queue_and_album_lock.sql (ya aplicado).
--
-- No cambia ninguna regla de acceso. Solo la función album-web puede usar esto:
-- ni la app ni un visitante pueden llamarla ni leer la tabla.
-- Máximo 10 claves equivocadas por álbum cada hora: sin tope, una clave de
-- 4 números se adivina en minutos.
-- ===========================================================================

begin;

create table if not exists public.web_album_key_attempts (
  album_id uuid primary key references public.albums(id) on delete cascade,
  failures integer not null,
  since timestamptz not null default now()
);
alter table public.web_album_key_attempts enable row level security;
revoke all on public.web_album_key_attempts from public, anon, authenticated;

-- Devuelve 'ok', 'incorrecta' o 'espera'
create or replace function public.check_web_album_key(p_album uuid, p_password text)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  used integer;
begin
  -- Se anota el intento ANTES de comparar: así muchos intentos a la vez también cuentan.
  insert into public.web_album_key_attempts as t (album_id, failures) values (p_album, 1)
  on conflict (album_id) do update
    set failures = case when t.since < now() - interval '1 hour' then 1 else t.failures + 1 end,
        since = case when t.since < now() - interval '1 hour' then now() else t.since end
  returning failures into used;
  if used > 10 then
    return 'espera';
  end if;

  if exists (
    select 1 from public.albums a
    join public.user_album_locks l on l.user_id = a.owner_id
    where a.id = p_album and l.lock_hash = extensions.crypt(p_password, l.lock_hash)
  ) then
    update public.web_album_key_attempts set failures = failures - 1 where album_id = p_album; -- la correcta no cuenta
    return 'ok';
  end if;
  return 'incorrecta';
end;
$$;

revoke execute on function public.check_web_album_key(uuid, text) from public, anon, authenticated;
grant execute on function public.check_web_album_key(uuid, text) to service_role;

commit;

notify pgrst, 'reload schema';

-- ── Comprobación: debe decir "ok" ───────────────────────────────────────────
select 'Clave en la web' as revision,
  case when has_function_privilege('service_role', 'public.check_web_album_key(uuid,text)', 'execute')
    and not has_function_privilege('anon', 'public.check_web_album_key(uuid,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.check_web_album_key(uuid,text)', 'execute')
    and not has_table_privilege('anon', 'public.web_album_key_attempts', 'select')
  then 'ok' else 'REVISAR: permisos' end as resultado;
