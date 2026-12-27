const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadModule, root } = require('../helpers/loadModule.cjs');

const links = loadModule('src/config/links.js');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// loadModule corre el módulo en un sandbox de vm: sus arrays son de otro "realm"
// y assert.deepEqual falla contra arrays normales. Array.from los normaliza.
const HOSTS = Array.from(links.JOIN_HOSTS);
const UUID = '4f9df2ff-1c2d-4e5f-8a9b-0123456789ab';

test('links: buildJoinUrl arma el link https de invitacion con el primer dominio', () => {
  assert.equal(links.buildJoinUrl(UUID), `https://${HOSTS[0]}/join/${UUID}`);
});

test('links: el mensaje de invitacion lleva el link https en su propia linea', () => {
  const msg = links.buildInviteMessage('Cumple', links.buildJoinUrl(UUID));
  assert.ok(msg.split('\n').includes(`https://${HOSTS[0]}/join/${UUID}`));
});

test('links: parseJoinUrl acepta los links de invitacion y rechaza el resto', () => {
  assert.equal(links.parseJoinUrl(links.buildJoinUrl(UUID)), UUID);
  for (const host of HOSTS) {
    assert.equal(links.parseJoinUrl(`https://${host}/join/${UUID}`), UUID);
    assert.equal(links.parseJoinUrl(`https://${host}/join/${UUID}/?utm=wa#x`), UUID);
  }
  assert.equal(links.parseJoinUrl(`alubum://join/${UUID}`), UUID);
  assert.equal(links.parseJoinUrl(`alboom://join/${UUID}`), UUID);
  assert.equal(links.parseJoinUrl('alubum://join/cumple-sofia-x7k2'), 'cumple-sofia-x7k2');

  assert.equal(links.parseJoinUrl(`https://alboom.app/join/${UUID}`), null);
  for (const host of HOSTS) {
    assert.equal(links.parseJoinUrl(`https://${host}.evil.com/join/${UUID}`), null);
    assert.equal(links.parseJoinUrl(`https://evil.com/https://${host}/join/${UUID}`), null);
    assert.equal(links.parseJoinUrl(`https://${host}/otra/${UUID}`), null);
    assert.equal(links.parseJoinUrl(`https://${host}/join/`), null);
  }
  assert.equal(links.parseJoinUrl('alboom://auth-callback'), null);
  assert.equal(links.parseJoinUrl(null), null);

  // Los links de foto no son invitaciones.
  assert.equal(links.parseJoinUrl(links.buildPhotoUrl(UUID)), null);
  assert.equal(links.parseJoinUrl(`alubum://photo/${UUID}`), null);
  assert.equal(links.parseJoinUrl(`alboom://photo/${UUID}`), null);
});

test('links: buildPhotoUrl y parsePhotoUrl manejan los links de foto', () => {
  assert.equal(links.buildPhotoUrl(UUID), `https://${HOSTS[0]}/photo/${UUID}`);
  assert.equal(links.parsePhotoUrl(links.buildPhotoUrl(UUID)), UUID);
  for (const host of HOSTS) {
    assert.equal(links.parsePhotoUrl(`https://${host}/photo/${UUID}`), UUID);
    assert.equal(links.parsePhotoUrl(`https://${host}/photo/${UUID}/?utm=wa#x`), UUID);
  }
  assert.equal(links.parsePhotoUrl(`alubum://photo/${UUID}`), UUID);
  assert.equal(links.parsePhotoUrl(`alboom://photo/${UUID}`), UUID);

  // Invitaciones, otros dominios y basura.
  assert.equal(links.parsePhotoUrl(links.buildJoinUrl(UUID)), null);
  assert.equal(links.parsePhotoUrl(`alubum://join/${UUID}`), null);
  assert.equal(links.parsePhotoUrl(`alboom://join/${UUID}`), null);
  assert.equal(links.parsePhotoUrl(`https://alboom.app/photo/${UUID}`), null);
  for (const host of HOSTS) {
    assert.equal(links.parsePhotoUrl(`https://${host}.evil.com/photo/${UUID}`), null);
    assert.equal(links.parsePhotoUrl(`https://evil.com/https://${host}/photo/${UUID}`), null);
    assert.equal(links.parsePhotoUrl(`https://${host}/photos/${UUID}`), null);
    assert.equal(links.parsePhotoUrl(`https://${host}/photo/`), null);
  }
  assert.equal(links.parsePhotoUrl('alboom://auth-callback'), null);
  assert.equal(links.parsePhotoUrl('hola'), null);
  assert.equal(links.parsePhotoUrl(''), null);
  assert.equal(links.parsePhotoUrl(null), null);
  assert.equal(links.parsePhotoUrl(undefined), null);
});

