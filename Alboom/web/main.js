// alboom web: ver, descargar, subir y crear álbumes desde el computador.
// Usa la misma cuenta y la misma base de datos que la app del teléfono; los permisos los
// decide la base de datos. Las reglas compartidas con la app están en logic.js.
import * as L$ from './logic.js';

const { supabase: supabaseLib, L, fflate, exifr } = window;

// Clave pública (la misma que trae la app): sin sesión no permite ver nada.
const sb = supabaseLib.createClient('https://feidfiaszoingytrjkbz.supabase.co', 'sb_publishable_919dTgBZaRZ6SZcqNvoF4g_LRqiSET_', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const root = document.getElementById('app');
let user = null;
let screen = 0;            // cambia en cada navegación: descarta respuestas de pantallas anteriores
let cleanup = [];          // lo que hay que soltar al salir de una pantalla
let busyUploading = false;

// ── Utilidades de interfaz ──────────────────────────────────────────────────
// Todo texto entra como nodo de texto, nunca como HTML: los nombres los escribe la gente.
function el(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (k in node && k !== 'list') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

let toastTimer;
function toast(message) {
  const t = document.getElementById('toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 5000);
}

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const dateText = (iso) => new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
const must = ({ data, error, count }) => { if (error) throw error; return count === undefined || count === null ? data : { data, count }; };

function render(...nodes) { root.replaceChildren(...nodes); }

function topBar() {
  return el('div', { class: 'top' }, el('div', {},
    el('a', { class: 'wordmark', href: '#/' }, 'alboom'),
    el('span', { class: 'who small muted' }, user.email || ''),
    // scope local: cierra solo este navegador, no la sesión del teléfono
    el('button', { class: 'link', onclick: () => sb.auth.signOut({ scope: 'local' }) }, 'Cerrar sesión')));
}

function errorBox(message, retry) {
  return el('div', { class: 'empty', role: 'alert' }, el('p', {}, message), el('button', { class: 'btn', onclick: retry }, 'Reintentar'));
}

// Ejecuta tareas de a pocas a la vez
async function pool(items, size, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; await work(items[i], i); }
  }));
}

// ── Direcciones firmadas (las fotos son privadas) ───────────────────────────
const signed = new Map();
async function signedUrl(value, width) {
  const path = L$.storagePathOf(value);
  if (!path) return null;
  const key = path + '|' + (width || '');
  const hit = signed.get(key);
  if (hit && hit.exp > Date.now() + 60000) return hit.url;
  const options = width ? { transform: { width, height: width, resize: 'cover' } } : undefined;
  const { data, error } = await sb.storage.from(L$.PHOTO_BUCKET).createSignedUrl(path, 3600, options);
  if (error || !data) return null;
  signed.set(key, { url: data.signedUrl, exp: Date.now() + 3600000 });
  return data.signedUrl;
}

// Miniatura que se pide recién cuando está por verse; si falla, usa la foto completa.
function lazyImage(value, alt) {
  const img = el('img', { alt, decoding: 'async' });
  const seen = new IntersectionObserver(async (entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    seen.disconnect();
    img.addEventListener('error', async () => { const full = await signedUrl(value); if (full) img.src = full; }, { once: true });
    const url = (await signedUrl(value, 600)) || (await signedUrl(value));
    if (url) img.src = url;
  }, { rootMargin: '400px' });
  seen.observe(img);
  cleanup.push(() => seen.disconnect());
  return img;
}

// ── Entrar ──────────────────────────────────────────────────────────────────
const LOGIN_ERRORS = [
  [/invalid login credentials/i, 'El email o la contraseña no son correctos.'],
  [/email not confirmed/i, 'Falta confirmar tu cuenta: abre el correo que te enviamos al registrarte.'],
  [/rate limit|too many/i, 'Demasiados intentos. Espera un minuto y vuelve a probar.'],
];

function loginScreen() {
  const email = el('input', { class: 'input', type: 'email', autocomplete: 'username', required: true });
  const password = el('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true });
  const error = el('p', { class: 'error', role: 'alert', hidden: true });
  const submit = el('button', { class: 'btn primary', type: 'submit' }, 'Entrar');
  render(el('div', { class: 'login' }, el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      error.hidden = true;
      let message = null;
      try {
        const res = await sb.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
        if (res.error) message = (LOGIN_ERRORS.find(([re]) => re.test(res.error.message)) || [])[1] || 'No pudimos entrar. Revisa tu conexión y vuelve a probar.';
      } catch (_) { message = 'No pudimos entrar. Revisa tu conexión y vuelve a probar.'; }
      if (message) { error.textContent = message; error.hidden = false; submit.disabled = false; }
    },
  },
  el('div', {}, el('h1', { class: 'wordmark' }, 'alboom'), el('p', { class: 'muted' }, 'Entra con la misma cuenta que usas en el teléfono.')),
  el('label', { class: 'field' }, el('span', {}, 'Email'), email),
  el('label', { class: 'field' }, el('span', {}, 'Contraseña'), password),
  error, submit,
  el('p', { class: 'small muted' }, '¿No tienes cuenta u olvidaste la contraseña? Eso se hace desde la app del teléfono.'))));
  email.focus();
}

// ── Mis álbumes ─────────────────────────────────────────────────────────────
async function loadMemberships() {
  const rows = must(await sb.from('album_collaborators').select('album_id, role').eq('user_id', user.id));
  return new Map(rows.map((r) => [r.album_id, r.role]));
}

