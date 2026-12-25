(function () {
  'use strict';

  const DS = window.DS;
  const COLS = DS.COLS, ROWS = DS.ROWS, ORE = DS.ORE;

  // Hits needed to break a tile, by hardness 1..5. The minimum is 4 so that
  // every tile shows all three damage stages before the hit that breaks it.
  // Seconds to break follow from the stroke length, see PHASE_TIME in digger.js.
  // Blows to break a cell, by hardness. Soft rock goes in one or two blows so the
  // machine eats through it; hard rock is a fight you can watch. Power is what
  // shortens every one of these numbers.
  const HITS = [0, 2, 3, 4, 6, 8];

  // The starting chamber, inclusive. One cell wide now: he begins in a slot at
  // the bottom of the lift with solid rock on every side, and cuts his own way
  // out. The wide room it used to be was the "pre-made tunnel" he kept pointing
  // at, and its edge was the seam he saw across the start of every shift.
  const CHAMBER = { c0: 13, c1: 15, r0: 3, r1: 4 };

  DS.START_COL = 14;
  DS.LIFT_COL = 13;      // the lift stands here, its footing cannot be dug
  DS.START_ROW = CHAMBER.r1;
  DS.CHAMBER_TOP = CHAMBER.r0;

  // The surface yard: plots a building can stand on, above the chamber. The
  // camera can frame the whole strip when the player is placing something.
  DS.YARD = { c0: 14, c1: 17, r0: 0, r1: 2 };

  class Grid {
    constructor() {
      const n = COLS * ROWS;
      this.solid = new Uint8Array(n);
      this.hard = new Uint8Array(n);
      this.ore = new Uint8Array(n);
      this.damage = new Float32Array(n);
      this.side = new Uint8Array(n);     // where the tile was hit from, see hit()
      this.gravel = new Uint8Array(n);   // settled rubble on the floor of an open tile

      // Dirty-tile list. The flag keeps a tile from being queued twice, so the
      // list can never outgrow the grid however rarely the renderer drains it.
      this.dirty = new Int32Array(n);
      this.dirtyFlag = new Uint8Array(n);
      this.dirtyCount = 0;
      this.dug = 0;
      this.floor = ROWS;     // first sealed row
      this.gen = 0;          // rows carved so far; the rock below is still whole
      this.seed = 1;
      this.excess = 0;       // force left over from the hit that broke a tile
    }

    // top: depth of row 0 in rows. floor: absolute depth of the first sealed row.
    // The mine has no floor: rock is carved in chunks as the machine comes down to
    // it, so the beds keep going and the deeper strata keep coming with them.
    generate(seed, top, floor) {
      DS.topRow = top || 0;
      this.floor = floor === undefined ? ROWS : Math.min(ROWS, floor - DS.topRow);
      this.seed = seed | 0;
      DS.artSeed = seed | 0;
      this.damage.fill(0);
      this.side.fill(0);
      this.gravel.fill(0);
      this.ore.fill(ORE.NONE);
      this.solid.fill(1);
      this.dirtyFlag.fill(0);
      this.dirtyCount = 0;
      this.dug = 0;
      this.gen = 0;
      this.ensure(DS.CHUNK * 2);

      // A gold mine shows gold where the shift starts. One small showing is
      // placed in the first two rows of every mine, inside the ground the first
      // shift opens, so the reef is seen before it is understood. The ore mix
      // itself is unchanged: this is a single seam, not a richer band.
      const rng0 = new DS.Rng((this.seed ^ 0x5bd1e995) | 0);
      const gr = 1 + Math.floor(rng0.next() * 2);
      const gc = 2 + Math.floor(rng0.next() * Math.max(1, COLS - 5));
      for (let dr = 0; dr < 2; dr++) {
        for (let dc = 0; dc < 2; dc++) {
          const r = gr + dr, c = gc + dc;
          if (r < ROWS && c < COLS) {
            this.ore[r * COLS + c] = ORE.GOLD;
            this.hard[r * COLS + c] = Math.max(this.hard[r * COLS + c], 2);
          }
        }
      }

      for (let r = CHAMBER.r0; r <= CHAMBER.r1; r++) {
        for (let c = CHAMBER.c0; c <= CHAMBER.c1; c++) {
          this.solid[r * COLS + c] = 0;
          this.ore[r * COLS + c] = ORE.NONE;
        }
      }
    }

    // Carves rows [this.gen, upto) out of whole rock: hardness, then the veins that
    // run through them. Each chunk has its own seed, so a chunk is the same rock
    // every time the same mine is entered, and the next one is new ground.
    ensure(upto) {
      const end = Math.min(ROWS, Math.max(upto | 0, this.gen));
      if (end <= this.gen) return;
      const r0 = this.gen, rng = new DS.Rng((this.seed ^ Math.imul(r0 + 1, 0x9E3779B1)) | 0);
      for (let r = r0; r < end; r++) {
        for (let c = 0; c < COLS; c++) {
          const h = 1 + (r + DS.topRow) / 20 + rng.range(-0.6, 0.6);
          this.hard[r * COLS + c] = DS.clamp(Math.round(h), 1, 5);
          this.solid[r * COLS + c] = 1;
          this.ore[r * COLS + c] = ORE.NONE;
          this.damage[r * COLS + c] = 0;
          this.side[r * COLS + c] = 0;
          this.gravel[r * COLS + c] = 0;
        }
      }
      // Each vein keeps drifting one way while it descends, so it reads as a seam
      // and its tiles always share an edge for the art to run through.
      const rows = end - r0, veins = Math.round(rows * COLS * 0.62 / 12);
      for (let v = 0; v < veins; v++) {
        let r = r0 + Math.floor(rng.next() * rows);
        let c = Math.floor(rng.next() * COLS);
        const type = pickOre(r + DS.topRow, rng.next());
        const len = 4 + Math.floor(rng.next() * 4);
        let drift = rng.next() < 0.5 ? -1 : 1;
        for (let i = 0; i < len; i++) {
          const at = r * COLS + c;
          this.ore[at] = type;
          // Gold in the loose surface ground breaks like the rest of it; only
          // reef gold under the sandstone is harder than the rock around it.
          if (type >= ORE.GOLD && r + DS.topRow >= DS.BAND) this.hard[at] = Math.min(5, this.hard[at] + 1);
          if (rng.next() < 0.6) {
            if (c + drift < 0 || c + drift >= COLS) drift = -drift;
            c += drift;
          } else {
            r = Math.min(r + 1, end - 1);
          }
        }
      }
      this.gen = end;
    }

    inside(c, r) { return c >= 0 && c < COLS && r >= 0 && r < ROWS; }

    // Everything outside the grid is solid, so nothing can leave it.
    isSolid(c, r) { return !this.inside(c, r) || this.solid[r * COLS + c] === 1; }

    canDig(c, r) {
      return this.inside(c, r) && this.solid[r * COLS + c] === 1 && r < this.floor &&
        !(c === DS.LIFT_COL && r === DS.START_ROW + 1);
    }

    // 0 intact .. 1 broken
    wear(c, r) {
      const i = r * COLS + c;
      return Math.min(1, this.damage[i] / HITS[this.hard[i]]);
    }

    // 0 intact or open, 1 hairline crack, 2 split, 3 crumbling
    stage(c, r) {
      if (!this.canDig(c, r)) return 0;
      const w = this.wear(c, r);
      return w === 0 ? 0 : w < 0.5 ? 1 : w < 0.72 ? 2 : 3;
    }

    // side: 0 hit from the left, 1 from the right,
    //       2 from above by a digger facing right, 3 from above facing left.
    // Returns true when this hit breaks the tile, and leaves what it did not need
    // in excess.
    hit(c, r, side, force) {
      const i = r * COLS + c;
      this.damage[i] += force;
      this.side[i] = side;
      this.markAround(c, r);
      if (this.damage[i] < HITS[this.hard[i]] - 1e-4) return false;
      this.excess = Math.max(0, this.damage[i] - HITS[this.hard[i]]);
      this.solid[i] = 0;
      this.dug++;
      return true;
    }

    // Cuts a tile open without a machine: only used by the climb home, when the
    // search finds no open route back to the shaft. Nobody is ever left with no
    // way out, at any depth, in any pocket.
    bore(c, r) {
      if (!this.inside(c, r)) return;
      const i = r * COLS + c;
      if (!this.solid[i]) return;
      this.solid[i] = 0;
      this.gravel[i] = 0;
      this.dug++;
      this.markAround(c, r);
    }

    settleGravel(c, r) {
      this.gravel[r * COLS + c] = 1;
      this.markAround(c, r);
    }

    // Broken edges, cracks and loose chunks spill over the tile's square, so
    // all eight neighbours show part of its state.
    markAround(c, r) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) this.markDirty(c + dc, r + dr);
      }
    }

    markDirty(c, r) {
      if (!this.inside(c, r)) return;
      const i = r * COLS + c;
      if (this.dirtyFlag[i]) return;
      this.dirtyFlag[i] = 1;
      this.dirty[this.dirtyCount++] = i;
    }
  }

  // Every level of the mine brings the next ore. It makes up almost half of the
  // veins there, the rest are the two ores above it.
  function mix(row, out) {
    const top = Math.min(ORE.CRYSTAL, 1 + Math.floor(row / DS.BAND));
    out.fill(0);
    out[top] += 0.45;
    out[Math.max(1, top - 1)] += 0.35;
    out[Math.max(1, top - 2)] += 0.2;
    return out;
  }
  const odds = new Float64Array(6);
  function pickOre(row, roll) {
    mix(row, odds);
    let type = ORE.CRYSTAL;
    while (type > 1 && roll >= odds[type]) roll -= odds[type--];
    return type;
  }

  DS.oreMix = mix;
  DS.HITS = HITS;
  DS.Grid = Grid;
})();
