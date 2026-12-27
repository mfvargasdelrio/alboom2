const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule, root } = require('../helpers/loadModule.cjs');

const { planEndNotices, endNoticeAt } = loadModule('src/utils/albumEndNotice.js');
const { isAlbumFinished, splitHomeAlbums } = loadModule('src/utils/homeAlbums.js');

const day = (d, h = 12, m = 0) => new Date(2027, 0, d, h, m); // enero de 2027
const album = (id, extra) => ({
  id, name: 'Matrimonio Pedro', isActive: true, dateFilter: true, startDate: day(9, 18).toISOString(), endDate: day(10, 3).toISOString(), ...extra,
});
const plan = (albums, now, scheduled = []) => JSON.parse(JSON.stringify(planEndNotices(albums, scheduled, now)));
const scheduledFrom = ({ schedule }) => schedule.map(({ identifier, title, at }) => ({ identifier, title, at }));

test('término: aviso a las 10:00 del día siguiente, sin número de fotos', () => {
  const { cancel, schedule } = plan([album('a')], day(9));
  assert.deepEqual(cancel, []);
  assert.equal(schedule.length, 1);
  assert.equal(schedule[0].at, day(11, 10).getTime());
  assert.equal(schedule[0].title + '. ' + schedule[0].body, 'Matrimonio Pedro terminó. Mira todas las fotos');
  assert.equal(endNoticeAt(album('b', { endDate: new Date(2027, 0, 31, 20).toISOString() })), new Date(2027, 1, 1, 10).getTime(), 'cambio de mes');
});

test('término: no avisa de álbumes que ya habían terminado', () => {
  assert.deepEqual(plan([album('a')], day(11, 8)), { cancel: [], schedule: [] }, 'terminó anoche, antes de instalar esta versión');
  assert.deepEqual(plan([album('a')], day(25)), { cancel: [], schedule: [] });
});

test('término: una sola vez, y el aviso sobrevive entre el cierre y las 10:00', () => {
  const before = scheduledFrom(plan([album('a')], day(9)));
  assert.deepEqual(plan([album('a')], day(9, 20), before), { cancel: [], schedule: [] }, 'abrir la app no lo repite');
  assert.deepEqual(plan([album('a')], day(11, 8), before), { cancel: [], schedule: [] }, 'sigue en pie');
  assert.deepEqual(plan([album('a')], day(11, 11)), { cancel: [], schedule: [] }, 'ya salió: no vuelve');
});

test('término: se corrige si cambian la fecha o el nombre, y se cancela si ya no corresponde', () => {
  const before = scheduledFrom(plan([album('a')], day(9)));
  const id = before[0].identifier;
  const later = plan([album('a', { endDate: day(12).toISOString() })], day(9), before);
  assert.deepEqual([later.cancel, later.schedule[0].at], [[id], day(13, 10).getTime()]);
  assert.equal(plan([album('a', { name: 'Boda' })], day(9), before).schedule[0].title, 'Boda terminó');
  for (const gone of [[], [album('a', { dateFilter: false })], [album('a', { isLocked: true })]]) {
    assert.deepEqual(plan(gone, day(9), before), { cancel: [id], schedule: [] });
  }
  assert.deepEqual(plan([], day(9), [{ identifier: 'otro-aviso', title: 'x', at: 1 }]).cancel, [], 'no toca otros avisos');
});

test('término: un álbum pausado también termina ese día; uno oculto o sin fechas no avisa', () => {
  assert.equal(plan([album('a', { isActive: false })], day(9)).schedule[0].at, day(11, 10).getTime());
  assert.deepEqual(plan([album('b', { isLocked: true }), album('c', { endDate: null })], day(9)).schedule, []);
});

test('término: el álbum por dentro usa la misma regla que el inicio', () => {
  const now = day(11);
  const list = [album('fin'), album('sin-filtro', { dateFilter: false }), album('en-curso', { endDate: day(20).toISOString() }), album('pausado', { isActive: false, endDate: day(20).toISOString() })];
  const finished = Array.from(splitHomeAlbums(list, now).finished, (x) => x.album.id).sort();
  assert.deepEqual(list.filter((a) => isAlbumFinished(a, now)).map((a) => a.id).sort(), finished);
  assert.deepEqual(finished, ['fin'], 'pausar no termina el álbum');
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(app, /const isAlbumClosed = isAlbumFinished\(/);
  assert.doesNotMatch(app, /Álbum cerrado|ya no acepta fotos|Cierra (en|mañana)|Fecha de cierre/);
});

test('término: programa, corrige y limpia los avisos en el teléfono', async () => {
  const store = new Map();
  let rows = [], offline = false, session = { user: {} };
  const Notifications = {
    SchedulableTriggerInputTypes: { DATE: 'date' },
    getAllScheduledNotificationsAsync: async () => [...store.values()],
    cancelScheduledNotificationAsync: async (id) => { store.delete(id); },
    scheduleNotificationAsync: async (request) => { store.set(request.identifier, request); },
  };
  const supabase = {
    auth: { getSession: async () => ({ data: { session } }) },
    from: () => ({ select: async () => (offline ? { data: null, error: {} } : { data: rows, error: null }) }),
  };
  const { syncAlbumEndNotices, clearAlbumEndNotices } = loadModule('src/services/albumEndNotices.js', { 'expo-notifications': Notifications, '../../supabase': { supabase } });
  const soon = new Date(Date.now() + 2 * 86400000).toISOString();
  store.set('otro', { identifier: 'otro', content: {} });
  rows = [{ id: 'a', name: 'Paseo', start_date: soon, end_date: soon, date_filter: true, is_active: true }];
  await Promise.all([syncAlbumEndNotices(), syncAlbumEndNotices()]);
  assert.equal(store.size, 2);
  const notice = [...store.values()].find((n) => n.identifier !== 'otro');
  assert.equal(notice.content.data.album_id, 'a', 'al tocarlo abre el álbum');
  assert.equal(notice.trigger.type, 'date');
  offline = true; await syncAlbumEndNotices();
  assert.equal(store.size, 2, 'sin señal no se pierde');
  offline = false; rows = []; await syncAlbumEndNotices();
  assert.deepEqual([...store.keys()], ['otro'], 'salió del álbum');
  rows = [{ id: 'a', name: 'Paseo', start_date: soon, end_date: soon, date_filter: true, is_active: true }];
  await syncAlbumEndNotices(); await clearAlbumEndNotices();
  assert.deepEqual([...store.keys()], ['otro'], 'al cerrar sesión');
});
