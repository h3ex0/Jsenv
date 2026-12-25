(function () {
  'use strict';

  const DS = window.DS;
  const HUD_TOP = DS.HUD_TOP = 108;
  const STEP = DS.STEP;
  const FOLLOW_X = 5.5, FOLLOW_Y = 4.6;         // critically damped follow, rad/s
  const KICK_W = 42, KICK_DAMP = 0.38;        // underdamped kick
  const WORLD_W = DS.COLS * DS.TILE, WORLD_H = DS.ROWS * DS.TILE;

  class Camera {
    constructor() {
      this.viewW = DS.VIEW_W;
      this.viewH = 844;
      this.hud = HUD_TOP;
      this.x = 0; this.y = 0;       // smoothed top-left corner, without the kick
      this.vx = 0; this.vy = 0;
      this.kx = 0; this.ky = 0;
      this.kvx = 0; this.kvy = 0;
      this.outX = 0; this.outY = 0; // what the renderer uses
      this.prevX = 0; this.prevY = 0;
    }

    // Lead the machine in the direction it is travelling and by how hard it is
    // pulling, so digging down does not jerk the frame when it settles.
    targetX(d) {
      const lead = d.vx * 0.22 + DS.clamp((d.acc || 0) * 0.05, -30, 30);
      return this.clampX(d.x + d.face * 26 + lead - this.viewW / 2);
    }

    targetY(d) {
      return this.clampY(d.y - 40 - this.viewH * 0.47);
    }

    clampX(v) { return DS.clamp(v, 0, Math.max(0, WORLD_W - this.viewW)); }
    // The top of the world is the yard, and the HUD sits over the first ~108
    // pixels of the canvas: without this the camera stops with the yard row that
    // holds the buildings hidden behind the HUD, leaving a grid of empty pads.
    clampY(v) { return DS.clamp(v, -HUD_TOP, Math.max(0, WORLD_H - this.viewH)); }

    snap(d) {
      this.x = this.targetX(d);
      this.y = this.targetY(d);
      this.vx = this.vy = this.kx = this.ky = this.kvx = this.kvy = 0;
      this.outX = this.prevX = this.x;
      this.outY = this.prevY = this.y;
    }

    kick(ix, iy) {
      this.kvx += ix;
      this.kvy += iy;
    }

    step(d) {
      this.prevX = this.outX;
      this.prevY = this.outY;

      this.vx += ((this.targetX(d) - this.x) * FOLLOW_X - 2 * this.vx) * FOLLOW_X * STEP;
      this.vy += ((this.targetY(d) - this.y) * FOLLOW_Y - 2 * this.vy) * FOLLOW_Y * STEP;
      this.x = this.clampX(this.x + this.vx * STEP);
      this.y = this.clampY(this.y + this.vy * STEP);

      this.kvx += (-this.kx * KICK_W - 2 * KICK_DAMP * this.kvx) * KICK_W * STEP;
      this.kvy += (-this.ky * KICK_W - 2 * KICK_DAMP * this.kvy) * KICK_W * STEP;
      this.kx += this.kvx * STEP;
      this.ky += this.kvy * STEP;

      // Clamp again: a kick at the edge must not show the outside of the grid.
      this.outX = this.clampX(this.x + this.kx);
      this.outY = this.clampY(this.y + this.ky);
    }
  }

  DS.Camera = Camera;
})();
