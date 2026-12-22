/* The field grid: one coordinate system for every lane engine.

   Every size in the lane used to be its own hand-tuned number - the ground line at 90% of the field
   height, the actors at 11.5%, the keeps at 42%, the wall half-width at a flat 100px - so no piece of
   art could be checked against any other, and a sprite drawn from a different camera could not be
   measured at all. The grid makes the ground line the yardstick: the ground sits exactly twelve units
   down from the top of the field, so one unit is GROUND/12 at every width and height, and every other
   size is a fraction of a unit. A piece of art is then either on the grid or measurably off it.

   The camera is the other half. The map plate (the wall painted behind the lane), the lane band and
   every actor are drawn straight on: 0 degrees of yaw, 0 of pitch. The keeps are not. Measured off the
   sprite pixels (tools/grid-audit.py, which re-runs the numbers below): the gate block shows two faces
   of equal width on every one of the eight stages - 44 to 46 degrees of yaw - and its ground edges rake
   at 0.34 rise per pixel on the intact stages, about 20 degrees of pitch (the ruined stages read 4 to 14
   degrees because their contour is rubble, not a wall). That is a different camera from the map's, and
   it is what the overlay reports.

   The overlay is dev only: it turns on with ?grid=1 (or #grid) in the URL, or localStorage
   'realmhub.grid' = '1'. A player never sees it. */