async function albumsScreen(me) {
  const body = el('div', {}, el('p', { class: 'muted' }, 'Cargando tus álbumes…'));
  const count = el('p', { class: 'muted' });
  render(topBar(), el('main', {},
    el('div', { class: 'head' }, el('div', {}, el('h1', {}, 'Tus álbumes'), count),
      el('a', { class: 'btn primary', href: '#/nuevo', style: 'text-decoration:none' }, 'Crear álbum')), body));
  try {
    const roles = await loadMemberships();
    const own = must(await sb.from('albums').select('*').eq('owner_id', user.id));
    const ownIds = new Set(own.map((a) => a.id));
    const otherIds = [...roles.keys()].filter((id) => !ownIds.has(id));
    const others = otherIds.length ? must(await sb.from('albums').select('*').in('id', otherIds)) : [];
    if (me !== screen) return;
    const all = [...own, ...others].map(L$.albumFromRow).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const visible = all.filter((a) => !a.isLocked);
    const hidden = all.length - visible.length;
    count.textContent = plural(visible.length, 'álbum', 'álbumes')
      + (hidden ? ' · ' + plural(hidden, 'privado con clave, que solo se ve', 'privados con clave, que solo se ven') + ' en el teléfono' : '');
    if (visible.length === 0) {
      body.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'Todavía no hay álbumes aquí'),
        el('p', { class: 'muted' }, 'Crea el primero, o acepta una invitación desde tu teléfono.')));
      return;
    }
    const grid = el('div', { class: 'albums' });
    body.replaceChildren(grid);
    const cards = visible.map((album) => {
      const cover = el('div', { class: 'cover' }, album.emoji);
      const meta = el('span', { class: 'small muted' }, ' ');
      grid.append(el('a', { class: 'album', href: '#/album/' + album.id }, cover, el('strong', {}, album.name), meta));
      return { album, cover, meta };
    });
    await pool(cards, 6, async ({ album, cover, meta }) => {
      const { data, count: n } = await sb.from('photos').select('storage_path', { count: 'exact' })
        .eq('album_id', album.id).order('taken_at', { ascending: true }).limit(1);
      if (me !== screen) return;
      meta.textContent = n ? plural(n, 'foto', 'fotos') : 'Sin fotos aún';
      const path = album.coverPath || (data && data[0] && data[0].storage_path);
      if (path && !L$.isVideoName(path)) cover.replaceChildren(lazyImage(path, ''));
    });
  } catch (e) {
    console.error(e);
    if (me === screen) body.replaceChildren(errorBox('No pudimos cargar tus álbumes. Revisa tu conexión.', route));
  }
}

// ── Un álbum ────────────────────────────────────────────────────────────────
const photoQuery = (albumId, options) => sb.from('photos').select('*', options).eq('album_id', albumId)
  .order('taken_at', { ascending: false }).order('id', { ascending: true });

