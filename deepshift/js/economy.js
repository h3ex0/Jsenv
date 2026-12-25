(function () {
  'use strict';

  const DS = window.DS;
  const VERSION = 1;
  const ORES = 6;                              // index 0 is plain rock
  const PRICE = [0, 5, 10, 20, 40, 80];        // raw ore, per unit
  const INGOT = 2, PART = 2.5;                 // worth of an ingot per ore, of a component per ingot
  const CONTRACT = 0.6;                        // share of its finished worth that leftover stock fetches
  const NIGHT = 60;                            // seconds the plants work between shifts
  const PAYBACK = 3;                           // shifts within which every purchase must pay
  const OPEN_AT = 2.2;                         // an offer opens at this forecast, to leave room for error

  // The ladder. A level ends where the next one begins; the last has no floor.
  const LEVELS = ['Copper', 'Iron', 'Silver', 'Gold', 'Crystal'];
  const M_PER_ROW = 2;

  // cost = base * 1.55^level, effect = start + per * level. Neither has a cap.
  const GROWTH = 1.55;
  const TALENTS = [
    // Two separate knobs, because they answer different questions: power is what
    // the bit can break, speed is how fast it turns. A weak bit on hard strata
    // stalls with the numbers showing why, and only power fixes it.
    { id: 'power', name: 'Bit power', parent: null, base: 14, start: 1, per: 0.2, unit: 'x bit power', digits: 2 },
    { id: 'speed', name: 'Bit speed', parent: 'power', base: 12, start: 1, per: 0.18, unit: 'x bit speed', digits: 2 },
    { id: 'cart', name: 'Cart capacity', parent: 'speed', base: 7, start: 10, per: 4, unit: ' ore per load', digits: 0 },
    { id: 'haul', name: 'Auto haul', parent: 'cart', base: 5, start: 1, per: 0.25, unit: 'x cart speed', digits: 2 },
    { id: 'hands', name: 'Extra hands', parent: 'haul', base: 30, start: 0, per: 0.04, unit: ' ore a second, by the crew', digits: 2 },
    { id: 'value', name: 'Ore value', parent: 'speed', base: 24, start: 1, per: 0.1, unit: 'x ore price', digits: 1 },
    { id: 'refine', name: 'Refining yield', parent: 'value', base: 16, start: 1, per: 0.1, unit: ' ingots per ore', digits: 1 },
    { id: 'deep', name: 'Deeper start', parent: 'power', base: 12, start: 0, per: 3, unit: ' m deeper to start', digits: 0 }
  ];
  // Cart and haul also bring 2% more ore out of every tile per level. On their own
  // they stop mattering once nothing waits for the lift, and no level may be worthless.
  const SPARE = 0.02;
  const BY_ID = {};
  TALENTS.forEach(function (t) { BY_ID[t.id] = t; });

  const MODULES = {
    batch: { name: 'Throughput', per: 0.5 },
    speed: { name: 'Speed', per: 0.25 },
    yield: { name: 'Yield', per: 0.1 }
  };
  // What can stand on a plot. Plant types keep their slots in s.plants, in the
  // same order as the buildings that hold them.
  // What can stand on a plot: cost in cash, and what it does.
  // Refinery and workshop hold module slots; storage adds cart capacity; the
  // office pays a little research every day so a bad shift still moves you.
  // secs is how long it takes to put up. A building does nothing until it is
  // finished, and cash finishes it early - the second coin sink, and the loop he
  // asked for: coins buy buildings, buildings take time, coins take the time back.
  const BUILD_TYPES = {
    refinery: { cost: 120, secs: 120, name: 'Refinery', what: 'Ore into ingots. Six slots.' },
    workshop: { cost: 180, secs: 150, name: 'Workshop', what: 'Ingots into components. Six slots.' },
    storage: { cost: 90, secs: 45, name: 'Store', what: '+20 cart capacity.' },
    office: { cost: 140, secs: 60, name: 'Office', what: '+6 research every day.' },
    // Power and fuel. The windmill is capacity; the coal yard is a fuel stock.
    // Every building draws, so a yard outgrows one windmill and has to build more.
    windmill: { cost: 200, secs: 30, name: 'Windmill', what: '+2 power capacity.' },
    coal: { cost: 260, secs: 90, name: 'Coal yard', what: 'Makes drill fuel, day and night.' }
  };
  // Power is capacity, not a stock: the drill and the lights take POWER_BASE, each
  // finished building draws its own, and a windmill adds capacity. Draw above
  // capacity and the plants stop until the player puts up another windmill.
  const POWER_BASE = 2, WINDMILL_POWER = 2;
  const DRAW = { refinery: 1, workshop: 1, storage: 0, office: 0.5, windmill: 0, coal: 1 };
  // Fuel is a stock the drill burns as it cuts. It runs dry mid-shift, and then the
  // bit stops until the player buys fuel or ends the shift. The coal yard refills it.
  // The tank is the trip: a full tank has to cover a full descent, so it is sized
  // for a day's digging, not for a fraction of one.
  const FUEL_START = 480, FUEL_CAP = 480, FUEL_PER_BREAK = 0.5, COAL_RATE = 0.8;
  // The yard never lets a man stand: a player whose cash cannot fill the tank is
  // given this much, enough for one shallow trip. Not credit - there is nothing
  // to pay back - just enough that he can always cut again.
  const MIN_TANK = 90;
  // Once fuel is the budget, every talent has to buy more rock per tank. Fuel is
  // spent per blow of the bit, so power (which lands more damage per blow, and so
  // needs fewer blows for the same cell) and speed (which turns the bit faster and
  // makes each blow cheaper) both reach further on the same tank.
  const FUEL_PER_STROKE = 0.3;
  const FUEL_CELLS = 1.7;                       // cells the bit breaks per row of advance
  const FUEL_PRICE = 0.45;                     // cash per unit, when bought at the yard
  const RUSH = 0.6;                            // cash per second of building time left
  const STORE_CAPACITY = 20, OFFICE_RESEARCH = 6;

  const PLANTS = [
    { name: 'Refinery', input: 'ore', output: 'ingots', cycle: 0.16, cost: 60 },
    { name: 'Workshop', input: 'ingots', output: 'components', cycle: 0.32, cost: 80 }
  ];
  const MAX_SLOTS = 6;

  function sum(a) { let t = 0; for (let i = 0; i < a.length; i++) t += a[i]; return t; }
  function zeros() { return [0, 0, 0, 0, 0, 0]; }

  function fresh() {
    const talents = {};
    TALENTS.forEach(function (t) { talents[t.id] = 0; });
    return {
      version: VERSION,
      seed: 1977,
      day: 1,
      rank: 0,             // quotas met so far, sets the next quota and its reward
      level: 1,            // how many mine levels are open, always the first ones
      cash: 0,
      research: 0,
      talents: talents,
      plants: [[{ type: 'batch', level: 1 }], [{ type: 'batch', level: 1 }]],
      // What stands on the surface, by plot. plots are 0..11, see DS.YARD.
      buildings: [{ type: 'refinery', plot: 0 }, { type: 'workshop', plot: 1 }],
      ore: zeros(), ingots: zeros(),   // in the yard, by ore type
      night: 0,            // seconds of plant work left
      fuel: FUEL_START,    // drill fuel in the tank
      skill: 1,            // what this player banks, relative to the forecast
      lastRow: 12,         // depth reached in the last shift, in rows
      best: 0,             // deepest row ever
      peaceful: false,
      last: null,          // report of the last shift
      shift: null          // a shift in progress, see Shift.save
    };
  }

  // Takes a stored object apart field by field, so that a damaged save can never
  // put a NaN into the game.
  function restore(data) {
    const s = fresh();
    if (!data || typeof data !== 'object' || data.version !== VERSION) return s;
    const num = function (v, or, min) { return typeof v === 'number' && isFinite(v) ? Math.max(min, v) : or; };
    const int = function (v, or, min) { return Math.floor(num(v, or, min)); };
    s.seed = int(data.seed, s.seed, 0);
    s.day = int(data.day, 1, 1);
    s.rank = int(data.rank, 0, 0);
    s.level = Math.min(LEVELS.length, int(data.level, 1, 1));
    s.cash = num(data.cash, 0, 0);
    s.research = num(data.research, 0, 0);
    TALENTS.forEach(function (t) { s.talents[t.id] = int((data.talents || {})[t.id], 0, 0); });
    // A save from before the bit was split has one dig level: it becomes the same
    // level in both halves, so an upgraded player keeps the pace they paid for.
    const oldDig = int((data.talents || {}).dig, 0, 0);
    if (oldDig) {
      s.talents.power = Math.max(s.talents.power, oldDig);
      s.talents.speed = Math.max(s.talents.speed, oldDig);
    }
    // A save from before the yard existed has plants but no buildings: the two
    // it had become a refinery and a workshop on the first two plots, so nothing
    // the player built is lost.
    if (Array.isArray(data.buildings)) {
      const seen = {};
      s.buildings = data.buildings.slice(0, 12).map(function (b) {
        return { type: BUILD_TYPES[b && b.type] ? b.type : 'refinery', plot: int(b && b.plot, 0, 0) };
      }).filter(function (b) {
        if (b.plot > 11 || seen[b.plot]) return false;
        seen[b.plot] = 1;
        return true;
      });
      if (!s.buildings.length) s.buildings = fresh().buildings;
    }
    (Array.isArray(data.plants) ? data.plants : []).slice(0, 2).forEach(function (slots, p) {
      if (!Array.isArray(slots)) return;
      const ok = slots.filter(function (m) { return m && MODULES[m.type]; }).slice(0, MAX_SLOTS)
        .map(function (m) { return { type: m.type, level: int(m.level, 1, 1) }; });
      if (ok.length) s.plants[p] = ok;
    });
    ['ore', 'ingots'].forEach(function (k) {
      if (Array.isArray(data[k])) s[k] = s[k].map(function (z, i) { return num(data[k][i], 0, 0); });
    });
    s.night = Math.min(NIGHT, num(data.night, 0, 0));
    s.fuel = Math.min(FUEL_CAP, num(data.fuel, FUEL_START, 0));
    s.skill = DS.clamp(num(data.skill, 1, 0), 0.4, 1.6);
    s.lastRow = num(data.lastRow, 12, 0);
    s.best = num(data.best, 0, 0);
    s.peaceful = data.peaceful === true;
    if (data.last && typeof data.last === 'object') s.last = data.last;
    if (data.shift && typeof data.shift === 'object') s.shift = data.shift;
    return s;
  }

  // Forecast constants, fitted to several thousand headless shifts: seconds lost at
  // the end, tiles dug per row, seconds per tile besides digging, ore tiles per
  // row, and how much thinner the pickings are in each further shaft.
  const FC = { end: 0.5, tiles: 1.23, over: 0.53, got: 0.86, again: 0.985, seconds: 90 };

  class Economy {
    constructor(data) {
      this.s = restore(data);
      this.made = 0;       // components built this night, for the screen only
    }

    toJSON() { return this.s; }

    // ---- Talents ----------------------------------------------------------

    // Effect of a talent, at its own level or at `level`.
    effect(id, level) {
      const t = BY_ID[id];
      return t.start + t.per * (level === undefined ? this.s.talents[id] : level);
    }

    // Units in an ore tile, relative to its natural richness.
    oreBonus(levels) {
      const L = levels || this.s.talents;
      return 1 + SPARE * (L.cart + L.haul);
    }

    talentCost(id, level) {
      return Math.ceil(BY_ID[id].base * Math.pow(GROWTH, level === undefined ? this.s.talents[id] : level));
    }

    // The deeper start stops short of a sealed floor, or there would be no mine left.
    startRow(deep) {
      const want = Math.floor(this.effect('deep', deep));
      return Math.min(want, this.floorRow() === Infinity ? want : this.floorRow() - 16);
    }

    // First sealed row, and the depth a digger standing on it has reached. Depth
    // counts from the floor of the lift station.
    // The floor of a mine level, measured from the surface: the yard moved the
    // surface down, so it cannot be an absolute row any more.
    floorRow() { return this.s.level >= LEVELS.length ? Infinity : this.s.level * DS.BAND + DS.START_ROW - 2; }
    floorDepth() { return this.floorRow() - 1 - DS.START_ROW; }

    // ---- Quota and research -----------------------------------------------

    quota(rank) { return Math.round(50 * Math.pow(1 + 0.145 * (rank === undefined ? this.s.rank : rank), 3.2)); }
    quotaResearch(rank) { return Math.round(100 * Math.pow(1.2, rank === undefined ? this.s.rank : rank)); }
    // Paid for every 10 m of depth, whether or not the quota is met.
    depthResearch() { return Math.max(1, Math.round(this.quotaResearch() / 20)); }

    // ---- The yard ---------------------------------------------------------

    freePlot() {
      const taken = {};
      this.s.buildings.forEach(function (b) { taken[b.plot] = 1; });
      for (let i = 0; i < 12; i++) if (!taken[i]) return i;
      return -1;
    }
    // A building under construction is not a building yet: it makes nothing.
    done(b) { return !b.left || b.left <= 0; }
    countOf(type) {
      return this.s.buildings.filter(function (b) { return b.type === type && (!b.left || b.left <= 0); }).length;
    }
    // What is on the way, for the yard and the tests.
    secsOf(type) { return (BUILD_TYPES[type] && BUILD_TYPES[type].secs) || 1; }
    buildingAt(plot) { return this.s.buildings.filter(function (b) { return b.plot === plot; })[0] || null; }
    rushCost(plot) {
      const b = this.buildingAt(plot);
      if (!b || !b.left || b.left <= 0) return 0;
      return Math.max(5, Math.ceil(b.left * RUSH));
    }
    rush(plot) {
      const cost = this.rushCost(plot);
      if (!cost || this.s.cash < cost) return 0;
      this.s.cash -= cost;
      this.buildingAt(plot).left = 0;
      return cost;
    }
    // Real time, whether or not a shift is running. Returns true while something
    // is still going up, so the screen knows to keep drawing the ring.
    constructionStep(dt) {
      let going = false;
      this.s.buildings.forEach(function (b) {
        if (b.left && b.left > 0) {
          b.left = Math.max(0, b.left - dt);
          if (b.left > 0) going = true;
        }
      });
      return going;
    }
    // ---- Power and fuel ---------------------------------------------------
    power() { return POWER_BASE + this.countOf('windmill') * WINDMILL_POWER; }
    draw() {
      let t = 0;
      this.s.buildings.forEach(function (b) { if (!b.left || b.left <= 0) t += DRAW[b.type] || 0; });
      return t;
    }
    // Short of power: the plants cannot run until another windmill goes up.
    powerCut() { return this.draw() > this.power() + 1e-9; }
    fuelNow() { return this.s.fuel; }
    dry() { return this.s.fuel <= 1e-9; }
    // The drill burns this much every time it breaks a cell, and hard rock costs
    // more than sand: a deep shift is a tank, not a rounding error.
    burn(hardness) {
      const hits = DS.HITS[DS.clamp(Math.round(hardness || 1), 1, 5)] || 1;
      this.s.fuel = Math.max(0, this.s.fuel - hits * FUEL_PER_BREAK);
      return this.s.fuel;
    }
    // One blow of the bit. Power cuts what a hard cell costs (it lands more damage
    // per blow), speed makes every blow cheaper (a faster bit wastes less of the
    // stroke on the same rock), so both talents mean more rock for the same tank.
    burnStroke(hardness, speed, power, thrift) {
      const hard = DS.clamp(hardness || 1, 1, 5);
      const cost = FUEL_PER_STROKE * (1 + 0.35 * (hard - 1)) /
        Math.max(0.2, speed || 1) / Math.max(0.2, power || 1) / Math.max(0.2, thrift || 1);
      this.s.fuel = Math.max(0, this.s.fuel - cost);
      this.burned = (this.burned || 0) + cost;     // what this trip drank, for the bill
      return this.s.fuel;
    }
    // The coal yard refills the tank in real time, a beat slower than the drill burns.
    fuelStep(dt) {
      const yards = this.countOf('coal');
      if (!yards || this.powerCut()) return;
      this.s.fuel = Math.min(FUEL_CAP, this.s.fuel + yards * COAL_RATE * dt);
    }
    fuelCost(n) { return Math.ceil(Math.max(0, Math.min(n, FUEL_CAP - this.s.fuel)) * FUEL_PRICE); }
    // Buy fuel with cash, as much as the cash in hand covers, so a player who is
    // short still gets part of a tank instead of nothing. Returns what it cost.
    buyFuel(n) {
      const room = Math.max(0, FUEL_CAP - this.s.fuel);
      if (room < 1) return 0;
      const want = Math.min(n === undefined ? room : n, room);
      const units = Math.min(want, Math.floor(this.s.cash / FUEL_PRICE));
      if (units < 1) return 0;
      const cost = Math.ceil(units * FUEL_PRICE);
      if (cost > this.s.cash) return 0;
      this.s.cash -= cost;
      this.s.fuel += units;
      return cost;
    }
    buildingCost(type) {
      const t = BUILD_TYPES[type];
      return t ? Math.ceil(t.cost * Math.pow(1.35, this.countOf(type))) : 0;
    }
    canBuild(type, plot) {
      if (!BUILD_TYPES[type]) return false;
      if (plot < 0 || plot > 11) return false;
      if (this.s.buildings.some(function (b) { return b.plot === plot; })) return false;
      return this.s.cash >= this.buildingCost(type);
    }
    build(type, plot) {
      if (!this.canBuild(type, plot)) return false;
      this.s.cash -= this.buildingCost(type);
      this.s.buildings.push({ type: type, plot: plot, left: BUILD_TYPES[type].secs });
      this.s.buildings.sort(function (a, b) { return a.plot - b.plot; });
      if (type === 'refinery' || type === 'workshop') {
        while (this.s.plants.length < this.s.buildings.length) this.s.plants.push([{ type: 'batch', level: 1 }]);
      }
      return true;
    }
    demolish(plot) {
      const i = this.s.buildings.findIndex(function (b) { return b.plot === plot; });
      if (i < 0) return false;
      const b = this.s.buildings[i];
      if (b.type === 'refinery' || b.type === 'workshop') return false;
      this.s.buildings.splice(i, 1);
      this.s.cash += Math.floor(BUILD_TYPES[b.type].cost * 0.5);
      return true;
    }
    storageBonus() { return this.countOf('storage') * STORE_CAPACITY; }
    officeResearch() { return this.countOf('office') * OFFICE_RESEARCH; }
    // Research comes from depth alone now: no quota, no target, so the only
    // thing that pays is how deep he has been.
    researchPerShift() {
      return Math.max(1, Math.floor(this.s.lastRow * M_PER_ROW / 10));
    }

    orePrice(type) { return PRICE[type] * this.effect('value'); }
    value(ore) {
      let v = 0;
      for (let i = 1; i < ORES; i++) v += ore[i] * PRICE[i];
      return v * this.effect('value');
    }

    // ---- Plants -----------------------------------------------------------

    // Numbers of plant p, optionally as if `extra` (a module type) had one more level.
    plant(p, extra, slots, refine) {
      const total = { batch: 0, speed: 0, yield: 0 };
      (slots || this.s.plants[p]).forEach(function (m) { total[m.type] += m.level; });
      if (extra) total[extra]++;
      const batch = 1 + MODULES.batch.per * total.batch;
      const cycles = PLANTS[p].cycle * (1 + MODULES.speed.per * total.speed);
      const base = p === 0 ? this.effect('refine', refine) : 1;
      return { batch: batch, cycles: cycles, rate: batch * cycles, yield: base + MODULES.yield.per * total.yield };
    }

    // What a night makes out of the given ore, in cash. Both plants take the most
    // valuable stock first; whatever they do not get to goes to a contract smelter
    // for CONTRACT of what it would have become here.
    nightValue(ore, a, b, price) {
      const ingots = zeros(), part = INGOT * PART * b.yield;    // worth of an ingot once it is a component
      let cash = 0, left = a.rate * NIGHT;
      for (let i = ORES - 1; i > 0; i--) {
        const n = Math.min(left, ore[i]);
        left -= n;
        ingots[i] = n * a.yield;
        cash += (ore[i] - n) * a.yield * part * CONTRACT * PRICE[i];
      }
      left = b.rate * NIGHT;
      for (let i = ORES - 1; i > 0; i--) {
        const n = Math.min(left, ingots[i]);
        left -= n;
        cash += (n + (ingots[i] - n) * CONTRACT) * part * PRICE[i];
      }
      return cash * price;
    }

    // Runs the plants for dt seconds, the way nightValue() adds it up.
    work(dt) {
      const s = this.s, a = this.plant(0), b = this.plant(1), value = this.effect('value');
      let left = b.rate * dt;
      for (let i = ORES - 1; i > 0 && left > 0; i--) {
        const n = Math.min(left, s.ingots[i]);
        s.ingots[i] -= n;
        left -= n;
        s.cash += n * b.yield * PART * INGOT * PRICE[i] * value;
        this.made += n * b.yield;
      }
      left = a.rate * dt;
      for (let i = ORES - 1; i > 0 && left > 0; i--) {
        const n = Math.min(left, s.ore[i]);
        s.ore[i] -= n;
        left -= n;
        s.ingots[i] += n * a.yield;
      }
    }

    // What plant p is doing right now: stock in front of it, output and value per second.
    live(p) {
      const s = this.s, stock = p ? s.ingots : s.ore, n = this.plant(p);
      let type = ORES - 1;
      while (type > 0 && stock[type] < 1e-6) type--;
      const on = type > 0 && s.night > 0 && this.countOf(p ? 'workshop' : 'refinery') > 0 && !this.powerCut();
      const unit = PRICE[type] * this.effect('value') * INGOT * (p ? PART : 1);
      return {
        stock: sum(stock), type: type, on: on, plant: n,
        inRate: on ? n.rate : 0, outRate: on ? n.rate * n.yield : 0,
        value: on ? n.rate * n.yield * unit : 0
      };
    }

    // Between shifts. Returns true while there is still work to watch.
    nightStep(dt) {
      if (this.s.night <= 0) return false;
      const t = Math.min(dt, this.s.night);
      this.work(t);
      this.s.night -= t;
      if (this.s.night < 1e-9) this.s.night = 0;
      if (sum(this.s.ore) + sum(this.s.ingots) < 1e-6) this.s.night = 0;
      if (this.s.night === 0) this.sellRest();
      return this.s.night > 0;
    }

    // Starting early costs nothing: the rest of the night is worked off at once.
    finishNight() { while (this.nightStep(0.1)) { /* works itself off */ } this.sellRest(); }

    sellRest() {
      const s = this.s, part = INGOT * PART * this.plant(1).yield * CONTRACT;
      s.cash += (this.value(s.ore) * this.plant(0).yield + this.value(s.ingots)) * part;
      s.ore.fill(0);
      s.ingots.fill(0);
    }

    // Raw ore, cashed out as it comes out of the ground instead of waiting for
    // the plants. The rate is the contract smelter's: the same share of what the
    // ore would have become here. So selling early is a choice about timing, not
    // a better price - refined, one ore is worth five times its raw worth, and
    // sold raw it is worth three. A player who has spent out can always get his
    // money back out of the ground; he just does not get the refinery's margin.
    oreCash() {
      const s = this.s;
      if (!s || !s.ore) return 0;
      return this.value(s.ore) * this.plant(0).yield * INGOT * PART * this.plant(1).yield * CONTRACT;
    }

    sellOre() {
      const s = this.s, cash = this.oreCash();
      if (!(cash > 0)) return 0;
      s.cash += cash;
      s.ore.fill(0);
      return cash;
    }

    // ---- Forecast ---------------------------------------------------------

    // Ore an average player banks in one shift at the given talent levels. The
    // forecast is the trip itself, in miniature: the machine cuts one cell a row
    // down the shaft, the hopper fills as it cuts, the cart carries away what it
    // can, and the trip ends when the hopper is full or the tank is down to what
    // the climb costs. That is the loop bot.js plays, and it is why depth follows
    // the cart rather than the bit. tests/sim.mjs holds it against real shifts.
    forecast(levels) {
      const self = this, L = levels || this.s.talents, out = zeros(), mix = zeros(), one = zeros();
      const fx = function (id) { return self.effect(id, L[id]); };
      const power = fx('power'), speed = fx('speed'), capacity = fx('cart') + this.storageBonus();
      const bonus = this.oreBonus(L), hands = fx('hands');
      const top = this.startRow(L.deep), stroke = 16 * DS.STEP / speed;
      // What one cell costs in time, measured off the engine's own break events at
      // five talent levels and three depth bands: the blows it takes, times a
      // stroke, plus the rig dropping into the cell it opened (which grows with the
      // bed) and the pause before the next bite. Holds to within a hundredth of a
      // second at points it was not fitted on.
      const cellTime = function (blows, hard) { return 0.8 * blows * stroke + 0.12 * hard + 0.09; };
      // Only ore-bearing rock fills the hopper. The generator lays about 1.24 veins
      // a row, five or six cells each, across 24 columns.
      // The generator lays ore in 28% of the rock, but nobody cuts blind: the
      // bot values a cell by ore price times richness (bot.js look()) and walks
      // to the vein. Measured: 52-68% of the cells a real shift breaks carry ore.
      const ORE_CHANCE = 0.55;
      // The machine does not go straight down. Measured over sixteen seeded
      // shifts at the fresh configuration: 203.7 cells cut for 103.6 rows
      // descended, which is 0.508 rows a cell, not the 0.62 an earlier
      // tiles-per-row count implied. The difference is not small: at 0.62 the
      // model reached row 123 where the real machine reaches 104, and the ore mix
      // it sampled down there was far richer than anything the player banks.
      const ROWS_PER_CELL = 0.508;
      const send = 0.45 * capacity;            // the bot sends the cart at 45% load
      const trace = DS.fcTrace ? (this.fcTrace = []) : null;
      // The tank he can actually fill, not a full one. shift.js buys fuel out of
      // the cash in hand and gives a dry company MIN_TANK, so a new player's first
      // trips are short; forecasting a full 480 tank promised a trip he cannot take.
      const fuelStart = Math.min(FUEL_CAP, Math.max(MIN_TANK, this.s.fuel + Math.floor(this.s.cash / FUEL_PRICE)));
      let row = top + DS.START_ROW + 1, load = 0, taken = 0, cartT = 0, away = false, t = 0, fuel = fuelStart, cells = 0, burn = 0;
      // The tank is the budget, and it is the only thing that ends a trip. A full
      // hopper is not an ending: what the cart cannot take waits on the ground and
      // is picked up when the machine drives back over it (shift.js collect() and
      // pickupDrops()), so a slow cart costs the trip time, never its ore.
      while (fuel > 60 && cells < 4000) {
        const hard = DS.clamp(1 + row / 20, 1, 5), lo = Math.floor(hard), k = hard - lo;
        const hits = DS.lerp(DS.HITS[lo], DS.HITS[Math.min(5, lo + 1)], k);
        const blows = Math.max(1, hits / power);
        const dt = cellTime(blows, hard), drink = blows * FUEL_PER_STROKE * (1 + 0.35 * (hard - 1)) / speed / power;
        t += dt;
        fuel -= drink;
        burn += drink;
        cells++;
        // Everything he cuts is banked. What the hopper cannot hold falls where it
        // was cut and is picked up later, so the cart limits how fast ore leaves
        // the face, not how much of it exists.
        const kept = DS.richness(row) * bonus * ORE_CHANCE;
        load += kept;
        DS.oreMix(row, one);
        for (let i = 1; i < ORES; i++) mix[i] += one[i] * kept;
        if (away) {
          cartT -= dt;
          if (cartT <= 0) {
            away = false;
            const carried = Math.min(load, capacity);   // the cart takes a hopper load
            taken += carried;
            load -= carried;
          }
        } else if (load > send || load >= capacity - 1e-6) {
          away = true;
          // The cart runs the workings, not the plumb line: measured over sixteen
          // seeded shifts, its route is 1.57 to 1.69 cells for every row the
          // machine is down, because the tunnel wanders sideways as well as down.
          // The old 0.91 assumed a straight shaft and made every cart trip a
          // third shorter than it is, which is why the model banked more ore than
          // the player can. Auto haul is 300 units a second plus the talent share.
          cartT = 2 * row * 1.62 * DS.TILE / (300 * fx('haul')) + 1.2;
        }
        if (trace) trace.push([row, load, kept, away ? 1 : 0, cartT]);
        row += ROWS_PER_CELL;
      }
      // What came up: what the cart carried, plus what was still in the hopper when
      // the machine climbed home with it.
      // The crew works at the machine's depth and sends its ore straight up, so
      // its share is scaled by the richness of the rows it passes through, the
      // same way shift.js does it: handRate * richness(row) every second.
      const midRow = (top + DS.START_ROW + row) / 2;
      // He comes home with a hopper, not with the mine: the machine climbs carrying
      // what fits, and the rest is still lying where it fell. A measured trip cuts
      // 146 units and banks 75 at the fresh configuration - the cart is the limit,
      // not the rock.
      const banked = taken + Math.min(load, capacity) + hands * t * DS.richness(midRow);
      let units = 0;
      for (let i = 1; i < ORES; i++) units += mix[i];
      if (units > 0) for (let i = 1; i < ORES; i++) out[i] = mix[i] / units * banked * this.s.skill;
      this.fuelBurn = burn;
      this.fcCells = cells;
      return out;
    }

    // What the fuel for one shift costs, at the given talent levels.
    fuelCostOf(levels) {
      this.forecast(levels);
      return Math.ceil(this.fuelBurn * FUEL_PRICE);
    }

    // Cash per shift at the given talent levels.
    income(levels) {
      const L = levels || this.s.talents;
      const value = this.nightValue(this.forecast(L), this.plant(0, null, null, L.refine), this.plant(1), this.effect('value', L.value));
      return value - Math.ceil(this.fuelBurn * FUEL_PRICE);
    }

    // ---- Purchases --------------------------------------------------------

    // Every offer states its cost, what it adds per shift and after how many
    // shifts that covers the cost. It opens once that is OPEN_AT or fewer. Research
    // is weighed by the cash the company makes per point of research earned.
    talentOffer(id) {
      const s = this.s, t = BY_ID[id], cost = this.talentCost(id);
      const next = Object.assign({}, s.talents);
      next[id]++;
      const now = this.income(), gain = this.income(next) - now;
      // Like with like: a talent is paid for in research, so its price is measured
      // in trips, not in a mix of research and cash.
      const shifts = cost / Math.max(0.5, this.researchPerShift());
      const parent = !t.parent || s.talents[t.parent] > 0;
      const open = parent && gain > 0 && shifts <= OPEN_AT * 4;
      return { cost: cost, gain: gain, shifts: shifts, parent: parent, open: open, afford: open && s.research >= cost };
    }

    moduleCost(p, level) { return Math.ceil(PLANTS[p].cost * Math.pow(1.5, level - 1)); }
    slotCost(p, count) { return Math.ceil(PLANTS[p].cost * 1.5 * Math.pow(2.5, count - 1)); }

    plantOffer(p, type, cost) {
      const ore = this.forecast(), price = this.effect('value');
      const a = this.plant(0), b = this.plant(1), more = this.plant(p, type);
      const gain = this.nightValue(ore, p ? a : more, p ? more : b, price) - this.nightValue(ore, a, b, price);
      const shifts = gain > 1e-6 ? cost / gain : Infinity;
      const open = shifts <= OPEN_AT;
      return { cost: cost, gain: gain, shifts: shifts, parent: true, open: open, afford: open && this.s.cash >= cost };
    }
    moduleOffer(p, slot) {
      const m = this.s.plants[p][slot];
      return this.plantOffer(p, m.type, this.moduleCost(p, m.level));
    }
    slotOffer(p, type) {
      return this.plantOffer(p, type, this.slotCost(p, this.s.plants[p].length));
    }

    buyTalent(id) {
      const o = this.talentOffer(id);
      if (!o.afford) return null;
      this.s.research -= o.cost;
      this.s.talents[id]++;
      return o;
    }
    buyModule(p, slot) {
      const o = this.moduleOffer(p, slot);
      if (!o.afford) return null;
      this.s.cash -= o.cost;
      this.s.plants[p][slot].level++;
      return o;
    }
    buySlot(p, type) {
      if (!MODULES[type] || this.s.plants[p].length >= MAX_SLOTS) return null;
      const o = this.slotOffer(p, type);
      if (!o.afford) return null;
      this.s.cash -= o.cost;
      this.s.plants[p].push({ type: type, level: 1 });
      return o;
    }

    // ---- Days -------------------------------------------------------------

    daySeed() { return (Math.imul(this.s.seed, 0x9E3779B1) ^ Math.imul(this.s.day, 0x85EBCA77)) >>> 0; }

    // r: { banked, row, seconds }. Closes the day and returns the report.
    finishShift(r) {
      const s = this.s, value = this.value(r.banked);
      // No quota and no day: a trip reports what it brought up and what it cost.
      // He pays for the fuel the trip actually drank, at the yard price.
      const fuel = Math.ceil((this.burned || 0) * FUEL_PRICE);
      this.burned = 0;
      const report = {
        day: s.day, peaceful: s.peaceful, value: value, fuel: fuel, net: value - fuel,
        depth: r.row * M_PER_ROW, research: this.researchPerShift(), opened: ''
      };
      if (!s.peaceful) {
        const plan = this.value(this.forecast()) / s.skill;
        s.skill = DS.clamp(s.skill * 0.8 + value / plan * 0.2, 0.4, 1.6);
        s.lastRow = r.row;
      }
      // One level at a time, and only from the floor of the one before.
      if (r.row >= this.floorDepth()) {
        s.level++;
        report.opened = LEVELS[s.level - 1];
      }
      for (let i = 1; i < ORES; i++) s.ore[i] += r.banked[i];
      report.office = this.officeResearch();
      s.research += report.research + report.office;
      s.best = Math.max(s.best, r.row);
      s.day++;
      s.night = NIGHT;
      this.made = 0;
      s.shift = null;
      s.last = report;
      return report;
    }
  }

  // Deeper ore tiles hold more: units per tile at a depth in rows.
  DS.richness = function (row) { return 1 + row / 80; };
  DS.M_PER_ROW = M_PER_ROW;

  DS.Economy = Economy;
  DS.ECON = {
    VERSION: VERSION, BUILD_TYPES: BUILD_TYPES, TALENTS: TALENTS, MODULES: MODULES, PLANTS: PLANTS, LEVELS: LEVELS,
    POWER_BASE: POWER_BASE, WINDMILL_POWER: WINDMILL_POWER, DRAW: DRAW,
    FUEL_START: FUEL_START, FUEL_CAP: FUEL_CAP, FUEL_PER_BREAK: FUEL_PER_BREAK, FUEL_PER_STROKE: FUEL_PER_STROKE,
    COAL_RATE: COAL_RATE, FUEL_PRICE: FUEL_PRICE, MIN_TANK: MIN_TANK,
    MAX_SLOTS: MAX_SLOTS, NIGHT: NIGHT, PAYBACK: PAYBACK, OPEN_AT: OPEN_AT, PRICE: PRICE, sum: sum, zeros: zeros
  };
})();
