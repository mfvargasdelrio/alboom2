-- SOLO LECTURA: no cambia nada.
-- Qué es cada foto de cada álbum, para saber por qué algunas se ven como un cuadro negro.
-- "posicion" cuenta como en la pantalla del álbum: 1 es la primera, arriba a la izquierda.
select
  a.name as album,
  row_number() over (partition by p.album_id order by p.taken_at desc) as posicion,
  to_char(p.taken_at at time zone 'America/Santiago', 'DD-MM-YYYY HH24:MI') as tomada,
  case
    when p.storage_path is null and p.public_url is null then 'SIN ARCHIVO ANOTADO'
    when o.name is null then 'EL ARCHIVO NO EXISTE'
    when p.media_type = 'video' or o.metadata->>'mimetype' like 'video/%' then 'VIDEO'
    when o.metadata->>'mimetype' not like 'image/%' then 'NO ES IMAGEN'
    when lower(o.name) ~ '\.(heic|heif)$' or o.metadata->>'mimetype' ~ 'hei[cf]' then 'FOTO HEIC'
    when (o.metadata->>'size')::bigint > 25 * 1024 * 1024 or p.width::bigint * p.height > 50000000
      then 'MUY GRANDE PARA MINIATURA'
    when (o.metadata->>'size')::bigint < 20 * 1024 then 'MUY LIVIANA (¿imagen negra?)'
    else 'normal'
  end as que_es,
  p.media_type as tipo_anotado,
  o.metadata->>'mimetype' as tipo_real,
  lower(substring(coalesce(p.storage_path, p.public_url) from '\.([A-Za-z0-9]+)(\?.*)?$')) as extension,
  round((o.metadata->>'size')::numeric / 1024) as peso_kb,
  p.width as ancho,
  p.height as alto,
  p.storage_path is not null as tiene_storage_path,
  p.public_url is not null as tiene_public_url,
  p.storage_path,
  p.public_url,
  p.id as foto
from public.photos p
join public.albums a on a.id = p.album_id
left join storage.objects o on o.bucket_id = 'alubum-photos'
  and o.name = coalesce(p.storage_path, split_part(p.public_url, '/alubum-photos/', 2))
order by album, p.album_id, posicion
limit 5000;