async function albumScreen(me, albumId) {
  const main = el('main', {}, el('p', { class: 'muted' }, 'Cargando el álbum…'));
  render(topBar(), main);
  let album, role;
  try {
    const row = must(await sb.from('albums').select('*').eq('id', albumId).maybeSingle());
    const roles = await loadMemberships();
    if (me !== screen) return;
    if (!row) { main.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'No encontramos este álbum'), el('p', { class: 'muted' }, 'Puede que ya no exista o que no tengas acceso.'), el('a', { href: '#/' }, 'Volver a tus álbumes'))); return; }
    album = L$.albumFromRow(row);
    role = L$.roleFor(album, user.id, roles.get(album.id));
  } catch (e) {
    console.error(e);
    if (me === screen) main.replaceChildren(errorBox('No pudimos cargar el álbum. Revisa tu conexión.', route));
    return;
  }
  if (album.isLocked) {
    main.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'Álbum privado con clave'), el('p', { class: 'muted' }, 'Por ahora solo se puede abrir desde la app del teléfono.'), el('a', { href: '#/' }, 'Volver a tus álbumes')));
    return;
  }

  const mayUpload = L$.canUpload(role);
  const mayDownload = L$.canDownload(role, album);
  const photos = [];
  const selected = new Map();
  let total = 0, offset = 0, done = false, loading = false;

  const info = el('p', { class: 'muted' });
  const grid = el('div', { class: 'photos' });
  const more = el('div', { class: 'more muted' }, 'Cargando fotos…');
  const selText = el('span', {});
  const selbar = el('div', { class: 'selbar', hidden: true }, selText,
    el('button', { class: 'link', onclick: () => { selected.clear(); grid.querySelectorAll('.photo.on').forEach((t) => { t.classList.remove('on'); t.querySelector('input').checked = false; }); paintSelection(); } }, 'Quitar selección'),
    el('button', { class: 'btn', onclick: () => download([...selected.values()]) }, 'Descargar selección'));
  const allBtn = el('button', { class: 'btn', disabled: true, onclick: downloadAll }, 'Descargar todo');
  const picker = el('input', { type: 'file', accept: 'image/*,video/mp4,video/quicktime,.mov,.heic', multiple: true, hidden: true,
    onchange: () => { const files = [...picker.files]; picker.value = ''; uploadDialog(album, files, reload); } });

  main.replaceChildren(
    el('p', {}, el('a', { href: '#/', class: 'small muted' }, '← Tus álbumes')),
    el('div', { class: 'head', style: 'margin-top:8px' },
      el('div', {}, el('h1', {}, album.emoji + ' ' + album.name), info),
      el('div', { class: 'actions' }, mayDownload && allBtn, mayUpload && picker,
        mayUpload && el('button', { class: 'btn primary', onclick: () => picker.click() }, 'Subir fotos'))),
    grid, more, selbar);

  function paintInfo() {
    const parts = [total ? plural(total, 'foto', 'fotos') : 'Sin fotos aún'];
    if (album.dateFilter && album.startDate && album.endDate) parts.push(dateText(album.startDate) + ' al ' + dateText(album.endDate));
    if (!mayDownload) parts.push('el dueño no permite descargar');
    if (!mayUpload) parts.push('solo puedes mirar');
    info.textContent = parts.join(' · ');
    allBtn.disabled = total === 0;
    allBtn.textContent = total ? 'Descargar todo (' + total + ')' : 'Descargar todo';
  }
  function paintSelection() {
    selbar.hidden = selected.size === 0;
    selText.textContent = plural(selected.size, 'foto elegida', 'fotos elegidas');
  }

  function tile(photo) {
    const index = photos.length;
    const isVideo = L$.isVideoName(photo.storage_path || photo.public_url);
    const name = L$.downloadNameOf(photo);
    let media;
    if (isVideo) {
      media = el('video', { muted: true, preload: 'metadata', tabIndex: -1 });
      signedUrl(photo.storage_path || photo.public_url).then((u) => { if (u) media.src = u + '#t=0.1'; });
    } else media = lazyImage(photo.storage_path || photo.public_url, '');
    const box = el('div', { class: 'photo' },
      el('button', { 'aria-label': 'Ver ' + (isVideo ? 'video ' : 'foto ') + (index + 1), onclick: () => openViewer(index) }, media, isVideo && el('span', { class: 'play' }, '▶')));
    if (mayDownload) {
      box.append(el('label', {}, el('input', { type: 'checkbox', 'aria-label': 'Elegir ' + name, onchange: (e) => {
        if (e.target.checked) selected.set(photo.id, photo); else selected.delete(photo.id);
        box.classList.toggle('on', e.target.checked);
        paintSelection();
      } })));
    }
    return box;
  }

  async function loadMore() {
    if (loading || done) return;
    loading = true;
    try {
      const res = must(await photoQuery(album.id, { count: 'exact' }).range(offset, offset + L$.PAGE_SIZE - 1));
      if (me !== screen) return;
      const rows = res.data || res;
      total = res.count ?? total;
      offset += rows.length;
      const known = new Set(photos.map((p) => p.id));
      for (const row of rows) { if (known.has(row.id)) continue; grid.append(tile(row)); photos.push(row); }
      done = rows.length < L$.PAGE_SIZE || offset >= total;
      paintInfo();
      more.hidden = done && photos.length > 0;
      if (photos.length === 0) more.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'Este álbum está vacío'), mayUpload && el('p', {}, 'Arrastra fotos hasta aquí o usa "Subir fotos".')));
    } catch (e) {
      console.error(e);
      if (me === screen) more.replaceChildren(errorBox('No pudimos cargar las fotos.', () => { more.textContent = 'Cargando fotos…'; loadMore(); }));
      return;
    } finally { loading = false; }
    // Si la pantalla es alta y aún se ve el final, seguir cargando
    if (!done && more.getBoundingClientRect().top < innerHeight + 600) await loadMore();
  }

  function reload() {
    if (me !== screen) return;
    photos.length = 0; selected.clear(); offset = 0; done = false;
    grid.replaceChildren(); more.hidden = false; more.textContent = 'Cargando fotos…';
    paintSelection(); loadMore();
  }

  const watcher = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) loadMore(); }, { rootMargin: '600px' });
  watcher.observe(more);
  cleanup.push(() => watcher.disconnect());

  // ── Arrastrar fotos desde el computador ──
  if (mayUpload) {
    const drop = el('div', { class: 'drop', hidden: true }, el('h2', {}, 'Suelta las fotos para subirlas a ' + album.name));
    main.append(drop);
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const on = (type, fn) => { document.addEventListener(type, fn); cleanup.push(() => document.removeEventListener(type, fn)); };
    on('dragenter', (e) => { if (hasFiles(e)) { depth++; drop.hidden = false; } });
    on('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; drop.hidden = true; } });
    on('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    on('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth = 0; drop.hidden = true;
      if (!document.querySelector('dialog[open], .viewer')) uploadDialog(album, [...e.dataTransfer.files], reload);
    });
  }

  // ── Descargar ──
  async function downloadAll() {
    allBtn.disabled = true;
    try {
      const rows = [];
      for (;;) {
        const page = must(await photoQuery(album.id).range(rows.length, rows.length + 499));
        rows.push(...page);
        if (page.length < 500) break;
      }
      await download(rows);
    } catch (e) { console.error(e); toast('No pudimos preparar la descarga. Revisa tu conexión.'); }
    paintInfo();
  }
  const download = (rows) => (rows.length === 1 ? downloadOne(rows[0]) : downloadZip(album.name, rows));

  // ── Visor ──
  function openViewer(start) {
    let i = start, turn = 0;
    const back = document.activeElement;
    const label = el('span', {});
    const stage = el('div', { class: 'stage' });
    const prev = el('button', { class: 'nav prev', 'aria-label': 'Foto anterior', onclick: () => go(i - 1) }, '←');
    const next = el('button', { class: 'nav next', 'aria-label': 'Foto siguiente', onclick: () => go(i + 1) }, '→');
    const closeBtn = el('button', { class: 'btn', onclick: close }, 'Cerrar');
    const box = el('div', { class: 'viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Visor de fotos' },
      el('header', {}, label, mayDownload && el('button', { class: 'btn', onclick: () => downloadOne(photos[i]) }, 'Descargar'), closeBtn), stage);
    const keys = (e) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft' && e.target.tagName !== 'VIDEO') go(i - 1);
      else if (e.key === 'ArrowRight' && e.target.tagName !== 'VIDEO') go(i + 1);
      else if (e.key === 'Tab') { // el foco se queda dentro del visor
        const items = [...box.querySelectorAll('button:not(:disabled), video')];
        const edge = e.shiftKey ? items[0] : items[items.length - 1];
        if (document.activeElement === edge || !box.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? items[items.length - 1] : items[0]).focus(); }
      }
    };
    function close() { document.removeEventListener('keydown', keys); document.body.style.overflow = ''; box.remove(); if (back && back.isConnected) back.focus(); }
    async function go(to) {
      if (to < 0) return;
      if (to >= photos.length) { if (done) return; await loadMore(); if (to >= photos.length) return; }
      i = to;
      const mine = ++turn;
      const photo = photos[i];
      label.textContent = (i + 1) + ' de ' + Math.max(total, photos.length) + (photo.taken_at ? ' · ' + dateText(photo.taken_at) : '');
      prev.disabled = i === 0;
      next.disabled = done && i === photos.length - 1;
      const path = photo.storage_path || photo.public_url;
      const url = await signedUrl(path);
      if (mine !== turn) return;
      const media = !url ? el('p', {}, 'No pudimos abrir este archivo.')
        : L$.isVideoName(path) ? el('video', { src: url, controls: true, autoplay: true })
          : el('img', { src: url, alt: 'Foto ' + (i + 1) + ' de ' + album.name });
      stage.replaceChildren(prev, media, next);
      if (photos.length - i <= 5) loadMore();
      const after = photos[i + 1];
      if (after && !L$.isVideoName(after.storage_path)) signedUrl(after.storage_path || after.public_url).then((u) => { if (u) new Image().src = u; });
    }
    document.addEventListener('keydown', keys);
    cleanup.push(close);
    document.body.style.overflow = 'hidden';
    document.body.append(box);
    closeBtn.focus();
    go(start);
  }

  paintInfo();
  loadMore();
}

