(function () {
  'use strict';

  const DS = window.DS;
  const T = DS.TILE;
  const Y = DS.YARD;
  const PLOTS = (Y.c1 - Y.c0 + 1) * (Y.r1 - Y.r0 + 1);
  const PAD_X = Y.c0 * T, PAD_W = (Y.c1 - Y.c0 + 1) * T;
  const PAD_Y = Y.r0 * T, PAD_H = (Y.r1 - Y.r0 + 1) * T;

  // Where a plot stands, in world units.
  function plotRect(i) {
    const cols = Y.c1 - Y.c0 + 1;
    const c = Y.c0 + (i % cols), r = Y.r0 + Math.floor(i / cols);
    return { x: c * T, y: r * T, w: T, h: T, c: c, r: r };
  }

  function plotAt(wx, wy) {
    const cols = Y.c1 - Y.c0 + 1;
    const c = Math.floor(wx / T), r = Math.floor(wy / T);
    if (c < Y.c0 || c > Y.c1 || r < Y.r0 || r > Y.r1) return -1;
    return (r - Y.r0) * cols + (c - Y.c0);
  }

  // The strip itself: gravel, a fence along the back, and one pad per plot.
  function ground(ctx, taken) {
    // The yard is packed desert ground, the same earth as the mine below it, so
    // the surface does not read as a slab laid over the sand. Its lower edge
    // fades out instead of ending in a line.
    const fade = ctx.createLinearGradient(0, PAD_Y, 0, PAD_Y + PAD_H);
    fade.addColorStop(0, 'rgba(74,58,34,0.92)');
    fade.addColorStop(0.72, 'rgba(74,58,34,0.85)');
    fade.addColorStop(1, 'rgba(74,58,34,0)');
    ctx.fillStyle = fade;
    ctx.fillRect(PAD_X, PAD_Y, PAD_W, PAD_H);
    ctx.fillStyle = 'rgba(94,74,43,0.75)';
    for (let i = 0; i < 90; i++) {
      const x = PAD_X + DS.hash(i, 1, 3001) * PAD_W, y = PAD_Y + DS.hash(i, 2, 3002) * PAD_H;
      const s = 1.5 + DS.hash(i, 3, 3003) * 2.5;
      ctx.fillRect(x, y, s, s);
    }
    ctx.fillStyle = '#2a2114';
    ctx.fillRect(PAD_X, PAD_Y - 6, PAD_W, 6);
    ctx.fillStyle = '#4a3a22';
    for (let x = PAD_X; x < PAD_X + PAD_W; x += 16) ctx.fillRect(x, PAD_Y - 14, 3, 14);

    // Only a plot with something on it is marked in the mine view: twelve empty
    // pads above the machine read as an unfinished grid rather than a yard.
    for (let i = 0; i < PLOTS; i++) {
      if (taken && !taken[i]) continue;
      const p = plotRect(i);
      ctx.fillStyle = 'rgba(88,100,114,0.16)';
      ctx.fillRect(p.x + 4, p.y + 4, T - 8, T - 8);
      ctx.strokeStyle = 'rgba(140,156,172,0.20)';
      ctx.lineWidth = 1;
      ctx.strokeRect(p.x + 4.5, p.y + 4.5, T - 9, T - 9);
    }
  }

  // One building. Art is code, flat shapes, readable at a thumb's distance.
  // Real art when it exists, code art when it does not. The sprites are normalised
  // to a common box rather than a common height, so each one is fitted to the plot
  // by its own proportions instead of being drawn at canvas size.
  const ICONS = {};
  const ICON_TYPES = ['refinery', 'workshop', 'storage', 'office', 'windmill', 'coal'];
  // No DOM (the headless sim loads this file in node) means no sprites, and the
  // code art draws instead. The simulation never depends on which one is used.
  if (typeof Image === 'function') ICON_TYPES.forEach(function (t) {
    const img = new Image();
    img.onload = function () { ICONS[t] = img; };
    img.src = 'assets/icons/' + t + '.png';
  });

  // How far along a building that is still going up: an arc of light around the
  // plot, so the yard shows work in progress without a word of text.
  function ring(ctx, p, left, total) {
    const done = total > 0 ? 1 - left / total : 1;
    const cx = p.x + T / 2, cy = p.y + T / 2, r = T / 2 - 5;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(20,16,12,0.75)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 6.2832);
    ctx.stroke();
    ctx.strokeStyle = '#f2b01e';
    ctx.beginPath();
    ctx.arc(cx, cy, r, -1.5708, -1.5708 + 6.2832 * done);
    ctx.stroke();
  }

  function icon(ctx, type, x, y) {
    const img = ICONS[type];
    if (!img) return false;
    // The sprites are trimmed to their own outline, so the plot is the limit:
    // the taller of width and height fills its box and the other follows it.
    const boxW = T - 4, boxH = T - 2;
    const scale = Math.min(boxW / img.width, boxH / img.height);
    const w = img.width * scale, h = img.height * scale;
    ctx.drawImage(img, x + (T - w) / 2, y + (T - 2) - h, w, h);
    return true;
  }

  function building(ctx, type, x, y) {
    if (icon(ctx, type, x, y)) return;
    const cx = x + T / 2, base = y + T - 12;
    if (type === 'refinery') {
      ctx.fillStyle = '#3a4450';
      ctx.fillRect(x + 12, base - 46, T - 24, 46);
      ctx.fillStyle = '#4a5663';
      ctx.fillRect(x + 12, base - 46, T - 24, 6);
      ctx.fillStyle = '#2a323b';
      ctx.fillRect(x + T - 34, base - 70, 12, 26);
      ctx.fillStyle = '#c8703a';
      ctx.fillRect(x + T - 34, base - 70, 12, 4);
      ctx.fillStyle = '#d99a3c';
      ctx.fillRect(x + 22, base - 26, 14, 18);
      ctx.fillStyle = '#8d99a6';
      ctx.fillRect(x + 42, base - 34, 10, 26);
    } else if (type === 'workshop') {
      ctx.fillStyle = '#46505c';
      ctx.fillRect(x + 10, base - 38, T - 20, 38);
      ctx.fillStyle = '#5b6774';
      ctx.beginPath();
      ctx.moveTo(x + 6, base - 38); ctx.lineTo(cx, base - 56); ctx.lineTo(x + T - 6, base - 38);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2c343d';
      ctx.fillRect(cx - 9, base - 24, 18, 24);
      ctx.fillStyle = '#d9b24a';
      ctx.fillRect(x + 16, base - 30, 8, 8);
    } else if (type === 'storage') {
      ctx.fillStyle = '#3f4954';
      ctx.fillRect(x + 20, base - 54, T - 40, 54);
      ctx.fillStyle = '#556270';
      ctx.beginPath();
      ctx.moveTo(x + 16, base - 54); ctx.lineTo(cx, base - 70); ctx.lineTo(x + T - 16, base - 54);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#8d99a6';
      ctx.fillRect(x + 26, base - 40, T - 52, 10);
    } else if (type === 'windmill') {
      // A lattice tower with four blades: the yard's power, read at a glance.
      ctx.fillStyle = '#5a6470';
      ctx.beginPath();
      ctx.moveTo(cx - 8, base); ctx.lineTo(cx - 3, base - 54); ctx.lineTo(cx + 3, base - 54); ctx.lineTo(cx + 8, base);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6d7885';
      ctx.fillRect(cx - 14, base - 6, 28, 6);
      ctx.save();
      ctx.translate(cx, base - 56);
      ctx.fillStyle = '#aab4bf';
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        ctx.fillRect(-1.5, 0, 3, 20);
      }
      ctx.restore();
      ctx.fillStyle = '#d9b24a';
      ctx.beginPath(); ctx.arc(cx, base - 56, 3, 0, 6.2832); ctx.fill();
    } else if (type === 'coal') {
      // A dark heap under a small headframe: fuel comes out of the ground too.
      ctx.fillStyle = '#22262b';
      ctx.beginPath();
      ctx.moveTo(x + 10, base); ctx.lineTo(cx - 6, base - 22); ctx.lineTo(cx + 16, base - 16); ctx.lineTo(x + T - 8, base);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3a3f45';
      ctx.fillRect(cx - 4, base - 52, 6, 32);
      ctx.fillStyle = '#4a5057';
      ctx.fillRect(cx - 14, base - 52, 26, 4);
      ctx.fillStyle = '#8d99a6';
      ctx.fillRect(cx + 12, base - 50, 4, 30);
    } else if (type === 'office') {
      ctx.fillStyle = '#4a4550';
      ctx.fillRect(x + 14, base - 56, T - 28, 56);
      ctx.fillStyle = '#5d5766';
      ctx.fillRect(x + 14, base - 56, T - 28, 8);
      ctx.fillStyle = '#e8d79a';
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 2; c++) ctx.fillRect(x + 22 + c * 18, base - 44 + r * 16, 12, 10);
      }
    }
  }

  // Placement mode: every free plot gets a fat tap target, taken plots stay dim.
  function placing(ctx, taken, pulse) {
    for (let i = 0; i < PLOTS; i++) {
      const p = plotRect(i);
      if (taken[i]) {
        ctx.fillStyle = 'rgba(10,12,16,0.45)';
        ctx.fillRect(p.x + 4, p.y + 4, T - 8, T - 8);
        continue;
      }
      ctx.fillStyle = 'rgba(240,178,42,' + (0.25 + 0.25 * pulse) + ')';
      ctx.fillRect(p.x + 6, p.y + 6, T - 12, T - 12);
      ctx.strokeStyle = '#f0b22a';
      ctx.lineWidth = 3;
      ctx.strokeRect(p.x + 6, p.y + 6, T - 12, T - 12);
      ctx.beginPath();
      ctx.moveTo(p.x + T / 2, p.y + T / 2 - 12); ctx.lineTo(p.x + T / 2, p.y + T / 2 + 12);
      ctx.moveTo(p.x + T / 2 - 12, p.y + T / 2); ctx.lineTo(p.x + T / 2 + 12, p.y + T / 2);
      ctx.stroke();
    }
  }

  const WIDTH = PAD_W, HEIGHT = PAD_H;

  function draw(ctx, econ, left, width, placingType, pulse) {
    if (left > PAD_X + PAD_W || left + width < PAD_X - 40) return;
    ctx.save();
    const list = (econ && econ.s && econ.s.buildings) || [];
    const taken = [];
    for (let i = 0; i < list.length; i++) taken[list[i].plot] = 1;
    ground(ctx, taken);
    for (let i = 0; i < list.length; i++) {
      const b = list[i], p = plotRect(b.plot);
      const left = b.left > 0 ? b.left : 0;
      if (left) ctx.globalAlpha = 0.45;
      building(ctx, b.type, p.x, p.y);
      ctx.globalAlpha = 1;
      if (left) ring(ctx, p, left, econ.secsOf(b.type));
    }
    if (placingType) placing(ctx, taken, pulse);
    ctx.restore();
  }

  DS.YardArt = { draw: draw, building: building, iconFor: function (t) { return ICONS[t] || null; }, plotAt: plotAt, plotRect: plotRect, PLOTS: PLOTS, WIDTH: WIDTH, HEIGHT: HEIGHT, X: PAD_X, Y: PAD_Y };
})();
