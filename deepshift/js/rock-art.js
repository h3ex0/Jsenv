(function () {
  'use strict';

  const DS = window.DS;
  const T = DS.TILE, HALF = T / 2;
  const hash = DS.hash, lerp = DS.lerp;
  window.DS_ROCK_VER = 7;

  // tile() paints the part of the mine that falls inside one tile's square. All
  // shapes are placed in world units and may cross tile borders: every tile also
  // draws what its eight neighbours spill into it, in the same order, so the
  // pieces join and the grid never shows. Nothing may reach further than one tile.
  //
  // Rock is painted first and dug space is laid over it as irregular polygons,
  // which cuts every crack and vein off at the broken edge without clipping.

  let baseFill = null, fillTop = -1, fillCtx = null;

  // Colour runs down the mine as a gradient instead of stepping from tile to tile.
  function bands(ctx) {
    const n = DS.STRATA.length, g = ctx.createLinearGradient(0, -DS.topRow * T, 0, (n * DS.BAND - DS.topRow) * T);
    for (let i = 0; i < n; i++) g.addColorStop((i + 0.5) / n, DS.STRATA[i].base);
    return g;
  }

  function blob(ctx, x, y, radius, sides, rot, c, r, k) {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rot + (i + hash(c, r, k + i) * 0.5) / sides * 6.2832;
      const d = radius * (0.72 + 0.42 * hash(c, r, k + 20 + i));
      if (i) ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
      else ctx.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    ctx.closePath();
  }

  function tile(ctx, grid, c, r) {
    // A gradient belongs to the space it was made in, and every cell is now drawn
    // in its own translated space, so it is rebuilt per cell: a cached one shifted
    // with the cell and left a visible step at the cell edge.
    baseFill = bands(ctx);
    fillTop = DS.topRow;
    fillCtx = ctx;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalAlpha = 1;
    ctx.fillStyle = baseFill;
    ctx.fillRect(c * T - 1, r * T - 1, T + 2, T + 2);
    // Daylight falls off with depth: the top beds are washed toward the sky, the
    // deep ones keep their own value, so the section reads as a cross-section and
    // not as one flat wall of colour.
    const reach = DS.clamp((r + DS.topRow) / (DS.BAND * 2.4), 0, 1);
    if (reach < 1) {
      ctx.globalAlpha = 0.11 * (1 - reach);
      ctx.fillStyle = '#ffe6bc';
      ctx.fillRect(c * T - 1, r * T - 1, T + 2, T + 2);
      ctx.globalAlpha = 1;
    }

    let open = false;
    for (let y = r - 1; y <= r + 1; y++) {
      for (let x = c - 1; x <= c + 1; x++) {
        facets(ctx, grid, x, y, c, r);
        if (!grid.isSolid(x, y)) open = true;
      }
    }
    for (let y = r - 1; y <= r + 1; y++) {
      for (let x = c - 1; x <= c + 1; x++) oreCells(ctx, grid, x, y, c, r);
    }
    if (open) shade(ctx, grid, c, r);
    // After the shade, so that cracks and crumbled corners cut through it.
    for (let y = r - 1; y <= r + 1; y++) {
      for (let x = c - 1; x <= c + 1; x++) cracks(ctx, grid, x, y);
    }
    if (!open) return;

    dugSpace(ctx, grid, c, r);
    for (let y = r - 1; y <= r + 1; y++) {
      for (let x = c - 1; x <= c + 1; x++) scree(ctx, grid, x, y);
    }
    for (let y = r - 1; y <= r + 1; y++) {
      for (let x = c - 1; x <= c + 1; x++) {
        if (grid.inside(x, y) && grid.gravel[y * DS.COLS + x] && grid.isSolid(x, y + 1)) {
          ctx.translate(x * T, y * T);
          rubble(ctx, x, y, 1, true);
          ctx.translate(-x * T, -y * T);
        }
        looseChunks(ctx, grid, x, y);
      }
    }
  }

  // ---- Intact rock --------------------------------------------------------

  // (c, r) owns the facets, (tc, tr) is the tile being painted.
  // Bedding: a seam every few rows, at an irregular spacing, and the same seam in
  // every tile of that row, so it runs across the whole face. Rock with no
  // bedding reads as static however fine the grain is.
  function bedding(r) {
    if (hash(0, r, 950) > 0.62) return -1;
    return 0.12 + hash(1, r, 951) * 0.72;
  }

  function facets(ctx, grid, c, r, tc, tr) {
    const rock = DS.strata(c, r);
    const hard = grid.inside(c, r) ? grid.hard[r * DS.COLS + c] : 3;
    const grain = rock.grain || 1, sides = rock.sides || (hard > 2 ? 4 : 6);
    // A few large chunks among many small ones: one flat size everywhere is what
    // makes a face read as noise instead of stone.
    // At the wider zoom a cell is about twenty-six pixels across, so a face gets
    // fewer, larger shapes: the old count read as a lattice of the same bright
    // chunk repeating once per cell. The bedding lines carry the structure now.
    if (hash(c, r, 900) < 0.16) {
      const bx = (c + 0.15 + hash(c, r, 901) * 0.7) * T, by = (r + 0.15 + hash(c, r, 902) * 0.7) * T;
      const rad = (26 + hash(c, r, 903) * 20) * grain;
      const cn = 4 + Math.floor(hash(c, r, 904) * 3);
      // A block of stone: a flat face, a hard shadow down its lower right and a
      // bright cut along the upper left, so it reads as a chunk and not a smudge.
      ctx.globalAlpha = 0.50;
      ctx.fillStyle = rock.light;
      blob(ctx, bx, by, rad, cn, hash(c, r, 905) * 6, c, r, 906);
      ctx.fill();
      ctx.globalAlpha = 0.30;
      ctx.strokeStyle = rock.light;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.globalAlpha = 0.52;
      ctx.fillStyle = rock.dark;
      blob(ctx, bx + rad * 0.18, by + rad * 0.22, rad * 0.74, cn, hash(c, r, 907) * 6, c, r, 908);
      ctx.fill();
      ctx.globalAlpha = 0.30;
      ctx.strokeStyle = rock.dark;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    const count = 2 + (hard >> 1);
    for (let f = 0; f < count; f++) {
      const x = (c + hash(c, r, f)) * T, y = (r + hash(c, r, 20 + f)) * T;
      const radius = (9 + hash(c, r, 40 + f) * 16) * grain, reach = radius * 1.2;
      if (x + reach < tc * T || x - reach > (tc + 1) * T ||
          y + reach < tr * T || y - reach > (tr + 1) * T) continue;
      const lit = f % 3 === 0;
      ctx.fillStyle = lit ? rock.light : rock.dark;
      ctx.globalAlpha = (lit ? (rock.lit || 0.2) : (rock.shade || 0.34)) + hard * 0.02;
      // Harder rock splits into sharper plates.
      blob(ctx, x, y, radius, sides, hash(c, r, 60 + f) * 6, c, r, 80 + f * 40);
      ctx.fill();
    }
    const bed = bedding(r);
    if (bed >= 0) {
      const y = (r + bed) * T;
      // A bedding plane, not a line: the rock darkens into it over a few pixels
      // and catches the light on the lip below it.
      ctx.globalAlpha = 0.26;
      ctx.fillStyle = rock.dark;
      ctx.fillRect(tc * T - 1, y - 9, T + 2, 9);
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = rock.dark;
      ctx.fillRect(tc * T - 1, y, T + 2, 5);
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = rock.light;
      ctx.fillRect(tc * T - 1, y + 5, T + 2, 2.6);
    }
    // Beds that are banded get their own horizontal seams, which is what makes
    // sandstone read as sandstone next to the plates of basalt.
    if (rock.stripes) {
      for (let k = 0; k < rock.stripes; k++) {
        const y = (r + (k + 0.5) / rock.stripes) * T + (hash(c, r, 300 + k) - 0.5) * 8;
        if (y < tr * T - 4 || y > (tr + 1) * T + 4) continue;
        ctx.globalAlpha = 0.30;
        ctx.fillStyle = rock.dark;
        ctx.fillRect(tc * T - 1, y, T + 2, 2.2);
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = rock.light;
        ctx.fillRect(tc * T - 1, y + 2.2, T + 2, 1.4);
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---- Broken edges -------------------------------------------------------

  // Every tile corner and edge has one irregular shape shared by both sides.
  const EDGE_N = 8;
  const ex = new Float64Array(EDGE_N + 1), ey = new Float64Array(EDGE_N + 1);

  function cornerX(c, r) { return c * T + (hash(c, r, 780) - 0.5) * 10; }
  function cornerY(c, r) { return r * T + (hash(c, r, 781) - 0.5) * 4; }

  // Fills ex/ey with the edge above tile (c, r), or left of it when vertical.
  function edgePoints(grid, vertical, c, r) {
    const ax = cornerX(c, r), ay = cornerY(c, r);
    const bx = cornerX(c + (vertical ? 0 : 1), r + (vertical ? 1 : 0));
    const by = cornerY(c + (vertical ? 0 : 1), r + (vertical ? 1 : 0));
    // Floors stay flat enough to drive on.
    const floor = !vertical && grid.isSolid(c, r) && !grid.isSolid(c, r - 1);
    const rough = floor ? 2 : 6.5;
    const k = vertical ? 840 : 800;
    for (let i = 0; i <= EDGE_N; i++) {
      const inner = i > 0 && i < EDGE_N;
      const t = (i + (inner ? (hash(c, r, k + i) - 0.5) * 0.8 : 0)) / EDGE_N;
      const d = inner ? (hash(c, r, k + 20 + i) - 0.5) * 2 * rough : 0;
      ex[i] = lerp(ax, bx, t) + (vertical ? d : 0);
      ey[i] = lerp(ay, by, t) + (vertical ? 0 : d);
    }
  }

  function edgeLine(ctx, grid, vertical, c, r, reverse, start) {
    edgePoints(grid, vertical, c, r);
    for (let i = 0; i <= EDGE_N; i++) {
      const j = reverse ? EDGE_N - i : i;
      if (i === 0 && start) ctx.moveTo(ex[j], ey[j]);
      else ctx.lineTo(ex[j], ey[j]);
    }
  }

  // Rock sinks into darkness towards a broken edge. The only light on an edge is
  // the lamp's, see rim().
  function shade(ctx, grid, c, r) {
    ctx.beginPath();
    for (let y = r - 1; y <= r + 2; y++) {
      for (let x = c - 1; x <= c + 2; x++) {
        const solid = grid.isSolid(x, y);
        if (solid !== grid.isSolid(x, y - 1)) edgeLine(ctx, grid, false, x, y, false, true);
        if (solid !== grid.isSolid(x - 1, y)) edgeLine(ctx, grid, true, x, y, false, true);
      }
    }
    // Only the half of each stroke that lies on rock survives dugSpace().
    ctx.strokeStyle = DS.VOID;
    // Several faint steps, so that no single one shows as a line.
    ctx.globalAlpha = 0.085;
    for (let w = 34; w > 3; w -= 5) {
      ctx.lineWidth = w;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Lamplight on broken edges, drawn every frame. The lamp is at (lx, ly) and
  // points along (dx, dy). A piece of edge lights up only if it is inside the
  // beam, faces the lamp and has open space in between. Some pieces never do, so
  // the rim is a few separate glints and never a contour.
  const RIM_REACH = 330;
  function rim(ctx, grid, lx, ly, dx, dy, strength) {
    const c0 = Math.floor((lx - (dx < 0 ? RIM_REACH : 0)) / T);
    const c1 = Math.floor((lx + (dx > 0 ? RIM_REACH : 0)) / T) + 1;
    const r0 = Math.floor(ly / T) - 1, r1 = r0 + 4;
    ctx.strokeStyle = '#ffe6b0';
    ctx.lineCap = 'round';
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const solid = grid.isSolid(c, r);
        for (let v = 0; v < 2; v++) {
          if (solid === grid.isSolid(c - v, r - 1 + v)) continue;
          edgePoints(grid, v === 1, c, r);
          // Sign that turns the piece's left normal towards open space.
          const open = (v ? -1 : 1) * (solid ? 1 : -1);
          for (let i = 0; i < EDGE_N; i++) {
            const k = 900 + v * 40 + i;
            if (hash(c, r, k) < 0.2) continue;
            const ax = ex[i], ay = ey[i], sx = ex[i + 1] - ax, sy = ey[i + 1] - ay;
            const mx = ax + sx / 2 - lx, my = ay + sy / 2 - ly;
            const far = Math.hypot(mx, my), len = Math.hypot(sx, sy);
            if (far > RIM_REACH || far < 1 || len < 1) continue;
            const inBeam = DS.smoothstep(((mx * dx + my * dy) / far - 0.93) / 0.05);
            const facing = -open * (mx * sy - my * sx) / (len * far);
            if (facing <= 0.04 || hidden(grid, lx, ly, mx, my)) continue;
            if (inBeam <= 0 && hash(c, r, k + 40) > 0.5) continue;   // a few edges always catch some light
            const from = hash(c, r, k + 10) * 0.3, to = 0.65 + hash(c, r, k + 20) * 0.35;
            const reach = Math.max(inBeam, 0.22);
            ctx.globalAlpha = strength * reach * Math.min(1, 0.3 + facing) * (1 - far / RIM_REACH);
            ctx.lineWidth = 0.7 + hash(c, r, k + 30) * 1.3;
            ctx.beginPath();
            ctx.moveTo(ax + sx * from, ay + sy * from);
            ctx.lineTo(ax + sx * to, ay + sy * to);
            ctx.stroke();
          }
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  function hidden(grid, lx, ly, mx, my) {
    for (let t = 0.2; t < 0.95; t += 0.18) {
      if (grid.isSolid(Math.floor((lx + mx * t) / T), Math.floor((ly + my * t) / T))) return true;
    }
    return false;
  }

  function dugSpace(ctx, grid, c, r) {
    // One path for all open tiles, so no seam shows where two of them meet.
    ctx.beginPath();
    for (let y = r - 1; y <= r + 1; y++) {
      for (let x = c - 1; x <= c + 1; x++) {
        if (grid.isSolid(x, y)) continue;
        edgeLine(ctx, grid, false, x, y, false, true);
        edgeLine(ctx, grid, true, x + 1, y, false, false);
        edgeLine(ctx, grid, false, x, y + 1, true, false);
        edgeLine(ctx, grid, true, x, y, true, false);
        ctx.closePath();
      }
    }
    ctx.fillStyle = DS.VOID;
    ctx.fill();

    if (grid.isSolid(c, r)) return;
    // The wall the lamp never reaches: a faint gradient falling away from the
    // lit lip above, so the void has depth instead of being flat black.
    if (!grid.isSolid(c, r - 1)) {
      // Deep inside a shaft: one flat wash, so the tiles do not band.
      ctx.fillStyle = 'rgba(62,74,94,0.05)';
      ctx.fill();
    } else {
      const g = ctx.createLinearGradient(0, r * T, 0, (r + 1) * T);
      g.addColorStop(0, 'rgba(112,128,154,0.16)');
      g.addColorStop(0.55, 'rgba(74,88,110,0.06)');
      g.addColorStop(1, 'rgba(52,64,80,0.05)');
      ctx.fillStyle = g;
      ctx.fill();
    }

    // Depth in the tunnel: an open cell with rock on three sides is the back of a
    // chamber and sits darker; the face being cut stays light.
    let walls = 0;
    if (grid.isSolid(c, r - 1)) walls++;
    if (grid.isSolid(c - 1, r)) walls++;
    if (grid.isSolid(c + 1, r)) walls++;
    if (grid.isSolid(c, r + 1)) walls++;
    if (walls >= 3) {
      ctx.fillStyle = 'rgba(0,0,0,' + (0.16 + 0.10 * (walls - 3)) + ')';
      ctx.fillRect(c * T, r * T, T, T);
    }

    // A trace of the far wall. Kept clear of the tile's own border.
    ctx.fillStyle = DS.strata(c, r).dark;
    for (let i = 0; i < 3; i++) {
      ctx.globalAlpha = 0.22 + 0.2 * hash(c, r, 400 + i);
      blob(ctx, (c + 0.3 + hash(c, r, 410 + i) * 0.4) * T, (r + 0.3 + hash(c, r, 420 + i) * 0.4) * T,
        8 + hash(c, r, 430 + i) * 8, 5, 0, c, r, 440 + i * 40);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Rubble silhouettes that break up the edge above and left of tile (c, r).
  function scree(ctx, grid, c, r) {
    for (let v = 0; v < 2; v++) {
      const solid = grid.isSolid(c, r);
      if (solid === grid.isSolid(c - v, r - 1 + v)) continue;
      const rock = DS.strata(c, r);
      const floor = !v && solid;
      edgePoints(grid, v === 1, c, r);
      for (let i = 1; i < EDGE_N; i++) {
        const k = 1500 + v * 500 + i * 50;
        if (hash(c, r, k) > 0.62) continue;
        const size = 2.5 + hash(c, r, k + 1) * (floor ? 3.5 : 5.5);
        blob(ctx, ex[i], ey[i] - (floor ? size * 0.4 : 0), size, 5, hash(c, r, k + 2) * 6, c, r, k + 3);
        ctx.fillStyle = i % 3 === 0 ? rock.base : rock.dark;
        ctx.fill();
      }
    }
  }

  // ---- Ore -----------------------------------------------------------------

  // Where a tile's mineral sits: the point the renderer's crystal glow uses.
  function nodeX(c, r) { return (c + 0.5) * T + (hash(c, r, 500) - 0.5) * 34; }
  function nodeY(c, r) { return (r + 0.5) * T + (hash(c, r, 501) - 0.5) * 34; }

  // The ore is the rock. Instead of drawing a seam on top of the stone, the cells
  // the tile already has are painted again in a pale mineral tone - same shapes,
  // same positions, same lighting - so a vein is a run of mineralised rock rather
  // than a ribbon lying on it. A few specks of the mineral itself sit inside the
  // cells; they are placed by hash, not along the seam.
  function oreCells(ctx, grid, c, r, tc, tr) {
    if (!grid.inside(c, r)) return;
    const at = r * DS.COLS + c, ore = grid.ore[at];
    if (!ore || !grid.solid[at]) return;
    const o = DS.ORES[Math.max(0, Math.min(4, ore - 1))], hard = grid.hard[at];
    const count = 9 + hard;
    // The seam runs. Its direction comes from the vein's own neighbours, so the
    // band continues from tile to tile instead of breaking at every edge, and
    // only the cells near that line are mineralised: dark rock either side of it.
    const right = grid.inside(c + 1, r) && grid.ore[r * DS.COLS + c + 1] === ore;
    const down = grid.inside(c, r + 1) && grid.ore[(r + 1) * DS.COLS + c] === ore;
    const ang = right && down ? Math.PI * 0.25 : right ? 0 : down ? Math.PI * 0.5 : Math.PI * 0.25;
    const nx = -Math.sin(ang), ny = Math.cos(ang);
    const cx = (c + 0.5) * T, cy = (r + 0.5) * T;
    const band = T * (0.13 + hash(c, r, 560) * 0.05);     // half width, pinches per tile
    // The mineral is a lump of stone, not a wash of colour: the blobs are drawn
    // solid, twice, so each one keeps a dark edge where it meets the rock, and a
    // third pass puts the light on the top third of the cluster. A translucent
    // smear read as paint splatter; this reads as a piece of ore.
    const lumps = [];
    for (let f = 0; f < count; f++) {
      const x = (c + hash(c, r, f)) * T, y = (r + hash(c, r, 20 + f)) * T;
      const radius = 9 + hash(c, r, 40 + f) * 17, reach = radius * 1.35;
      if (x + reach < tc * T || x - reach > (tc + 1) * T ||
          y + reach < tr * T || y - reach > (tr + 1) * T) continue;
      if (Math.abs((x - cx) * nx + (y - cy) * ny) > band) continue;
      lumps.push([x, y, radius, hash(c, r, 60 + f) * 6, f]);
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < lumps.length; i++) {
      const L = lumps[i];
      ctx.fillStyle = o.seamDark;
      blob(ctx, L[0], L[1], L[2] + 2.2, hard > 2 ? 4 : 6, L[3], c, r, 80 + L[4] * 40);
      ctx.fill();
    }
    for (let i = 0; i < lumps.length; i++) {
      const L = lumps[i];
      ctx.fillStyle = o.seam;
      blob(ctx, L[0], L[1], L[2], hard > 2 ? 4 : 6, L[3], c, r, 80 + L[4] * 40);
      ctx.fill();
    }
    for (let i = 0; i < lumps.length; i += 3) {
      const L = lumps[i];
      ctx.fillStyle = o.seamLight;
      ctx.globalAlpha = 0.55;
      blob(ctx, L[0] - L[2] * 0.18, L[1] - L[2] * 0.3, L[2] * 0.5, 5, L[3], c, r, 80 + L[4] * 40);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (let n = 0; n < 3; n++) {
      const x = (c + hash(c, r, 900 + n)) * T, y = (r + hash(c, r, 920 + n)) * T;
      if (x < tc * T - 2 || x > (tc + 1) * T + 2 || y < tr * T - 2 || y > (tr + 1) * T + 2) continue;
      if (Math.abs((x - cx) * nx + (y - cy) * ny) > band) continue;
      ctx.fillStyle = n % 2 ? o.light : o.base;
      ctx.beginPath();
      ctx.arc(x, y, 1.6 + hash(c, r, 940 + n) * 2.2, 0, 6.2832);
      ctx.fill();
    }
  }


  function shard(ctx, x, y, len, wid, rot, o) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(-len * 0.7, 0);
    ctx.lineTo(-len * 0.3, -wid);
    ctx.lineTo(len * 0.5, -wid);
    ctx.lineTo(len, 0);
    ctx.lineTo(len * 0.5, wid);
    ctx.lineTo(-len * 0.3, wid);
    ctx.closePath();
    ctx.fillStyle = o.base;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = o.dark;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-len * 0.3, -wid * 0.7);
    ctx.lineTo(len * 0.5, -wid * 0.7);
    ctx.lineTo(len * 0.85, 0);
    ctx.lineTo(-len * 0.5, 0);
    ctx.closePath();
    ctx.fillStyle = o.light;
    ctx.fill();
    ctx.restore();
  }

  // ---- Damage -------------------------------------------------------------

  // Where the bucket lands, see Grid.hit for the meaning of side.
  function biteX(c, side) {
    return c * T + (side === 0 ? 0 : side === 1 ? T : side === 2 ? HALF + 32 : HALF - 32);
  }
  function biteY(r, side) { return r * T + (side < 2 ? 54 : 0); }

  // Adds a jagged line to the current path. The same key gives the same line at
  // any length, so cracks grow between hits instead of being replaced.
  function crackLine(ctx, x, y, angle, len, c, r, k) {
    ctx.moveTo(x, y);
    for (let i = 0; i < 6; i++) {
      const a = angle + (hash(c, r, k + i) - 0.5) * 1.9;
      x += Math.cos(a) * len / 6;
      y += Math.sin(a) * len / 6;
      ctx.lineTo(x, y);
    }
  }

  // Dark line with a lit edge under it.
  function strokeCrack(ctx, c, r, width) {
    const e = 0.8 + width * 0.25;
    ctx.lineWidth = width;
    ctx.translate(e, e);
    ctx.strokeStyle = DS.strata(c, r).light;
    ctx.globalAlpha = 0.3;
    ctx.stroke();
    ctx.translate(-e, -e);
    ctx.globalAlpha = 1;
    // A crack is a shadow in the rock, not a hole through it: the near-black
    // VOID here read as black worms crawling over the tile the machine was
    // working.
    ctx.strokeStyle = DS.strata(c, r).dark;
    ctx.stroke();
  }

  function cracks(ctx, grid, c, r) {
    const stage = grid.stage(c, r);
    if (!stage) return;
    const wear = grid.wear(c, r), side = grid.side[r * DS.COLS + c];
    const ix = biteX(c, side), iy = biteY(r, side);
    const mx = (c + 0.5) * T, my = (r + 0.5) * T;
    const inward = Math.atan2(my - iy, mx - ix);

    // Stage 1: one hairline with a fork, longer after every hit.
    if (stage === 1) {
      const len = 34 + wear * 70;
      ctx.beginPath();
      crackLine(ctx, ix, iy, inward, len, c, r, 900);
      crackLine(ctx, ix, iy, inward + 0.75, len * 0.5, c, r, 910);
      strokeCrack(ctx, c, r, 1.7);
      return;
    }

    // Stage 3 only: the block has come loose from everything around it.
    if (stage === 3) {
      // Loose, fractured rock - not a hole. A near-black centre here read as a
      // cave-in sitting on top of the machine.
      ctx.fillStyle = DS.strata(c, r).dark;
      ctx.globalAlpha = 0.55;
      blob(ctx, mx, my, 44, 10, 0, c, r, 1010);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      // Four straight fractures, not a tangle: a loose block splits, it is not
      // scribbled on.
      for (let b = 0; b < 4; b++) {
        crackLine(ctx, mx, my, (b + hash(c, r, 960 + b) * 0.4) * 1.5708, 40, c, r, 970 + b * 6);
      }
      strokeCrack(ctx, c, r, 2.2);
      ctx.fillStyle = DS.strata(c, r).dark;
      ctx.globalAlpha = 0.7;
      for (let b = 0; b < 16; b++) {
        const t = (b % 4 + hash(c, r, 1100 + b)) / 4 * T, s = b >> 2;
        blob(ctx, c * T + (s === 0 ? 1 : s === 1 ? T - 1 : t), r * T + (s === 2 ? 1 : s === 3 ? T - 1 : t),
          3 + hash(c, r, 1120 + b) * 4, 5, b, c, r, 1140 + b * 40);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Stage 2 and up: the hairline has opened into a split through the tile,
    // and the chunk drawn by looseChunks() has left a hole at the bite.
    ctx.beginPath();
    crackLine(ctx, ix, iy, inward + 0.75, 48, c, r, 910);
    crackLine(ctx, ix, iy, inward - 0.7, 48, c, r, 920);
    strokeCrack(ctx, c, r, 2.6);
    ctx.beginPath();
    crackLine(ctx, ix, iy, inward, 92, c, r, 900);
    strokeCrack(ctx, c, r, 6.5);
    // The bite is a shadowed socket in the face, not a hole through the world:
    // filled with VOID it read as a black streak hanging under the machine.
    blob(ctx, ix + Math.cos(inward) * 13, iy + Math.sin(inward) * 13, 16 + wear * 14, 7, 0, c, r, 930);
    ctx.fillStyle = DS.strata(c, r).dark;
    ctx.globalAlpha = 0.8;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Pieces pushed out of a damaged tile. Drawn over dug space, because they
  // stick out of the wall.
  function looseChunks(ctx, grid, c, r) {
    const stage = grid.stage(c, r);
    if (stage < 2) return;
    const rock = DS.strata(c, r), side = grid.side[r * DS.COLS + c];
    const ix = biteX(c, side), iy = biteY(r, side);
    const out = side === 0 ? -1 : side === 1 ? 1 : 0;
    const count = stage === 2 ? 1 : 5;
    for (let b = 0; b < count; b++) {
      const size = b ? 5 + hash(c, r, 1040 + b) * 5 : stage === 2 ? 15 : 12;
      // From above, pieces lie on the surface; from the side, down the face.
      const x = b === 0 ? ix - out * 2
        : out ? ix - out * (2 + hash(c, r, 1050 + b) * 12) : (c + b / 5) * T;
      const y = b === 0 ? iy + (out ? 7 : 1)
        : out ? r * T + (b - 0.5) * T / 4.4 : iy + 3;
      blob(ctx, x, y, size, 6, 0.5 + b, c, r, 1800 + b * 40);
      ctx.fillStyle = b % 2 ? rock.dark : rock.base;
      ctx.fill();
      // One lit facet on top instead of an outline.
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = rock.light;
      blob(ctx, x - size * 0.15, y - size * 0.3, size * 0.5, 4, 0.5 + b, c, r, 1820 + b * 40);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // The tile letting go, in tile units (origin at its top-left corner).
  // t = 0 is the tile split into blocks, t = 1 is gravel on the floor.
  function rubble(ctx, c, r, t, hasFloor) {
    const rock = DS.strata(c, r);
    const f = DS.clamp(t / 0.32, 0, 1), fall = f * f;
    const slide = DS.easeOut(DS.clamp(t / 0.6, 0, 1));
    const crumble = DS.smoothstep((t - 0.22) / 0.78);
    ctx.globalAlpha = hasFloor ? 1 : 1 - crumble;
    for (let k = 0; k < 9; k++) {
      const s = lerp(14 + hash(c, r, 1300 + k) * 4, 2.5 + hash(c, r, 1310 + k) * 4.5, crumble);
      const x = lerp((k % 3 + 0.5) * T / 3, 6 + hash(c, r, 1320 + k) * (T - 12), slide);
      const y0 = (Math.floor(k / 3) + 0.5) * T / 3;
      const y = lerp(y0, hasFloor ? T + 1 - s * 0.6 : y0 + T, fall);
      const rot = hash(c, r, 1330 + k) * 6 + (1 - slide) * 1.5;
      blob(ctx, x, y, s, 5, rot, c, r, 1340 + k * 50);
      ctx.fillStyle = k % 3 === 0 ? rock.light : k % 3 === 1 ? rock.base : rock.dark;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  DS.RockArt = { tile: tile, rubble: rubble, rim: rim, nodeX: nodeX, nodeY: nodeY };
})();
