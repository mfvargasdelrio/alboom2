const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { loadModule } = require('../helpers/loadModule.cjs');

const { noticeRows } = loadModule('src/utils/notices.js');

const at = (minute) => new Date(Date.UTC(2027, 0, 1, 12, minute)).toISOString();
let n = 0;
const notice = (minute, title, more) => ({ id: 'n' + ++n, type: 'new_photo', title, body: 'Álbum: Casa', data: { album_id: 'casa' }, read: false, created_at: at(minute), ...more });
const titles = (list) => Array.from(noticeRows(list), (r) => r.title); // copia: loadModule corre en otro contexto

test('avisos: las fotos seguidas de una persona en un álbum son una fila que suma', () => {
  const list = [notice(0, 'Ana subió 3 fotos'), notice(5, 'Luis comentó tu foto', { type: 'comment', body: '"hola"' }), notice(59, 'Ana subió 1 foto')];
  const [row, comment] = noticeRows(list);
  assert.equal(row.title, 'Ana subió 4 fotos a Casa');
  assert.equal(row.body, '');
  assert.equal(row.created_at, at(59), 'con la hora de la última');
  assert.deepEqual(Array.from(row.ids), [list[2].id, list[0].id]);
  assert.equal(comment.title, 'Luis comentó tu foto');
  assert.equal(list[0].title, 'Ana subió 3 fotos', 'no cambia los avisos originales');
});

test('avisos: una hora o más, otra persona u otro álbum van aparte', () => {
  assert.deepEqual(titles([notice(0, 'Ana subió 1 foto'), notice(60, 'Ana subió 2 fotos')]), ['Ana subió 2 fotos a Casa', 'Ana subió 1 foto a Casa']);
  assert.equal(titles([notice(0, 'Ana subió 1 foto'), notice(1, 'Luis subió 1 foto')]).length, 2);
  assert.deepEqual(titles([notice(0, 'Ana subió 1 foto'), notice(1, 'Ana subió 1 foto', { body: 'Álbum: Boda', data: { album_id: 'boda' } })]), ['Ana subió 1 foto a Boda', 'Ana subió 1 foto a Casa']);
  const by = (id) => ({ data: { album_id: 'casa', by: id } });
  assert.equal(titles([notice(0, 'Ana subió 1 foto', by('a1')), notice(1, 'Ana subió 1 foto', by('a2'))]).length, 2, 'dos personas con el mismo nombre');
});

test('avisos: videos, texto antiguo, y lo que no son fotos no se junta', () => {
  assert.deepEqual(titles([notice(0, 'Ana subió 1 video'), notice(1, 'Ana subió 2 videos')]), ['Ana subió 3 videos a Casa']);
  assert.deepEqual(titles([notice(0, 'Ana subió 1 video'), notice(1, 'Ana subió 2 fotos')]), ['Ana subió 3 fotos y videos a Casa']);
  assert.deepEqual(titles([notice(0, 'Ana subió 1 foto', { body: 'Album: Casa' })]), ['Ana subió 1 foto a Casa']);
  for (const type of ['comment', 'like', 'new_collaborator']) assert.equal(titles([notice(0, 'Ana subió 1 foto', { type }), notice(1, 'Ana subió 1 foto', { type })]).length, 2);
  assert.deepEqual(titles([notice(0, '3 fotos subidas', { type: 'upload_success' })]), [], 'los recibos propios no se ven');
});

test('avisos: una fila está leída solo si lo está todo lo que junta', () => {
  const read = { read: true };
  const [mixed] = noticeRows([notice(0, 'Ana subió 3 fotos', read), notice(1, 'Ana subió 1 foto')]);
  assert.equal(mixed.read, false);
  assert.equal(mixed.readIds.length, 1);
  assert.equal(noticeRows([notice(0, 'Ana subió 3 fotos', read), notice(1, 'Ana subió 1 foto', read)])[0].read, true);
});

const service = ({ owner = 'duena', members = ['yo', 'luis'], me = 'yo', recipients } = {}) => {
  const log = { rows: [], push: [], asked: [] };
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: me, user_metadata: { full_name: 'Ana' } } } }) },
    // Sin `recipients`, la función todavía no está en la base
    rpc: async (name, args) => {
      log.asked.push(name + ' ' + args.p_kind + ' ' + args.p_push);
      return recipients ? recipients(args) : { data: null, error: { code: 'PGRST202' } };
    },
    from: (table) => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: owner && { owner_id: owner } }),
        insert: async (v) => { assert.equal(table, 'notifications'); log.rows.push(...[].concat(v)); return { error: null }; },
        then: (a, b) => Promise.resolve({ data: members.map((user_id) => ({ user_id })) }).then(a, b) };
      return q;
    },
  };
  return { log, ...loadModule('src/services/albumNotices.js', { '../../supabase': { supabase }, '@react-native-async-storage/async-storage': { default: {} }, './pushNotifications': { sendPushBatch: async (m) => { log.push.push(...m); } } }) };
};
const me = { id: 'yo', user_metadata: { full_name: 'Ana' } };
const ids = (list) => list.map((x) => x.user_id || x.userId).join();

