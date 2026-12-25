(function () {
  'use strict';

  const DS = window.DS;
  const GOLD = '#e6a922', PALE = '#d9d3c7', RED = '#c4452f', DARK = '#14181e';

  // Each icon is drawn in a 24 x 24 box. The helpers f, l and o are fill polygon,
  // line and disc.
  const DRAW = {
    mine(f, l, o) { l(GOLD, 2.6, 5, 20, 16, 7); l(PALE, 3, 9, 4, 15, 6, 19, 12); },
    company(f) {
      f(PALE, 3, 21, 3, 10, 9, 14, 9, 10, 15, 14, 15, 5, 20, 5, 20, 21);
      f(RED, 6, 16, 9, 16, 9, 21, 6, 21); f(GOLD, 12, 16, 17, 16, 17, 18, 12, 18);
    },
    talents(f, l, o) { l(PALE, 2, 12, 19, 12, 12, 5, 7); l(PALE, 2, 12, 12, 19, 7); o(GOLD, 5, 6, 3); o(GOLD, 19, 6, 3); o(RED, 12, 19, 3); o(GOLD, 12, 12, 2.4); },
    settings(f, l, o) { for (let i = 0; i < 4; i++) { const a = i * 0.785, x = Math.cos(a) * 9, y = Math.sin(a) * 9; l(PALE, 3.6, 12 - x, 12 - y, 12 + x, 12 + y); } o(PALE, 12, 12, 6.4); o(DARK, 12, 12, 2.8); },
    // Power: a bolt, because the talent is force and the bolt reads at 24 px.
    power(f, l, o) { f(GOLD, 14, 2, 6, 13, 11, 13, 9, 22, 18, 10, 13, 10); },
    dig(f, l, o) { l(GOLD, 3.4, 3, 17, 11, 6); l(GOLD, 3, 11, 6, 17, 13); o(PALE, 11, 6, 2.6); f(PALE, 13, 12, 21, 12, 19, 20, 15, 18); },
    cart(f, l, o) { f(RED, 2, 9, 22, 9, 19, 17, 5, 17); f(GOLD, 5, 9, 9, 4, 13, 7, 16, 4, 19, 9); o(PALE, 8, 19.5, 2.2); o(PALE, 16, 19.5, 2.2); },
    haul(f, l, o) { l(PALE, 1.8, 12, 2, 12, 10); f(RED, 6, 10, 18, 10, 16, 18, 8, 18); f(GOLD, 3, 8, 6, 3, 9, 8); f(GOLD, 15, 8, 18, 3, 21, 8); l(GOLD, 1.8, 6, 8, 6, 14); l(GOLD, 1.8, 18, 8, 18, 14); },
    hands(f, l, o) { o('#caa07a', 12, 12, 5); f(GOLD, 5, 11, 7, 6, 12, 3.5, 17, 6, 19, 11); f(RED, 4, 22, 7, 17, 17, 17, 20, 22); o('#fff3cf', 12, 7.5, 1.7); },
    value(f, l, o) { o(GOLD, 12, 12, 9.5); o('#a8740f', 12, 12, 6.8); f('#ffe183', 12, 7, 16, 12, 12, 17, 8, 12); },
    refine(f, l) { f(GOLD, 3, 20, 6, 13, 18, 13, 21, 20); f('#ffe183', 6, 13, 18, 13, 17, 15.5, 7, 15.5); f(RED, 12, 2, 16, 8, 14, 11, 10, 11, 8, 8); },
    time(f, l, o) { o(PALE, 12, 12, 9.5); o(DARK, 12, 12, 7.4); l(GOLD, 2, 12, 7, 12, 12, 16, 14); },
    deep(f, l) { f('#38424e', 2, 3, 8, 3, 8, 21, 2, 21); f('#38424e', 16, 3, 22, 3, 22, 21, 16, 21); l(GOLD, 2.4, 12, 3, 12, 15); f(GOLD, 8.5, 14, 15.5, 14, 12, 20); },
    batch(f) { f(GOLD, 3, 21, 5, 14, 11, 14, 12, 21); f(GOLD, 12, 21, 14, 14, 20, 14, 21, 21); f('#ffe183', 7, 12, 9, 5, 15, 5, 17, 12); },
    speed(f) { f(GOLD, 3, 4, 12, 12, 3, 20); f(RED, 12, 4, 21, 12, 12, 20); },
    yield(f, l) { f(PALE, 3, 21, 3, 15, 8, 15, 8, 21); f(GOLD, 10, 21, 10, 10, 15, 10, 15, 21); f(RED, 17, 21, 17, 4, 22, 4, 22, 21); }
  };

  // A canvas showing the named icon at `size` CSS px.
  // The icon bundle: 1024 px art cut out of its plate and stepped down to 16, 24
  // and 48, so every icon lands on the same whole-multiple grid as the rock.
  DS.png = function (name, size) {
    const img = document.createElement('img');
    const step = size <= 16 ? '@16' : size <= 24 ? '' : size <= 32 ? '@32' : size <= 48 ? '@48' : '@64';
    img.src = 'assets/icons/' + name + step + '.png';
    img.width = size;
    img.height = size;
    img.style.width = size + 'px';
    img.style.height = size + 'px';
    img.style.imageRendering = 'pixelated';
    img.style.display = 'block';
    img.setAttribute('aria-hidden', 'true');
    return img;
  };

  DS.icon = function (name, size, canvas) {
    const c = canvas || document.createElement('canvas'), dpr = Math.min(3, window.devicePixelRatio || 1);
    c.width = c.height = Math.round(size * dpr);
    c.style.width = c.style.height = size + 'px';
    c.setAttribute('aria-hidden', 'true');
    const g = c.getContext('2d'), k = size * dpr / 24;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const trace = function (p) {
      g.beginPath();
      g.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    };
    DRAW[name](
      function (color, ...p) { trace(p); g.closePath(); g.fillStyle = color; g.fill(); },
      function (color, width, ...p) { trace(p); g.strokeStyle = color; g.lineWidth = width; g.stroke(); },
      function (color, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fillStyle = color; g.fill(); }
    );
    return c;
  };
})();
