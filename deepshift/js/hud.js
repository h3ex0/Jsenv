(function () {
  'use strict';

  const DS = window.DS;
  const byId = function (id) { return document.getElementById(id); };

  // 1234567 -> 1.23M. Small amounts keep one decimal so that slow growth shows.
  const UNITS = ['', 'K', 'M', 'B', 'T'];
  DS.fmt = function (n) {
    if (n < 10) return n.toFixed(1).replace('.0', '');
    if (n < 1000) return String(Math.floor(n));
    const e = Math.floor(Math.log10(n) / 3 + 1e-9);
    if (e >= UNITS.length) return n.toExponential(2).replace('+', '');
    const v = Math.floor(n / Math.pow(1000, e) * 100) / 100;
    return v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0) + UNITS[e];
  };

  // Writes to the DOM only when a shown value changes, and never reads layout.
  DS.put = function (el, text) {
    if (el.shown === text) return;
    el.shown = text;
    // Anything on the pixel grid is drawn from the same 3x5 glyphs as the HUD, so
    // a button label never falls back to smooth type over chunky art.
    if (el.classList && el.classList.contains('px')) {
      const k = Number(el.dataset.px) || 3;
      const tight = k <= 2;
      let chars = 0;
      if (el.dataset.wrap) {
        const room = ((el.parentNode && el.parentNode.clientWidth) || el.clientWidth || 360) - 24;
        chars = Math.max(8, Math.floor(room / (4 * k)));
      }
      DS.px(el, text, k, chars, tight);
      return;
    }
    el.textContent = text;
  };
  DS.flag = function (el, name, on) {
    const key = 'is_' + name;
    if (el[key] === on) return;
    el[key] = on;
    el.classList.toggle(name, on);
  };
  function fill(el, u) {
    const w = Math.round(DS.clamp(u, 0, 1) * 200) / 2;
    if (el.w === w) return;
    el.w = w;
    el.style.width = w + '%';
  }

  class Hud {
    constructor() {
      ['goal', 'goal-bar', 'goal-text', 'bed', 'cash2', 'clock', 'quota', 'quota-bar', 'load', 'load-bar', 'depth', 'ore', 'pips', 'power', 'fuel', 'day', 'cash', 'research'].forEach((n) => {
        this[n] = byId('hud-' + n);
      });
      // The four fields that have an icon in the bundle wear it: fuel, cash,
      // power and depth. The icon sits in a pair with its value, so the row still
      // spaces two things, not four.
      const self = this;
      [['cash2', 'cash'], ['power', 'power'], ['depth', 'depth'], ['fuel', 'fuel']].forEach(function (pair) {
        const el = self[pair[0]];
        if (!el || !el.parentNode) return;
        const wrap = document.createElement('span');
        wrap.className = 'pair';
        el.parentNode.insertBefore(wrap, el);
        wrap.appendChild(DS.png(pair[1], 24));
        wrap.appendChild(el);
      });
      this.pip = [];
      if (this.pips) for (let i = 0; i < 5; i++) this.pip.push(this.pips.appendChild(document.createElement('i')));
      this.hard = -1;
    }

    top(econ) {
      DS.put(this.cash, DS.fmt(econ.s.cash));
      DS.put(this.research, DS.fmt(econ.s.research));
      // Capacity against draw, and what is left in the tank. Both go red: power
      // short stops the plants, a dry tank stops the bit.
      const draw = econ.draw();
      DS.px(this.power, 'PWR ' + DS.fmt(draw) + '/' + DS.fmt(econ.power()), 3);
      DS.flag(this.power, 'weak', econ.powerCut());
      DS.px(this.fuel, 'FUEL ' + DS.fmt(Math.floor(econ.fuelNow())), 3);
      DS.flag(this.fuel, 'weak', econ.dry());
    }

    mine(shift, econ, beat) {
      // No clock and no target: the bar is the cart filling, and it is the one
      // thing on the screen that says what a trip is for.
      DS.px(this.cash2, 'CASH ' + DS.fmt(econ.s.cash), 3);
      const cart = shift.load(), room = Math.max(0.001, shift.capacity);
      DS.px(this['goal-text'], 'CART ' + DS.fmt(Math.floor(cart)), 4);
      DS.flag(this.goal, 'done', cart >= room - 0.05);
      fill(this['goal-bar'], Math.min(1, cart / room));



      // The cart lives in the bar at the top of the screen now: one bar, no
      // denominator, and nothing on this screen counts down or toward a target.
      // The two numbers he asked to watch move, on their own line under the depth:
      // power is what the bit can break, speed is how fast it turns, and they are
      // never merged into one figure. Red when the bit is losing to the stratum.
      const dg = shift.digger;
      // The bed the machine is actually in, not the one its depth rounds to: the
      // contact is ragged, so the name and the crossing beat have to agree.
      const band = DS.strata(dg.col, dg.row).short;
      // Two lines, each short enough for the column: the band name above, the two
      // stats below. On one line the longest band name ran under the quota bar.
      DS.px(this.depth, (shift.absRow() * DS.M_PER_ROW) + 'M', 3);
      // The bed he is in, by name, and - when the bit cannot keep up - what he is
      // short of, in words. A multiplier is not something a player can act on.
      if (dg.stalling) DS.px(this.bed, 'MORE POWER', 2);
      else DS.px(this.bed, band.toUpperCase(), 2);
      DS.flag(this.bed, 'weak', !!dg.stalling);

      DS.flag(this.depth, 'beat', !!beat);

      // No target while driving through open space: keep showing the last rock.
      const d = shift.digger, at = d.row * DS.COLS + d.col;
      if (!d.hasTarget || !shift.grid.solid[at]) return;
      const hard = shift.grid.hard[at];
      this.lastOre = DS.ORES[Math.max(0, Math.min(4, shift.grid.ore[at] - 1))].name;
      // The ore names the goal at the top of the screen, not a sixth field here.
      if (hard === this.hard) return;
      this.hard = hard;
    }
  }

  DS.Hud = Hud;
})();
