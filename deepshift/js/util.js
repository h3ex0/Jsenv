(function () {
  'use strict';

  const DS = window.DS = {};

  DS.TILE = 80;          // world units per tile
  DS.COLS = 24;
  DS.ROWS = 20000;    // how far the grid is allocated; generation fills it in chunks.
                      // Forty kilometres of ground: a shift can never reach the bottom,
                      // and nothing is generated until the machine carves it.
  DS.CHUNK = 40;      // rows carved at a time as the machine goes down
  // World units across the screen, at every device width. It was 360 (4.5 tiles),
  // which read as a keyhole: he asked to see more of the mine at once, so the
  // picture is wider and the cells are smaller. 560 is about seven tiles across
  // and ten rows down on a 720 x 1560 phone.
  DS.VIEW_W = 560;
  DS.STEP = 1 / 60;      // the only time delta the simulation ever sees

  DS.artSeed = 0;        // set by Grid.generate, read by hash()
  DS.topRow = 0;         // how deep grid row 0 lies, in rows; set by Grid.generate

  DS.clamp = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };
  DS.lerp = function (a, b, t) { return a + (b - a) * t; };

  // Per-step blend factor of an exponential smoother with the given rate (1/s).
  DS.blend = function (rate) { return 1 - Math.exp(-rate * DS.STEP); };

  DS.easeInOut = function (u) {
    return u < 0.5 ? 4 * u * u * u : 1 - 4 * (1 - u) * (1 - u) * (1 - u);
  };
  DS.easeOut = function (u) { return 1 - (1 - u) * (1 - u) * (1 - u); };
  DS.smoothstep = function (u) {
    u = DS.clamp(u, 0, 1);
    return u * u * (3 - 2 * u);
  };

  // Mulberry32. All randomness goes through this or hash(); Math.random is banned.
  DS.Rng = class {
    constructor(seed) { this.seed(seed); }
    seed(n) { this.s = n >>> 0; }
    next() {
      this.s = (this.s + 0x6D2B79F5) >>> 0;
      let t = this.s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    range(a, b) { return a + (b - a) * this.next(); }
  };

  // Stateless noise for tile art: a redrawn tile must look the same every time.
  DS.hash = function (c, r, k) {
    let h = DS.artSeed;
    h = Math.imul(h ^ (c + 101), 0x9E3779B1);
    h = Math.imul(h ^ (h >>> 15) ^ (r + 211), 0x85EBCA77);
    h = Math.imul(h ^ (h >>> 13) ^ (k + 307), 0xC2B2AE3D);
    h ^= h >>> 16;
    h = Math.imul(h, 0x27D4EB2F);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  };
})();
