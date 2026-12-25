(function () {
  'use strict';

  const DS = window.DS;
  const T = DS.TILE, STEP = DS.STEP, COLS = DS.COLS;
  const LIFT_X = (DS.LIFT_COL + 0.5) * T;
  const DOCK = 70;             // the digger counts as home within this of the lift
  const CART_SPEED = 300;      // world units a second, about four tiles
  const LOAD_TIME = 1.2;       // seconds the cart takes to swallow a full hopper
  const CART_HOME = (DS.START_ROW + 1) * T - 34;   // where the cart waits, at the lift

  // One day in the mine: the engine plus clock, cart, lift and crew. It knows
  // nothing about the screen, so the same code runs in the headless test.
  class Shift {
    constructor(parts, cam) {
      this.grid = new DS.Grid();
      this.digger = new DS.Digger();
      this.rubble = new DS.Rubble();
      this.parts = parts;
      this.cam = cam;
      this.cart = DS.ECON.zeros();      // what the machine is carrying
      this.banked = DS.ECON.zeros();    // what has reached the yard
      this.carry = DS.ECON.zeros();     // what the cart is carrying between them
      this.cartState = 'yard';          // yard, down, loading, up
      this.cartY = CART_HOME;
      this.cartX = LIFT_X;
      this.cartPath = null;             // the ground it travels, see haul()
      this.cartAt = 0;
      this.cartT = 0;
      this.running = false;
      this.digger.onBreak = (c, r, ore) => this.collect(c, r, ore);
      this.drops = [];                  // ore lying on the ground, see collect()
    }

    // Prepares the mine of the day. The clock starts with running = true.
    begin(econ, seed) {
      this.drops = [];
      this.econ = econ;
      this.seed = seed;
      this.peaceful = econ.s.peaceful;
      this.top = econ.startRow();
      // No clock: the tank is the budget.
      this.length = 90;
      this.capacity = econ.effect('cart') + econ.storageBonus();
      // Auto haul is not a gate any more: the cart always runs. The talent is how
      // fast it runs, and under a fuel budget that is worth real ore - every second
      // the cart is away the machine keeps cutting rock it cannot bank.
      this.cartSpeed = CART_SPEED * econ.effect('haul');   // 1.00 at no level, +0.25 a level
      this.handRate = econ.effect('hands');
      this.bonus = econ.oreBonus();
      this.left = this.length;
      // Fuel is bought, not given: the tank fills at the yard out of the cash the
      // last trip brought in, as far as that cash goes. Selling and refuelling are
      // one transaction, and a trip that pays for its own fuel is the rule the
      // whole economy rests on. A player who cannot fill still gets what his cash
      // covers, and the coal yard tops the rest up in real time.
      if (this.econ && this.econ.s) {
        this.econ.buyFuel(DS.ECON.FUEL_CAP);
        if (this.econ.s.fuel < DS.ECON.MIN_TANK) this.econ.s.fuel = DS.ECON.MIN_TANK;
      }
      this.seconds = 0;
      this.closed = false;
      this.frame = 0;
      this.lost = 0;           // ore spilled because the cart was full
      this.trips = 0;
      this.cart.fill(0);
      this.banked.fill(0);
      this.carry.fill(0);
      this.cartState = 'yard';
      this.cartY = CART_HOME;
      this.cartX = LIFT_X;
      this.cartPath = null;
      this.cartAt = 0;
      this.cartT = 0;
      this.mix = DS.ECON.zeros();
      // No sealed floor: the rock keeps going and is carved in chunks as the
      // machine comes down to it. The level ladder still opens by depth.
      this.grid.generate(seed, this.top, undefined);
      this.digger.reset();
      this.digger.setStats(econ.effect('power'), econ.effect('speed'));
      this.digger.setTank(econ);
      this.digger.pickTarget(this.grid, 0, false);   // so the HUD is right before the first step
      this.parts.reset(seed);
      this.rubble.reset();
      this.row = this.absRow();
      this.showLoad();
      this.cam.snap(this.digger);
      // A day opens looking at the surface, so the yard is the first thing seen
      // and the machine coming home at the end of the day lands in the same view.
      // The top of the world is drawn under the HUD, so the camera sits above it
      // by the HUD's height: otherwise the row the buildings stand on is hidden
      // and the yard reads as a grid of empty pads.
      const top = -(DS.HUD_TOP || 108);
      this.cam.y = this.cam.outY = this.cam.prevY = top;
      this.running = false;
    }

    // Depth of the digger in rows below the surface.
    absRow() { return this.top + Math.max(0, Math.round(this.digger.y / T) - 1 - DS.START_ROW); }
    load() { return DS.ECON.sum(this.cart); }
    value() { return this.econ.value(this.banked); }
    get hauling() { return this.digger.path !== null; }

    collect(c, r, ore) {
      if (!ore) return;
      const units = DS.richness(this.top + r) * this.bonus, room = Math.max(0, this.capacity - this.load());
      const inCart = Math.min(units, room);
      this.cart[ore] += inCart;
      // What the hopper cannot take is not lost any more: it falls on the ground
      // where it was cut, and the machine picks it up when it drives back over it.
      // The cart still costs him time; the time is no longer wasted.
      if (units - inCart > 1e-6) this.drop(c, r, ore, units - inCart);
      else this.lost += Math.max(0, units - room);
    }

    drop(c, r, ore, units) {
      for (let i = 0; i < this.drops.length; i++) {
        const d = this.drops[i];
        if (d.c === c && d.r === r && d.ore === ore) { d.units += units; return; }
      }
      this.drops.push({ c: c, r: r, ore: ore, units: units });
      // A pile that grows without bound would slow the frame down; the oldest
      // pieces are the ones he has already walked away from.
      if (this.drops.length > 160) this.drops.shift();
    }

    // Drops fall: anything lying in open ground drops a cell at a time until it
    // rests on rock or on the floor of the pocket.
    settleDrops() {
      for (let i = 0; i < this.drops.length; i++) {
        const d = this.drops[i];
        if (this.grid.isSolid(d.c, d.r + 1) || !this.grid.inside(d.c, d.r + 1)) continue;
        // A drop falls at ten cells a second, not sixty: at a frame a cell it was
        // gone before the eye caught it, which is the opposite of the point.
        d.t = (d.t || 0) + 1;
        if (d.t >= 6) { d.t = 0; d.r++; }
      }
    }

    // Driving over a drop picks it up, as far as the hopper has room.
    pickupDrops() {
      const c = this.digger.col, r = this.digger.row;
      for (let i = this.drops.length - 1; i >= 0; i--) {
        const d = this.drops[i];
        if (d.c !== c || d.r !== r) continue;
        const room = Math.max(0, this.capacity - this.load());
        if (room <= 1e-6) return;
        const take = Math.min(d.units, room);
        this.cart[d.ore] += take;
        d.units -= take;
        if (d.units <= 1e-6) this.drops.splice(i, 1);
      }
    }

    // Climbing home. The machine rides the winch up the shaft to the yard, and
    // this works from any depth, at any time, with or without fuel: running dry
    // stops the drill, never the way out. Returns false only when there is no
    // open route to the shaft, which means the player has to cut one.
    climbHome() {
      if (!this.running) return false;
      const d = this.digger;
      if (d.path) return true;                 // already on the way up
      if (this.docked()) return false;         // already home
      // The climb must never fail. If the search finds no open way back, the
      // machine cuts its own: a vertical shaft up from where it stands to the
      // level of the lift, then across to the shaft. A player at the bottom with
      // no way out is the one state this game is not allowed to have.
      let path = this.route();
      if (!path) path = this.boreHome();
      if (!path) return false;
      // The ride is timed by the distance, not by a fixed winch speed: one second
      // per ten metres, never less than three seconds, never more than forty-five.
      // A shallow trip is quick, a deep one is a ride he chose and feels, and
      // nobody waits two minutes because they went too far.
      let len = 0, px = d.x, py = d.y;
      for (let i = 0; i < path.length; i++) {
        const r = Math.floor(path[i] / DS.COLS), c = path[i] - r * DS.COLS;
        const tx = (c + 0.5) * T, ty = (r + 1) * T;
        len += Math.hypot(tx - px, ty - py);
        px = tx; py = ty;
      }
      // Time it by how far down the machine is, not by the length of the route:
      // the depth counter runs backwards during the ride, so the ride has to match
      // the number he is watching.
      const metres = Math.max(0, (d.y - (DS.START_ROW + 1) * T) / T * DS.M_PER_ROW);
      const secs = DS.clamp(metres / 10, 3, 45);
      d.startWinch(path, len / secs);
      this.climbing = true;
      return true;
    }

    // Cuts a way out: the machine's own column up to the yard's row, then across
    // to the shaft, then the ordinary search again.
    boreHome() {
      const g = this.grid, d = this.digger;
      const c0 = Math.floor(d.x / T), r0 = Math.floor((d.y - 1) / T);
      const top = DS.START_ROW, lift = DS.LIFT_COL;
      for (let r = r0; r >= top; r--) g.bore(c0, r);
      const a = Math.min(c0, lift), b = Math.max(c0, lift);
      for (let c = a; c <= b; c++) g.bore(c, top);
      return this.route();
    }

    // Sends the cart down to the machine. The machine keeps digging.
    haul() {
      if (!this.running || this.cartState !== 'yard' || this.load() < 0.01) return false;
      // The cart goes where the machine actually is, along the ground he has dug.
      // No way through means no send: it waits at the yard, and what he cuts in the
      // meantime falls on the floor for him to come back for.
      const path = this.route();
      if (!path || path.length < 2) return false;
      this.cartPath = path;
      this.cartAt = path.length - 1;        // route() runs machine -> lift
      this.cartState = 'down';
      this.trips++;
      return true;
    }

    // The cart's journey: along his own workings to the machine, fill there, back
    // to the yard, tip. The machine never leaves the rock until the day is over.
    cartStep() {
      const path = this.cartPath;
      if (this.cartState === 'down' || this.cartState === 'up') {
        if (!path || !path.length) { this.cartState = 'yard'; return; }
        const dir = this.cartState === 'down' ? -1 : 1;
        let left = this.cartSpeed * STEP;
        while (left > 0 && this.cartAt >= 0 && this.cartAt < path.length) {
          const at = path[this.cartAt], r = Math.floor(at / DS.COLS), c = at - r * DS.COLS;
          const tx = (c + 0.5) * T, ty = (r + 1) * T;
          const dx = tx - this.cartX, dy = ty - this.cartY, d = Math.hypot(dx, dy);
          if (d <= left) { this.cartX = tx; this.cartY = ty; left -= d; this.cartAt += dir; }
          else { this.cartX += dx / d * left; this.cartY += dy / d * left; left = 0; }
        }
        if (dir < 0 && this.cartAt < 0) { this.cartState = 'loading'; this.cartT = 0; }
        else if (dir > 0 && this.cartAt >= path.length) {
          for (let i = 0; i < this.carry.length; i++) { this.banked[i] += this.carry[i]; this.carry[i] = 0; }
          this.cartState = 'yard';
          this.cartPath = null;
        }
        return;
      }
      if (this.cartState === 'loading') {
        this.cartT += STEP;
        let move = Math.min(this.capacity / LOAD_TIME * STEP, this.load());
        for (let i = this.cart.length - 1; i > 0 && move > 0; i--) {
          const n = Math.min(move, this.cart[i]);
          this.cart[i] -= n;
          this.carry[i] += n;
          move -= n;
        }
        if (this.cartT >= LOAD_TIME || this.load() < 0.01) {
          // Back up the same workings: the path index runs machine -> lift, so it
          // starts again at the machine's end.
          this.cartState = 'up';
          this.cartAt = 0;
          this.cartT = 0;
        }
        return;
      }
      if (this.load() >= this.capacity - 0.01) this.haul();
    }

    docked() {
      const d = this.digger;
      return d.grounded && d.y <= (DS.START_ROW + 1) * T && Math.abs(d.x - LIFT_X) < DOCK;
    }

    // Shortest way to the lift through open tiles, by breadth-first search from the lift.
    route() {
      const g = this.grid, d = this.digger;
      const c = Math.floor(d.x / T), r = Math.floor((d.y - 1) / T);
      const goal = DS.START_ROW * COLS + DS.LIFT_COL, start = r * COLS + c;
      // The search never needs the whole grid: it stops the moment it reaches the
      // machine's row, so a band a few rows below that is enough. Sizing this by
      // DS.ROWS would allocate a few megabytes per call now the world is deep.
      const rows = Math.min(DS.ROWS, r + 4);
      const from = new Int32Array(COLS * rows).fill(-1), queue = [goal];
      from[goal] = goal;
      for (let i = 0; i < queue.length && from[start] < 0; i++) {
        const at = queue[i], y = Math.floor(at / COLS), x = at - y * COLS;
        for (let k = 0; k < 4; k++) {
          const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
          if (ny < 0 || ny >= rows) continue;
          if (g.isSolid(nx, ny) || from[ny * COLS + nx] >= 0) continue;
          from[ny * COLS + nx] = at;
          queue.push(ny * COLS + nx);
        }
      }
      if (from[start] < 0) return null;
      const path = [start];
      while (path[path.length - 1] !== goal) path.push(from[path[path.length - 1]]);
      return path;
    }

    step(input) {
      if (!this.running) return;
      this.digger.step(input, this.grid, this.parts, this.rubble, this.cam);
      // Arrived: the machine is on the winch, the winch is done, and it is standing
      // at the top of the shaft. That is the end of the shift, however it started.
      if (this.climbing && !this.digger.path && this.docked()) {
        // He came home with the cart: whatever is in it is his. Without this the
        // climb ended the day and the hold vanished with it.
        this.unload(this.load());
        for (let i = 0; i < this.carry.length; i++) {
          this.banked[i] += this.carry[i];
          this.carry[i] = 0;
        }
        this.cartState = 'yard';
        this.climbing = false;
        this.running = false;
        this.arrived = true;
      }
      this.settleDrops();
      this.pickupDrops();
      // Carve the rock a few rows below the machine before it gets there.
      this.grid.ensure(Math.floor(this.digger.y / T) + DS.CHUNK);
      this.rubble.step(this.grid);
      this.parts.step(this.grid);
      this.cam.step(this.digger);
      this.frame++;
      this.seconds += STEP;

      const row = this.absRow();
      if (row > this.row) this.row = row;
      this.cartStep();
      if (this.handRate) {
        // The crew works at the digger's depth and sends its ore straight up.
        const n = this.handRate * DS.richness(row) * STEP;
        DS.oreMix(row, this.mix);
        for (let i = 1; i < this.mix.length; i++) this.banked[i] += this.mix[i] * n;
      }
      this.showLoad();

      // No clock: nothing ends a trip but climbing home. (probe, not final)
    }

    // Moves up to `amount` units from the cart to the lift, the best ore first.
    unload(amount) {
      for (let i = this.cart.length - 1; i > 0 && amount > 0; i--) {
        const n = Math.min(amount, this.cart[i]);
        this.cart[i] -= n;
        this.banked[i] += n;
        amount -= n;
      }
    }

    showLoad() {
      let ore = this.cart.length - 1;
      while (ore > 0 && this.cart[ore] < 0.05) ore--;
      this.digger.load = Math.min(1, this.load() / this.capacity);
      this.digger.loadOre = ore;
    }

    result() { return { banked: this.banked.slice(), row: this.row, seconds: this.seconds }; }

    // ---- Saving a shift in progress ---------------------------------------

    save() {
      const g = this.grid, open = [], gravel = [];
      for (let i = 0; i < g.solid.length; i++) {
        if (!g.solid[i]) open.push(i);
        if (g.gravel[i]) gravel.push(i);
      }
      return {
        seed: this.seed, running: this.running, seconds: this.seconds, row: this.row,
        cart: this.cart.slice(), banked: this.banked.slice(), open: open, gravel: gravel,
        x: this.digger.x, y: this.digger.y, winch: this.hauling,
        cartState: this.cartState, cartY: this.cartY, cartX: this.cartX, cartAt: this.cartAt,
        carry: this.carry.slice(),
        drops: this.drops.map(function (d) { return [d.c, d.r, d.ore, d.units]; })
      };
    }

    // Returns false, and leaves a clean start of the day, if the data does not fit.
    restore(econ, o) {
      this.begin(econ, econ.daySeed());
      const ok = function (v) { return typeof v === 'number' && isFinite(v) && v >= 0; };
      const g = this.grid;
      if (!o || o.seed !== this.seed || ![o.seconds, o.row, o.x, o.y].every(ok) ||
        !Array.isArray(o.cart) || !Array.isArray(o.banked) || !Array.isArray(o.open) || !Array.isArray(o.gravel) ||
        o.cart.length !== 6 || o.banked.length !== 6 || !o.cart.every(ok) || !o.banked.every(ok) ||
        !o.open.every(function (i) { return ok(i) && i < g.solid.length; })) return false;
      o.open.forEach(function (i) { g.solid[i] = 0; });
      o.gravel.forEach(function (i) { if (i < g.gravel.length) g.gravel[i] = 1; });
      this.seconds = o.seconds;
      this.row = o.row;
      for (let i = 0; i < 6; i++) { this.cart[i] = o.cart[i]; this.banked[i] = o.banked[i]; }
      const c = Math.floor(o.x / T), r = Math.floor((o.y - 1) / T);
      if (!g.isSolid(c, r)) this.digger.place(o.x, o.y);
      this.cam.snap(this.digger);
      this.showLoad();
      this.running = true;
      if (Array.isArray(o.carry) && o.carry.length === 6) for (let i = 0; i < 6; i++) this.carry[i] = ok(o.carry[i]) ? o.carry[i] : 0;
      if (Array.isArray(o.drops)) {
        this.drops = o.drops.filter(function (d) {
          return Array.isArray(d) && ok(d[0]) && ok(d[1]) && d[2] >= 1 && d[2] <= 5 && ok(d[3]) && d[3] > 0;
        }).slice(0, 160).map(function (d) { return { c: d[0], r: d[1], ore: d[2], units: d[3] }; });
      }
      if (typeof o.cartY === 'number' && isFinite(o.cartY)) this.cartY = o.cartY;
      if (typeof o.cartX === 'number' && isFinite(o.cartX)) this.cartX = o.cartX;
      if (typeof o.cartAt === 'number' && isFinite(o.cartAt) && o.cartAt >= 0) this.cartAt = o.cartAt;
      // A cart saved mid-run has to find its way again: the ground it travels is
      // rebuilt from the grid rather than stored cell by cell.
      if ((this.cartState === 'down' || this.cartState === 'up') && !this.cartPath) {
        this.cartPath = this.route();
        if (!this.cartPath) { this.cartState = 'yard'; this.cartX = LIFT_X; this.cartY = CART_HOME; }
      }
      if (o.cartState === 'down' || o.cartState === 'loading' || o.cartState === 'up') this.cartState = o.cartState;
      if (o.winch) { const p = this.route(); if (p) this.digger.startWinch(p); }
      return this.running;
    }
  }

  DS.Shift = Shift;
  DS.LIFT_X = LIFT_X;
})();
