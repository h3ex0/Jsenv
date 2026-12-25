(function () {
  'use strict';

  const DS = window.DS;
  const T = DS.TILE, COLS = DS.COLS, ROWS = DS.ROWS, P = DS.POSE;
  const BEAM_W = 270, BEAM_H = 220, BEAM_Y = 70;   // sprite size, lamp height in it
  const POOL = 160;                                // radius of the light around the digger
  const GLOW = 62;                                 // radius of the light around crystal

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.rock = document.createElement('canvas');
      this.rockCtx = this.rock.getContext('2d', { alpha: false });
      this.dark = document.createElement('canvas');
      this.beam = document.createElement('canvas');
      this.pool = document.createElement('canvas');
      this.glow = document.createElement('canvas');
      this.tilePx = T;
      this.scale = 1;              // device px per world unit
      this.cacheRows = 1;
      this.slotRow = new Int32Array(ROWS + 1);
      this.darkHalf = 900;
      paintBeam(this.beam);
      // The lamp is a light, not a flare. At 0.95 in color-dodge it drove the
      // rock at the cut to near white, and the bit is pale grey, so the one
      // thing that should read as cutting had the least contrast on screen.
      // Dimmer and pulled in: the rock stays mid-tone and the bit is the
      // brightest thing at the face.
      paintGlow(this.pool, POOL, 'rgba(74,68,58,0.58)', 'rgba(70,64,54,0.30)', 'rgba(64,58,48,0)');
      paintGlow(this.glow, GLOW, 'rgba(150,255,248,0.6)', 'rgba(80,230,225,0.22)', 'rgba(60,210,210,0)');
    }

    // Called on load and on resize events only, never from the loop.
    resize(cssW, cssH, dpr, cam) {
      // Pixel art needs one grid and only one. This was one game pixel to five
      // screen pixels; at one to four the rock carries its grain, the ore lumps
      // read as separate pieces and the bit's flutes stay legible, which is what
      // the finer pass was for. Compared side by side at 1:1 before switching.
      const grid = 4;
      const w = Math.max(1, Math.round(cssW * dpr / grid)), h = Math.max(1, Math.round(cssH * dpr / grid));
      this.canvas.style.imageRendering = 'pixelated';
      this.canvas.width = w;
      this.canvas.height = h;
      // Whole-pixel tiles: the rock canvas then blits 1:1 with no seams or blur.
      this.tilePx = Math.max(8, Math.round(T * w / DS.VIEW_W));
      this.scale = this.tilePx / T;
      // The top of the screen is daylight: sky and the yard, always on screen, and
      // the earth is the window below it. That is the composition of the game he
      // keeps pointing at, and it means the buildings are never a tab away.
      this.surfaceH = Math.round(h * 0.30);
      this.surfaceFull = this.surfaceH;   // the strip at the surface, before any descent
      cam.viewW = w / this.scale;
      cam.viewH = (h - this.surfaceH) / this.scale;

      // One cell's worth of the rock art at its own resolution, sampled down into
      // the cache by paintTile.
      this.scratch = this.scratch || document.createElement('canvas');
      this.scratch.width = DS.TILE;
      this.scratch.height = DS.TILE;
      this.scratchCtx = this.scratch.getContext('2d');
      this.cacheRows = Math.min(ROWS, Math.ceil(h / this.tilePx) + 3);
      this.rock.width = COLS * this.tilePx;
      this.rock.height = this.cacheRows * this.tilePx;
      this.darkHalf = Math.max(900, cam.viewH + 60);
      paintDark(this.dark, this.darkHalf);
      this.invalidate();
    }

    invalidate() { this.slotRow.fill(-1); }

    // The rock canvas is a ring of rows: grid row r lives in slot r % cacheRows.
    // A tile is painted when its row scrolls in, and again only if it is dirty.
    updateRock(grid, topRow) {
      const first = Math.max(0, topRow - 1);
      const last = Math.min(ROWS - 1, first + this.cacheRows - 1);
      for (let r = first; r <= last; r++) {
        const slot = r % this.cacheRows;
        if (this.slotRow[slot] === r) continue;
        this.slotRow[slot] = r;
        for (let c = 0; c < COLS; c++) this.paintTile(grid, c, r);
      }
      for (let i = 0; i < grid.dirtyCount; i++) {
        const at = grid.dirty[i];
        const r = Math.floor(at / COLS);
        grid.dirtyFlag[at] = 0;
        if (this.slotRow[r % this.cacheRows] === r) this.paintTile(grid, at - r * COLS, r);
      }
      grid.dirtyCount = 0;
    }

    // The rock is authored in world units - a cell is eighty of them - so at this
    // zoom drawing it straight into the cache shrank every edge below a pixel and
    // the mine turned to mush. Instead each cell is drawn once at its own full
    // resolution and then sampled down into the cache with smoothing off: the art
    // keeps its hard edges and its structure at the smaller cell, which is what
    // the eye reads as rock.
    paintTile(grid, c, r) {
      const g = this.rockCtx, px = this.tilePx, slot = r % this.cacheRows, T = DS.TILE;
      const s = this.scratchCtx;
      s.setTransform(1, 0, 0, 1, 0, 0);
      s.clearRect(0, 0, T, T);
      s.save();
      s.beginPath();
      s.rect(0, 0, T, T);
      s.clip();
      s.translate(-c * T, -r * T);
      DS.RockArt.tile(s, grid, c, r);
      s.restore();
      g.save();
      g.imageSmoothingEnabled = false;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(this.scratch, 0, 0, T, T, c * px, slot * px, px, px);
      g.restore();
    }

    blitRock(ox, oy, top) {
      const px = this.tilePx, w = this.canvas.width, h = this.canvas.height - top;
      const last = Math.min(ROWS - 1, Math.floor((oy + h - 1) / px));
      let r = Math.floor(oy / px);
      while (r <= last) {
        const slot = r % this.cacheRows;
        const run = Math.min(this.cacheRows - slot, last - r + 1);
        this.ctx.drawImage(this.rock, ox, slot * px, w, run * px, 0, r * px - oy + top, w, run * px);
        r += run;
      }
    }

    // alpha blends the last two simulation states; 1 shows the newest exactly.
    draw(alpha, grid, digger, parts, rubble, cam, crew, econ, shift) {
      const ctx = this.ctx, s = this.scale;
      // The surface is a horizon, not a fixed frame: it holds while the machine is
      // still near the yard and then slides up out of view as the shaft goes down,
      // so at depth the rock fills the screen. Seeing the sun at six kilometres was
      // the thing that read as a bug. Shrinking the strip is what slides it: the
      // rock blit and the world transform both start at this.surfaceH, so the yard
      // line rides up and off the top, and the pit grows to take its place.
      const metres = shift.absRow() * DS.M_PER_ROW;
      const fade = DS.clamp((metres - 8) / 32, 0, 1);
      const want = Math.round(this.surfaceFull * (1 - fade));
      if (want !== this.surfaceH) {
        this.surfaceH = want;
        cam.viewH = (this.canvas.height - want) / s;
        this.invalidate();
      }
      const maxX = Math.max(0, COLS * this.tilePx - this.canvas.width);
      const maxY = Math.max(0, ROWS * this.tilePx - this.canvas.height);
      let ox = DS.clamp(Math.round(DS.lerp(cam.prevX, cam.outX, alpha) * s), 0, maxX);
      let oy = DS.clamp(Math.round(DS.lerp(cam.prevY, cam.outY, alpha) * s), 0, maxY);
      // A camera that has gone non-finite must never leave the screen unpainted:
      // the rock blit is the only thing that covers the canvas, so a bad number
      // here shows up as a dead band, not as a visible glitch.
      if (!isFinite(ox)) ox = 0;
      if (!isFinite(oy)) oy = 0;

      this.updateRock(grid, Math.floor(oy / this.tilePx));
      const strip = this.surfaceH;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.blitRock(ox, oy, strip);


      ctx.setTransform(s, 0, 0, s, -ox, -oy + strip);
      const pose = digger.interpolate(alpha);
      const top = oy / s;
      DS.YardArt.draw(ctx, econ, ox / s, cam.viewW, this.placing, this.pulse);
      rubble.draw(ctx, alpha, grid);
      this.drawDrops(ctx, shift);
      DS.LiftArt.draw(ctx, digger, grid, ox / s, cam.viewW, crew, pose, shift);

      // Dodge brightens in proportion to what is there: rock and ore light up,
      // dug space stays black.
      const slew = pose[P.SLEW];
      ctx.globalCompositeOperation = 'color-dodge';
      ctx.drawImage(this.pool, pose[P.X] + slew * 48 - POOL, pose[P.Y] - 36 - POOL, POOL * 2, POOL * 2);
      this.drawBeam(ctx, pose, 1);
      ctx.globalCompositeOperation = 'source-over';
      if (Math.abs(slew) > 0.3) {
        const dir = Math.sign(slew), a = 0.12 + pose[P.PITCH] * dir, k = DS.DIGGER_SCALE;
        DS.RockArt.rim(ctx, grid, pose[P.X] + (pose[P.SWAY] + slew * 5) * k, pose[P.Y] + (pose[P.HEAVE] - 64) * k,
          dir * Math.cos(a), Math.sin(a), Math.abs(slew));
      }

      parts.drawChunks(ctx, alpha, top, top + cam.viewH);

      const half = this.darkHalf;
      ctx.drawImage(this.dark, pose[P.X] + slew * 30 - half, pose[P.Y] - 40 - half, half * 2, half * 2);

      // The machine is drawn after the darkness: the falloff is meant to sink
      // the rock away, not to swallow the arm and leave a black hook hanging
      // under the tracks when it swings out of the lamp.
      // At one pixel to five the rig needs a hard edge to hold its shape, so it
      // gets a dark rim: one pass whose shadow bleeds around the silhouette, then
      // the art itself on top of it.
      ctx.save();
      ctx.shadowColor = '#191310';
      ctx.shadowBlur = 3.5;
      DS.DiggerArt.draw(ctx, pose, digger);
      ctx.restore();
      DS.DiggerArt.draw(ctx, pose, digger);

      ctx.globalCompositeOperation = 'lighter';
      this.drawGlow(ctx, grid, ox, oy);
      parts.drawSparks(ctx, alpha);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      this.drawSurface(ctx, econ);
      this.drawBeam(ctx, pose, 0.22);          // dust in the beam
    }

    drawBeam(ctx, pose, strength) {
      const slew = pose[P.SLEW], k = DS.DIGGER_SCALE;
      if (Math.abs(slew) < 0.05) return;
      ctx.save();
      ctx.globalAlpha = strength * Math.min(1, Math.abs(slew));
      // Same pivot as the body in digger-art.js, then out to the lamp.
      ctx.translate(pose[P.X], pose[P.Y]);
      ctx.scale(k, k);
      ctx.translate(pose[P.SWAY], pose[P.HEAVE] - 20);
      ctx.rotate(pose[P.PITCH]);
      ctx.translate(slew * 5, -44);
      ctx.scale(slew, 1);
      ctx.drawImage(this.beam, 0, -BEAM_Y, BEAM_W, BEAM_H);
      ctx.restore();
    }

    // Crystal gives off its own light, so it is drawn over the darkness.
    drawGlow(ctx, grid, ox, oy) {
      const px = this.tilePx, art = DS.RockArt;
      const c0 = Math.max(0, Math.floor(ox / px) - 1);
      const c1 = Math.min(COLS - 1, Math.floor((ox + this.canvas.width) / px) + 1);
      const r0 = Math.max(0, Math.floor(oy / px) - 1);
      const r1 = Math.min(ROWS - 1, Math.floor((oy + this.canvas.height) / px) + 1);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * COLS + c;
          if (grid.ore[i] !== DS.ORE.CRYSTAL || !grid.solid[i]) continue;
          ctx.drawImage(this.glow, art.nodeX(c, r) - GLOW, art.nodeY(c, r) - GLOW, GLOW * 2, GLOW * 2);
        }
      }
    }
  }

  // The top of the screen: daylight, the yard standing on its own ground, and the
  // line where the earth starts. Fixed to the screen, so the company is always in
  // sight while the machine is underground.
  // The lift, as the shaft he can see the whole way down: a fixed column at the
  // right edge of the earth window, ladder rungs and arrows pointing down, so the
  // way out of the mine is on screen at every depth instead of only at the top.
  // The generated building sprites, rasterised once at one cell per pixel and
  // then blitted at an integer scale. Built lazily because the art file may load
  // after the renderer.
  Renderer.prototype.surfaceSprite = function (type) {
    this.sprites = this.sprites || {};
    if (this.sprites[type] !== undefined) return this.sprites[type];
    const art = DS.BuildingArt;
    const spec = art && art.sprites && art.sprites[type];
    if (!spec) { this.sprites[type] = null; return null; }
    const cv = document.createElement('canvas');
    cv.width = spec.w; cv.height = spec.h;
    const g = cv.getContext('2d');
    for (let y = 0; y < spec.h; y++) {
      const row = spec.rows[y].split(',');
      for (let x = 0; x < spec.w; x++) {
        const idx = +row[x];
        if (!idx) continue;
        g.fillStyle = art.palette[idx];
        g.fillRect(x, y, 1, 1);
      }
    }
    this.sprites[type] = cv;
    return cv;
  };

  // Ore the hopper could not take lies on the ground where it fell, so he can see
  // what the cart is costing him and drive back over it. Drawn in world units, so
  // it sits in the pocket rather than floating over it.
  Renderer.prototype.drawDrops = function (ctx, shift) {
    const drops = shift && shift.drops;
    if (!drops || !drops.length) return;
    const T = DS.TILE;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i], ore = DS.ORES[d.ore - 1];
      if (!ore) continue;
      const x = (d.c + 0.5) * T, y = (d.r + 1) * T - 4;
      // Sized against the cell, not in absolute units: at this zoom a fixed radius
      // came out four pixels across and read as a speck of dust.
      const r = T * (0.20 + Math.min(0.16, Math.sqrt(d.units) * 0.045));
      // A soft glow under it so a drop reads as something to pick up and not as
      // another lump of ore in the rock.
      ctx.globalAlpha = 0.20;
      ctx.fillStyle = ore.base;
      ctx.beginPath();
      ctx.arc(x, y - r * 0.2, r * 1.5, 0, 6.2832);
      ctx.fill();
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.05, r * 0.42, 0, 0, 6.2832);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = ore.dark;
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y - r * 0.15);
      ctx.lineTo(x, y + r * 0.3);
      ctx.lineTo(x - r, y - r * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = ore.base;
      ctx.beginPath();
      ctx.moveTo(x, y - r * 0.82);
      ctx.lineTo(x + r * 0.72, y - r * 0.15);
      ctx.lineTo(x, y + r * 0.12);
      ctx.lineTo(x - r * 0.72, y - r * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = ore.light;
      const s = Math.max(1.5, r * 0.34);
      ctx.fillRect(x - s * 0.5, y - r * 0.52, s, s);
    }
  };


  // One ridge line across the sky: a low, wide band of hills that ends on the
  // ground lip. Three of them at falling contrast give the horizon depth without
  // a single detail on it.
  function ridge(ctx, W, strip, at, colour, alpha, seed) {
    const y0 = strip * at;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(0, strip);
    ctx.lineTo(0, y0);
    const n = 2 + (seed % 2);
    for (let i = 1; i <= n; i++) {
      const x = (W * i) / n;
      const peak = y0 - strip * (0.05 + 0.06 * DS.hash(i, seed, 7));
      ctx.quadraticCurveTo(x - W / (n * 2), peak, x, y0 + strip * 0.015);
    }
    ctx.lineTo(W, strip);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  Renderer.prototype.drawSurface = function (ctx, econ) {
    const W = this.canvas.width, strip = this.surfaceH;
    if (strip < 8) return;
    // Flat bands, not a gradient: this is pixel art, and a smooth ramp is exactly
    // the mud the pixel grid is meant to get rid of.
    ctx.fillStyle = '#63a9cf';
    ctx.fillRect(0, 0, W, strip);
    ctx.fillStyle = '#7fbcd8';
    ctx.fillRect(0, Math.round(strip * 0.55), W, Math.round(strip * 0.25));
    ctx.fillStyle = '#a3d0e2';
    ctx.fillRect(0, Math.round(strip * 0.8), W, strip - Math.round(strip * 0.8));
    // A small hard sun high in the corner: a disc that reads as a sun, not a moon,
    // because it is bright in the middle and warm at the edge, and a sky this flat
    // does not need a big pale blob in it.
    const sx = Math.round(W * 0.12), sy = Math.round(strip * 0.17), sr = Math.max(3, Math.round(strip * 0.07));
    ctx.fillStyle = 'rgba(255,238,190,0.30)';
    ctx.beginPath(); ctx.arc(sx, sy, sr * 2.4, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#fffbe4';
    ctx.fillRect(sx - Math.round(sr * 0.4), sy - Math.round(sr * 0.4), Math.round(sr * 0.9), Math.round(sr * 0.9));

    // Three ridges, each a shade darker than the one behind it, so the horizon has
    // depth without any detail on it. The back ones are lighter and hazier.
    ridge(ctx, W, strip, 0.78, '#c2d8d6', 0.45, 7);
    ridge(ctx, W, strip, 0.86, '#a9c6c4', 0.55, 5);
    ridge(ctx, W, strip, 0.93, '#93b2ab', 0.70, 3);

    // The company stands on the surface line: one chunky block per building, drawn
    // on the game's pixel grid rather than the smooth sprite set, with a clock bar
    // on anything still going up.
    const list = ((econ && econ.s && econ.s.buildings) || []).slice(0, 8);
    const lipH = Math.max(4, Math.round(strip * 0.10));
    const base = strip - lipH;
    const art = DS.BuildingArt;
    if (art) {
      // One cell of a building sprite is an integer number of game pixels, so the
      // buildings land on the same grid as the rock and the machine.
      // One sprite cell is one game pixel: the buildings sit on the same grid as
      // the rock and the machine, and the tallest sprite still fits the strip.
      const u = Math.max(1, Math.floor((strip - lipH) * 0.92 / 22));
      const slot = W / Math.max(8, list.length);
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        const spr = this.surfaceSprite(b.type);
        if (!spr) continue;
        const bw = spr.width * u, bh = spr.height * u;
        const x = Math.round(slot * (i + 0.5) - bw / 2);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(spr, x, base - bh, bw, bh);
        if (b.left > 0) {
          // The clock stays on the roof of the building it belongs to.
          ctx.fillStyle = '#1b1a18';
          ctx.fillRect(x, base - bh - u, bw, u * 2);
          ctx.fillStyle = '#e6a922';
          ctx.fillRect(x, base - bh - u,
            Math.round(bw * (1 - b.left / (DS.ECON.BUILD_TYPES[b.type].secs || 1))), u * 2);
        }
      }
    }

    // The lip the yard stands on: a sunlit top edge, the soil under it, and a hard
    // dark line where the cross-section starts. Without that edge the surface and
    // the earth read as two pictures side by side instead of one place.
    ctx.fillStyle = '#7a5730';
    ctx.fillRect(0, base, W, strip - base);
    ctx.fillStyle = '#e8c993';
    ctx.fillRect(0, base, W, Math.max(2, Math.round(strip * 0.03)));
    ctx.fillStyle = '#4a3418';
    ctx.fillRect(0, strip - 2, W, 1);
    ctx.fillStyle = '#241a0c';
    ctx.fillRect(0, strip - 1, W, 1);
  };

  // The six buildings, drawn as one set on the pixel grid: one palette, one light
  // from the left, and a silhouette that still reads at the size it is actually
  // drawn (about 20 px wide in the game's own pixels) so refinery, windmill and
  // store are told apart from across the room.
  const SURF = {
    wall: '#8a6136', wallLit: '#a97a44', wallDark: '#5e3f22',
    roof: '#c9813a', roofDark: '#96582a',
    metal: '#8f8a7e', metalLit: '#b3ae9f', metalDark: '#57544c',
    glass: '#e6c07a', coal: '#2b2620', ink: '#241d15'
  };

  function surfaceBuilding(ctx, type, x, base, w, h, u) {
    const P = SURF;
    const bx = (px, py, pw, ph, col) => { ctx.fillStyle = col; ctx.fillRect(x + px, base - py - ph, pw, ph); };
    // Every building sits on the same dark plinth, so the row has one ground.
    bx(-u, 0, w + u * 2, u, P.ink);

    if (type === 'windmill') {
      // A tapered tower and four blades: the only vertical, moving silhouette.
      const tw = Math.max(u * 3, Math.round(w * 0.6)), tx = Math.round((w - tw) / 2);
      bx(tx, u, tw, h - u * 2, P.metal);
      bx(tx, u, Math.round(tw * 0.34), h - u * 2, P.metalLit);
      bx(tx, h - u * 2, tw, u, P.metalDark);
      const cx = Math.round(w / 2), cy = h + u;
      bx(cx - u, cy - u * 3, u * 2, u * 6, P.metalLit);
      bx(cx - u * 3, cy - u, u * 6, u * 2, P.metalLit);
      bx(cx - u, cy - u, u * 2, u * 2, P.roof);
      return;
    }
    if (type === 'refinery') {
      // A long shed with a chimney at the right, which is what makes it a plant.
      const ch = u * 2;
      bx(0, u, w - ch, h - u * 2, P.wall);
      bx(0, u, Math.round((w - ch) * 0.3), h - u * 2, P.wallLit);
      bx(0, h - u * 2, w - ch, u, P.roof);
      bx(0, h - u * 3, w - ch, u, P.roofDark);
      bx(w - ch, u, ch, h + u, P.wallDark);
      bx(w - ch, h, ch, u, P.roofDark);
      bx(u, h - u * 4, u * 2, u * 2, P.glass);
      return;
    }
    if (type === 'workshop') {
      // Saw-tooth roof: three teeth, the shape that says workshop.
      bx(0, u, w, h - u * 2, P.wall);
      for (let k = 0; k < 3; k++) {
        const tx = Math.round(k * (w / 3));
        bx(tx, h - u * 2, Math.round(w / 3), u, P.roof);
        bx(tx, h - u * 2 + u, Math.round(w / 3) - u, u, P.roofDark);
      }
      bx(Math.round(w / 2) - u, u, u * 2, u * 3, P.ink);
      bx(u, h - u * 5, u * 2, u, P.glass);
      return;
    }
    if (type === 'storage') {
      // Wide and low with a big door: the store.
      bx(0, u, w, h - u * 2, P.wall);
      bx(0, h - u * 2, w, u * 2, P.roof);
      bx(Math.round(w * 0.32), u, Math.round(w * 0.36), h - u * 3, P.wallDark);
      bx(Math.round(w * 0.32), h - u * 3, Math.round(w * 0.36), u, P.roofDark);
      return;
    }
    if (type === 'coal') {
      // A low yard and a heap: dark, so it never reads as a building.
      bx(0, u, w, u * 2, P.metalDark);
      bx(0, u * 3, u * 2, u * 3, P.coal);
      bx(u * 2, u * 2, u * 3, u * 4, P.coal);
      bx(u * 4, u * 3, u * 2, u * 3, P.coal);
      bx(w - u * 2, u, u, h - u, P.metal);
      return;
    }
    // office, and anything unknown: a two-storey block with a flat roof and a mast.
    bx(0, u, w, h - u * 2, P.wall);
    bx(0, h - u * 2, w, u * 2, P.metalDark);
    bx(u, h - u * 2 - u, Math.round(w * 0.4), u, P.roof);
    for (let k = 0; k < 2; k++) {
      for (let j = 0; j < 2; j++) bx(u + j * (u * 2), u * 2 + k * (u * 3), u, u, P.glass);
    }
    bx(w - u * 2, h - u, u, u * 3, P.metalDark);
  }

  // One ridge line across the sky, ending on the ground lip. Seed varies the peaks
  // so the three layers do not line up with each other.
  function paintDark(canvas, half) {
    const n = 256;
    canvas.width = canvas.height = n;
    const g = canvas.getContext('2d');
    const fill = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    // Never so dark that a vein at the edge of the screen cannot be made out.
    fill.addColorStop(0, 'rgba(20,14,8,0)');
    fill.addColorStop(200 / half, 'rgba(20,14,8,0)');
    fill.addColorStop(420 / half, 'rgba(20,14,8,0.10)');
    fill.addColorStop(720 / half, 'rgba(20,14,8,0.18)');
    fill.addColorStop(1, 'rgba(20,14,8,0.24)');
    g.fillStyle = fill;
    g.fillRect(0, 0, n, n);
  }

  function paintGlow(canvas, radius, inner, middle, outer) {
    canvas.width = canvas.height = radius * 2;
    const g = canvas.getContext('2d');
    const fill = g.createRadialGradient(radius, radius, 0, radius, radius, radius);
    fill.addColorStop(0, inner);
    fill.addColorStop(0.45, middle);
    fill.addColorStop(1, outer);
    g.fillStyle = fill;
    g.fillRect(0, 0, radius * 2, radius * 2);
  }

  function paintBeam(canvas) {
    canvas.width = BEAM_W;
    canvas.height = BEAM_H;
    const g = canvas.getContext('2d');
    const y = BEAM_Y;
    // Bright at the lamp, gone by the far edge: the rock nearest the machine
    // reads warmer than the end of the cone, which is what gives the tunnel depth.
    const fill = g.createRadialGradient(0, y, 2, 0, y, BEAM_W * 0.92);
    fill.addColorStop(0, 'rgba(150,132,96,1)');
    fill.addColorStop(0.3, 'rgba(132,116,84,0.72)');
    fill.addColorStop(0.66, 'rgba(120,106,78,0.28)');
    fill.addColorStop(1, 'rgba(120,106,78,0)');
    g.fillStyle = fill;
    // Many thin cones instead of four: the edge feathers instead of showing as a
    // hard wedge, and the cost is paid once when the sprite is painted.
    for (let i = 0; i < 18; i++) {
      const t = i / 17, spread = 22 + t * 104;
      g.globalAlpha = 0.19 * Math.pow(1 - t, 1.6);
      g.beginPath();
      g.moveTo(0, y - 2);
      g.lineTo(BEAM_W, y + 34 - spread);
      g.lineTo(BEAM_W, y + 34 + spread);
      g.lineTo(0, y + 2);
      g.closePath();
      g.fill();
    }
    g.globalAlpha = 1;
  }

  DS.Renderer = Renderer;
})();
