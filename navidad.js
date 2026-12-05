/*
  Toque navideño temporal de marcem.com.ar
  -----------------------------------------
  Se muestra solo del 1/12 al 6/1 (fecha del navegador). Fuera de esas fechas no hace nada.
  Para probarlo cualquier día: marcem.com.ar/?navidad=1  ·  Para ocultarlo: ?navidad=0
  Para sacarlo del todo: borrar este archivo y la línea <script src="/navidad.js"> de index.html.
  Incluye: luces bajo el menú, nieve suave en la portada y una franja de temporada que se puede cerrar.
  Con "Reducir movimiento" no hay animaciones: las luces quedan quietas y no cae nieve.
*/
(function () {
  var q = location.search;
  var force = /[?&]navidad=1\b/.test(q);
  if (/[?&]navidad=0\b/.test(q)) return;
  var d = new Date(), m = d.getMonth(), day = d.getDate();
  var enFecha = m === 11 || (m === 0 && day <= 6);
  if (!enFecha && !force) return;

  var root = document.documentElement;
  root.classList.add('navidad');
  var calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var css = [
    /* Luces: una tira fina de puntos con los colores de la marca, debajo del menú */
    '.navidad .nav::after{content:"";position:absolute;left:0;right:0;bottom:-5px;height:6px;pointer-events:none;',
    'background-image:radial-gradient(circle,#25D366 0 2px,transparent 2.5px),radial-gradient(circle,#8EC5DA 0 2px,transparent 2.5px),radial-gradient(circle,#FFFFFF 0 1.6px,transparent 2.1px);',
    'background-size:72px 6px,72px 6px,72px 6px;background-position:0 0,24px 0,48px 0;background-repeat:repeat-x;opacity:.9}',
    '.navidad .nav::before{content:"";position:absolute;left:0;right:0;bottom:-2px;height:1px;pointer-events:none;background:rgba(255,255,255,.14)}',
    '@media (prefers-reduced-motion:no-preference){.navidad .nav::after{animation:nv-twinkle 2.4s ease-in-out infinite}}',
    '@keyframes nv-twinkle{0%,100%{opacity:.95;filter:none}50%{opacity:.55;filter:saturate(.7)}}',

    /* Franja de temporada */
    '.nv-strip{position:relative;display:flex;align-items:center;justify-content:center;gap:10px 14px;flex-wrap:wrap;padding:14px 44px 12px 20px;background:#0B3D53;color:#D5E6ED;font-size:14px;line-height:20px;text-align:center;border-bottom:1px solid rgba(255,255,255,.08)}',
    '.nv-strip b{color:#FFFFFF;font-weight:800}',
    '.nv-strip a.nv-cta{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;background:rgba(37,211,102,.14);border:1px solid rgba(37,211,102,.45);color:#FFFFFF;font-weight:700;font-size:13px;white-space:nowrap}',
    '.nv-strip a.nv-cta:hover{background:rgba(37,211,102,.24)}',
    '.nv-close{position:absolute;top:50%;right:8px;transform:translateY(-50%);width:32px;height:32px;border:0;border-radius:999px;background:transparent;color:#8FAFBD;font:inherit;font-size:20px;line-height:1;cursor:pointer}',
    '.nv-close:hover,.nv-close:focus-visible{color:#FFFFFF;background:rgba(255,255,255,.08)}',
    '.nv-star{flex:none}',
    '.nv-corto{display:none}',
    '@media (max-width:719px){.nv-strip{flex-wrap:nowrap;justify-content:flex-start;text-align:left;gap:10px;padding:10px 44px 9px 16px;font-size:13px;line-height:18px}.nv-largo{display:none}.nv-corto{display:inline}.nv-strip a.nv-cta{padding:4px 10px;font-size:12.5px}}',

    /* Nieve: puntitos blancos que caen despacio, solo en la portada */
    '.nv-snow{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:0}',
    '.nv-snow i{position:absolute;top:-10px;display:block;border-radius:50%;background:#FFFFFF;will-change:transform;animation:nv-fall linear infinite}',
    '@keyframes nv-fall{from{transform:translate3d(0,-10px,0)}to{transform:translate3d(var(--dx,20px),var(--h,720px),0)}}',
    '.nv-snow.paused i{animation-play-state:paused}'
  ].join('');
  var st = document.createElement('style');
  st.id = 'navidad-css';
  st.textContent = css;
  document.head.appendChild(st);

  /* Franja (se inserta donde está el <script>, justo debajo del menú, sin saltos de diseño) */
  var cerrada = false;
  try { cerrada = sessionStorage.getItem('nv-cerrada') === '1'; } catch (e) {}
  var me = document.currentScript;
  if (!cerrada && me && me.parentNode) {
    var wa = 'https://wa.me/5493364626434?text=' + encodeURIComponent('Hola, Marcelo. Vi la web de MARCEM y quiero arrancar enero con mi página lista. Mi negocio es: ');
    var strip = document.createElement('div');
    strip.className = 'nv-strip';
    strip.setAttribute('role', 'region');
    strip.setAttribute('aria-label', 'Mensaje de fiestas');
    strip.innerHTML =
      '<svg class="nv-star" width="16" height="16" viewBox="0 0 24 24" fill="#25D366" aria-hidden="true"><path d="M12 2l2.6 6.6L21 10l-5 4.6L17.4 21 12 17.6 6.6 21 8 14.6 3 10l6.4-1.4z"/></svg>' +
      '<span><b>Felices fiestas.</b> <span class="nv-largo">¿Querés arrancar enero con tu página funcionando? Una página está lista en 3 a 5 días.</span><span class="nv-corto">¿Arrancás enero con tu página lista?</span></span>' +
      '<a class="nv-cta" data-src="navidad" href="' + wa + '">Escribime</a>' +
      '<button type="button" class="nv-close" aria-label="Cerrar mensaje de fiestas">×</button>';
    me.parentNode.insertBefore(strip, me);
    strip.querySelector('.nv-close').addEventListener('click', function () {
      strip.remove();
      try { sessionStorage.setItem('nv-cerrada', '1'); } catch (e) {}
    });
  }

  /* Nieve en la portada */
  if (calm) return;
  function nieve() {
    var hero = document.querySelector('.hero');
    if (!hero || hero.querySelector('.nv-snow')) return;
    var box = document.createElement('div');
    box.className = 'nv-snow';
    box.setAttribute('aria-hidden', 'true');
    var n = window.innerWidth < 720 ? 18 : 34;
    var h = hero.offsetHeight + 20;
    for (var i = 0; i < n; i++) {
      var f = document.createElement('i');
      var s = (Math.random() * 3 + 1.5).toFixed(1);
      f.style.cssText = 'left:' + (Math.random() * 100).toFixed(1) + '%;width:' + s + 'px;height:' + s + 'px;opacity:' + (Math.random() * .4 + .25).toFixed(2) +
        ';--h:' + h + 'px;--dx:' + Math.round(Math.random() * 60 - 30) + 'px;animation-duration:' + (Math.random() * 10 + 12).toFixed(1) + 's;animation-delay:-' + (Math.random() * 20).toFixed(1) + 's';
      box.appendChild(f);
    }
    hero.insertBefore(box, hero.firstChild);
    /* Se pausa cuando la portada no está a la vista, para no gastar batería */
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { box.classList.toggle('paused', !es[0].isIntersecting); }).observe(hero);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', nieve); else nieve();
})();