// ── Descargas ───────────────────────────────────────────────────────────────
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function fetchPhoto(photo) {
  const url = await signedUrl(photo.storage_path || photo.public_url);
  if (!url) throw new Error('sin acceso al archivo');
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.blob();
}

async function downloadOne(photo) {
  try { saveBlob(await fetchPhoto(photo), L$.downloadNameOf(photo)); }
  catch (e) { console.error(e); toast('No pudimos descargar la foto. Vuelve a intentarlo.'); }
}

async function downloadZip(albumName, photos) {
  const parts = L$.splitBySize(photos, 700 * 1024 * 1024);
  const bytes = photos.reduce((s, p) => s + (Number(p.file_size) || 0), 0);
  let cancelled = false, finished = 0;
  const failed = [];
  const text = el('p', { role: 'status' });
  const bar = el('i');
  const button = el('button', { class: 'btn', onclick: () => { cancelled = true; dlg.close(); } }, 'Cancelar');
  const dlg = dialog('Descargar ' + plural(photos.length, 'foto', 'fotos'),
    [text, el('div', { class: 'bar' }, bar), el('p', { class: 'small muted' }, (bytes ? 'Unos ' + L$.formatBytes(bytes) + '. ' : '') + 'Se guardan en ' + (parts.length > 1 ? parts.length + ' archivos ZIP' : 'un archivo ZIP') + ' en tu carpeta de descargas. No cierres esta pestaña.')],
    [button], () => { cancelled = true; });
  const paint = () => { text.textContent = 'Descargando ' + finished + ' de ' + photos.length + '…'; bar.style.width = (finished / photos.length) * 100 + '%'; };
  paint();
  for (let n = 0; n < parts.length && !cancelled; n++) {
    const names = L$.uniqueNames(parts[n].map(L$.downloadNameOf));
    const chunks = [];
    let zipError = null, added = 0;
    const zip = new fflate.Zip((err, chunk) => { if (err) zipError = err; else chunks.push(new Blob([chunk])); });
    await pool(parts[n], 4, async (photo, i) => {
      if (cancelled) return;
      try {
        const data = new Uint8Array(await (await fetchPhoto(photo)).arrayBuffer());
        const entry = new fflate.ZipPassThrough(names[i]); // las fotos ya vienen comprimidas
        const when = new Date(photo.taken_at || Date.now());
        entry.mtime = when.getFullYear() >= 1980 && when.getFullYear() < 2100 ? when : new Date();
        zip.add(entry);
        entry.push(data, true);
        added++;
      } catch (e) { console.error(e); failed.push(names[i]); }
      finished++;
      paint();
    });
    if (cancelled) break;
    zip.end();
    if (zipError) { console.error(zipError); failed.push(...names); continue; }
    if (added) saveBlob(new Blob(chunks, { type: 'application/zip' }), L$.safeDownloadName(albumName) + (parts.length > 1 ? ' (parte ' + (n + 1) + ')' : '') + '.zip');
  }
  if (cancelled) return;
  text.textContent = failed.length === 0 ? 'Listo: ' + plural(photos.length, 'foto descargada', 'fotos descargadas') + '.'
    : 'Se descargaron ' + (photos.length - failed.length) + ' de ' + photos.length + '. Faltaron: ' + failed.slice(0, 5).join(', ') + (failed.length > 5 ? '…' : '');
  button.textContent = 'Cerrar';
}

// ── Ventana ─────────────────────────────────────────────────────────────────
function dialog(title, body, footer, onCancel) {
  const node = el('dialog', { oncancel: (e) => { if (onCancel) onCancel(e); }, onclose: () => node.remove() },
    el('div', { class: 'dlg' }, el('header', {}, el('h2', {}, title)), el('div', { class: 'body' }, body), el('footer', {}, footer)));
  document.body.append(node);
  node.showModal();
  return node;
}

// ── Subir ───────────────────────────────────────────────────────────────────
async function readFile(file) {
  const isVideo = file.type.startsWith('video/') || L$.isVideoName(file.name);
  const item = { file, isVideo, takenAt: new Date(file.lastModified || Date.now()), coords: null, status: 'lista' };
  if (!isVideo) {
    try {
      const exif = await exifr.parse(file);
      if (exif && exif.DateTimeOriginal instanceof Date && !isNaN(exif.DateTimeOriginal)) item.takenAt = exif.DateTimeOriginal;
      if (exif && Number.isFinite(exif.latitude) && Number.isFinite(exif.longitude)) item.coords = { latitude: exif.latitude, longitude: exif.longitude };
    } catch (_) { /* sin datos de cámara: vale la fecha del archivo */ }
  }
  return item;
}

