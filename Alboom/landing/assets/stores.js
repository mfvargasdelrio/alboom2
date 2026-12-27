// Tiendas: lo comparten las páginas de invitación (/join) y de foto (/photo).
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

  var ua = navigator.userAgent || '';
  var isAndroid = /Android/i.test(ua);
  var isIOS = /iPhone|iPad|iPod/i.test(ua);

  ['android', 'ios'].forEach(function (store) {
    var btn = document.getElementById('store-' + store);
    // En el teléfono, mostrar solo la tienda que corresponde.
    btn.hidden = store === 'ios' ? isAndroid : isIOS;
    if (STORES_PUBLISHED) { btn.href = STORE_LINKS[store]; return; }
    btn.removeAttribute('target');
    btn.removeAttribute('rel');
    btn.classList.add('btn-soon');
    btn.querySelector('small').textContent = 'Próximamente en';
  });

  window.alboomStores = { published: STORES_PUBLISHED, links: STORE_LINKS, isAndroid: isAndroid, isIOS: isIOS };
})();
