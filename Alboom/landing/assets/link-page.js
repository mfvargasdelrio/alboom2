// Script compartido por las páginas de link de alboom:
//   /join/<id>   → landing/join/index.html   (<body data-kind="join">)
//   /photo/<id>  → landing/photo/index.html  (<body data-kind="photo">)
// Intenta abrir la app con alboom://<kind>/<id>; si no está instalada, muestra
// cómo conseguirla.
(function () {
  // ⚠️ Mantener igual a STORE_LINKS en src/config/links.js
  // (estas páginas son estáticas y no pueden importar ese módulo;
  //  tests/unit/links.test.cjs falla si dejan de coincidir).
  var STORE_LINKS = {
    android: 'https://play.google.com/store/apps/details?id=app.alboom',
    ios:     'https://apps.apple.com/app/alboom/id6744942741'
  };

  // Mantener igual a src/config/links.js. Con false la app aún no está en las
  // tiendas: los botones se muestran atenuados ("Próximamente en") y sin enlace.
  var STORES_PUBLISHED = false;

  // Textos que cambian según el caso, por tipo de página. Los textos iniciales
  // (título, estado, ayuda con tiendas publicadas) están en el HTML de cada página.
  var TEXTS = {
    join: {
      invalidTitle: 'Link de invitación <em>inválido</em>',
      invalidStatus: 'Este link está incompleto o ya no existe. Pídele a quien te invitó que te lo envíe de nuevo.',
      desktopStatus: 'Abre este link desde tu teléfono para unirte al álbum.',
      noStores: 'alboom todavía no está en las tiendas. Pídele el instalador a quien te invitó y, cuando la tengas instalada, vuelve a tocar el link de invitación.'
    },
    photo: {
      invalidTitle: 'Link de foto <em>inválido</em>',
      invalidStatus: 'Este link está incompleto o ya no existe. Pídele a quien te lo envió que lo comparta de nuevo.',
      desktopStatus: 'Abre este link desde tu teléfono para ver la foto.',
      noStores: 'alboom todavía no está en las tiendas. Pídele el instalador a quien te compartió la foto y, cuando la tengas instalada, vuelve a tocar el link.'
    }
  };

  var kind = document.body.dataset.kind === 'photo' ? 'photo' : 'join';
  var T = TEXTS[kind];

  var $ = function (id) { return document.getElementById(id); };
  var defaultStatus = $('status').textContent;

  ['android', 'ios'].forEach(function (store) {
    var btn = $('store-' + store);
    if (STORES_PUBLISHED) { btn.href = STORE_LINKS[store]; return; }
    btn.removeAttribute('href');
    btn.removeAttribute('target');
    btn.removeAttribute('rel');
    btn.classList.add('btn-soon');
    btn.querySelector('small').textContent = 'Próximamente en';
  });
  if (!STORES_PUBLISHED) {
    $('fallback-text').textContent = T.noStores;
  }
  // En iPhone el instalador (APK) no sirve: es solo para Android.
  var NO_STORES_IOS = 'alboom todavía no está en el App Store. Si ya la tienes instalada, toca «Abrir en alboom».';

  // El id viene en la ruta (/<kind>/<id>) o, como respaldo, en ?id=<id>.
  // Sólo letras, números y guiones: UUID o el formato antiguo slug-código.
  function validId(v) { return typeof v === 'string' && /^[A-Za-z0-9-]{1,80}$/.test(v) ? v : ''; }
  function fromPath() {
    var m = location.pathname.match(new RegExp('/' + kind + '/([^/?#]+)'));
    if (!m) return '';
    try { return validId(decodeURIComponent(m[1])); } catch (e) { return ''; }
  }
  function fromQuery() {
    try { return validId(new URLSearchParams(location.search).get('id') || ''); } catch (e) { return ''; }
  }
  var id = fromPath() || fromQuery();

  var ua = navigator.userAgent || '';
  var isAndroid = /Android/i.test(ua);
  var isIOS = /iPhone|iPad|iPod/i.test(ua);

  // En el teléfono, mostrar sólo la tienda que corresponde.
  if (isAndroid) $('store-ios').hidden = true;
  if (isIOS) $('store-android').hidden = true;

  function showFallback() { $('fallback').hidden = false; }

  if (!id) {
    $('title').innerHTML = T.invalidTitle;
    $('status').textContent = T.invalidStatus;
    $('fallback-text').textContent = STORES_PUBLISHED
      ? '¿Todavía no tienes alboom? Descárgala gratis:'
      : 'alboom todavía no está en las tiendas.';
    showFallback();
    return;
  }

  var deepLink = 'alboom://' + kind + '/' + id;

  if (!isAndroid && !isIOS) {
    // Computador: la app sólo existe en el teléfono.
    $('status').textContent = T.desktopStatus;
    $('fallback-text').textContent = STORES_PUBLISHED
      ? 'Descarga alboom en tu teléfono:'
      : 'Muy pronto en Google Play y App Store.';
    showFallback();
    return;
  }

  $('open').href = deepLink;
  $('open').hidden = false;

  if (isIOS) {
    // En iOS no se intenta abrir solo: si la app no está, Safari muestra un
    // error ("la dirección no es válida"). Con Universal Links la app se abre
    // directo sin pasar por esta página; aquí queda el botón y la tienda.
    if (!STORES_PUBLISHED) $('fallback-text').textContent = NO_STORES_IOS;
    showFallback();
    return;
  }

  // Android: intentar abrir la app. Si sigue visible esta página después de
  // un momento, la app no está instalada → mostrar cómo conseguirla.
  $('status').textContent = 'Abriendo alboom…';
  var timer = setTimeout(function () {
    if (document.hidden) return;
    $('status').textContent = defaultStatus;
    showFallback();
  }, 1500);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) clearTimeout(timer);
  });
  window.location.href = deepLink;
})();
