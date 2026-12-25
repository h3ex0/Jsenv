(function () {
  'use strict';

  const DS = window.DS;
  const T = DS.TILE, COLS = DS.COLS;
  const SHAFTS = [12, 15, 8, 18, 5, 21, 2, 13, 17, 7, 20, 4];
  const LOOK = 5;              // moves the bot thinks ahead

  // Plays a shift through the same Input fields a finger would write to. Used by
  // deepshift.runShift(); the game itself never needs it.
  class Bot {
    constructor(shift) {
      this.shift = shift;
      this.input = { hold: false, steer: 0, aimDown: false };
      this.shaft = 0;
      this.goal = -1;
      this.stuck = 0;
      this.move = 0;           // -1 left, 0 down, 1 right
    }

    set(steer, hold, down) {
      this.input.steer = steer;
      this.input.hold = hold;
      this.input.aimDown = down;
    }

    step() {
      const s = this.shift, d = s.digger;
      // A player with cash tops up at the yard when the tank runs low; the bot does
      // the same, and still climbs home if the tank ever does run dry.
      if (s.hauling || !d.grounded) {
        this.goal = -1;
        this.set(0, false, false);
        return;
      }
      const c = Math.floor(d.x / T), r = Math.floor((d.y - 1) / T);
      const home = 1.3 + (r + Math.abs(c - DS.LIFT_COL)) / 8.5;
      const load = s.load();
      // The cart comes to the machine now, so a full hopper is a reason to send
      // it, not a reason to walk back to the shaft.
      // Send it early enough that it is back before the hopper fills: a cart that
      // leaves at half load wastes far less ore than one that leaves full.
      if (load > s.capacity * 0.45 ||
        (!s.peaceful && load > 0.5 && s.left < home + 0.6 && s.left > home - 0.4)) s.haul();
      // The tank comes back full at the surface, so the bot digs its tank out and
      // climbs home; it does not spend the day's cash on fuel mid-shift.
      if (s.econ && s.econ.dry() && !s.climbing && !d.path) {
        s.climbHome();
        this.goal = -1;
        this.set(0, false, false);
        return;
      }

      if (++this.stuck > 900) return this.leave(true);
      if (r <= DS.START_ROW) return this.toShaft(c);

      const there = this.move === 0 ? r >= this.goalRow : c === this.goalCol && Math.abs(d.x - (c + 0.5) * T) < 24;
      if (this.goal < 0 || there) {
        if (d.phaseName !== 'none') return;
        this.move = this.choose(c, r);
        // Nothing diggable in any direction: the bed is harder than the bit, so the
        // trip is over. Come home, sell, buy power.
        if (this.move === 2) { this.gaveUp = true; return this.leave(false); }
        this.goal = 1;
        this.goalCol = c + this.move;
        this.goalRow = r + (this.move === 0 ? 1 : 0);
        this.stuck = 0;
      }
      this.set(this.move, true, this.move === 0);
    }

    leave(next) {
      if (next) this.shaft = (this.shaft + 1) % SHAFTS.length;
      this.goal = -1;
      this.stuck = 0;
      this.set(0, false, false);
      this.shift.haul();
    }

    // From the lift to the current shaft and down it.
    toShaft(c) {
      const to = SHAFTS[this.shaft], off = (to + 0.5) * T - this.shift.digger.x;
      this.goal = -1;
      if (c === to && Math.abs(off) < 26) this.set(0, true, true);
      else this.set(off > 0 ? 1 : -1, true, false);
    }

    // Best next move by ore value per second over the next LOOK moves; 2 = give up here.
    choose(c, r) {
      // Getting deeper is worth something by itself, and more so while the floor of
      // the level has not been reached, since that opens the next one.
      const s = this.shift, level = s.econ.s.level;
      // Going deeper is worth more than ore at the depth he has already worked:
      // the deep rows are richer, so the trip that reaches new ground pays best.
      const deep = Math.max(s.econ.s.lastRow, s.row);
      this.drop = DS.ECON.PRICE[level] * (s.row < deep ? 6 : 0.2);
      const down = this.look(c, r + 1, 0, 1), left = this.look(c - 1, r, -1, 1), right = this.look(c + 1, r, 1, 1);
      const best = Math.max(down, left, right);
      // Nothing worth digging here: go down anyway. With no clock and no quota,
      // depth is the goal, so the bot keeps cutting the cheapest way deeper
      // instead of giving up on the shaft.
      if (best <= 0) {
        if (down >= 0) return 0;
        if (left >= 0) return -1;
        if (right >= 0) return 1;
        return 2;
      }
      return best === down ? 0 : best === left ? -1 : 1;
    }

    look(c, r, dir, depth) {
      let best = -1;
      const walk = (x, y, from, n, value, time) => {
        const g = this.shift.grid;
        if (!g.inside(x, y) || (g.isSolid(x, y) && !g.canDig(x, y))) return;
        const i = y * COLS + x;
        if (g.solid[i]) {
          time += 0.4 + DS.HITS[g.hard[i]] * (1 - g.wear(x, y)) * 0.383 / (this.shift.econ.effect('power') * this.shift.econ.effect('speed'));
          if (g.ore[i]) value += DS.ECON.PRICE[g.ore[i]] * DS.richness(y + this.shift.top);
        } else time += 0.45;
        if (from === 0) value += this.drop;
        if (value / time > best && value > 0) best = value / time;
        if (n >= LOOK) return;
        if (!g.isSolid(x, y + 1)) return walk(x, y + 1, 3, n, value, time);   // falls
        walk(x, y + 1, 0, n + 1, value, time);
        if (from !== 1) walk(x - 1, y, -1, n + 1, value, time);
        if (from !== -1) walk(x + 1, y, 1, n + 1, value, time);
      };
      walk(c, r, dir, depth, 0, 0);
      return best;
    }
  }

  const nothing = function () {};
  const NO_PARTS = { reset: nothing, step: nothing, dust: nothing, bite: nothing, crumble: nothing, shatter: nothing };
  const NO_CAM = { snap: nothing, step: nothing, kick: nothing };

  // Plays one whole shift of the given economy without drawing anything and
  // returns the finished Shift. Does not change the economy.
  DS.playShift = function (econ, seed, opts) {
    const top = DS.topRow, art = DS.artSeed;     // shared with a mine that may be on screen
    const shift = new DS.Shift(NO_PARTS, NO_CAM);
    shift.begin(econ, seed === undefined ? econ.daySeed() : seed >>> 0);
    shift.peaceful = false;                      // a peaceful shift would never end
    shift.running = true;
    // The tank fills at the surface, so a test that wants a dry drill empties it
    // here, after the shift has started, the way running it dry would.
    if (opts && opts.startDry) econ.s.fuel = 0;
    const bot = new Bot(shift);
    let guard = 0;
    while (shift.running && guard++ < 400000) {
      // The trip: dig until the tank is dry, then ride the winch home. That is the
      // loop now, so a simulated shift ends the way a played one does.
      // The trip's rule: come home when the cart is full or the tank is down to
      // what the climb costs. The cart is the trip's limit now, not a clock.
      // The tank ends the trip, not the hopper. A full hopper means the cart has
      // to make its round trip while the machine keeps cutting, and what does not
      // fit falls on the ground for him to drive back over. Coming home on a full
      // hopper would punish a faster bit, which is the opposite of what it is for.
      const low = shift.econ.fuelNow() <= 60;
      const dry = shift.econ.dry();
      if ((dry || low || bot.gaveUp) && !shift.climbing && !shift.digger.path) {
        // Why the trip ended, recorded so a diagnostic can hold the forecast's
        // own ending terms against the machine's instead of guessing from fuel.
        shift.endReason = shift.endReason || (bot.gaveUp ? 'gave up' : dry ? 'dry tank' : low ? 'low tank' : 'gave up');
        shift.climbHome();
      }
      bot.step();
      shift.step(bot.input);
    }
    if (shift.running) {
      console.log('DBG ' + JSON.stringify({row: shift.row, load: shift.load(), cap: shift.capacity, fuel: econ.fuelNow(), goal: bot.goal, move: bot.move, stuck: bot.stuck, grounded: shift.digger.grounded, phase: shift.digger.phase, climbing: !!shift.climbing, path: !!shift.digger.path, hauling: !!shift.hauling, cartState: shift.cartState, running: shift.running}));
      throw new Error('shift did not end: fuel ' + econ.fuelNow().toFixed(2) + ' dry ' + econ.dry() +
        ' row ' + shift.row + ' climbing ' + !!shift.climbing + ' path ' + !!shift.digger.path +
        ' docked ' + shift.docked());
    }
    DS.topRow = top;
    DS.artSeed = art;
    return shift;
  };
})();