test('avisos: las fotos llegan al dueño y a los colaboradores, una vez y no a quien las subió', async () => {
  const s = service();
  await s.tellAboutPhotos(me, { id: 'casa', name: 'Casa' }, '12 fotos');
  assert.equal(ids(s.log.rows), 'duena,luis');
  assert.equal(ids(s.log.push), 'duena,luis');
  assert.equal(titles([{ ...s.log.rows[0], id: 'x', created_at: at(0) }])[0], 'Ana subió 12 fotos a Casa');
  assert.equal((await service({ members: ['duena', 'yo', 'luis'] }).whoToTell('casa', 'yo', 'like')).rows.join(), 'duena,luis', 'dueño repetido');
  assert.equal((await service({ owner: 'yo' }).whoToTell('casa', 'yo', 'like')).push.join(), 'luis');
  const alone = service({ owner: 'yo', members: [] });
  await alone.tellAboutPhotos(me, { id: 'casa', name: 'Casa' }, '1 foto');
  assert.equal(alone.log.rows.length + alone.log.push.length, 0);
});

test('avisos: cuando alguien se une con el link lo sabe solo el dueño', async () => {
  const s = service();
  await s.tellOwnerJoined('casa', 'Casa Prueba');
  assert.equal(ids(s.log.rows), 'duena');
  assert.equal(s.log.rows[0].title, 'Ana se unió a Casa Prueba');
  assert.equal(s.log.push.length, 0);
  const own = service({ owner: 'yo' });
  await own.tellOwnerJoined('casa', 'Casa Prueba');
  assert.equal(own.log.rows.length, 0);
});

test('avisos: con la función en la base se respetan los interruptores de cada persona', async () => {
  const answer = (rows, push) => ({ recipients: ({ p_push }) => ({ data: p_push ? push : rows, error: null }) });
  const s = service(answer(['duena', 'luis'], ['luis']));
  await s.tellAboutPhotos(me, { id: 'casa', name: 'Casa' }, '1 foto');
  assert.equal(ids(s.log.rows), 'duena,luis');
  assert.equal(ids(s.log.push), 'luis', 'con el push apagado queda la fila');
  assert.equal(s.log.asked.join(), 'notice_recipients new_photo false,notice_recipients new_photo true');
  const off = service(answer([], []));
  await off.tellAboutPhotos(me, { id: 'casa', name: 'Casa' }, '1 foto');
  await off.tellOwnerJoined('casa', 'Casa');
  assert.equal(off.log.rows.length + off.log.push.length, 0);
  const joined = service(answer(['duena'], []));
  await joined.tellOwnerJoined('casa', 'Casa');
  assert.equal(ids(joined.log.rows), 'duena');
});

test('perfil: zonas, texto de avisos y espacio', async () => {
  const { zoneCountOf, noticesLabel } = loadModule('src/utils/profile.js');
  assert.equal(zoneCountOf({ zones: JSON.stringify([{}, {}, {}]), lat: 1 }), 3);
  assert.equal(zoneCountOf({ zones: [{}], lat: null }), 1);
  assert.equal(zoneCountOf({ zones: null, lat: -33 }), 1);
  assert.equal(zoneCountOf({ zones: '[]', lat: null }), 0);
  assert.equal(noticesLabel(null), 'Activadas', 'sin ajustes guardados');
  assert.equal(noticesLabel({ push_enabled: true, new_photos: true, comments: true, new_collaborators: true }), 'Activadas');
  assert.equal(noticesLabel({ push_enabled: true, weekly_summary: false }), 'Activadas', 'el resumen no cuenta');
  assert.equal(noticesLabel({ push_enabled: true, comments: false }), 'Personalizado');
  assert.equal(noticesLabel({ push_enabled: false, comments: false }), 'Desactivadas');
  const used = (answer) => loadModule('src/services/storageUsage.js', { '../../supabase': { supabase: { rpc: async () => answer } } }).loadUsedBytes();
  assert.equal(await used({ data: 1234, error: null }), 1234);
  assert.equal(await used({ data: 0, error: null }), 0);
  assert.equal(await used({ data: null, error: { code: 'PGRST202' } }), null, 'sin la función no se inventa un número');
});

test('pantallas: no se puede abrir Planes ni eliminar la cuenta, y los ajustes viejos no se pisan', () => {
  const app = fs.readFileSync(path.join(__dirname, '../../app.js'), 'utf8');
  assert.doesNotMatch(app, /'Planes'|"Planes"|handleDeleteAccount|functions\.invoke\('delete-account'|geo_nearby:\s*geo|email_digest|select\('file_size'\)\.eq\('uploaded_by'[^\n]*\n\s*if \(photoSizes/);
  assert.doesNotMatch(app, /mailto:' \+ SUPPORT_EMAIL/);
});

test('pantallas: nadie crea recibos propios, y la campana y la lista no los cuentan', () => {
  const app = fs.readFileSync(path.join(__dirname, '../../app.js'), 'utf8');
  assert.ok(!/upload_success/.test(app));
  assert.equal(app.split(".neq('type', OWN_RECEIPT)").length - 1, 2);
  for (const kind of ['like', 'comment']) assert.ok(app.includes("whoToTell(currentPhoto.album_id, user.id, '" + kind + "')"), kind);
});
