(function () {
  'use strict';

  const DS = window.DS;
  const SLOTS = 8;
  const DURATION = 1.1;   // seconds from break to settled gravel

  // Third break stage. A broken tile leaves the static canvas at once and its
  // blocks collapse here for DURATION; the end pose is then baked back into the
  // static canvas as gravel, so a finished collapse costs nothing per frame.
  class Rubble {
    constructor() {
      this.col = new Int32Array(SLOTS);
      this.row = new Int32Array(SLOTS);
      this.t = new Float64Array(SLOTS);
      this.pt = new Float64Array(SLOTS);
      this.live = new Uint8Array(SLOTS);
      this.next = 0;
    }

    reset() {
      this.live.fill(0);
      this.next = 0;
    }

    add(c, r, grid) {
      const i = this.next;
      this.next = (i + 1) % SLOTS;
      if (this.live[i]) grid.settleGravel(this.col[i], this.row[i]);
      this.col[i] = c;
      this.row[i] = r;
      this.t[i] = this.pt[i] = 0;
      this.live[i] = 1;
    }

    step(grid) {
      for (let i = 0; i < SLOTS; i++) {
        if (!this.live[i]) continue;
        this.pt[i] = this.t[i];
        this.t[i] += DS.STEP / DURATION;
        if (this.t[i] >= 1) {
          this.live[i] = 0;
          grid.settleGravel(this.col[i], this.row[i]);
        }
      }
    }

    draw(ctx, alpha, grid) {
      for (let i = 0; i < SLOTS; i++) {
        if (!this.live[i]) continue;
        const c = this.col[i], r = this.row[i];
        ctx.translate(c * DS.TILE, r * DS.TILE);
        DS.RockArt.rubble(ctx, c, r, DS.lerp(this.pt[i], this.t[i], alpha), grid.isSolid(c, r + 1));
        ctx.translate(-c * DS.TILE, -r * DS.TILE);
      }
    }
  }

  DS.Rubble = Rubble;
})();