// Achica y convierte a JPG con la calidad del álbum, igual que la app.
async function toJpeg(file, preset) {
  const target = L$.QUALITY[preset];
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch (_) {
    throw new Error(/\.(heic|heif)$/i.test(file.name) ? 'Este navegador no lee fotos HEIC. Conviértela a JPG.' : 'No se pudo leer la imagen.');
  }
  const longest = Math.max(bitmap.width, bitmap.height);
  const draw = (side) => {
    const scale = Math.min(1, side / longest);
    const c = el('canvas', { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bitmap, 0, 0, c.width, c.height);
    return c;
  };
  const encode = (c, quality) => new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('No se pudo procesar la imagen.'))), 'image/jpeg', quality));
  let canvas = draw(target.maxSide);
  let blob = await encode(canvas, target.compress);
  if (target.minBytes && L$.isFlat(blob.size, canvas.width, canvas.height)) {
    canvas = draw(1280);
    blob = await encode(canvas, 0.72);
  } else {
    blob = await L$.fitWeight((q) => encode(canvas, q), target, L$.isCameraSize(longest), blob);
  }
  bitmap.close();
  if (blob.size > L$.MAX_PHOTO_BYTES) throw new Error('La foto supera el límite de 20 MB.');
  return { blob, width: canvas.width, height: canvas.height };
}

const uploadError = (e) => {
  const m = String((e && e.message) || e);
  if (/límite|compatible|HEIC|leer la imagen|procesar/i.test(m)) return m;
  if (/exceeded the maximum|too large|payload/i.test(m)) return 'El archivo es demasiado grande.';
  if (/row-level security|unauthorized|permission/i.test(m)) return 'No tienes permiso para subir a este álbum.';
  return 'No se pudo subir. Vuelve a intentarlo.';
};

async function uploadOne(item, album) {
  const ext = item.isVideo ? (L$.extensionOf(item.file.name) || 'mp4') : 'jpg';
  const media = item.isVideo ? { blob: item.file, width: null, height: null } : await toJpeg(item.file, album.uploadQuality);
  const type = item.isVideo ? (ext === 'mov' ? 'video/quicktime' : item.file.type || 'video/mp4') : 'image/jpeg';
  const fileName = Date.now() + '_' + L$.safeStorageName(item.file.name) + '.' + ext;
  const path = album.id + '/' + user.id + '/' + fileName;
  const bucket = sb.storage.from(L$.PHOTO_BUCKET);
  must(await bucket.upload(path, media.blob, { contentType: type, upsert: false }));
  const { error } = await sb.from('photos').insert({
    album_id: album.id, uploaded_by: user.id, storage_path: path,
    public_url: bucket.getPublicUrl(path).data.publicUrl, taken_at: item.takenAt.toISOString(),
    lat: item.coords ? item.coords.latitude : null, lon: item.coords ? item.coords.longitude : null,
    file_name: fileName, width: media.width, height: media.height, file_size: media.blob.size,
    media_type: item.isVideo ? 'video' : 'photo',
  });
  if (error) { await bucket.remove([path]).catch(() => {}); throw error; } // no dejar un archivo suelto
}

// Lo mismo que hace la app al terminar: contador, portada y aviso a los demás.
async function afterUpload(album, uploaded) {
  try {
    const { count } = await sb.from('photos').select('id', { count: 'exact', head: true }).eq('album_id', album.id);
    const { data: row } = await sb.from('albums').select('cover_url').eq('id', album.id).maybeSingle();
    const updates = { photo_count: count };
    if (row && !row.cover_url) {
      const { data: first } = await sb.from('photos').select('storage_path').eq('album_id', album.id).order('taken_at', { ascending: true }).limit(1).maybeSingle();
      if (first && first.storage_path) updates.cover_url = first.storage_path;
    }
    await sb.from('albums').update(updates).eq('id', album.id);
    const { data: members } = await sb.from('album_collaborators').select('user_id').eq('album_id', album.id).neq('user_id', user.id);
    const who = (user.user_metadata && user.user_metadata.full_name) || (user.email || '').split('@')[0] || 'Alguien';
    const title = who + ' subió ' + plural(uploaded, 'foto', 'fotos');
    if (members && members.length) {
      await sb.from('notifications').insert(members.map((m) => ({ user_id: m.user_id, type: 'new_photo', title, body: 'Álbum: ' + album.name, data: { album_id: album.id }, read: false })));
      await sb.functions.invoke('send-push', { body: { messages: members.map((m) => ({ userId: m.user_id, title, body: album.name, albumId: album.id, data: { album_id: album.id, album_name: album.name, album_emoji: album.emoji } })) } });
    }
  } catch (e) { console.error('Las fotos se subieron, pero falló el aviso:', e); }
}

