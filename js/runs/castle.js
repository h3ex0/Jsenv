/* The keeps, drawn flat.
 *
 * Everything else in the lane - ground, units, missiles - is drawn straight on, facing the viewer at 0
 * degrees. The keeps used to be painted sprites at about 45 degrees with a 20 degree tilt, so they read as
 * a different camera standing in the same scene. They are drawn here instead: a front elevation, wall and
 * two towers, four damage stages, tinted to the world's hue, so one object class is no longer the odd one
 * out. Nothing else moves: the footprint, the base line and the collision box are the caller's.
 */
(function () {
  'use strict';

  const STAGES = 4;

  function stone(hue, light, sat) { return `hsl(${hue} ${sat || 12}% ${light}%)`; }

  /** One crenellated run: the wall top with merlons cut out of it. */
  function crenels(ctx, x0, x1, top, n, mh, mw, fill) {
    ctx.fillStyle = fill;
    const span = x1 - x0, gap = span / (n * 2 - 1);
    for (let i = 0; i < n; i++) ctx.fillRect(x0 + i * gap * 2, top - mh, Math.min(mw, gap), mh);
  }

  /** A ragged hole in a wall: an irregular polygon so it reads as broken, not as a drawn circle. */
  function hole(ctx, cx, cy, r, fill, seed) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const rr = r * (0.62 + 0.42 * Math.abs(Math.sin(i * 2.7 + (seed || 0))));
      const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr * 0.8;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }

  /**
   * Draw a keep. o: { x, base, w, h, hue, stage, side, enemy, t }
   * stage 1 intact, 2 cracked, 3 badly damaged, 4 ruined.
   */
  function flat(ctx, o) {
    const x = o.x, base = o.base, w = o.w, h = o.h;
    const hue = o.hue == null ? 36 : o.hue;
    const enemy = o.side === -1;
    const stage = Math.max(1, Math.min(STAGES, o.stage || 1));
    const dmg = stage - 1;                                  // 0..3
    const lit = enemy ? stone(hue, 16, 8) : stone(hue, 42, 10);
    const mid = enemy ? stone(hue, 13, 8) : stone(hue, 34, 10);
    const dark = enemy ? stone(hue, 9, 8) : stone(hue, 24, 10);
    const edge = enemy ? 'rgba(8,6,4,.85)' : 'rgba(20,14,8,.55)';

    ctx.save();
    /* the ground shadow: a flat ellipse, the same one every other actor stands on */
    ctx.fillStyle = 'rgba(0,0,0,.34)';
    ctx.beginPath(); ctx.ellipse(x, base, w * 0.62, Math.max(6, h * 0.055), 0, 0, Math.PI * 2); ctx.fill();

    const wallH = h * (stage === 4 ? 0.42 : stage === 3 ? 0.54 : 0.62);
    const towerW = w * 0.24;
    const towerH = h * (stage === 4 ? 0.62 : stage === 3 ? 0.8 : 0.92);
    const wallTop = base - wallH;

    /* ---- the curtain wall ---- */
    const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
    g.addColorStop(0, dark); g.addColorStop(0.42, mid); g.addColorStop(0.62, lit); g.addColorStop(1, dark);
    ctx.fillStyle = g;
    ctx.fillRect(x - w / 2, wallTop, w, wallH);
    /* stone courses: horizontal joints, wider apart as they go up */
    ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.globalAlpha = 0.5;
    for (let y = wallTop + 12; y < base - 6; y += 14) {
      ctx.beginPath(); ctx.moveTo(x - w / 2, y); ctx.lineTo(x + w / 2, y); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    /* ---- two towers, one on each end ---- */
    for (const sx of [-1, 1]) {
      const tx = x + sx * (w / 2 - towerW * 0.35);
      const broken = stage === 4 && sx === 1;
      const th = broken ? towerH * 0.55 : towerH;
      const tg = ctx.createLinearGradient(tx - towerW / 2, 0, tx + towerW / 2, 0);
      tg.addColorStop(0, dark); tg.addColorStop(0.5, lit); tg.addColorStop(1, mid);
      ctx.fillStyle = tg;
      ctx.fillRect(tx - towerW / 2, base - th, towerW, th);
      crenels(ctx, tx - towerW / 2, tx + towerW / 2, base - th, 3, towerW * 0.3, towerW * 0.26, mid);
      /* an arrow slit, lit on the player's keep only */
      ctx.fillStyle = enemy ? 'rgba(0,0,0,.75)' : 'rgba(0,0,0,.62)';
      ctx.fillRect(tx - towerW * 0.08, base - th + th * 0.24, Math.max(2, towerW * 0.16), th * 0.22);
      if (!enemy && stage < 4) {
        ctx.fillStyle = 'rgba(255,196,110,.55)';
        ctx.fillRect(tx - towerW * 0.08, base - th + th * 0.24, Math.max(2, towerW * 0.16), th * 0.08);
      }
    }

    /* ---- the gate ---- */
    const gw = w * 0.3, gh = wallH * 0.52;
    ctx.fillStyle = '#0a0908';
    ctx.beginPath();
    ctx.moveTo(x - gw / 2, base);
    ctx.lineTo(x - gw / 2, base - gh + gw / 2);
    ctx.quadraticCurveTo(x, base - gh - gw * 0.22, x + gw / 2, base - gh + gw / 2);
    ctx.lineTo(x + gw / 2, base);
    ctx.closePath(); ctx.fill();
    if (stage < 3) {
      /* the portcullis: three bars, so the gate reads as shut rather than as a cave */
      ctx.strokeStyle = 'rgba(180,150,110,.45)'; ctx.lineWidth = Math.max(1.5, w * 0.014);
      for (let i = 1; i <= 3; i++) {
        const bx = x - gw / 2 + (gw * i) / 4;
        ctx.beginPath(); ctx.moveTo(bx, base - 2); ctx.lineTo(bx, base - gh + gw * 0.22); ctx.stroke();
      }
    } else {
      /* broken open: the arch is a jagged gap, and rubble spills out of it */
      ctx.fillStyle = dark;
      for (let i = 0; i < 7; i++) {
        const rx = x - gw * 0.55 + (i * gw) / 6 + ((i * 37) % 9) - 4;
        const ry = base - 2 - ((i * 13) % 10);
        ctx.fillRect(rx, ry - 7, Math.max(5, w * 0.05), 8);
      }
    }

    /* ---- merlons along the wall top ---- */
    if (stage < 4) crenels(ctx, x - w / 2 + towerW * 0.4, x + w / 2 - towerW * 0.4, wallTop, 5, h * 0.055, w * 0.11, mid);
    else crenels(ctx, x - w / 2 + towerW * 0.4, x - w * 0.05, wallTop, 2, h * 0.05, w * 0.1, mid);

    /* ---- damage ---- */
    if (dmg >= 1) {
      ctx.strokeStyle = 'rgba(6,4,2,.75)'; ctx.lineWidth = Math.max(2, w * 0.016);
      ctx.beginPath();
      ctx.moveTo(x - w * 0.2, wallTop + 6);
      ctx.lineTo(x - w * 0.1, wallTop + wallH * 0.35);
      ctx.lineTo(x - w * 0.16, wallTop + wallH * 0.6);
      ctx.lineTo(x - w * 0.06, base - 8);
      ctx.stroke();
    }
    if (dmg >= 2) {
      hole(ctx, x + w * 0.22, wallTop + wallH * 0.34, w * 0.1, 'rgba(4,3,2,.9)', 1.7);
      ctx.strokeStyle = 'rgba(6,4,2,.6)'; ctx.lineWidth = Math.max(1.5, w * 0.012);
      ctx.beginPath();
      ctx.moveTo(x + w * 0.22, wallTop + wallH * 0.34);
      ctx.lineTo(x + w * 0.32, wallTop + wallH * 0.62);
      ctx.stroke();
    }
    if (dmg >= 3) {
      /* the middle of the wall is gone and the rubble is on the ground in front of it */
      hole(ctx, x + w * 0.02, wallTop + wallH * 0.5, w * 0.16, 'rgba(3,2,2,.92)', 3.1);
      ctx.fillStyle = dark;
      for (let i = 0; i < 9; i++) {
        const rx = x - w * 0.34 + (i * w * 0.085) + ((i * 29) % 7);
        const rw = Math.max(6, w * (0.05 + ((i * 17) % 5) * 0.012));
        const rh = Math.max(5, h * (0.02 + ((i * 11) % 4) * 0.01));
        ctx.fillRect(rx, base - rh, rw, rh);
      }
    }

    /* ---- the flag: the keep's own colour, and it is the only thing above the wall ---- */
    const poleX = x, poleTop = base - (stage === 4 ? towerH : towerH) - h * 0.16;
    ctx.strokeStyle = 'rgba(230,230,235,.75)'; ctx.lineWidth = Math.max(1.6, w * 0.012);
    ctx.beginPath(); ctx.moveTo(poleX, base - towerH); ctx.lineTo(poleX, poleTop); ctx.stroke();
    const wv = Math.sin((o.t || 0) * 6) * h * 0.02;
    ctx.fillStyle = enemy ? '#dc2626' : `hsl(${hue} 78% 55%)`;
    ctx.beginPath();
    ctx.moveTo(poleX, poleTop);
    ctx.lineTo(poleX + (enemy ? -1 : 1) * w * 0.3, poleTop + h * 0.04 + wv);
    ctx.lineTo(poleX, poleTop + h * 0.1);
    ctx.closePath(); ctx.fill();

    /* ---- a ruined keep smoulders ---- */
    if (stage >= 3 && !enemy) {
      ctx.globalAlpha = 0.16 + 0.1 * Math.sin((o.t || 0) * 3);
      ctx.fillStyle = '#f97316';
      ctx.beginPath(); ctx.ellipse(x + w * 0.02, base - wallH * 0.6, w * 0.16, h * 0.1, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  window.RunCastle = { flat: flat, STAGES: STAGES };
})();
