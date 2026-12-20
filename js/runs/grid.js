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
      unitH, castleH, castleHalf, castleArtHalf, plateH, lane,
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
    ctx.font = `800 ${size || 11}px system-ui, sans-serif`;
    ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(s, x, y);
    ctx.fillStyle = color; ctx.fillText(s, x, y);
    ctx.restore();
  }

  function draw(ctx, grid) {
    const g = grid || make(W, H, H > 600);
    const { u, ground } = g;
    ctx.save();

    /* 1. the grid itself: one line per unit, a brighter line every four */
    for (let i = 1; i * u < W; i++) {
      const major = i % 4 === 0;
      line(ctx, i * u, 0, i * u, H, major ? 'rgba(120,200,255,.26)' : 'rgba(120,200,255,.10)', 1);
      if (major) tag(ctx, String(i), i * u + 3, 12, 'rgba(160,220,255,.75)', 'left', 10);
    }
    for (let j = 1; j * u < H; j++) {
      const major = j % 4 === 0;
      line(ctx, 0, j * u, W, j * u, major ? 'rgba(120,200,255,.26)' : 'rgba(120,200,255,.10)', 1);
      if (major && j !== 12) tag(ctx, String(j), 3, j * u + 6, 'rgba(160,220,255,.75)', 'left', 10);
    }

    /* 2. the ground line: the row everything stands on */
    line(ctx, 0, ground, W, ground, 'rgba(74,222,128,.95)', 2);
    tag(ctx, `GROUND  row 12  ·  0.0°  (lane, units, map wall)`, 8, ground - 10, '#4ade80', 'left', 12);

    /* 3. the two keep slots, with the ground diamond their art is actually painted on */
    const slope = g.artCamera.edgeSlope, ah = g.castleArtHalf, top = ground + 1 - g.castleH;
    for (const [cx, name, left] of [[g.lane.keepX, 'player keep', true], [g.lane.fortX, 'enemy fortress', false]]) {
      ctx.save();
      ctx.strokeStyle = 'rgba(251,146,60,.55)'; ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
      ctx.strokeRect(cx - ah, top, ah * 2, g.castleH);
      ctx.restore();
      /* the art's own ground plane: a corner at the front, two edges raking away from it */
      line(ctx, cx, ground + 1, cx - ah, ground + 1 - ah * slope, 'rgba(251,146,60,.95)', 2);
      line(ctx, cx, ground + 1, cx + ah, ground + 1 - ah * slope, 'rgba(251,146,60,.95)', 2);
      /* the map's plane at the same slot: one flat line */
      line(ctx, cx - ah, ground + 1, cx + ah, ground + 1, 'rgba(74,222,128,.95)', 2);
      /* labels sit inside the frame: the left keep's text runs right from its left edge, the right keep's
         text runs left from its right edge, so neither is ever cut by the frame. */
      const ax = left ? cx - ah + 6 : cx + ah - 6, al = left ? 'left' : 'right';
      tag(ctx, `${name}: art yaw ${g.artCamera.yaw}° / pitch ${g.artCamera.pitch}°`, ax, top - 20, '#fdba74', al, 11);
      tag(ctx, `map plane here: 0° / 0°`, ax, top - 6, '#4ade80', al, 10);
      tag(ctx, left ? 'gate faces right → the lane' : 'gate faces left → the lane', ax, top + 14, '#e2e8f0', al, 10);
    }

    /* 4. the plate behind the lane, and the band the actors are drawn in */
    const ph = g.plateH;
    ctx.save();
    ctx.strokeStyle = 'rgba(56,189,248,.6)'; ctx.setLineDash([6, 5]); ctx.lineWidth = 1;
    ctx.strokeRect(W / 2 - (W * 0.88) / 2, ground - 6 - ph, W * 0.88, ph);
    ctx.restore();
    tag(ctx, `map plate  yaw 0° / pitch 0°  (drawn art, frontal)`, W / 2, ground - 6 - ph - 8, '#7dd3fc', 'center', 11);
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.05)';
    ctx.fillRect(0, ground - g.unitH, W, g.unitH);
    ctx.restore();
    tag(ctx, `actor height ${g.cell(g.unitH).toFixed(2)}u`, W - 8, ground - g.unitH - 8, 'rgba(255,255,255,.8)', 'right', 10);

    /* 5. the legend: the field's camera, and one unit's worth of pixels */
    const boxH = 52, boxW = 236, by = H - boxH - 6;
    ctx.save();
    ctx.fillStyle = 'rgba(4,6,12,.8)'; ctx.fillRect(6, by, boxW, boxH);
    ctx.strokeStyle = 'rgba(120,200,255,.5)'; ctx.lineWidth = 1; ctx.strokeRect(6, by, boxW, boxH);
    ctx.restore();
    tag(ctx, `field camera  yaw ${g.camera.yaw}°  pitch ${g.camera.pitch}°`, 14, by + 14, '#e2e8f0', 'left', 11);
    tag(ctx, `1 unit = ${g.u.toFixed(1)}px  ·  ${g.cols.toFixed(1)} x ${g.rows.toFixed(1)} units`, 14, by + 30, '#a5f3fc', 'left', 11);
    tag(ctx, `ground = 12u  ·  ?grid=1 to toggle`, 14, by + 45, 'rgba(226,232,240,.7)', 'left', 10);
    ctx.restore();
  }

  window.RunGrid = { make, draw, ART_CAMERA, CAMERA, debugOn };
})();