async function uploadDialog(album, files, onDone) {
  const media = files.filter((f) => f.type.startsWith('image/') || f.type.startsWith('video/') || L$.isVideoName(f.name) || /\.(heic|heif)$/i.test(f.name));
  if (media.length === 0) { if (files.length) toast('Esos archivos no son fotos ni videos.'); return; }

  const items = [];
  const urls = [];
  let running = false, stop = false, uploadedTotal = 0;
  const list = el('div', { class: 'files' });
  const status = el('p', { role: 'status' }, 'Leyendo ' + plural(media.length, 'archivo', 'archivos') + '…');
  const bar = el('i');
  const track = el('div', { class: 'bar', hidden: true }, bar);
  const cancel = el('button', { class: 'btn', onclick: () => { if (running) { stop = true; cancel.disabled = true; } else dlg.close(); } }, 'Cancelar');
  const send = el('button', { class: 'btn primary', disabled: true, onclick: run }, 'Subir');
  const dlg = dialog('Subir a ' + album.name, [status, track, list], [cancel, send], (e) => { if (running) e.preventDefault(); });
  dlg.addEventListener('close', () => { urls.forEach((u) => URL.revokeObjectURL(u)); if (uploadedTotal) onDone(); });

  const pending = () => items.filter((it) => it.status !== 'subida');
  function paint() {
    list.replaceChildren(...items.map((it) => {
      const notice = it.status === 'lista' ? L$.uploadNotice(it, album) : null;
      return el('div', { class: 'file' },
        el('div', { class: 'pic' }, it.preview && !it.previewFailed ? el('img', { src: it.preview, alt: '', onerror: (e) => { it.previewFailed = true; e.target.replaceWith('🖼️'); } }) : it.isVideo ? '🎬' : '🖼️'),
        !running && it.status !== 'subida' && el('button', { class: 'x', 'aria-label': 'Quitar ' + it.file.name, onclick: () => { items.splice(items.indexOf(it), 1); paint(); } }, '✕'),
        el('div', { class: 'name', title: it.file.name }, it.file.name),
        notice && el('span', { class: 'tag' }, notice),
        it.status === 'subida' && el('span', { class: 'tag ok' }, 'Subida'),
        it.error && el('p', { class: 'small error' }, it.error));
    }));
    const n = pending().length;
    send.disabled = running || n === 0;
    send.hidden = n === 0 && uploadedTotal > 0;
    send.textContent = (items.some((it) => it.error) ? 'Reintentar ' : 'Subir ') + plural(n, 'archivo', 'archivos');
  }

  for (const file of media) {
    const item = await readFile(file);
    if (!item.isVideo) { item.preview = URL.createObjectURL(file); urls.push(item.preview); }
    items.push(item);
    if (!dlg.open) { urls.forEach((u) => URL.revokeObjectURL(u)); return; }
  }
  const skipped = files.length - media.length;
  const noticed = items.filter((it) => L$.uploadNotice(it, album)).length;
  status.textContent = (noticed ? plural(noticed, 'archivo no calza', 'archivos no calzan') + ' con las fechas o la zona del álbum. Si los dejas, se suben igual.' : 'Revisa y quita lo que no quieras subir.')
    + (skipped ? ' Dejamos fuera ' + plural(skipped, 'archivo que no es foto ni video.', 'archivos que no son fotos ni videos.') : '');
  paint();

  async function run() {
    const todo = pending();
    running = busyUploading = true; stop = false;
    track.hidden = false; bar.style.width = '0';
    todo.forEach((it) => { it.error = null; it.status = 'espera'; });
    paint();
    let ok = 0;
    for (let i = 0; i < todo.length && !stop; i++) {
      status.textContent = 'Subiendo ' + (i + 1) + ' de ' + todo.length + '… No cierres esta pestaña.';
      try { await uploadOne(todo[i], album); todo[i].status = 'subida'; ok++; }
      catch (e) { console.error(e); todo[i].error = uploadError(e); }
      bar.style.width = ((i + 1) / todo.length) * 100 + '%';
      paint();
    }
    uploadedTotal += ok;
    if (ok) await afterUpload(album, ok);
    running = busyUploading = false;
    todo.forEach((it) => { if (it.status === 'espera') it.status = 'lista'; });
    cancel.disabled = false;
    cancel.textContent = 'Cerrar';
    const left = todo.length - ok;
    status.textContent = left === 0 ? 'Listo: ' + plural(ok, 'archivo subido', 'archivos subidos') + '.' : 'Se subieron ' + ok + ' de ' + todo.length + '.';
    paint();
  }
}

// ── Crear álbum ─────────────────────────────────────────────────────────────
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

