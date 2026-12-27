// Página de foto compartida: /photo/<id> → landing/photo/index.html
// Intenta abrir la app con alboom://photo/<id>; si no está instalada, muestra
// cómo conseguirla. Las tiendas están en stores.js (va antes que este script).
// La página de invitación (/join/<id>) tiene su propio script: album.js.
(function () {
  var stores = window.alboomStores;

  // Textos que cambian según el caso. Los textos iniciales
  // (título, estado, ayuda con tiendas publicadas) están en el HTML de cada página.
  var T = {
    invalidTitle: 'Link de foto <em>inválido</em>',
    invalidStatus: 'Este link está incompleto o ya no existe. Pídele a quien te lo envió que lo comparta de nuevo.',
    desktopStatus: 'Abre este link desde tu teléfono para ver la foto.',
    noStores: 'alboom todavía no está en las tiendas. Pídele el instalador a quien te compartió la foto y, cuando la tengas instalada, vuelve a tocar el link.'
  };

  var $ = function (id) { return document.getElementById(id); };
  var defaultStatus = $('status').textContent;

  if (!stores.published) {
    $('fallback-text').textContent = T.noStores;
  }
  // En iPhone el instalador (APK) no sirve: es solo para Android.
  var NO_STORES_IOS = 'alboom todavía no está en el App Store. Si ya la tienes instalada, toca «Abrir en alboom».';

  // El id viene en la ruta (/photo/<id>) o, como respaldo, en ?id=<id>.
  // Sólo letras, números y guiones: UUID o el formato antiguo slug-código.
  function validId(v) { return typeof v === 'string' && /^[A-Za-z0-9-]{1,80}$/.test(v) ? v : ''; }
  function fromPath() {
    var m = location.pathname.match(/\/photo\/([^/?#]+)/);
    if (!m) return '';
    try { return validId(decodeURIComponent(m[1])); } catch (e) { return ''; }
  }
  function fromQuery() {
    try { return validId(new URLSearchParams(location.search).get('id') || ''); } catch (e) { return ''; }
  }
  var id = fromPath() || fromQuery();

  function showFallback() { $('fallback').hidden = false; }

  if (!id) {
    $('title').innerHTML = T.invalidTitle;
    $('status').textContent = T.invalidStatus;
    $('fallback-text').textContent = stores.published
      ? '¿Todavía no tienes alboom? Descárgala gratis:'
      : 'alboom todavía no está en las tiendas.';
    showFallback();
    return;
  }

  var deepLink = 'alboom://photo/' + id;

  if (!stores.isAndroid && !stores.isIOS) {
    // Computador: la app sólo existe en el teléfono.
    $('status').textContent = T.desktopStatus;
    $('fallback-text').textContent = stores.published
      ? 'Descarga alboom en tu teléfono:'
      : 'Muy pronto en Google Play y App Store.';
    showFallback();
    return;
  }

  $('open').href = deepLink;
  $('open').hidden = false;

  if (stores.isIOS) {
    // En iOS no se intenta abrir solo: si la app no está, Safari muestra un
    // error ("la dirección no es válida"). Con Universal Links la app se abre
    // directo sin pasar por esta página; aquí queda el botón y la tienda.
    if (!stores.published) $('fallback-text').textContent = NO_STORES_IOS;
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
