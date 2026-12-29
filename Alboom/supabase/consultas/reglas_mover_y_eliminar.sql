-- SOLO LECTURA: no cambia nada.
-- Muestra quién puede hoy mover y eliminar fotos y archivos, y si se puede aplicar
-- propuestas/permisos_de_fotos.sql.
with revision as (
  select
    (select relrowsecurity from pg_class where oid = 'public.photos'::regclass) as fotos,
    (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass) as archivos,
    (select rolbypassrls or rolsuper from pg_roles where rolname = current_user) as ve_todo,
    (select count(*) from information_schema.columns
      where (table_schema, table_name, column_name) in (('public', 'albums', 'owner_id'),
        ('public', 'photos', 'uploaded_by'), ('public', 'photos', 'storage_path'),
        ('public', 'album_collaborators', 'role'))) as columnas,
    (select is_nullable from information_schema.columns
      where table_schema = 'public' and table_name = 'photos' and column_name = 'public_url') as url_opcional
)
select 1 as orden, 'RESULTADO' as tema, '¿Se puede aplicar la propuesta de permisos?' as nombre,
  case when fotos and archivos and ve_todo and columnas = 4 and url_opcional = 'YES'
       then 'SÍ' else 'NO: no la apliques todavía' end as valor,
  format('reglas en fotos: %s, reglas en archivos: %s, permiso para revisar archivos: %s, columnas: %s de 4, public_url opcional: %s',
         fotos, archivos, ve_todo, columnas, url_opcional) as detalle
from revision
union all
select 2, 'Fotos movidas antes con el error', 'Archivo en la carpeta de otro álbum', count(*)::text,
  'Si no es 0, no elimines álbumes y corre fotos_movidas_con_error.sql'
from public.photos where split_part(storage_path, '/', 1) <> album_id::text
union all
select 3, 'Al eliminar ' || c.confrelid::regclass, c.conrelid::regclass || ' (' || c.conname || ')',
  case c.confdeltype when 'c' then 'se elimina también' when 'n' then 'queda sin enlace'
    when 'd' then 'vuelve a su valor inicial' else 'IMPIDE eliminar' end, null
from pg_constraint c
where c.contype = 'f' and c.confrelid in ('public.photos'::regclass, 'public.albums'::regclass)
union all
select 4, 'Regla en ' || schemaname || '.' || tablename, policyname::text, cmd || ' · ' || permissive,
  concat_ws(' || al guardar: ', qual, with_check)
from pg_policies
where (schemaname = 'public' and tablename = 'photos' and cmd in ('UPDATE', 'DELETE', 'ALL'))
   or (schemaname = 'storage' and tablename = 'objects' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL'))
order by orden, tema, nombre;
