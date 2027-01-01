import { supabase } from '../../supabase';
import { albumPeopleIds } from '../utils/format';
import { sendPushBatch } from './pushNotifications';

// Avisos a los demás: lo que aparece en la pestaña Avisos de cada persona.

const nameOf = (user) => user.user_metadata?.full_name || user.email?.split('@')[0] || 'Alguien';

// El dueño y los colaboradores de un álbum, una vez cada uno, sin quien hizo la acción.
// El dueño no está en album_collaborators: por eso se busca aparte.
export const othersInAlbum = async (albumId, userId) => {
  const [{ data: album }, { data: members }] = await Promise.all([
    supabase.from('albums').select('owner_id').eq('id', albumId).maybeSingle(),
    supabase.from('album_collaborators').select('user_id').eq('album_id', albumId),
  ]);
  return albumPeopleIds(album?.owner_id, (members || []).map((m) => m.user_id)).filter((id) => id !== userId);
};

// Una tanda de fotos, un aviso. amount: "12 fotos"
export const tellAboutPhotos = async (user, album, amount) => {
  const others = await othersInAlbum(album.id, user.id);
  if (!others.length) return;
  const title = nameOf(user) + ' subió ' + amount;
  await supabase.from('notifications').insert(others.map((id) => ({
    user_id: id, type: 'new_photo', title, body: 'Álbum: ' + album.name, data: { album_id: album.id, by: user.id }, read: false,
  })));
  const data = { album_id: album.id, album_name: album.name, album_emoji: album.emoji };
  await sendPushBatch(others.map((id) => ({ userId: id, title, body: album.name, data })));
};

// Alguien entró con el link: lo sabe solo el dueño
export const tellOwnerJoined = async (albumId, albumName) => {
  const { data: { user } } = await supabase.auth.getUser();
  const { data: album } = await supabase.from('albums').select('owner_id').eq('id', albumId).maybeSingle();
  if (!user || !album?.owner_id || album.owner_id === user.id) return;
  await supabase.from('notifications').insert({
    user_id: album.owner_id, type: 'new_collaborator', title: nameOf(user) + ' se unió a ' + albumName,
    body: '', data: { album_id: albumId }, read: false,
  });
};