(function () {
  'use strict';
  const { W, H } = window.RunHost;

  /* Measured, not assumed: see tools/grid-audit.py, which re-measures both keeps from the pixels. */
  const ART_CAMERA = { yaw: 45, pitch: 20, edgeSlope: 0.34 };
  const CAMERA = { yaw: 0, pitch: 0 };

  const debugOn = () => {
    try {
      if (/[?&#]grid=1/.test(location.search + location.hash)) return true;
      return localStorage.getItem('realmhub.grid') === '1';
    } catch (e) { return false; }
  };

  function make(W, H, narrow) {
    /* The ground line is the one anchor the whole field is built on, so it is the grid's origin. */
    const ground = Math.round(H * (narrow ? 0.92 : 0.90));
    const u = ground / 12;                       // one grid unit
    const unitH = Math.round(u * 1.533);         // an actor: the old 11.5% of the field height
    const castleH = Math.round(u * 5.6);         // a keep's art: the old 42% of the field height
    const castleHalf = Math.round(u * 2.469);    // where a unit may stand: the old flat 100px
    const castleArtHalf = Math.round(castleH * 1.11 / 2);
    /* the keep art's own box: 8.5 units across, its height following the 672x378 painting */
    const keepArtW = Math.round(u * 8.5), keepArtH = Math.round(keepArtW * 378 / 672);
    const plateH = Math.round(u * 7.733);        // the painted wall behind the lane: 58% of the height
    const lane = {
      /* the two keeps stand one art-half plus a margin inside the frame, so neither is cut at the edge */
      keepX: castleArtHalf + Math.round(u * 0.2),
      fortX: W - castleArtHalf - Math.round(u * 0.2),
      /* the gate block of a keep: the two faces whose edges the overlay measures */
      gateHalf: Math.round(castleArtHalf * 0.62)
    };
    return {
      W, H, u, ground, rows: H / u, cols: W / u, groundRow: 12,
      unitH, castleH, castleHalf, castleArtHalf, keepArtW, keepArtH, plateH, lane,
      camera: CAMERA, artCamera: ART_CAMERA,
      debug: debugOn(),
      /* snap a length or a position to the grid */
      snap: (v) => Math.round(v / u) * u,
      cell: (v) => v / u
    };
  }

  /* ---------- the dev overlay ---------- */
  function line(ctx, x1, y1, x2, y2, color, width, dash) {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = width || 1;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.restore();
  }
  function tag(ctx, s, x, y, color, align, size) {
    ctx.save();
    ctx.font = `800 ${Math.round(size || 11)}px system-ui, sans-serif`;
    ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(3, Math.round((size || 11) * 0.36)); ctx.strokeStyle = 'rgba(0,0,0,.85)';
    ctx.strokeText(s, x, y);
    ctx.fillStyle = color; ctx.fillText(s, x, y);
    ctx.restore();
  }

  /* The overlay is drawn in the field's own coordinates, and the field is scaled to fit its box - a 960-wide
     field on a phone is about 382px, so an 11px label would land at 4px and read as nothing. Everything below
     is sized through ts, the field-to-screen ratio the host measures each frame, so a label is the same size
     on a phone as on a desktop. On a narrow field the labels thin out to the ones that carry the point. */
  function draw(ctx, grid) {
    const g = grid || make(W, H, H > 600);
    const { u, ground } = g;
    const ts = Math.max(1, g.tscale || 1);
    const narrow = ts > 1.3;   // a field scaled down to a phone: labels must thin out or they collide
    const fs = (n) => n * ts;
    ctx.save();

    /* 1. the grid itself: one line per unit, a brighter line every four */
    for (let i = 1; i * u < W; i++) {
      const major = i % 4 === 0;
      line(ctx, i * u, 0, i * u, H, major ? 'rgba(120,200,255,.26)' : 'rgba(120,200,255,.10)', Math.max(1, ts * 0.8));
      if (major && !narrow) tag(ctx, String(i), i * u + 3, fs(12), 'rgba(160,220,255,.75)', 'left', fs(10));
    }
    for (let j = 1; j * u < H; j++) {
      const major = j % 4 === 0;
      line(ctx, 0, j * u, W, j * u, major ? 'rgba(120,200,255,.26)' : 'rgba(120,200,255,.10)', Math.max(1, ts * 0.8));
      if (major && j !== 12 && !narrow) tag(ctx, String(j), 3, j * u + fs(6), 'rgba(160,220,255,.75)', 'left', fs(10));
    }

    /* 2. the ground line: the row everything stands on */
    line(ctx, 0, ground, W, ground, 'rgba(74,222,128,.95)', Math.max(2, ts * 1.6));
    if (!narrow) tag(ctx, `ground  row 12  ·  0.0°  (lane, units, map wall)`, fs(6), fs(76), '#4ade80', 'left', fs(11));

    /* 3. the two keep slots, with the ground diamond their art is actually painted on */
    const slope = g.artCamera.edgeSlope, ah = g.castleArtHalf, top = ground + 1 - g.castleH;
    const aah = g.keepArtW / 2, atop = ground + 1 - g.keepArtH;
    const lw = Math.max(2, ts * 1.6);
    for (const [cx, name, left] of [[g.lane.keepX, 'player keep', true], [g.lane.fortX, 'enemy fortress', false]]) {
      ctx.save();
      ctx.strokeStyle = 'rgba(251,146,60,.55)'; ctx.setLineDash([5 * ts, 4 * ts]); ctx.lineWidth = Math.max(1, ts * 0.8);
      ctx.strokeRect(cx - aah, atop, aah * 2, g.keepArtH);
      ctx.restore();
      /* the art's own ground plane: a corner at the front, two edges raking away from it */
      line(ctx, cx, ground + 1, cx - ah, ground + 1 - ah * slope, 'rgba(251,146,60,.95)', lw);
      line(ctx, cx, ground + 1, cx + ah, ground + 1 - ah * slope, 'rgba(251,146,60,.95)', lw);
      /* the map's plane at the same slot: one flat line */
      line(ctx, cx - ah, ground + 1, cx + ah, ground + 1, 'rgba(74,222,128,.95)', lw);
      /* labels sit inside the frame: the left keep's text runs right from its left edge, the right keep's
         text runs left from its right edge, so neither is ever cut by the frame. */
      const ax = left ? cx - ah + fs(4) : cx + ah - fs(4), al = left ? 'left' : 'right';
      const l1 = fs(11), l2 = fs(11) * 1.5, l3 = fs(10) * 1.4;
      tag(ctx, `${name}: art ${g.artCamera.yaw}° / ${g.artCamera.pitch}°`, ax, top - fs(8) - l2 - l3, '#fdba74', al, l1);
      tag(ctx, `map plane here: 0° / 0°`, ax, top - fs(6) - l3, '#4ade80', al, fs(10));
      tag(ctx, left ? 'gate → lane' : 'gate → lane (mirrored)', ax, top + fs(6), '#e2e8f0', al, fs(10));
    }

    /* 4. the plate behind the lane, and the band the actors are drawn in */
    const ph = g.plateH;
    ctx.save();
    ctx.strokeStyle = 'rgba(56,189,248,.6)'; ctx.setLineDash([6 * ts, 5 * ts]); ctx.lineWidth = Math.max(1, ts * 0.8);
    ctx.strokeRect(W / 2 - (W * 0.88) / 2, ground - 6 - ph, W * 0.88, ph);
    ctx.restore();
    if (!narrow) tag(ctx, `map plate  yaw 0° / pitch 0°  (drawn art, frontal)`, W / 2, ground - fs(6) - ph - fs(8), '#7dd3fc', 'center', fs(11));
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.05)';
    ctx.fillRect(0, ground - g.unitH, W, g.unitH);
    ctx.restore();
    if (!narrow) tag(ctx, `actor height ${g.cell(g.unitH).toFixed(2)}u`, W - fs(8), ground - g.unitH - fs(8), 'rgba(255,255,255,.8)', 'right', fs(10));

    /* 5. the legend: the field's camera, and one unit of px. On a desktop it sits in the empty band under
       the ground line; on a phone that band is too thin for a box, so it moves to the top of the field and
       the labels thin out to two lines. */
    const lines = narrow
      ? [`ground row 12 · lane, units, map wall: 0° / 0°`,
         `map plate 0° / 0° · keeps ${g.artCamera.yaw}° / ${g.artCamera.pitch}° · 1u = ${g.u.toFixed(1)}px · ?grid=1`]
      : [`field camera  yaw ${g.camera.yaw}°  pitch ${g.camera.pitch}°`,
         `1 unit = ${g.u.toFixed(1)}px  ·  ${g.cols.toFixed(1)} x ${g.rows.toFixed(1)} units`,
         `ground = 12u  ·  ?grid=1 to toggle`];
    const lsz = fs(narrow ? 9 : 11);
    const boxH = lsz * 1.6 * lines.length + fs(6);
    const boxW = narrow ? W * 0.95 : fs(250);
    let by = narrow ? fs(44) : ground + fs(4);
    if (by + boxH > H - fs(2)) by = H - boxH - fs(2);
    ctx.save();
    ctx.fillStyle = 'rgba(4,6,12,.82)'; ctx.fillRect(fs(6), by, boxW, boxH);
    ctx.strokeStyle = 'rgba(120,200,255,.5)'; ctx.lineWidth = 1; ctx.strokeRect(fs(6), by, boxW, boxH);
    ctx.restore();
    lines.forEach((s, i) => tag(ctx, s, fs(14), by + fs(6) / 2 + lsz * 1.6 * (i + 0.5),
      i === 0 ? '#e2e8f0' : i === 1 ? '#a5f3fc' : 'rgba(226,232,240,.7)', 'left', lsz));
    ctx.restore();
  }

  window.RunGrid = { make, draw, ART_CAMERA, CAMERA, debugOn };
})();
