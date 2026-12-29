import { supabase } from '../../supabase';
import { compressedBuffer } from './imageCompression';
import { validateImageBuffer } from '../utils/security';

const BUCKET = 'alubum-photos';

const must = ({ data, error }) => { if (error) throw error; return data; };

// Sube un archivo a un álbum: la usan la cámara del álbum y "Agregar fotos".
// key: marca del archivo (getAssetKey) para no repetirlo; null si no se conoce su fecha.
// retry: ya se intentó con esta misma ruta, y pudo llegar aunque la respuesta se perdiera.
// extra: otros campos de la foto. Devuelve 'added', o 'repeated' si ya estaba en el álbum.
export const uploadToAlbum = async ({ album, userId, uri, path, takenAt, key = null, video = false, contentType = 'image/jpeg', extra = {}, retry = false }) => {
  if (retry) {
    const saved = must(await supabase.from('photos').select('id').eq('storage_path', path).limit(1));
    if (saved?.length) return 'added';
  }
  if (key) {
    // Las que se subieron antes de que existiera la marca se reconocen por el segundo en que se tomaron
    const second = Math.floor(takenAt / 1000) * 1000;
    const old = must(await supabase.from('photos').select('id').eq('album_id', album.id).eq('uploaded_by', userId).is('asset_key', null)
      .gte('taken_at', new Date(second).toISOString()).lt('taken_at', new Date(second + 1000).toISOString()).limit(1));
    if (old?.length) return 'repeated';
  }

  const buffer = video ? await fetch(uri).then((r) => r.arrayBuffer()) : await compressedBuffer(uri, album.uploadQuality);
  const problem = video ? null : validateImageBuffer(buffer, contentType);
  if (problem) throw Object.assign(new Error(problem), { fatal: true });

  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, buffer, { contentType, upsert: false });
  if (uploadError && !(retry && /already exists|duplicate/i.test(uploadError.message || ''))) throw uploadError;

  const { error } = await supabase.from('photos').insert({
    album_id: album.id,
    uploaded_by: userId,
    storage_path: path,
    file_size: Math.round(buffer.byteLength),
    media_type: video ? 'video' : 'photo',
    taken_at: new Date(takenAt).toISOString(),
    ...(key ? { asset_key: key } : {}),
    ...extra,
  });
  if (error?.code === '23505') { // ese mismo archivo ya estaba en el álbum
    await supabase.storage.from(BUCKET).remove([path]);
    return 'repeated';
  }
  if (error) throw error;
  return 'added';
};
