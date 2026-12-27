const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('../helpers/loadModule.cjs');
const { loadAlbumWeb } = require('../helpers/albumWeb.cjs');

const uuid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const [ABIERTO, CON_CLAVE, SIN_DESCARGA, ANA] = [1, 2, 3, 9].map(uuid);
const photo = (n, album, extra) => ({
  id: uuid(100 + n), album_id: album, storage_path: `${album}/${ANA}/1700000000000_foto${n}.jpg`, file_name: `1700000000000_foto${n}.jpg`,
  media_type: 'photo', taken_at: new Date(2027, 0, 1, 0, n).toISOString(), uploaded_by: ANA, lat: -33.4, lon: -70.6, ...extra,
});
const tables = {
  albums: [
    { id: ABIERTO, name: 'Cumple', emoji: '🎂', is_locked: false, allow_download: true, owner_id: ANA, privacy: 'privado' },
    { id: CON_CLAVE, name: 'Secreto', emoji: '🔒', is_locked: true, allow_download: true, owner_id: ANA },
    { id: SIN_DESCARGA, name: 'Boda', emoji: '💍', is_locked: false, allow_download: false, owner_id: ANA },
  ],
  photos: [...Array.from({ length: 65 }, (_, n) => photo(n, ABIERTO)), photo(70, CON_CLAVE), photo(80, SIN_DESCARGA), photo(90, ABIERTO, { storage_path: null })],
  photo_likes: [{ photo_id: uuid(100), user_id: ANA, reaction_type: '❤️' }, { photo_id: uuid(100), user_id: uuid(8), reaction_type: '❤️' }],
  photo_comments: [{ id: uuid(500), photo_id: uuid(100), user_id: ANA, text: '<b>hola</b>', created_at: '2027-01-02T00:00:00Z' }],
  profiles: [{ id: ANA, full_name: 'Ana Pérez', email: 'ana@privado.cl' }],
};
const checkKey = (album, clave) => (clave === 'correcta' ? 'ok' : clave === 'demasiadas' ? 'espera' : 'incorrecta');
const call = async (body, options = { checkKey }) => {
  const res = await loadAlbumWeb(tables, options)(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }));
  const raw = await res.text();
  return { status: res.status, raw, data: JSON.parse(raw) };
};

test('web: un álbum privado se ve con el link, sin sesión y por páginas', async () => {
  const seen = [];
  for (let desde = 0; desde !== null;) {
    const { status, data } = await call({ album: ABIERTO, desde });
    assert.equal(status, 200);
    assert.equal(data.nombre, 'Cumple');
    assert.equal(data.total, 65);
    seen.push(...data.fotos.map((f) => f.id));
    desde = data.siguiente;
  }
  assert.equal(new Set(seen).size, 65, 'todas, sin repetir');
  assert.equal(seen[0], uuid(164), 'la más reciente primero');
});

test('web: una página más allá del final responde vacío', async () => {
  const { status, data } = await call({ album: ABIERTO, desde: 900 });
  assert.deepEqual([status, data.fotos, data.siguiente], [200, [], null]);
});

test('web: con clave no entrega fotos ni el nombre hasta recibir la correcta', async () => {
  for (const [body, status, error] of [
    [{}, 401, 'clave'], [{ clave: '' }, 401, 'clave'], [{ clave: 1234 }, 401, 'clave'], [{ clave: 'x'.repeat(201) }, 401, 'clave'],
    [{ clave: 'mala' }, 401, 'clave_incorrecta'], [{ clave: 'demasiadas' }, 429, 'espera'],
    [{ foto: uuid(170) }, 401, 'clave'], [{ clave: 'mala', foto: uuid(170) }, 401, 'clave_incorrecta'],
  ]) {
    const r = await call({ album: CON_CLAVE, ...body });
    assert.deepEqual([r.status, r.data], [status, { error }], JSON.stringify(body));
  }
  const ok = await call({ album: CON_CLAVE, clave: 'correcta' });
  assert.deepEqual([ok.status, ok.data.nombre, ok.data.fotos.length, ok.data.invitados], [200, 'Secreto', 1, false]);
});

test('web: si falta el SQL de la clave, el álbum con clave queda cerrado', async () => {
  const r = await call({ album: CON_CLAVE, clave: 'correcta' }, {});
  assert.deepEqual([r.status, r.data], [500, { error: 'servidor' }]);
});

test('web: el link de un álbum no abre fotos de otro, ni acepta ids inventados', async () => {
  assert.equal((await call({ album: ABIERTO, foto: uuid(170) })).status, 404);
  assert.equal((await call({ album: ABIERTO, foto: 'x' })).status, 404);
  for (const album of [uuid(77), 'cumple-sofia-x7k2', '', null, undefined, [ABIERTO, CON_CLAVE], { id: ABIERTO }]) {
    assert.equal((await call({ album })).status, 404, String(album));
  }
});

test('web: respeta "no permitir descargas"', async () => {
  assert.match((await call({ album: ABIERTO, foto: uuid(100) })).data.descarga, /download=foto0\.jpg$/);
  const r = await call({ album: SIN_DESCARGA, foto: uuid(180) });
  assert.equal(r.data.descarga, null);
  assert.equal((await call({ album: SIN_DESCARGA })).data.descargas, false);
});

test('web: muestra reacciones y comentarios sin correos, ubicaciones ni ids de personas', async () => {
  const one = await call({ album: ABIERTO, foto: uuid(100) });
  assert.deepEqual(one.data.reacciones, { '❤️': 2 });
  assert.deepEqual(one.data.comentarios.map((c) => [c.nombre, c.texto]), [['Ana Pérez', '<b>hola</b>']]);
  const list = await call({ album: ABIERTO });
  for (const { data } of [one, list]) {
    const raw = JSON.stringify(data, (k, v) => (k === 'url' || k === 'descarga' ? undefined : v)); // la ruta firmada lleva la carpeta
    assert.ok(!raw.includes(ANA) && !/@|lat|lon|storage_path|owner/.test(raw), raw.slice(0, 200));
  }
});

test('web: la función solo lee', () => {
  const source = fs.readFileSync(path.join(root, 'supabase/functions/album-web/index.ts'), 'utf8');
  assert.doesNotMatch(source, /\.(insert|update|upsert|delete|remove|upload|move)\(/);
  assert.deepEqual([...source.matchAll(/\.rpc\('(\w+)'/g)].map((m) => m[1]), ['check_web_album_key']);
});

test('web: la página de invitación no sube fotos ni inserta texto ajeno como HTML', () => {
  const js = fs.readFileSync(path.join(root, 'landing/assets/album.js'), 'utf8');
  assert.doesNotMatch(js, /\.upload\(|type="file"|from\('photos'\)/);
  for (const [, value] of js.matchAll(/(?:innerHTML = |insertAdjacentHTML\('beforeend', )([^;]*);/g)) {
    assert.match(value, /^'[^']*'\)?$/, 'solo HTML fijo: ' + value);
  }
});
