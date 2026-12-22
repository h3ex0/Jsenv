/* The golden crate: a tap target that turns up in the field for a few seconds and pays a burst.
 *
 * Placement and drawing live here so both clickers show the same thing. The size is worked out in screen
 * pixels, not logic pixels: the field is 960 wide and a phone squeezes it into 390, so a crate sized in logic
 * units would land at a third of its size and be impossible to hit. Anything smaller than a fingertip is a
 * bug, not a design choice. */
(function () {
  'use strict';
  const MIN = 48;                 // screen pixels: the smallest a tap target should be
  const MAX = 132;                // logic pixels: big enough to notice, small enough not to own the field

  /** Crate size in logic units for the field's current on-screen width. */
  function size(canvas, W) {
    const rect = canvas && canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
    const sc = Math.max(0.2, ((rect && rect.width) || W) / W);
    return Math.min(MAX, Math.max(52, MIN / sc));
  }

  /** Put the crate in the first band that has room for it. Bands are logic-unit rectangles. */
  function place(bands, s, rand) {
    for (const b of bands) {
      const x0 = b.x0 + s * 0.62, x1 = b.x1 - s * 0.62, y0 = b.y0 + s * 0.62, y1 = b.y1 - s * 0.62;
      if (x1 > x0 && y1 > y0) return { x: x0 + rand() * (x1 - x0), y: y0 + rand() * (y1 - y0) };
    }
    const b = bands[0];
    return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  }

  /** Nudge a crate back inside the field after the viewport changed, so it is never half off an edge. */
  function keep(c, W, H, top) {
    if (!c) return;
    const half = c.s * 0.62;
    const x0 = 6 + half, x1 = W - 6 - half, y0 = (top || 0) + half, y1 = H - 6 - half;
    if (x1 > x0) { if (c.x < x0) c.x = x0; if (c.x > x1) c.x = x1; }
    if (y1 > y0) { if (c.y < y0) c.y = y0; if (c.y > y1) c.y = y1; }
  }

  /** Push a crate into the nearest drop band that can hold it, for when the field was relaid out under it. */
  function fit(c, bands, s) {
    if (!c || !bands) return;
    const half = s * 0.62;
    let best = null, bd = Infinity;
    for (const b of bands) {
      const x0 = b.x0 + half, x1 = b.x1 - half, y0 = b.y0 + half, y1 = b.y1 - half;
      if (x1 < x0 || y1 < y0) continue;
      const x = Math.min(Math.max(c.x, x0), x1), y = Math.min(Math.max(c.y, y0), y1);
      const d = (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y);
      if (d < bd) { bd = d; best = { x: x, y: y }; }
    }
    if (best) { c.x = best.x; c.y = best.y; }
  }

  function hit(c, x, y, s) {
    if (!c) return false;
    return Math.abs(x - c.x) <= s * 0.62 && Math.abs(y - c.y) <= s * 0.62;
  }

  /** A banded chest with a halo and a ring that shows how long is left. gold: pays income, else a burst. */
  function draw(ctx, c, s, gold) {
    if (!c) return;
    const k = Math.max(0, Math.min(1, c.life / c.total));
    const pulse = 0.5 + 0.5 * Math.sin(c.age * 7);
    const h = s / 2;
    ctx.save();
    ctx.translate(c.x, c.y);
    // halo
    const g = ctx.createRadialGradient(0, 0, h * 0.2, 0, 0, h * 1.5);
    g.addColorStop(0, gold ? 'rgba(253,230,138,.55)' : 'rgba(251,146,60,.5)');
    g.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, h * 1.5, 0, Math.PI * 2); ctx.fill();
    // chest
    const bw = h * 1.5, bh = h * 1.35, r = h * 0.22;
    ctx.fillStyle = gold ? '#f59e0b' : '#ea580c';
    ctx.strokeStyle = '#3b1d05'; ctx.lineWidth = Math.max(2, s * 0.045);
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-bw / 2, -bh / 2, bw, bh, r);
    else ctx.rect(-bw / 2, -bh / 2, bw, bh);
    ctx.fill(); ctx.stroke();
    // lid band and strap
    ctx.fillStyle = gold ? '#b45309' : '#9a3412';
    ctx.fillRect(-bw / 2, -bh * 0.18, bw, bh * 0.24);
    ctx.fillRect(-bw * 0.09, -bh / 2, bw * 0.18, bh);
    // a glint that grows as the crate runs out
    ctx.globalAlpha = 0.35 + 0.5 * pulse;
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath(); ctx.arc(-bw * 0.22, -bh * 0.24, h * 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    // how long is left, drawn as a ring around the chest
    ctx.strokeStyle = 'rgba(255,251,235,.9)'; ctx.lineWidth = Math.max(2, s * 0.05);
    ctx.beginPath(); ctx.arc(0, 0, h * 1.15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
    ctx.restore();
  }

  window.RunCrate = { size: size, place: place, keep: keep, fit: fit, hit: hit, draw: draw };
})();
