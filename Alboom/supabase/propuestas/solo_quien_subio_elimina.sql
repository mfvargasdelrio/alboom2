-- PROPUESTA, SIN EJECUTAR. Antes corre consultas/reglas_mover_y_eliminar.sql: la primera fila
-- tiene que decir "SÍ".
--
-- Qué hace: una foto solo la puede eliminar quien la subió. Ni el dueño del álbum ni un editor
-- pueden eliminar las de otros, aunque usen una versión antigua de la app.
--
-- Cómo: agrega una regla RESTRICTIVA. Las permisivas se suman entre sí (basta una), pero la
-- restrictiva se exige siempre además de las otras. Por eso no hace falta conocer ni borrar
-- las reglas que existen hoy, y deshacerla deja todo exactamente como estaba.
--
-- Eliminar el álbum completo: el dueño ya no podría borrar una por una las fotos de los demás,
-- pero al borrar el álbum la base las elimina en cascada, y la cascada no pasa por esta regla.
-- Si el enlace no fuera en cascada, este script se detiene sin cambiar nada.
begin;

do $$
declare
  total int;
  en_cascada int;
begin
  select count(*), count(*) filter (where confdeltype = 'c') into total, en_cascada
  from pg_constraint
  where contype = 'f' and conrelid = 'public.photos'::regclass and confrelid = 'public.albums'::regclass;
  if total = 0 or total <> en_cascada then
    raise exception 'No se aplicó nada: "Eliminar álbum" dejaría de funcionar (enlaces: %, en cascada: %)', total, en_cascada;
  end if;
  if not (select relrowsecurity and not relforcerowsecurity from pg_class where oid = 'public.photos'::regclass) then
    raise exception 'No se aplicó nada: las reglas de la tabla photos están apagadas o forzadas';
  end if;
end $$;

drop policy if exists only_uploader_deletes on public.photos;
create policy only_uploader_deletes on public.photos as restrictive for delete
  using (uploaded_by = auth.uid());

commit;

-- Para deshacerla:
--   drop policy if exists only_uploader_deletes on public.photos;
