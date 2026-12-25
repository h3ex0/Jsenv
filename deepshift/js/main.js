(function () {
  'use strict';

  const DS = window.DS;
  const KEY = 'deepshift.save';
  const AUTOSAVE = Math.round(5 / DS.STEP);     // steps between two saves

  let econ = new DS.Economy(load());
  const parts = new DS.Particles();
  const cam = new DS.Camera();
  const shift = new DS.Shift(parts, cam);
  const pit = document.getElementById('pit');
  const input = new DS.Input(pit);
  const pad = new DS.TouchPad(pit, input);   // the same signals, from a thumb
  const renderer = new DS.Renderer(document.getElementById('view'));
  const hud = new DS.Hud();
  let paused = false;
  let review = false;      // the review hook is in charge: nothing is saved or settled
  let ticks = 0;
  let last = -1;
  let lastBed = null;        // which bed the bit is in, for the boundary beat
  let bandBeat = 0;

  // ---- Saving -------------------------------------------------------------

  function load() {
    try {
      return JSON.parse(window.localStorage.getItem(KEY));
    } catch (err) {
      return null;         // no storage or a damaged save: start fresh
    }
  }

  function save() {
    if (review) return;
    econ.s.shift = shift.running ? shift.save() : null;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(econ));
    } catch (err) { /* storage is full or switched off, the game goes on */ }
  }

  // ---- Shifts -------------------------------------------------------------

  // Tells the screen about a shift that began or ended. The canvas shares the
  // height with the bar or the card, so it has to be measured again.
  function sync() {
    ui.running = shift.running;
    ui.paused = paused;
    ui.build();
    resize();
  }

  function newDay() {
    shift.begin(econ, econ.daySeed());
    renderer.invalidate();
  }

  // One close per shift. The frame that stops the machine and the winch that
  // sets `arrived` can both reach here in the same tick, and closing twice banked
  // the trip, started the next day and then closed that empty day on top of it.
  function finish() {
    if (shift.closed) return;
    shift.closed = true;
    shift.arrived = false;
    econ.finishShift(shift.result());
    input.release();
    newDay();
    save();
    sync();
  }

  const ui = new DS.Ui(econ, {
    start() {
      econ.finishNight();
      newDay();            // talents bought since then count
      shift.running = true;
      paused = false;
      save();
      sync();
    },
    haul() { shift.haul(); },
    // Cash out the ore in the yard without running the plants.
    sellOre() {
      if (econ.sellOre() > 0) {
        save();
        ui.build();
      }
    },
    build(type, plot) {
      if (econ.build(type, plot)) {
        if (!shift.running) newDay();
        save();
        ui.build();
      }
    },
    // Coins take the rest of the building time off the clock.
    rush(plot) {
      if (econ.rush(plot)) {
        save();
        ui.build();
      }
    },
    demolish(plot) {
      if (econ.demolish(plot)) {
        if (!shift.running) newDay();
        save();
        ui.build();
      }
    },
    // The way home: ride the winch to the yard first, then close the day there.
    // If the machine is already at the top it closes straight away.
    end() {
      if (!shift.running) return;
      if (!shift.climbHome()) { finish(); return; }
      if (shift.arrived) { shift.arrived = false; finish(); }
    },
    resume() { paused = false; sync(); },
    bought() {
      if (!shift.running) newDay();
      save();
      ui.build();
    },
    peaceful() {
      econ.s.peaceful = !econ.s.peaceful;
      newDay();
      save();
      ui.build();
    },
    wipe() {
      econ = ui.econ = new DS.Economy(null);
      econ.s.seed = (Date.now() ^ 0x5bd1e995) >>> 0;
      paused = false;
      newDay();
      save();
      ui.running = false;
      ui.show('mine');
    },
    shown(name) {
      input.release();
      if (name === 'mine') resize();
    }
  });
  ui.shift = shift;

  function pause() {
    if (shift.running && !review) {
      paused = true;
      input.release();
      ui.paused = true;
    }
    save();
  }

  // ---- Loop ---------------------------------------------------------------

  function digging() { return shift.running && !paused && ui.tab === 'mine'; }

  function step() {
    // A building goes up whether the shift is running or not.
    econ.constructionStep(DS.STEP);
    // The coal yard fills the drill's tank in real time too.
    econ.fuelStep(DS.STEP);
    if (digging()) {
      shift.step(input);
      if (!shift.running && !review) finish();
    } else if (!shift.running && !review) {
      econ.nightStep(DS.STEP);
    }
    // Crossing into a new bed is an event: the frame takes a knock and the depth
    // line flashes once, so the boundary is felt as well as seen.
    const bed = DS.strata(shift.digger.col, shift.digger.row).short;
    if (bed !== lastBed) {
      if (lastBed !== null && digging()) { cam.kick(0, 5); bandBeat = 0.9; }
      lastBed = bed;
    }
    if (bandBeat > 0) bandBeat = Math.max(0, bandBeat - DS.STEP);
    if (++ticks % AUTOSAVE === 0) save();
  }

  function arrive() {
    if (shift.arrived) { shift.arrived = false; finish(); }
  }

  function render(alpha) {
    arrive();
    hud.top(econ);
    ui.refresh(last < 0 ? 0 : (ticks - last) * DS.STEP);
    last = ticks;
    if (ui.tab !== 'mine') return;
    // A mine that stands still is drawn at its newest state, not between two.
    renderer.draw(digging() ? alpha : 1, shift.grid, shift.digger, parts, shift.rubble, cam, econ.s.talents.hands, econ, shift);
    hud.mine(shift, econ, bandBeat > 0);
  }

  const engine = new DS.Engine(step, render);

  function resize() {
    if (ui.tab !== 'mine') return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    renderer.resize(pit.clientWidth, pit.clientHeight, dpr, cam);
    cam.snap(shift.digger);
    render(1);
  }

  // ---- Review hook --------------------------------------------------------

  function state() {
    const d = shift.digger;
    return {
      seed: shift.seed, frame: shift.frame, manual: engine.manual, running: shift.running,
      digger: { x: d.x, y: d.y, vx: d.vx, vy: d.vy, face: d.face, grounded: d.grounded, phase: d.phaseName, hauling: shift.hauling },
      camera: { x: cam.outX, y: cam.outY },
      depth: shift.absRow() * DS.M_PER_ROW, tilesDug: shift.grid.dug,
      timeLeft: shift.left, cart: shift.load(), banked: shift.value(), quota: econ.quota(),
      day: econ.s.day, cash: econ.s.cash, research: econ.s.research,
      particles: parts.count, fps: Math.round(engine.fps)
    };
  }

  // setSeed, reset and stepFrames take the clock away from requestAnimationFrame,
  // otherwise frames drawn between two calls would make the result depend on
  // timing. resume() gives it back.
  window.deepshift = {
    setSeed(n) {
      shift.seed = n >>> 0;
      this.reset();
    },
    reset() {
      review = true;
      engine.pause();
      input.release();
      paused = false;
      shift.begin(econ, shift.seed);
      shift.running = true;
      renderer.invalidate();
      ui.running = true;
      ui.show('mine');
      sync();
    },
    stepFrames(n) {
      engine.advance(Math.max(0, Math.floor(n) || 0));
      return state();
    },
    // steer -1..1, hold: finger down, aimDown: dragging downwards
    setInput(steer, hold, aimDown, aimUp) {
      input.set(DS.clamp(+steer || 0, -1, 1), !!hold, !!aimDown, !!aimUp);
    },
    haul() { return shift.haul(); },
    resume() {
      review = false;
      engine.resume();
    },
    state: state,

    // A company of its own for tests, from save data or fresh.
    newEconomy(data) { return new DS.Economy(data || null); },

    // The live company, so a test can look at what the player has built.
    company() { return econ; },

    // The renderer, so a test can check the canvas really took the width.
    renderer() { return renderer; },
    climb() { return shift.climbHome(); },
    shift() { return shift; },

    // The live grid, for checking what the rock is actually made of.
    grid() { return shift.grid; },

    // Plays a whole shift with the built-in bot, without drawing and without
    // touching the game on screen. opts: economy, seed.
    runShift(opts) {
      const e = (opts && opts.economy) || new DS.Economy(JSON.parse(JSON.stringify(econ)));
      const s = DS.playShift(e, opts && opts.seed);
      const r = s.result();
      return {
        banked: r.banked, row: r.row, seconds: r.seconds, value: s.value(), quota: e.quota(),
        met: s.value() >= e.quota(), depth: r.row * DS.M_PER_ROW, tiles: s.grid.dug, trips: s.trips, lost: s.lost,
        endReason: s.endReason || ''
      };
    }
  };

  // A read-only window onto the run, for the browser build's own checks: the rig's
  // position, how many cells it has cut, and whether the machine is under power.
  window.deepshiftState = function () {
    return {
      running: shift.running, paused: paused,
      x: Math.round(shift.digger.x), row: shift.digger.row,
      dug: shift.grid.dug, cash: Math.round(econ.s.cash), fuel: Math.round(econ.s.fuel || 0),
      steer: input.steer, hold: input.hold, aimDown: input.aimDown, aimUp: input.aimUp
    };
  };

  // Android's back button. Returns false when there is nothing left to go back
  // to, and the app may close.
  window.appBack = function () {
    if (ui.tab === 'settings') { ui.show(ui.before); return true; }
    if (ui.tab !== 'mine') { ui.show('mine'); return true; }
    if (shift.running && !paused) { pause(); return true; }
    save();
    return false;
  };

  // ---- Start --------------------------------------------------------------

  if (econ.s.shift && shift.restore(econ, econ.s.shift)) paused = true;
  else newDay();
  ui.running = shift.running;
  ui.paused = paused;
  ui.show('mine');
  window.addEventListener('resize', resize);
  window.addEventListener('pagehide', pause);
  document.addEventListener('visibilitychange', function () { if (document.hidden) pause(); });
  engine.start();
})();