test('links: sin tiendas publicadas el mensaje termina en el link de invitacion', () => {
  const link = links.buildJoinUrl(UUID);
  const msg = links.buildInviteMessage('Cumple', link);
  if (links.STORES_PUBLISHED) {
    assert.ok(msg.includes(links.STORE_LINKS.android));
    assert.ok(msg.includes(links.STORE_LINKS.ios));
  } else {
    assert.equal(msg, `¡Te invito al álbum "Cumple" en alboom 📸!\n\nPara unirte toca este link:\n${link}`);
    assert.ok(msg.endsWith(link));
    assert.ok(!msg.includes('play.google.com'));
    assert.ok(!msg.includes('apps.apple.com'));
  }
});

test('links: stores.js usa los mismos STORE_LINKS y STORES_PUBLISHED', () => {
  const js = read('landing/assets/stores.js');
  assert.ok(js.includes(links.STORE_LINKS.android));
  assert.ok(js.includes(links.STORE_LINKS.ios));
  assert.equal(typeof links.STORES_PUBLISHED, 'boolean');
  assert.ok(js.includes(`var STORES_PUBLISHED = ${links.STORES_PUBLISHED};`));
});

test('links: las paginas join y photo comparten estilos y tiendas, y _redirects no apunta a index.html', () => {
  for (const [kind, script] of [['join', 'album'], ['photo', 'link-page']]) {
    const html = read(`landing/${kind}/index.html`);
    assert.ok(html.includes('href="/assets/link-page.css"'), `${kind}: falta el css compartido`);
    assert.ok(html.indexOf('src="/assets/stores.js"') < html.indexOf(`src="/assets/${script}.js"`), `${kind}: stores.js va antes`);
    assert.ok(html.includes('src="/assets/stores.js"'), `${kind}: falta stores.js`);
  }
  assert.ok(fs.existsSync(path.join(root, 'landing/assets/link-page.css')));

  const rules = read('landing/_redirects')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split(/\s+/));
  assert.deepEqual(rules, [
    ['/join/*', '/join/', '200'],
    ['/photo/*', '/photo/', '200'],
  ]);
  for (const [, destino] of rules) assert.ok(!destino.endsWith('index.html'));
});

test('links: app.json y .well-known coinciden con JOIN_HOSTS y app.alboom', () => {
  const { expo } = JSON.parse(read('app.json'));
  assert.equal(expo.android.package, 'app.alboom');
  assert.equal(expo.ios.bundleIdentifier, 'app.alboom');
  assert.deepEqual(
    [...expo.ios.associatedDomains].sort(),
    HOSTS.map((h) => 'applinks:' + h).sort(),
  );

  // Por cada host, las dos rutas que abre la app: /join/ y /photo/.
  const filter = expo.android.intentFilters.find((f) => f.autoVerify === true);
  assert.ok(filter, 'falta el intentFilter con autoVerify');
  const key = (d) => `${d.scheme}://${d.host}${d.pathPrefix}`;
  for (const d of filter.data) assert.deepEqual(Object.keys(d).sort(), ['host', 'pathPrefix', 'scheme']);
  assert.deepEqual(
    filter.data.map(key).sort(),
    HOSTS.flatMap((host) => [`https://${host}/join/`, `https://${host}/photo/`]).sort(),
  );
  assert.ok(filter.category.includes('BROWSABLE') && filter.category.includes('DEFAULT'));

  const assetlinks = JSON.parse(read('landing/.well-known/assetlinks.json'));
  assert.equal(assetlinks[0].target.package_name, expo.android.package);

  const aasa = JSON.parse(read('landing/.well-known/apple-app-site-association'));
  const detail = aasa.applinks.details[0];
  assert.ok(detail.appIDs[0].endsWith('.' + expo.ios.bundleIdentifier));
  assert.deepEqual(detail.components.map((c) => c['/']).sort(), ['/join/*', '/photo/*']);
});

test('links: el link sale del codigo de invitacion, no del id del album', () => {
  const invites = loadModule('src/services/invites.js', { react: { default: {} }, '../../supabase': { supabase: {} } });
  const ready = invites.inviteFrom({ data: [{ code: UUID, enabled: true }] });
  assert.equal(ready.link, links.buildJoinUrl(UUID));
  assert.deepEqual([ready.state, ready.enabled], ['ready', true]);
  const off = invites.inviteFrom({ data: [{ code: UUID, enabled: false }] });
  assert.deepEqual([off.state, off.link], ['ready', null], 'apagado: no hay link que compartir');
  assert.deepEqual(['denied', 'error'], [invites.inviteFrom({ data: [] }).state, invites.inviteFrom({ error: {} }).state]);
  for (const file of ['app.js', 'web/main.js']) {
    assert.doesNotMatch(read(file), /buildJoinUrl\((created|album)|JOIN_URL_BASE \+ row\.id/, file);
    assert.doesNotMatch(read(file), /'publico'/, file + ': ya no se ofrece el album publico');
  }
});
