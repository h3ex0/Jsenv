(function () {
  'use strict';

  const DS = window.DS;
  const P = DS.POSE;

  const PAINT = '#efa81c', PAINT_LIGHT = '#ffd75e', PAINT_DARK = '#a86a10';
  const ARM = '#eeb02c', ARM_EDGE = '#ffeaa8', ARM_UNDER = '#8f5a0d';
  const LINE = '#241a15', STEEL = '#8e8b88', STEEL_LIGHT = '#d6d3cf', RUBBER = '#4a4441';
  const GLASS = '#8fd0d6', GLASS_LIGHT = '#d9f5f4';

  // DECK, PIVOT and the grid constants live with the drawing below.


  // Belt outline, rebuilt in place every frame.
  const BELT = 22;
  const bx = new Float64Array(BELT + 1), by = new Float64Array(BELT + 1);
  let elbowX = 0, elbowY = 0;

  // The rig is drawn once into a buffer at one art unit to one pixel, then blitted
  // to the world with smoothing off. Drawing it straight onto the world put every
  // shape at 0.47 of a pixel, so the whole machine came out as half-transparent
  // anti-aliased mush - a lit rim 0.9 units wide was 0.42 px and simply did not
  // exist. Rasterising at 1:1 first means every edge is a real pixel and the
  // downscale is nearest-neighbour, so the machine keeps hard edges at the size it
  // is actually seen. The art coordinates are untouched, so the bite point the
  // physics uses still lands where the drawing says it does.
  const BUF_W = 200, BUF_H = 170, BUF_X = 100, BUF_Y = 150;
  let buf = null, bctx = null;

  function draw(ctx, pose, digger) {
    const slew = DS.clamp(pose[P.SLEW], -1, 1);
    const side = slew < 0 ? -1 : 1;                       // which way the rig is set
    const shake = Math.sin(digger.ticks * 1.17) * (digger.phase >= 0 ? 0.34 : 0.18) * (24 / 52);

    if (!buf) {
      buf = document.createElement('canvas');
      buf.width = BUF_W; buf.height = BUF_H;
      bctx = buf.getContext('2d');
    }
    const g = bctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, BUF_W, BUF_H);
    g.save();
    g.translate(BUF_X, BUF_Y);
    g.lineJoin = 'round';
    g.lineCap = 'round';

    drawBase(g, pose, digger, side);
    g.save(); g.scale(K, K); drawCart(g, -44, 10, digger); g.restore();

    g.translate(pose[P.SWAY] * K, DECK + pose[P.HEAVE] * K + shake);
    g.rotate(pose[P.PITCH]);
    drawDeck(g, side, digger);

    // The mast is flat, so turning around is its projection: scale by the slew.
    g.scale(Math.abs(slew) < 0.04 ? 0.04 : slew, 1);
    g.translate(0, -DECK);
    drawMast(g, pose, digger);
    g.restore();

    ctx.save();
    ctx.translate(pose[P.X], pose[P.Y]);
    // One pixel to five is coarse: the rig has to be big enough on screen to
    // keep its shape, so it is drawn a quarter larger than its collision size.
    ctx.scale(DS.DIGGER_SCALE * 1.08 * (52 / 24), DS.DIGGER_SCALE * 1.08 * (52 / 24));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buf, -BUF_X, -BUF_Y);
    ctx.restore();
  }

  function rounded(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function disc(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.2832);
    ctx.fill();
  }

  // ---- Base ---------------------------------------------------------------

  // Ground space, y = 0 is the floor. A rig does not drive: it is planted on a
  // skid frame with levelling jacks, and the spoil comes up the mast and out
  // along a chute to one side. The silhouette is a smaller relative of the
  // headframe at the lift, so the surface reads as one company's machinery.
  // The cart rides on the rail beside the rig; its heap shows how full it is.
  function drawCart(ctx, cx, half, digger) {
    ctx.save();
    ctx.translate(cx, 20);
    if (digger.load > 0.01) {
      const o = DS.ORES[Math.max(0, Math.min(4, (digger.loadOre || 1) - 1))], h = 3 + digger.load * 11;
      for (let i = 0; i < 5; i++) {
        const u = (i - 2) / 2;
        disc(ctx, u * half * 0.72, -31 - h * (0.75 - u * u * 0.55), 3.6, i % 2 ? o.light : o.base);
      }
      ctx.fillStyle = o.dark;
      ctx.fillRect(-half + 1, -33, half * 2 - 2, 4);
    }
    ctx.beginPath();
    ctx.moveTo(-half - 1, -32);
    ctx.lineTo(half + 1, -32);
    ctx.lineTo(half - 2, -17);
    ctx.lineTo(-half + 2, -17);
    ctx.closePath();
    ctx.fillStyle = '#8c2a1e';
    ctx.fill();
    ctx.fillStyle = '#c4452f';
    ctx.fillRect(-half - 1, -32.5, half * 2 + 2, 2.4);
    ctx.restore();
  }

  // Shaded, not outlined.
  // ---- The rig, drawn on a 24-unit grid: one unit is one pixel --------------
  //
  // The machine is about 24 backing pixels wide on the screen, so the drawing is
  // authored at that size and every feature is a whole number of units. The old
  // drawing was 52 units wide and was rendered into the same 24 pixels, which put
  // every shape at 0.47 of a pixel: the rims, the track links and the cab were
  // all thinner than a pixel and were anti-aliased away. Colour is what reads at
  // this size, so the lit pane, the red collar and the gold bit carry the shape.
  //
  // K converts a pose value, which the engine keeps in the old art units, into
  // this grid. Nothing in digger.js changes, so the bite point the engine uses
  // still lands on the cell the drawing points at.
  const K = 24 / 52;
  const DECK = -12;                              // top of the tracks
  const PIVOT_X = 0, PIVOT_Y = -16;              // where the arm roots

  function drawBase(ctx, pose, digger, side) {
    const flex = pose[P.HEAVE] * K * 0.12;

    // Spoil chute, out to the side the rig is set on.
    ctx.save();
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(2, -9);
    ctx.lineTo(15, -4);
    ctx.lineTo(15, -2);
    ctx.lineTo(2, -7);
    ctx.closePath();
    ctx.fillStyle = '#364049';
    ctx.fill();
    ctx.fillStyle = '#5f6d7a';
    ctx.fillRect(3, -9.5, 11, 1);
    ctx.restore();

    // Tracks: a slab four units deep with five links and dark gaps between them,
    // which is what makes the machine read as a tracked vehicle and not a block.
    rounded(ctx, -12, -5 + flex, 24, 5, 1.2);
    ctx.fillStyle = '#2b3238';
    ctx.fill();
    for (let i = 0; i < 5; i++) {
      const x = -10.5 + i * 4.5;
      ctx.fillStyle = '#5c6772';
      ctx.fillRect(x, -4 + flex, 2, 3);
      ctx.fillStyle = '#151a1f';
      ctx.fillRect(x + 2, -4 + flex, 1, 3);
    }
    ctx.fillStyle = '#151a1f';
    ctx.fillRect(-11, -1 + flex, 22, 1);
    // The lit top edge: one unit, which is a real pixel at this size.
    ctx.fillStyle = '#b3c2cf';
    ctx.fillRect(-11, -5 + flex, 22, 1);

    // Jacks, so the frame sits flat on broken ground.
    [-1, 1].forEach(function (sgn) {
      ctx.fillStyle = '#4a545f';
      ctx.fillRect(sgn * 11 - (sgn > 0 ? 2 : 0), -4 + flex, 2, 3);
      ctx.fillStyle = '#2b3238';
      ctx.fillRect(sgn * 11 - (sgn > 0 ? 3 : -1), -1.5 + flex, 4, 1.5);
    });
  }

  // Deck space: y = 0 is the top of the tracks, up is negative.
  function drawDeck(ctx, side, digger) {
    ctx.save();
    ctx.scale(side, 1);

    // Deck plate.
    rounded(ctx, -9, -4, 18, 4, 1);
    ctx.fillStyle = '#48545f';
    ctx.fill();
    ctx.fillStyle = '#cfdbe6';
    ctx.fillRect(-9, -5, 18, 1);

    // Motor block at the back end, with fins and the exhaust stack.
    rounded(ctx, -9, -12, 8, 8, 1);
    ctx.fillStyle = '#3a4652';
    ctx.fill();
    ctx.fillStyle = '#586672';
    for (let i = 0; i < 3; i++) ctx.fillRect(-8, -11 + i * 2.2, 6, 1);
    ctx.fillStyle = '#241a15';
    ctx.fillRect(-7, -16, 2, 4);
    ctx.fillStyle = '#6d7883';
    ctx.fillRect(-7.5, -16.5, 3, 1);
    // The work lamp, and its own light so the rig is lit from itself.
    ctx.fillStyle = '#ffd88a';
    ctx.fillRect(-8, -13, 2, 1);

    // The cab. A lit pane where a driver would sit is the machine's face: at
    // phone size it is the single thing that says machine rather than block.
    rounded(ctx, 1, -13, 8, 9, 1);
    ctx.fillStyle = '#3f4a56';
    ctx.fill();
    ctx.fillStyle = '#8fd0d6';
    ctx.fillRect(2, -12, 6, 4);
    ctx.fillStyle = '#d9f5f4';
    ctx.fillRect(2, -12, 6, 1);
    ctx.fillStyle = '#f0b23c';
    ctx.fillRect(2, -7, 6, 1);
    ctx.fillStyle = '#cfdbe6';
    ctx.fillRect(1, -13, 8, 1);

    ctx.restore();
  }

  // The arm. A belt drive and an elbow are invisible at twenty-four pixels; a
  // two-unit limb with a red collar at its root and a gold bit at its tip is not.
  function drawMast(ctx, pose, digger) {
    const tx = pose[P.TIP_X] * K, ty = pose[P.TIP_Y] * K;
    const ax = PIVOT_X, ay = PIVOT_Y;
    const dx = tx - ax, dy = ty - ay, len = Math.max(2, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);
    const spin = ((digger ? digger.ticks : 0) * 0.26 * (digger && digger.speed ? digger.speed : 1)) +
      (digger && digger.phase >= 0 ? 0.5 : 0);

    // The limb, two units of gold with a pale edge along the top.
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.lineWidth = 2;
    ctx.strokeStyle = ARM;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = ARM_EDGE;
    ctx.beginPath();
    ctx.moveTo(ax, ay - 1);
    ctx.lineTo(tx, ty - 1);
    ctx.stroke();
    ctx.restore();

    // The collar: dark metal with the red band, which is the one red thing the
    // eye finds at this size.
    ctx.fillStyle = '#241a15';
    ctx.fillRect(ax - 4, ay - 3, 8, 7);
    ctx.fillStyle = '#4a525b';
    ctx.fillRect(ax - 3, ay - 2, 6, 2);
    ctx.fillStyle = '#c02a1e';
    ctx.fillRect(ax - 3, ay + 2, 6, 2);

    // The bit: a gold cone with dark flutes, drawn along the arm to the target.
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(ang);
    const w = 3.8, far = 6.6;
    ctx.beginPath();
    ctx.moveTo(-1.5, -w);
    ctx.lineTo(far - 1.5, -1);
    ctx.lineTo(far, 0);
    ctx.lineTo(far - 1.5, 1);
    ctx.lineTo(-1.5, w);
    ctx.closePath();
    ctx.fillStyle = PAINT;
    ctx.fill();
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = PAINT_LIGHT;
    ctx.beginPath();
    ctx.moveTo(-1.5, -w);
    ctx.lineTo(far - 1.5, -1);
    ctx.lineTo(far, 0);
    ctx.lineTo(-1.5, -0.5);
    ctx.closePath();
    ctx.fill();
    // Flutes: two dark bands that travel as the bit turns.
    ctx.fillStyle = PAINT_DARK;
    for (let i = 0; i < 3; i++) {
      const u = ((spin * 0.35 + i / 3) % 1);
      const x = -1 + u * (far + 1);
      ctx.fillRect(x, -w + 1 + u * (w - 1), 1, Math.max(1, (1 - u) * 5));
    }
    ctx.restore();
  }

  function drawBit(ctx, x, y, ang, spin, load) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    // Collar.
    ctx.fillStyle = '#364049';
    ctx.beginPath();
    ctx.ellipse(0, 0, 5.2, 7.4, 0, 0, 6.2832);
    ctx.fill();
    // Cone to the point.
    ctx.fillStyle = '#a3afba';
    ctx.beginPath();
    ctx.moveTo(-1, -6.4);
    ctx.lineTo(11, 0);
    ctx.lineTo(-1, 6.4);
    ctx.closePath();
    ctx.fill();
    // Flutes, spinning.
    for (let f = 0; f < 3; f++) {
      const a = spin + f * 2.094;
      const w = Math.abs(Math.cos(a));
      ctx.globalAlpha = 0.55 + 0.45 * w;
      ctx.fillStyle = Math.cos(a) > 0 ? '#e8e2d6' : '#8a95a1';
      ctx.beginPath();
      ctx.ellipse(3 + f * 2.6, Math.sin(a) * 4.2, 1.5 + 2.2 * w, 1.1, 0, 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // The point glows while it is cutting.
    if (load > 0.05) disc(ctx, 9.5, 0, 2.2, '#fff3cf');
    ctx.restore();
  }

  // +x points at the teeth, the open side faces +y.
  function drawBucket(ctx, x, y, angle, load) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(1.12, 1.12);
    if (load > 0.05) disc(ctx, 7, 2, 7 * load, '#6f7c8a');
    // Deep scoop: heel at the pivot, round back, open mouth.
    ctx.beginPath();
    ctx.moveTo(-4, -3);
    ctx.quadraticCurveTo(-1, -14, 10, -12);
    ctx.lineTo(17, -6);
    ctx.lineTo(15, 1);
    ctx.quadraticCurveTo(8, -2, 2, 5);
    ctx.closePath();
    ctx.fillStyle = '#85827f';
    ctx.fill();
    ctx.beginPath();                      // the hollow
    ctx.moveTo(1, 3);
    ctx.quadraticCurveTo(3, -6, 14, -4);
    ctx.lineTo(15, 1);
    ctx.quadraticCurveTo(8, -2, 2, 5);
    ctx.closePath();
    ctx.fillStyle = '#2a2523';
    ctx.fill();
    ctx.beginPath();                      // light on the back
    ctx.moveTo(-3.4, -4);
    ctx.quadraticCurveTo(-0.6, -13.2, 10, -11.2);
    ctx.lineTo(16.4, -5.8);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#d8d3cb';
    ctx.stroke();
    ctx.fillStyle = '#f0ebe3';
    ctx.beginPath();
    ctx.moveTo(13, -9.4); ctx.lineTo(21, -7.5); ctx.lineTo(16.4, -5);
    ctx.moveTo(16.4, -5.4); ctx.lineTo(22.5, -2); ctx.lineTo(15.8, -1.4);
    ctx.moveTo(15.6, -1.6); ctx.lineTo(20, 3); ctx.lineTo(13.6, 1);
    ctx.fill();
    ctx.restore();
  }

  DS.DiggerArt = { draw: draw };
})();
