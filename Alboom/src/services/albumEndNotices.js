import * as Notifications from 'expo-notifications';
import { supabase } from '../../supabase';
import { dbToAlbum } from '../utils/album';
import { NOTICE_PREFIX, planEndNotices } from '../utils/albumEndNotice';

// Deja programado en el teléfono el aviso de cada álbum que va a terminar, y al día si
// cambió la fecha o el nombre. No usa el servidor: llega aunque la app esté cerrada.

const readScheduled = async () => (await Notifications.getAllScheduledNotificationsAsync())
  .map(({ identifier, content }) => ({ identifier, title: content?.title, at: Number(content?.data?.at) }));

const cancel = (identifiers) => Promise.all(identifiers.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));

const sync = async () => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;
  // Las reglas de acceso solo entregan los álbumes propios y los compartidos conmigo
  const { data, error } = await supabase.from('albums')
    .select('id, name, start_date, end_date, date_filter, is_active, is_locked, created_at');
  if (error || !data) return; // sin señal: queda lo que ya estaba programado
  const plan = planEndNotices(data.map(dbToAlbum), await readScheduled());
  await cancel(plan.cancel);
  for (const { identifier, title, body, at, albumId } of plan.schedule) {
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: { title, body, data: { album_id: albumId, at } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'default' },
    });
  }
};

// De a una pasada, para no programar dos veces lo mismo
let last = Promise.resolve();
const inOrder = (task) => { last = last.then(task).catch((e) => console.log('aviso de término:', e?.message || e)); return last; };

export const syncAlbumEndNotices = () => inOrder(sync);

// Al cerrar sesión: otra persona podría usar este teléfono
export const clearAlbumEndNotices = () => inOrder(async () => {
  await cancel((await readScheduled()).map((n) => n.identifier).filter((id) => id.startsWith(NOTICE_PREFIX)));
});
