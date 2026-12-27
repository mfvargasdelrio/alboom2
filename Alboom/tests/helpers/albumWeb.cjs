// Ejecuta la función real supabase/functions/album-web con una base simulada en memoria.
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./loadModule.cjs');

// Solo lo que la función usa de supabase-js
function query(rows) {
  let list = rows.slice(), range = null, counted = false, columns = '*';
  const orders = [];
  const run = () => {
    list.sort((a, b) => { for (const [c, asc] of orders) if (a[c] !== b[c]) return (a[c] < b[c] ? -1 : 1) * (asc ? 1 : -1); return 0; });
    if (range && range[0] > 0 && range[0] >= list.length) return { data: null, count: null, error: { code: 'PGRST103' } };
    const page = range ? list.slice(range[0], range[1] + 1) : list;
    const pick = (r) => Object.fromEntries(columns.split(',').map((c) => c.trim()).map((c) => {
      if (!(c in r)) throw new Error('columna inexistente: ' + c);
      return [c, r[c]];
    }));
    return { data: page.map(pick), count: counted ? list.length : null, error: null };
  };
  const q = {
    select: (c, o) => { columns = c; counted = !!(o && o.count); return q; },
    eq: (c, v) => { list = list.filter((r) => r[c] === v); return q; },
    in: (c, v) => { list = list.filter((r) => v.includes(r[c])); return q; },
    not: (c) => { list = list.filter((r) => r[c] !== null); return q; },
    order: (c, o) => { orders.push([c, !o || o.ascending !== false]); return q; },
    limit: (n) => { range = [0, n - 1]; return q; },
    range: (a, b) => { range = [a, b]; return q; },
    maybeSingle: async () => { const r = run(); return { ...r, data: r.data[0] || null }; },
    then: (ok, bad) => Promise.resolve().then(run).then(ok, bad),
  };
  return q;
}

// tables: { albums, photos, photo_likes, photo_comments, profiles }; checkKey(album, clave) → ok | incorrecta | espera
function loadAlbumWeb(tables, { checkKey, sign = (p, o) => 'https://firmado/' + p + (o && o.download ? '?download=' + o.download : '') } = {}) {
  const source = fs.readFileSync(path.join(root, 'supabase/functions/album-web/index.ts'), 'utf8')
    .replace(/^import .*;\r?$/m, '');
  const createClient = () => ({
    from: (t) => query(tables[t]),
    rpc: async (name, args) => (checkKey && name === 'check_web_album_key'
      ? { data: checkKey(args.p_album, args.p_password), error: null }
      : { data: null, error: new Error('la función SQL no existe') }),
    storage: { from: (bucket) => ({
      createSignedUrl: async (p, s, o) => ({ data: { signedUrl: sign(p, o, bucket, s) }, error: null }),
      createSignedUrls: async (list, s) => ({ data: list.map((p) => ({ path: p, signedUrl: sign(p, null, bucket, s) })), error: null }),
    }) },
  });
  let handler;
  new Function('createClient', 'Deno', 'console', source)(createClient, { env: { get: (k) => k }, serve: (f) => { handler = f; } }, { error() {} });
  return handler;
}

module.exports = { loadAlbumWeb };
