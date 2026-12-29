-- SOLO LECTURA: no cambia nada.
-- Reglas que hoy deciden quién puede mover y eliminar fotos y sus archivos.
select tablename as tabla, cmd as accion, permissive as tipo, policyname as regla,
       qual as condicion, with_check as condicion_al_guardar
from pg_policies
where (schemaname = 'storage' and tablename = 'objects' and cmd in ('DELETE', 'INSERT', 'ALL'))
   or (schemaname = 'public' and tablename = 'photos' and cmd in ('UPDATE', 'DELETE', 'ALL'))
order by tabla, accion, regla;
