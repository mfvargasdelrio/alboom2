// Página de invitación: /join/<id>. Muestra el álbum sin cuenta ni app.
// Mirar: lo entrega la función album-web (supabase/functions/album-web).
// Reaccionar y comentar: con la cuenta de alboom y las mismas reglas que la app.
// Aquí NO se suben fotos: para eso está la app.
(function () {
  var SUPABASE_URL = 'https://feidfiaszoingytrjkbz.supabase.co';
  // Clave pública (la misma que trae la app): sin sesión no permite ver nada.
  var SUPABASE_KEY = 'sb_publishable_919dTgBZaRZ6SZcqNvoF4g_LRqiSET_';
  var SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.103.0/dist/umd/supabase.js';
  var SUPABASE_JS_HASH = 'sha384-rm08XZM5pQreOGZb7BaDgXaNmLp98HwlhS7C7puAkkSRHtyJztgFgPVcgmvCXmBt';
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var PREVIEW = 9; // fotos que se ven antes de tocar "Ver álbum"

  var stores = window.alboomStores;
  var $ = function (id) { return document.getElementById(id); };
  var show = function (id, visible) { $(id).hidden = !visible; };

  // El código de invitación viene en la ruta (/join/<código>) o, como respaldo, en ?id=<id>.
  // UUID, o el formato antiguo nombre-código (ese se puede adivinar: solo abre la app).
  var id = (function () {
    var fromPath = location.pathname.match(/\/join\/([^/]+)/);
    var raw = fromPath ? fromPath[1] : new URLSearchParams(location.search).get('id');
    return /^[A-Za-z0-9-]{1,80}$/.test(raw || '') ? raw : '';
  })();

  var album = null;     // lo que respondió el servidor
  var password;         // clave del álbum: solo en memoria, se pide de nuevo al recargar
  var photos = [];
  var next = 0;         // desde dónde pedir más fotos; null = no quedan
  var full = false;     // ya tocó "Ver álbum"
  var loading = false;

  function text(node, value, isError) {
    node.textContent = value || '';
    node.hidden = !value;
    if (isError && value) node.scrollIntoView({ block: 'nearest' });
  }

  // ── Servidor ──────────────────────────────────────────────────────────────
  // Error con .code: no_existe | clave | clave_incorrecta | espera | servidor | red
  function ask(extra) {
    var body = Object.assign({ codigo: id, clave: password }, extra);
    return fetch(SUPABASE_URL + '/functions/v1/album-web', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.ok) return data;
        throw Object.assign(new Error('album-web'), { code: data.error || 'servidor' });
      });
    }, function () { throw Object.assign(new Error('red'), { code: 'red' }); });
  }

  // ── Álbum ─────────────────────────────────────────────────────────────────
  function openAlbum() {
    show('retry', false);
    text($('status'), 'Cargando el álbum…');
    return ask().then(function (data) {
      album = data;
      show('key-form', false);
      $('title').textContent = album.nombre;
      document.title = album.nombre + ' — alboom';
      text($('status'), album.invitados
        ? 'Las fotos que saques aquí se suben solas'
        : 'Este álbum tiene clave: puedes verlo, pero no está recibiendo invitados.');
      text($('count'), album.total === 0 ? 'Todavía no hay fotos.' : album.total === 1 ? '1 foto' : album.total + ' fotos');
      show('see', album.total > 0);
      show('join', album.invitados);
      addPage(data);
    });
  }

  function start() {
    openAlbum().catch(function (e) {
      if (e.code === 'clave') {
        $('title').textContent = 'Álbum con clave';
        text($('status'), 'Pídele la clave a quien te invitó.');
        show('key-form', true);
        $('key').focus();
        return;
      }
      if (e.code === 'no_existe') { invalid(); return; }
      text($('status'), 'No pudimos cargar el álbum. Revisa tu conexión y vuelve a intentar.');
      show('retry', true);
      show('join', true); // la app puede abrirlo aunque esta página falle
    });
  }

  function invalid() {
    $('title').innerHTML = 'Link de invitación <em>inválido</em>';
    text($('status'), 'Este link está incompleto, lo cambiaron o el álbum ya no existe. Pídele a quien te invitó que te lo envíe de nuevo.');
  }

  $('retry').onclick = start;
  $('key-form').onsubmit = function (event) {
    event.preventDefault();
    var button = event.submitter || $('key-form').querySelector('button');
    password = $('key').value;
    button.disabled = true;
    text($('key-error'), '');
    openAlbum().catch(function (e) {
      password = undefined;
      text($('status'), 'Pídele la clave a quien te invitó.');
      text($('key-error'), e.code === 'clave_incorrecta' ? 'Esa clave no es correcta.'
        : e.code === 'espera' ? 'Demasiados intentos. Vuelve a probar en una hora.'
        : 'No pudimos comprobar la clave. Vuelve a intentar.', true);
    }).then(function () { button.disabled = false; });
  };

  // ── Grilla ────────────────────────────────────────────────────────────────
  function media(photo, big) {
    var node = document.createElement(photo.video ? 'video' : 'img');
    if (photo.video) {
      node.preload = 'metadata';
      node.playsInline = true;
      node.controls = !!big;
      node.src = photo.url + (big ? '' : '#t=0.1'); // el primer cuadro sirve de portada
    } else {
      node.alt = '';
      if (!big) node.loading = 'lazy';
      node.src = photo.url;
    }
    return node;
  }

  function addPage(data) {
    var known = new Set(photos.map(function (p) { return p.id; }));
    data.fotos.forEach(function (p) { if (!known.has(p.id)) photos.push(p); });
    next = data.siguiente;
    paint();
  }

  function paint() {
    var limit = full ? photos.length : Math.min(PREVIEW, photos.length);
    for (var i = $('grid').children.length; i < limit; i++) {
      var tile = document.createElement('button');
      tile.type = 'button';
      tile.setAttribute('aria-label', (photos[i].video ? 'Video ' : 'Foto ') + (i + 1));
      tile.append(media(photos[i]));
      if (photos[i].video) tile.insertAdjacentHTML('beforeend', '<span class="play">▶</span>');
      tile.onclick = openViewer.bind(null, i);
      $('grid').append(tile);
    }
  }

  function loadMore() {
    if (loading || next === null || !full) return Promise.resolve();
    loading = true;
    $('more').onclick = null;
    text($('more'), 'Cargando más fotos…');
    return ask({ desde: next }).then(function (data) {
      addPage(data);
      loading = false;
      text($('more'), next === null ? '' : ' ');
      // La grilla nueva puede no alcanzar a llenar la pantalla
      if (next !== null && $('more').getBoundingClientRect().top < innerHeight + 600) return loadMore();
    }, function () {
      loading = false;
      text($('more'), 'No pudimos cargar más fotos. Toca aquí para reintentar.');
      $('more').onclick = loadMore;
    });
  }

  $('see').onclick = function () {
    full = true;
    show('see', false);
    show('join', false);
    show('install', false);
    show('nav-join', album.invitados);
    document.querySelector('.hero-badge').hidden = true;
    text($('status'), '');
    paint();
    text($('more'), next === null ? '' : ' ');
    new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) loadMore();
    }, { rootMargin: '600px' }).observe($('more'));
  };

  // ── Unirme: abre la app; si no está, explica cómo conseguirla ─────────────
  function join() {
    var appLink = 'alboom://join/' + id;
    var phone = stores.isAndroid || stores.isIOS;
    $('install-text').textContent = !phone
      ? 'Las fotos se suben desde el teléfono: abre este mismo link ahí y toca «Unirme y subir fotos».'
      : stores.published
        ? 'Instala alboom gratis. Después vuelve a esta página y toca otra vez «Unirme y subir fotos».'
        : stores.isIOS
          ? 'alboom todavía no está en el App Store. Mientras tanto puedes ver el álbum aquí.'
          : 'alboom todavía no está en las tiendas. Pídele el instalador a quien te invitó. Después vuelve a esta página y toca otra vez «Unirme y subir fotos».';

    var help = function () {
      if (document.hidden) return; // se abrió la app
      if (phone && stores.published) { location.href = stores.links[stores.isIOS ? 'ios' : 'android']; }
      show('install', true);
      $('install').scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    if (!phone) { help(); return; }
    setTimeout(help, 1500);
    location.href = appLink;
  }
  $('join').onclick = join;
  $('nav-join').onclick = join;

  // ── Foto en grande ────────────────────────────────────────────────────────
  var current = -1;
  var detail = null;    // reacciones y comentarios de la foto abierta
  var mine = null;      // mi reacción
  var busy = false;

  function openViewer(index) {
    current = index;
    detail = null;
    mine = null;
    var photo = photos[index];
    $('v-media').replaceChildren(media(photo, true));
    show('v-prev', index > 0);
    show('v-next', index < photos.length - 1 || (full && next !== null));
    show('v-download', false);
    text($('v-error'), '');
    $('v-text').value = '';
    $('v-form').hidden = !album.invitados;
    paintTalk();
    if (!$('viewer').open) $('viewer').showModal();
    refresh();
  }

  function refresh() {
    var photo = photos[current];
    return ask({ foto: photo.id }).then(function (data) {
      if (photos[current] !== photo) return;
      detail = data;
      if (photo.url !== data.url) {
        photo.url = data.url; // enlace recién firmado: el de la grilla vence en una hora
        var shown = $('v-media').firstChild;
        if (shown.tagName === 'IMG' && !shown.naturalWidth) shown.src = data.url;
        if (shown.tagName === 'VIDEO' && shown.error) shown.src = data.url;
      }
      if (data.descarga) $('v-download').href = data.descarga;
      show('v-download', !!data.descarga);
      paintTalk();
      if (hasSession()) return loadMine(photo);
    }).catch(function () {
      if (photos[current] === photo) text($('v-error'), 'No pudimos cargar los comentarios.');
    });
  }

  function paintTalk() {
    var counts = (detail && detail.reacciones) || {};
    $('v-counts').textContent = Object.keys(counts).map(function (e) { return e + ' ' + counts[e]; }).join('   ');
    $('v-like').hidden = !album.invitados;
    $('v-like').textContent = (mine || '🤍') + ' Me gusta';
    $('v-like').setAttribute('aria-pressed', String(!!mine));
    $('v-comments').replaceChildren.apply($('v-comments'), ((detail && detail.comentarios) || []).map(function (c) {
      var li = document.createElement('li');
      var name = document.createElement('strong');
      name.textContent = c.nombre + ' ';
      li.append(name, c.texto); // texto plano: lo escribe la gente
      return li;
    }));
  }

  function move(step) {
    var target = current + step;
    if (target < 0) return;
    if (target < photos.length) { openViewer(target); return; }
    loadMore().then(function () { if (target < photos.length && $('viewer').open) openViewer(target); });
  }
  $('v-prev').onclick = move.bind(null, -1);
  $('v-next').onclick = move.bind(null, 1);
  $('v-close').onclick = function () { $('viewer').close(); };
  $('viewer').addEventListener('close', function () { $('v-media').replaceChildren(); current = -1; });
  $('viewer').addEventListener('keydown', function (e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'VIDEO') return;
    if (e.key === 'ArrowLeft') move(-1);
    if (e.key === 'ArrowRight') move(1);
  });

  // ── Cuenta: solo para reaccionar y comentar ───────────────────────────────
  var clientPromise = null;
  function client() {
    if (!clientPromise) {
      clientPromise = new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = SUPABASE_JS;
        script.integrity = SUPABASE_JS_HASH; // el navegador lo rechaza si alguien lo altera
        script.crossOrigin = 'anonymous';
        script.onload = function () {
          resolve(window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { detectSessionInUrl: false } }));
        };
        script.onerror = function () { clientPromise = null; script.remove(); reject(new Error('red')); };
        document.head.append(script);
      });
    }
    return clientPromise;
  }

  // Quien solo mira no descarga la librería de cuentas
  function hasSession() {
    try { return !!localStorage.getItem('sb-feidfiaszoingytrjkbz-auth-token'); } catch (e) { return false; }
  }

  function check(result) {
    if (result.error) throw result.error;
    return result.data;
  }

  function currentUser(sb) {
    return sb.auth.getSession().then(function (r) { return r.data.session && r.data.session.user; });
  }

  function loadMine(photo) {
    return client().then(function (sb) {
      return currentUser(sb).then(function (user) {
        if (!user) return;
        return sb.from('photo_likes').select('reaction_type').eq('photo_id', photo.id).eq('user_id', user.id).maybeSingle()
          .then(function (r) {
            if (photos[current] !== photo) return;
            mine = r.data ? r.data.reaction_type || '❤️' : null;
            paintTalk();
          });
      });
    });
  }

  // Devuelve { sb, user } cuando la persona ya puede participar, o null si prefirió no entrar.
  function member() {
    return client().then(function (sb) {
      return currentUser(sb).then(function (user) {
        if (!user) return askAccount(sb, false);
        return sb.rpc('get_album_invite', { p_album: id }).then(function (r) {
          var invite = check(r)[0];
          return invite && invite.is_member ? { sb: sb, user: user, albumId: invite.album_id } : askAccount(sb, true);
        });
      });
    });
  }

  var AUTH_ERRORS = [
    ['Invalid login credentials', 'El correo o la contraseña no son correctos.'],
    ['Email not confirmed', 'Falta confirmar tu correo: abre el mensaje que te enviamos.'],
    ['already registered', 'Ya existe una cuenta con ese correo. Toca «Ya tengo cuenta».'],
    ['rate limit', 'Demasiados intentos. Espera un momento y vuelve a probar.']
  ];

  function askAccount(sb, signedIn) {
    var creating = false;
    var paintForm = function () {
      $('a-title').textContent = signedIn ? 'Entrar al álbum' : creating ? 'Crea tu cuenta' : 'Entra con tu cuenta';
      $('a-info').textContent = 'Para reaccionar y comentar tienes que ser parte del álbum. Al continuar te sumas a «' + album.nombre + '».';
      $('a-submit').textContent = signedIn ? 'Sumarme' : creating ? 'Crear cuenta' : 'Entrar';
      $('a-switch').textContent = creating ? 'Ya tengo cuenta' : 'No tengo cuenta';
      show('a-switch', !signedIn);
      show('a-fields', !signedIn);
      show('a-name-row', creating);
      $('a-name').required = creating;
      $('a-email').required = $('a-password').required = !signedIn;
      $('a-password').minLength = creating ? 6 : 0;
      $('a-password').autocomplete = creating ? 'new-password' : 'current-password';
      text($('a-error'), '');
    };
    paintForm();
    $('a-switch').onclick = function () { creating = !creating; paintForm(); };
    $('account').showModal();

    return new Promise(function (resolve) {
      var result = null;
      $('a-cancel').onclick = function () { $('account').close(); };
      $('account').onclose = function () { $('a-password').value = ''; resolve(result); };
      $('a-form').onsubmit = function (event) {
        event.preventDefault();
        $('a-submit').disabled = true;
        text($('a-error'), '');
        var credentials = { email: $('a-email').value.trim(), password: $('a-password').value };
        var enter = signedIn ? currentUser(sb)
          : creating
            ? sb.auth.signUp(Object.assign({ options: { data: { full_name: $('a-name').value.trim() } } }, credentials)).then(function (r) {
                var data = check(r);
                return data.session ? data.user : null; // sin sesión: falta confirmar el correo
              })
            : sb.auth.signInWithPassword(credentials).then(function (r) { return check(r).user; });
        enter.then(function (user) {
          if (!user) {
            creating = false;
            paintForm();
            text($('a-error'), 'Te enviamos un correo para confirmar tu cuenta. Confírmala y vuelve aquí para entrar.');
            return;
          }
          return sb.rpc('join_album', { p_album: id }).then(function (r) {
            check(r);
            return sb.rpc('get_album_invite', { p_album: id });
          }).then(function (r) {
            result = { sb: sb, user: user, albumId: check(r)[0].album_id };
            $('account').close();
          });
        }).catch(function (e) {
          var known = AUTH_ERRORS.find(function (pair) { return String(e && e.message).indexOf(pair[0]) !== -1; });
          text($('a-error'), known ? known[1] : 'No pudimos entrar. Revisa tu conexión y vuelve a intentar.');
        }).then(function () { $('a-submit').disabled = false; });
      };
    });
  }

  // Hace algo que necesita cuenta sobre la foto abierta, de a una acción por vez
  function participate(action, failure) {
    if (busy) return;
    var photo = photos[current];
    busy = true;
    text($('v-error'), '');
    member().then(function (me) {
      if (!me) return;
      return action(me, photo).then(function () { if (photos[current] === photo) return refresh(); });
    }).catch(function () {
      text($('v-error'), failure, true);
    }).then(function () { busy = false; });
  }

  $('v-like').onclick = function () {
    participate(function (me, photo) {
      var likes = me.sb.from('photo_likes');
      // Se consulta de nuevo: pudo haber reaccionado antes desde la app
      return loadMine(photo).then(function () {
        if (mine) return likes.delete().eq('photo_id', photo.id).eq('user_id', me.user.id).then(check);
        return likes.insert({ photo_id: photo.id, user_id: me.user.id, reaction_type: '❤️' }).then(check).then(function () {
          notify(me, photo, 'like', ' reaccionó ❤️ a una foto en ' + album.nombre, '');
        });
      });
    }, 'No pudimos guardar tu reacción. Vuelve a intentar.');
  };

  $('v-form').onsubmit = function (event) {
    event.preventDefault();
    // Igual que sanitizeText en la app
    var comment = $('v-text').value.trim().replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 500);
    if (!comment) return;
    participate(function (me, photo) {
      return me.sb.from('photo_comments').insert({ photo_id: photo.id, user_id: me.user.id, text: comment }).then(check).then(function () {
        $('v-text').value = '';
        notify(me, photo, 'comment', ' comentó una foto en ' + album.nombre, '"' + comment.slice(0, 80) + (comment.length > 80 ? '...' : '') + '"');
      });
    }, 'No pudimos enviar tu comentario. Vuelve a intentar.');
  };

  // Aviso dentro de la app, como cuando se comenta desde el teléfono. Si falla, no importa.
  function notify(me, photo, type, what, body) {
    var name = (me.user.user_metadata && me.user.user_metadata.full_name) || 'Alguien';
    Promise.all([
      me.sb.from('album_collaborators').select('user_id').eq('album_id', me.albumId),
      me.sb.from('albums').select('owner_id').eq('id', me.albumId).maybeSingle()
    ]).then(function (r) {
      var people = new Set((r[0].data || []).map(function (c) { return c.user_id; }));
      if (r[1].data) people.add(r[1].data.owner_id);
      people.delete(me.user.id);
      if (people.size === 0) return;
      return me.sb.from('notifications').insert(Array.from(people, function (userId) {
        return { user_id: userId, type: type, title: name + what, body: body, data: { album_id: me.albumId, photo_id: photo.id }, read: false };
      }));
    }).catch(function () {});
  }

  // ── Inicio ────────────────────────────────────────────────────────────────
  if (!id) invalid();
  else if (UUID.test(id)) start();
  else {
    text($('status'), 'Esta invitación se abre en la app.');
    show('join', true);
  }
})();
