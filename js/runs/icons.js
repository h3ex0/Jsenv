/* The mark set for the clickers: sixteen icons, one table of geometry.
 *
 * Both games draw the same marks twice - inline SVG on the toolbar cards and strokes on the canvas - so the
 * geometry lives here once, as SVG path data. The DOM builds an <svg> from it and the canvas strokes the same
 * paths through Path2D, which means a card and a ledger row can never drift into two different pictures.
 *
 * The set came from the icon bundle (24x24, 2px stroke, round caps, currentColor). The coin was redrawn: the
 * bundle's coin carried a currency sign, and this world trades in marks, not dollars. */
(function () {
  'use strict';
  const D = {
    shield: ['M12 3l7 3v6c0 4.8-3 8.2-7 9-4-.8-7-4.2-7-9V6l7-3z', 'M12 7v10', 'M8 11h8'],
    crown: ['M4 17L3 8l5 4 4-6 4 6 5-4-1 9H4z', 'M4 20h16'],
    sword: ['M19.5 4.5l-9.5 9.5-2-2 9.5-9.5h2v2z', 'M6.5 10.5l7 7', 'M9 15l-4.5 4.5', 'M3.5 18.5l2 2'],
    'guild-hall': ['M3 10l9-6 9 6H3z', 'M5 10v9', 'M19 10v9', 'M3 19h18', 'M10 19v-5a2 2 0 0 1 4 0v5'],
    loaf: ['M4 16c0-4.5 3.6-8 8-8s8 3.5 8 8v2a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-2z', 'M8.5 9.5L10 12.5', 'M12 8.5L13.5 11.5', 'M15.5 9.5L17 12.5'],
    tower: ['M6 4v3h12V4h-3v1.5h-2V4h-2v1.5H9V4H6z', 'M7.5 7L6.5 20h11L16.5 7', 'M5 20h14', 'M12 10v3', 'M11 20v-3a1 1 0 0 1 2 0v3'],
    ship: ['M12 3v12', 'M12 4c4 2.5 5 6.5 4 9.5H12', 'M12 6c-3 2-4 5-3 7.5h3', 'M3 15h18l-2.5 4h-13L3 15z', 'M3 21c2.5 0 3.5-1 5-1s2.5 1 4 1 2.5-1 4-1 2.5 1 5 1'],
    spark: ['M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2z', 'M18.5 3.5v3', 'M17 5h3', 'M5.5 17.5v3', 'M4 19h3'],
    /* the bundle's coin carried a dollar sign; this is the same coin with a plain face */
    coin: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0', 'M16.2 12a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 0 1 8.4 0'],
    die: ['M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z', 'M8.5 8.5h.01', 'M15.5 8.5h.01', 'M12 12h.01', 'M8.5 15.5h.01', 'M15.5 15.5h.01'],
    hourglass: ['M6 4h12', 'M6 20h12', 'M7 4c0 4.5 5 6.5 5 8s-5 3.5-5 8', 'M17 4c0 4.5-5 6.5-5 8s5 3.5 5 8', 'M9 17h6'],
    gear: ['M21 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0', 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'],
    anvil: ['M3 9h5v3c-2.5 0-5-1.5-5-3z', 'M8 8h12v4H8V8z', 'M10 12v4h6v-4', 'M7 19h12l-2-3H9l-2 3z'],
    mug: ['M5 7h10v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7z', 'M15 9h3a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-3', 'M5 7c0-1.5 1.5-2.5 3-2.5.8 0 1.5.4 2 1 .5-.6 1.2-1 2-1 1.5 0 3 1 3 2.5', 'M9 11v5'],
    scales: ['M12 4v16', 'M8 20h8', 'M5 7h14', 'M5 7l-2.5 6h5L5 7z', 'M19 7l-2.5 6h5L19 7z', 'M2.5 13a2.5 2.5 0 0 0 5 0', 'M16.5 13a2.5 2.5 0 0 0 5 0']
  };
  const cache = {};

  /** An inline <svg> for the toolbar and the menus. Colour comes from currentColor unless one is given. */
  function svg(name, size, color, extra) {
    const d = D[name]; if (!d) return '';
    const s = size || 14;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="' + (color || 'currentColor') +
      '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' +
      (extra ? ' style="' + extra + '"' : '') + '>' + d.map((p) => '<path d="' + p + '"/>').join('') + '</svg>';
  }

  /** The same mark on the canvas, stroked in the 24-unit space and scaled to size. */
  function draw(ctx, name, cx, cy, size, color, width) {
    const d = D[name]; if (!d || !ctx) return;
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(size / 24, size / 24); ctx.translate(-12, -12);
    ctx.strokeStyle = color || '#e2e8f0'; ctx.fillStyle = color || '#e2e8f0';
    ctx.lineWidth = width || 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const p of d) { const path = cache[p] || (cache[p] = new Path2D(p)); ctx.stroke(path); }
    ctx.restore();
  }

  window.RunIcons = { names: Object.keys(D), svg: svg, draw: draw, has: (n) => !!D[n] };
})();
