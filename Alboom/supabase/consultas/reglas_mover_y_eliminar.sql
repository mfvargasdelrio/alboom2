-- SOLO LECTURA: no cambia nada.
-- Muestra quién puede hoy mover y eliminar fotos, y si eliminar un álbum completo seguiría
-- funcionando con la regla "solo quien subió la foto puede eliminarla".
with enlaces as (
  select c.conname, c.conrelid::regclass::text as tabla, c.confrelid::regclass::text as apunta_a,
         c.conrelid, c.confrelid, c.confdeltype
  from pg_constraint c
  where c.contype = 'f'
    and c.confrelid in ('public.photos'::regclass, 'public.albums'::regclass)
), album as (
  select count(*) as total, count(*) filter (where confdeltype = 'c') as en_cascada
  from enlaces
  where conrelid = 'public.photos'::regclass and confrelid = 'public.albums'::regclass
), fotos as (
  select relrowsecurity as con_reglas, relforcerowsecurity as reglas_forzadas,
         pg_get_userbyid(relowner)::text as duena
  from pg_class where oid = 'public.photos'::regclass
)
select 1 as orden, 'RESULTADO' as tema, '¿Se puede aplicar la regla sin romper "Eliminar álbum"?' as nombre,
  case when album.total > 0 and album.total = album.en_cascada and fotos.con_reglas and not fotos.reglas_forzadas
       then 'SÍ' else 'NO: no la apliques todavía' end as valor,
  format('enlaces foto-álbum: %s, en cascada: %s, reglas activas: %s, reglas forzadas: %s, tabla de: %s',
         album.total, album.en_cascada, fotos.con_reglas, fotos.reglas_forzadas, fotos.duena) as detalle
from album, fotos
union all
select 2, 'Al eliminar ' || apunta_a, tabla || ' (' || conname || ')',
  case confdeltype when 'c' then 'se elimina también' when 'n' then 'queda sin enlace'
    when 'd' then 'vuelve a su valor inicial' else 'IMPIDE eliminar' end, null
from enlaces
union all
select 3, 'Regla en ' || schemaname || '.' || tablename, policyname::text, cmd || ' · ' || permissive,
  concat_ws(' || al guardar: ', qual, with_check)
from pg_policies
where (schemaname = 'public' and tablename = 'photos' and cmd in ('UPDATE', 'DELETE', 'ALL'))
   or (schemaname = 'storage' and tablename = 'objects' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL'))
order by orden, tema, nombre;
