-- SOLO LECTURA: no cambia nada.
-- Fotos que se movieron de álbum pero cuyo archivo quedó en la carpeta del álbum anterior.
-- Si no devuelve filas, no hay ninguna.
select
  p.id                              as foto,
  p.taken_at                        as tomada,
  a.name                            as album_actual,
  coalesce(b.name, '(ya no existe)') as album_donde_quedo_el_archivo,
  p.media_type                      as tipo,
  exists (
    select 1 from storage.objects o
    where o.bucket_id = 'alubum-photos' and o.name = p.storage_path
  )                                 as el_archivo_existe,
  p.uploaded_by                     as subida_por,
  p.storage_path
from public.photos p
left join public.albums a on a.id = p.album_id
left join public.albums b on b.id::text = split_part(p.storage_path, '/', 1)
where p.storage_path is not null
  and split_part(p.storage_path, '/', 1) <> p.album_id::text
order by album_actual, p.taken_at;