function createScreen(me) {
  const form = { name: '', preset: '', dateFilter: true, start: ymd(new Date()), end: ymd(new Date(Date.now() + 5 * 86400000)), zones: [], maxPhotos: null, quality: 'media', allowInvites: false, allowDownload: true };
  let mode = 'circle', radius = 0.5, activeId = null, points = [], saving = false;
  const active = () => form.zones.find((z) => z.id === activeId) || null;

  const choice = (options, get, set) => {
    const box = el('div', { class: 'chips' });
    const draw = () => box.replaceChildren(...options.map((o) => el('button', { type: 'button', class: 'chip', 'aria-pressed': String(get() === o.id), onclick: (e) => { const i = [...box.children].indexOf(e.currentTarget); set(o.id); draw(); box.children[i].focus(); } }, o.label)));
    draw();
    return Object.assign(box, { draw });
  };
  const group = (title, ...nodes) => el('div', { class: 'field', role: 'group', 'aria-label': title }, el('span', {}, title), ...nodes);
  const check = (text, value, set) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: value, onchange: (e) => { set(e.target.checked); update(); } }), el('span', {}, text));

  const start = el('input', { class: 'input', type: 'date', value: form.start, onchange: () => { form.start = start.value; update(); } });
  const end = el('input', { class: 'input', type: 'date', value: form.end, onchange: () => { form.end = end.value; update(); } });
  const dates = el('div', { class: 'two' }, el('label', { class: 'field' }, el('span', {}, 'Desde'), start), el('label', { class: 'field' }, el('span', {}, 'Hasta'), end));
  const problem = el('p', { class: 'small muted', role: 'status' });
  const create = el('button', { class: 'btn primary', type: 'submit' }, 'Crear álbum');

  // Mapa y zonas
  const search = el('input', { class: 'input', type: 'search', placeholder: 'Busca una dirección o lugar', 'aria-label': 'Buscar lugar' });
  const searchBtn = el('button', { class: 'btn', type: 'submit' }, 'Buscar');
  const mapNode = el('div', { id: 'map' });
  const zoneList = el('div', { class: 'zones' });
  const radiusText = el('span', { class: 'small' });
  const range = el('input', { type: 'range', min: 0.1, max: 10, step: 0.1, value: radius, 'aria-label': 'Radio de la zona', oninput: () => { radius = +range.value; const z = active(); if (z && z.type === 'circle') z.radius_km = radius; update(); } });
  const radiusBox = el('label', { class: 'maptools' }, el('span', { class: 'small' }, 'Radio'), range, radiusText);
  const undo = el('button', { class: 'btn', type: 'button', onclick: () => { setPoints(points.slice(0, -1)); update(); } }, 'Deshacer punto');
  const zoneName = el('input', { class: 'input', placeholder: 'Nombre de la zona (opcional)', 'aria-label': 'Nombre de la zona', maxLength: 60, oninput: () => { const z = active(); if (z) { z.name = zoneName.value; update(); } } });
  const newZone = () => { activeId = null; points = []; };
  const another = el('button', { class: 'btn', type: 'button', onclick: () => { newZone(); update(); } }, 'Agregar otra zona');
  const modes = choice([{ id: 'circle', label: 'Círculo' }, { id: 'polygon', label: 'Dibujar área' }], () => mode, (m) => { if (m !== mode) { mode = m; newZone(); update(); } });
  const hint = el('p', { class: 'small muted' });

  const formNode = el('form', { class: 'form', onsubmit: submit },
    el('label', { class: 'field' }, el('span', {}, 'Nombre del álbum'), el('input', { class: 'input', maxLength: 80, placeholder: 'Ej: Cumpleaños de Sofía', oninput: (e) => { form.name = e.target.value; update(); } })),
    group('Tipo de evento', choice(L$.PRESETS.map((p) => ({ id: p.id, label: p.emoji + ' ' + p.label })), () => form.preset, (v) => { form.preset = v; })),
    group('Fechas', check('Solo fotos entre estas fechas', true, (v) => { form.dateFilter = v; }), dates),
    el('details', {}, el('summary', {}, 'Opciones avanzadas'), el('div', {},
      group('Calidad de las fotos', choice([{ id: 'alta', label: 'Alta' }, { id: 'media', label: 'Media' }, { id: 'baja', label: 'Baja' }], () => form.quality, (v) => { form.quality = v; })),
      el('label', { class: 'field' }, el('span', {}, 'Máximo de fotos por persona'), el('input', { class: 'input', type: 'number', min: 1, step: 1, placeholder: 'Sin límite', oninput: (e) => { const n = Math.floor(+e.target.value); form.maxPhotos = n > 0 ? n : null; } })),
      check('Todos pueden descargar las fotos', true, (v) => { form.allowDownload = v; }),
      check('Los invitados también pueden invitar', false, (v) => { form.allowInvites = v; }))),
    create, problem);

  render(topBar(), el('main', {}, el('p', {}, el('a', { href: '#/', class: 'small muted' }, '← Tus álbumes')),
    el('div', { class: 'head', style: 'margin-top:8px' }, el('div', {}, el('h1', {}, 'Crear álbum'))),
    el('div', { class: 'create' }, formNode, el('div', { class: 'mapcol' },
      el('form', { class: 'search', onsubmit: findPlace }, search, searchBtn),
      el('div', { class: 'maptools' }, modes, el('button', { class: 'link', type: 'button', onclick: locate }, 'Ir a mi ubicación')),
      hint, mapNode, el('div', { class: 'maptools' }, radiusBox, undo, another), zoneName, zoneList))));

  const map = L.map(mapNode).setView([-33.4489, -70.6693], 12);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  cleanup.push(() => map.remove());
  map.on('click', (e) => mark(e.latlng.wrap()));

  const newId = () => String(Date.now()) + Math.floor(Math.random() * 1000);
  function mark(p) {
    if (mode === 'circle') {
      const z = active();
      if (z) { z.lat = p.lat; z.lon = p.lng; } else { activeId = newId(); form.zones.push({ id: activeId, name: '', type: 'circle', lat: p.lat, lon: p.lng, radius_km: radius }); }
    } else setPoints([...points, { latitude: p.lat, longitude: p.lng }]);
    update();
  }
  // Con 3 puntos o más el área ya es una zona; con menos, deja de serlo.
  function setPoints(list) {
    points = list;
    const z = active();
    if (points.length < 3) { if (z) { form.zones.splice(form.zones.indexOf(z), 1); activeId = null; } return; }
    const c = L$.centroid(points);
    if (z) Object.assign(z, { points, lat: c.latitude, lon: c.longitude });
    else { activeId = newId(); form.zones.push({ id: activeId, name: '', type: 'polygon', lat: c.latitude, lon: c.longitude, points }); }
  }
  function selectZone(z) {
    activeId = z.id; mode = z.type;
    points = z.type === 'polygon' ? z.points : [];
    if (z.type === 'circle') { radius = z.radius_km; range.value = radius; }
    map.panTo([z.lat, z.lon]);
    modes.draw(); update();
  }

  function update() {
    const label = (z, i) => (z.name || '').trim() || 'Zona ' + (i + 1);
    layer.clearLayers();
    form.zones.forEach((z, i) => {
      const style = { color: z.id === activeId ? '#D4537E' : '#3F8A5C', weight: 2, fillOpacity: 0.18, interactive: false };
      const shape = z.type === 'circle' ? L.circle([z.lat, z.lon], { ...style, radius: z.radius_km * 1000 }) : L.polygon(z.points.map((p) => [p.latitude, p.longitude]), style);
      shape.addTo(layer).bindTooltip(el('span', {}, label(z, i)), { permanent: true, direction: 'center' });
    });
    if (mode === 'polygon') points.forEach((p) => L.circleMarker([p.latitude, p.longitude], { radius: 5, color: '#fff', weight: 2, fillColor: '#D4537E', fillOpacity: 1, interactive: false }).addTo(layer));
    zoneList.replaceChildren(...(form.zones.length > 1 ? form.zones : []).map((z) => el('span', { class: 'zone' + (z.id === activeId ? ' on' : '') },
      el('button', { type: 'button', onclick: () => selectZone(z) }, label(z, form.zones.indexOf(z))),
      el('button', { type: 'button', 'aria-label': 'Quitar ' + label(z, form.zones.indexOf(z)), onclick: () => { form.zones.splice(form.zones.indexOf(z), 1); if (z.id === activeId) newZone(); update(); } }, '✕'))));
    const z = active();
    hint.textContent = mode === 'circle' ? (z ? 'Haz clic en otro punto para mover la zona.' : 'Haz clic en el mapa para marcar la zona.')
      : points.length < 3 ? 'Haz clic para marcar los bordes del área: ' + points.length + ' de 3 puntos.' : 'Sigue haciendo clic para ajustar el área.';
    radiusBox.hidden = mode !== 'circle';
    radiusText.textContent = L$.formatRadius(radius);
    undo.hidden = mode !== 'polygon' || points.length === 0;
    another.hidden = !z;
    zoneName.hidden = !z;
    if (z && zoneName.value !== z.name) zoneName.value = z.name;
    dates.hidden = !form.dateFilter;
    const why = L$.albumFormProblem(form);
    problem.textContent = why || '';
    create.disabled = saving || !!why;
    create.textContent = saving ? 'Creando…' : 'Crear álbum';
  }

  async function findPlace(e) {
    e.preventDefault();
    const q = search.value.trim();
    if (!q) return;
    searchBtn.disabled = true;
    try {
      const res = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=es&q=' + encodeURIComponent(q));
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const [place] = await res.json();
      if (me !== screen) return;
      if (place) map.setView([+place.lat, +place.lon], 15); else toast('No encontramos ese lugar. Prueba agregando la ciudad.');
    } catch (err) { console.error(err); toast('No se pudo buscar. Revisa tu conexión.'); }
    searchBtn.disabled = false;
  }
  // En un computador la ubicación suele ser aproximada: solo centra el mapa, no marca la zona.
  function locate() {
    if (!navigator.geolocation) { toast('Este navegador no entrega tu ubicación.'); return; }
    navigator.geolocation.getCurrentPosition((p) => { if (me === screen) map.setView([p.coords.latitude, p.coords.longitude], 15); },
      () => toast('No pudimos obtener tu ubicación. Búscala por nombre o mueve el mapa.'), { timeout: 10000 });
  }

  async function submit(e) {
    e.preventDefault();
    if (saving || L$.albumFormProblem(form)) return;
    saving = true; update();
    try {
      const row = must(await sb.from('albums').insert([L$.buildAlbumRow(form, user.id, Math.random().toString(36).slice(2, 6))]).select().single());
      await sb.from('albums').update({ invite_link: 'alubum://join/' + row.id }).eq('id', row.id);
      if (me !== screen) return;
      const { data: invites } = await sb.rpc('get_invite_code', { p_album: row.id });
      location.hash = '#/album/' + row.id;
      if (!invites || !invites[0]) { toast('Álbum creado. No pudimos cargar el link: compártelo desde la app.'); return; }
      const link = L$.JOIN_URL_BASE + invites[0].code;
      const dlg = dialog('Álbum creado', [el('p', {}, 'Comparte este link con quienes quieras invitar. Quien lo tenga puede ver las fotos y unirse.'), el('input', { class: 'input', readOnly: true, value: link, 'aria-label': 'Link de invitación', onfocus: (ev) => ev.target.select() })],
        [el('button', { class: 'btn', onclick: () => dlg.close() }, 'Cerrar'), el('button', { class: 'btn primary', onclick: async (ev) => { try { await navigator.clipboard.writeText(link); ev.target.textContent = 'Link copiado'; } catch (_) { toast('Selecciona el link y cópialo con Ctrl + C.'); } } }, 'Copiar link')]);
    } catch (err) {
      console.error(err);
      if (me === screen) toast('No se pudo crear el álbum. ' + (/límite|plan/i.test(err.message || '') ? err.message : 'Revisa tu conexión y vuelve a intentarlo.'));
      saving = false; if (me === screen) update();
    }
  }
  update();
}

// ── Navegación ──────────────────────────────────────────────────────────────
function route() {
  cleanup.splice(0).forEach((fn) => { try { fn(); } catch (_) {} });
  const me = ++screen;
  window.scrollTo(0, 0);
  if (!user) { loginScreen(); return; }
  const album = location.hash.match(/^#\/album\/([0-9a-f-]{36})$/i);
  if (album) albumScreen(me, album[1]);
  else if (location.hash === '#/nuevo') createScreen(me);
  else albumsScreen(me);
}

window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', (e) => { if (busyUploading) e.preventDefault(); });

sb.auth.onAuthStateChange((event, session) => {
  const next = session ? session.user : null;
  const changed = (next && next.id) !== (user && user.id) || event === 'INITIAL_SESSION';
  user = next;
  // Fuera del aviso de Supabase: llamar a la base dentro de él la deja bloqueada.
  if (changed) { signed.clear(); document.querySelectorAll('dialog').forEach((d) => d.close()); setTimeout(route, 0); }
});
