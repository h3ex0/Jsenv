/* Engine: Button Clicker — one anvil, one press, and a ladder that reveals itself as the forge heats up.
 *
 * The combo is a rhythm with a moving ceiling. Every press inside the window adds a step, a step falls off
 * every third of a second after you stop, and the ceiling rises with every rung bought: x3 at the start,
 * x7 at the top. A slow presser still stacks instead of being locked out, and a fast one keeps climbing
 * instead of sitting on x3 for the whole run.
 *
 * The ladder shows the rung you can buy next and the one behind it, and hides the rest, so the field is a
 * plan rather than a menu of eight grey rows at second zero. Progress lives in the run save. */
(function () {
  'use strict';
  const { W, H, esc } = window.RunHost;
  const I = window.RunIcons;
  const C = window.RunCrate;

  const TARGET = 40000;
  /* window: how long after a press the next one still counts. decay: how often a step falls off once you
     stop. capBase / capPerRung: the ceiling, which starts at x3 and climbs half a step per rung bought. */
  const COMBO = { window: 1.0, step: 0.02, capBase: 2.2, capPerRung: 0.2, decay: 0.4 };
  /* The ladder's prices add up to the target: the last rung is the win, not a trophy bought after it. */
  const UPG = [
    { n: 'Heavier hammer', d: '+1 per press', cost: 40, at: 0, power: 1, ic: 'hammer' },
    { n: 'Bellows', d: '+0.5 / s', cost: 110, at: 0, auto: 0.5, ic: 'gear' },
    { n: 'Steel head', d: '+2 per press', cost: 320, at: 90, power: 2, ic: 'anvil' },
    { n: 'Apprentice', d: '+2 / s', cost: 780, at: 390, auto: 2, ic: 'mug' },
    { n: 'Quench', d: '+60% per press', cost: 1100, at: 1350, mult: 1.6, ic: 'hourglass' },
    { n: 'Forge crew', d: 'x1.5 per press, +3 / s', cost: 2500, at: 3600, mult: 1.5, auto: 3, ic: 'sword' },
    { n: 'Masterwork', d: '+8 per press', cost: 1400, at: 3000, power: 8, ic: 'crown' },
    { n: 'Guild contract', d: 'x2 per press', cost: 2300, at: 3300, mult: 2, ic: 'guild-hall' }
  ];
  /* The game's own emblem, and not one of the bundle's marks: the bundle dresses resources, upgrades and what
     is on screen, while a game keeps its own face - its tile, its thumbnail, the badge on its page. */
  const EMBLEM = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3.4 14.4c0-1.4.9-2.2 2.4-2.2h5.4c1.2 0 1.9-.5 2.4-1.6h1.9c-.3 2.4-1.6 3.8-3.9 3.8H3.4z" fill="#cbd5e1"/><path d="M5.6 16.8h4.6l-.9 2.6H6.5z" fill="#64748b"/><path d="M17.4 3.6c2.2 2.2 3.2 4 3.2 5.9a3.2 3.2 0 0 1-6.4 0c0-1.9 1-3.7 3.2-5.9z" fill="#fb923c"/></svg>';
  /* Three forks, at 15 / 40 / 70 per cent of the target: two ways to be good at the forge, one of them. */
  const FORKS = [
    { at: 0.15, a: { n: 'Heavy hit', d: 'x1.3 per press', ic: 'hammer', mult: 1.3 }, b: { n: 'Quick hands', d: 'combo window +40%', ic: 'hourglass', win: 1.4 } },
    { at: 0.40, a: { n: 'Steady bellows', d: '+2 / s', ic: 'gear', auto: 2 }, b: { n: 'Tempered edge', d: 'x1.3 per press', ic: 'anvil', mult: 1.3 } },
    { at: 0.70, a: { n: "Master's eye", d: 'combo ceiling +1.5', ic: 'crown', cap: 1.5 }, b: { n: 'Second wind', d: 'auto x2.5', ic: 'spark', autoMult: 2.5 } }
  ];
  const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : Math.floor(n).toLocaleString('en-US'));

  function Tap(host, o) {
    this.h = host; this.d = host.d; this.lvl = o.level; this.diff = o.diff;
    this.t = 0; this.over = false; this.pressT = -9; this.streak = 0; this.decayT = 0;
    this.crate = null; this.crateT = 12; this.crateN = 0;
    this.heat = 0; this.pop = []; this.saveT = 0; this.forkShown = [false, false, false];
    const sv = (host.engLoad && host.engLoad()) || null;
    this.sparks = sv ? sv.sparks : 0;
    this.life = sv ? sv.life : 0;
    this.bought = sv && sv.bought && sv.bought.length === UPG.length ? sv.bought.slice() : UPG.map(() => false);
    this.picks = sv && sv.picks && sv.picks.length === FORKS.length ? sv.picks.slice() : FORKS.map(() => null);
    this.presses = sv ? sv.presses : 0;
    this.stokes = sv ? (sv.stokes || 0) : 0;
    this.overShown = false;
    this.target = Math.round(TARGET * this.diff);
    this.h.banner('SPARKFORGE', 'press the anvil: every press counts', '#fde68a');
  }
  Tap.prototype.rungs = function () { let n = 0; for (let i = 0; i < UPG.length; i++) if (this.bought[i]) n++; return n; };
  Tap.prototype.forkFx = function () {
    const f = { power: 0, mult: 1, auto: 0, autoMult: 1, win: 1, cap: 0 };
    for (let i = 0; i < FORKS.length; i++) {
      const k = this.picks[i]; if (k == null) continue;
      const o = FORKS[i][k === 0 ? 'a' : 'b'];
      if (o.power) f.power += o.power;
      if (o.mult) f.mult *= o.mult;
      if (o.auto) f.auto += o.auto;
      if (o.autoMult) f.autoMult *= o.autoMult;
      if (o.win) f.win *= o.win;
      if (o.cap) f.cap += o.cap;
    }
    return f;
  };
  Tap.prototype.power = function () {
    let p = 1, m = 1;
    for (let i = 0; i < UPG.length; i++) if (this.bought[i]) { if (UPG[i].power) p += UPG[i].power; if (UPG[i].mult) m *= UPG[i].mult; }
    const f = this.forkFx();
    return (p + f.power) * m * f.mult * (1 + 0.10 * this.stokes);
  };
  Tap.prototype.auto = function () {
    let a = 0;
    for (let i = 0; i < UPG.length; i++) if (this.bought[i] && UPG[i].auto) a += UPG[i].auto;
    const f = this.forkFx();
    return (a + f.auto) * f.autoMult + 2 * this.stokes;
  };
  Tap.prototype.cap = function () { return COMBO.capBase + COMBO.capPerRung * this.rungs() + this.forkFx().cap; };
  Tap.prototype.combo = function () { return 1 + Math.min(this.cap() - 1, this.streak * COMBO.step); };
  Tap.prototype.win = function () { return COMBO.window * this.forkFx().win; };
  Tap.prototype.save = function () {
    if (this.h.engSave) this.h.engSave({ sparks: this.sparks, life: this.life, bought: this.bought, picks: this.picks, presses: this.presses, stokes: this.stokes });
  };
  Tap.prototype.press = function () {
    if (this.over) return;
    const w = this.win();
    if (this.t - this.pressT <= w) this.streak = Math.min((this.cap() - 1) / COMBO.step, this.streak + 1);
    else this.streak = Math.max(0, this.streak - 1);
    this.decayT = 0;
    this.pressT = this.t; this.presses++; this.heat = 1;
    const g = this.power() * this.combo();
    this.sparks += g; this.life += g;
    const k = this.combo();
    this.pop.push({ x: this.cx + (Math.random() - 0.5) * 90, y: this.cy - 40, t: 1, s: '+' + fmt(g) + (k > 1.05 ? ' x' + k.toFixed(1) : '') });
  };
  Tap.prototype.buy = function (i) {
    if (this.over || this.bought[i]) return;
    if (this.life < UPG[i].at || this.sparks < UPG[i].cost) return;
    this.sparks -= UPG[i].cost; this.bought[i] = true; this.save();
    this.h.text(this.cx, this.cy - 60, UPG[i].n.toUpperCase(), '#fde68a', 18);
  };
  /* A fork: two options, one pick, at three points in the run. */
  Tap.prototype.forkOpen = function (fi) { return this.picks[fi] == null && this.life >= this.target * FORKS[fi].at; };
  Tap.prototype.pick = function (fi, oi) {
    if (this.over || this.picks[fi] != null || !this.forkOpen(fi)) return;
    this.picks[fi] = oi; this.save();
    const o = FORKS[fi][oi === 0 ? 'a' : 'b'];
    this.h.banner(o.n.toUpperCase(), o.d + ' - taken', '#fde68a', 3);
  };
  /* ---------- overdrive ---------- */
  /* Once the ladder is complete there is still something to spend on: Stoke is a repeatable sink that raises
     what a press is worth and what the bellows breathe, so the last stretch is a payoff and not a wait. */
  Tap.prototype.maxed = function () { return this.bought.every(Boolean); };
  /* The payoff phase: the ladder done, or the last eighth of the target in sight. Either way there is a
     sink to spend on and the field shows it, so nobody finishes a run without seeing the endgame. */
  Tap.prototype.overdriveOn = function () { return this.maxed() || this.life >= this.target * 0.85; };
  Tap.prototype.stokeCost = function () { return Math.ceil(500 * Math.pow(1.5, this.stokes)); };
  Tap.prototype.stoke = function () {
    if (this.over || !this.overdriveOn()) return;
    const c = this.stokeCost();
    if (this.sparks < c) return;
    this.sparks -= c; this.stokes++; this.save();
    this.h.banner('STOKED', '+' + Math.round(10 * this.stokes) + '% per press', '#fde68a', 2);
    this.h.text(this.cx, this.cy - 70, 'STOKE ' + this.stokes, '#fde68a', 18);
  };

  /* ---------- the golden crate ---------- */
  Tap.prototype.crateBands = function () {
    return [
      { x0: 12, x1: W * 0.56, y0: this.cy + this.cr + 4, y1: H - 8 },
      { x0: 12, x1: Math.max(60, this.cx - this.cr - 4), y0: 66, y1: H - 8 },
      { x0: 12, x1: W * 0.56, y0: 62, y1: Math.max(96, this.cy - this.cr - 4) }
    ];
  };
  Tap.prototype.crateDelay = function () {
    const k = this.maxed() ? 0.45 : 1;                 // during overdrive it comes round twice as often
    return (25 + Math.random() * 15) * k;
  };
  Tap.prototype.spawnCrate = function () {
    const s = C.size(this.h.canvas, W);
    const p = C.place(this.crateBands(), s, Math.random);
    this.crateN++;
    this.crate = { x: p.x, y: p.y, life: 4, total: 4, age: 0, gold: this.crateN % 2 === 1, s: s };
  };
  Tap.prototype.collect = function () {
    const c = this.crate; if (!c) return;
    /* 15 seconds of what the forge is earning now, or half that instantly. Capped against the target: late in
       a run 15 seconds is a huge number, and an uncapped crate would decide the run instead of colouring it. */
    const rate = this.auto() + this.power() * this.combo() * 2;
    const g = c.gold ? Math.min(15 * rate, this.target * 0.05) : Math.min(7.5 * rate, this.target * 0.04);
    this.sparks += g; this.life += g;
    this.pop.push({ x: c.x, y: c.y - 10, t: 1.2, s: '+' + fmt(g) + (c.gold ? ' income' : ' burst') });
    this.h.burst(c.x, c.y, 14, '#fde68a', 190);
    this.crate = null; this.crateT = this.crateDelay();
  };

  Tap.prototype.tool = function (id) {
    if (id[0] === 'u') return this.buy(+id.slice(1));
    if (id[0] === 'f') return this.pick(+id[1], +id[2]);
    if (id === 'stoke') return this.stoke();
  };
  Tap.prototype.UPGat = function (i) { return UPG[i].at; };
  Tap.prototype.upCostAt = function (i) { return UPG[i].cost; };
  Tap.prototype.pointer = function (type, x, y) {
    if (type !== 'down' || this.over) return;
    /* the crate is checked first and only on its own square, so a press meant for the anvil is never eaten */
    if (this.crate && C.hit(this.crate, x, y, this.crate.s)) { this.collect(); return; }
    if (Math.hypot(x - this.cx, y - this.cy) <= this.cr) this.press();
  };
  Tap.prototype.key = function (e) { if (e.code === 'Space') { this.press(); return; } return false; };
  Tap.prototype.update = function (dt) {
    if (this.over) return;
    this.t += dt;
    const a = this.auto();
    if (a > 0) { const g = a * dt; this.sparks += g; this.life += g; }
    /* Stop pressing and the stack bleeds a step at a time rather than falling to nothing. */
    if (this.t - this.pressT > this.win() && this.streak > 0) {
      this.decayT += dt;
      while (this.decayT > COMBO.decay && this.streak > 0) { this.decayT -= COMBO.decay; this.streak--; }
    } else this.decayT = 0;
    for (let fi = 0; fi < FORKS.length; fi++) {
      if (!this.forkShown[fi] && this.forkOpen(fi)) {
        this.forkShown[fi] = true;
        const f = FORKS[fi];
        this.h.banner('A FORK IN THE FORGE', 'pick one under the field: ' + f.a.n + ' or ' + f.b.n, '#fbbf24', 2);
      }
    }
    /* the crate: one at a time, four seconds on the field, then a pause before the next */
    if (this.crate) {
      this.crate.age += dt; this.crate.life -= dt;
      if (this.crate.life <= 0) { this.crate = null; this.crateT = this.crateDelay(); }
    } else {
      this.crateT -= dt;
      if (this.crateT <= 0) this.spawnCrate();
    }
    if (!this.overShown && this.maxed()) {
      this.overShown = true;
      this.h.banner('OVERDRIVE', 'the ladder is done: Stoke the forge under the field', '#fbbf24', 3);
    }
    if (this.heat > 0) this.heat = Math.max(0, this.heat - dt * 3);
    for (const p of this.pop) { p.t -= dt * 1.5; p.y -= dt * 50; }
    this.pop = this.pop.filter((p) => p.t > 0);
    this.saveT += dt;
    if (this.saveT > 2) { this.saveT = 0; this.save(); }
    if (this.life >= this.target) this.end();
  };
  Tap.prototype.end = function () {
    this.over = true;
    this.h.banner('THE FORGE SINGS', '', '#fde68a');
    const fk = this.picks.filter((p) => p != null).length;
    setTimeout(() => this.h.finish({
      win: true, score: Math.round(this.life / 8) + this.presses,
      sub: fmt(this.life) + ' sparks struck.',
      lines: [['Sparks', fmt(this.life)], ['Presses', this.presses], ['Best combo', 'x' + this.cap().toFixed(1) + ' ceiling'],
        ['Upgrades', this.bought.filter(Boolean).length + ' / ' + UPG.length], ['Forks taken', fk + ' / ' + FORKS.length], ['Time', Math.round(this.t) + 's']]
    }), 1300);
  };

  /* ---------- what the ladder shows ---------- */
  /* The next rung is always on show. So is anything already open, and the rung after that once the run is
     halfway to its unlock. The rest stay hidden, counted in one line at the foot of the ladder. */
  Tap.prototype.nextIdx = function () {
    let open = -1, soon = -1, soonAt = Infinity;
    for (let i = 0; i < UPG.length; i++) {
      if (this.bought[i]) continue;
      if (this.life >= UPG[i].at) { if (open < 0 || UPG[i].cost < UPG[open].cost) open = i; }
      else if (UPG[i].at < soonAt) { soonAt = UPG[i].at; soon = i; }
    }
    return open >= 0 ? open : soon;
  };
  /* The two rungs still to come, in the order they open. Everything past them stays hidden: the ladder is
     discovered, not printed in full at second zero. */
  Tap.prototype.queue = function () {
    const q = [];
    for (let i = 0; i < UPG.length; i++) if (!this.bought[i] && this.life < UPG[i].at) q.push(i);
    q.sort((a, b) => UPG[a].at - UPG[b].at);
    return q;
  };
  Tap.prototype.shown = function (i) {
    if (this.bought[i]) return true;
    if (this.life >= UPG[i].at) return true;
    return this.queue().indexOf(i) < 2;
  };

  Tap.prototype.draw = function (ctx) {
    const h = this.h;
    h.drawBg(0.58, false, 3);
    this.cx = W * 0.34; this.cy = (H + 60) / 2; this.cr = Math.min(W * 0.17, H * 0.30);
    const k = this.combo();
    ctx.save();
    const gr = ctx.createRadialGradient(this.cx, this.cy, this.cr * 0.2, this.cx, this.cy, this.cr);
    gr.addColorStop(0, this.heat > 0 ? 'rgba(253,230,138,.98)' : 'rgba(251,191,36,.9)');
    gr.addColorStop(1, this.heat > 0 ? 'rgba(249,115,22,.95)' : 'rgba(180,83,9,.9)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(this.cx, this.cy, this.cr * (1 + this.heat * 0.03), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(69,26,3,.75)'; ctx.lineWidth = Math.max(3, this.cr * 0.05); ctx.stroke();
    ctx.restore();
    /* A drawn hammer rather than an emoji: the glyph has to exist on the device, and a tofu box in the one
       button the whole game is built on is not a risk worth taking. */
    ctx.save();
    ctx.translate(this.cx, this.cy - this.cr * 0.16);
    ctx.rotate(-0.35);
    ctx.fillStyle = '#451a03';
    const hw = this.cr * 0.42, hh = this.cr * 0.20;
    ctx.fillRect(-hw / 2, -hh / 2, hw, hh);
    ctx.fillRect(-hw * 0.09, -hh / 2, hw * 0.18, this.cr * 0.42);
    ctx.restore();
    h.label('PRESS', this.cx, this.cy + this.cr * 0.40, Math.max(14, this.cr * 0.22), '#451a03', 'center');
    /* Overdrive: the forge runs hot. A white rim around the anvil and embers climbing off it, so a maxed
       ladder is something you can see happening and not just a bigger number. */
    if (this.overdriveOn()) {
      const pulse = 0.45 + 0.35 * Math.sin(this.t * 6);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,247,237,' + pulse.toFixed(2) + ')';
      ctx.lineWidth = Math.max(3, this.cr * 0.055);
      ctx.beginPath(); ctx.arc(this.cx, this.cy, this.cr * 1.05, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 16; i++) {
        const ph = ((this.t * 0.55) + i / 16) % 1;
        const ang = i * 2.39, rad = this.cr * (0.55 + 0.6 * ((i % 3) / 2));
        const x = this.cx + Math.cos(ang) * rad, y = this.cy + Math.sin(ang) * rad - ph * this.cr * 2.1;
        ctx.globalAlpha = (1 - ph) * 0.85;
        ctx.fillStyle = i % 2 ? '#fde68a' : '#fb923c';
        ctx.beginPath(); ctx.arc(x, y, Math.max(1.6, this.cr * 0.035), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      h.label('OVERDRIVE' + (this.stokes ? '  x' + this.stokes : ''), this.cx, this.cy + this.cr + 22, Math.max(12, this.cr * 0.13), '#fdba74', 'center');
    }
    if (k > 1.05) h.label('x' + k.toFixed(1) + ' / x' + this.cap().toFixed(1), this.cx, this.cy - this.cr - 16, Math.max(14, this.cr * 0.2), '#fdba74', 'center');
    for (const p of this.pop) { ctx.globalAlpha = Math.max(0, p.t); h.label(p.s, p.x, p.y, 16, '#fde68a', 'center'); ctx.globalAlpha = 1; }
    // the ladder: the rungs that matter now, and a count of the ones still to find
    const lx = W * 0.58, lw = W - lx - 16;
    ctx.fillStyle = 'rgba(5,7,14,.55)'; ctx.fillRect(lx, 70, lw, H - 86);
    h.label('THE LADDER', lx + lw / 2, 88, 12, 'rgba(226,232,240,.7)', 'center');
    const rows = [];
    for (let i = 0; i < UPG.length; i++) if (this.shown(i)) rows.push(i);
    const hidden = UPG.length - rows.length;
    const foot = hidden > 0 ? 1 : 0;
    /* the fork strip lives at the foot of the panel, so a pending choice never lands on the ladder's heading */
    const forkOpen = FORKS.some((f, fi) => this.forkOpen(fi));
    const bottom = H - (forkOpen ? 44 : 14);
    const rowH = Math.min(42, (bottom - 108) / Math.max(3, rows.length + foot));
    for (let r = 0; r < rows.length; r++) {
      const i = rows[r], y = 108 + r * rowH, has = this.bought[i], open = this.life >= UPG[i].at, can = open && this.sparks >= UPG[i].cost;
      ctx.globalAlpha = has ? 1 : can ? 0.95 : open ? 0.62 : 0.34;
      const sz = Math.max(10, rowH * 0.34), isz = Math.max(11, rowH * 0.42);
      I.draw(ctx, open || has ? UPG[i].ic : 'die', lx + 18, y + sz * 0.1, isz, has ? '#86efac' : open ? '#fde68a' : 'rgba(148,163,184,.9)', 2.2);
      h.label(UPG[i].n, lx + 32, y, sz, has ? '#86efac' : '#e2e8f0', 'left');
      h.label(open ? UPG[i].d : 'not yet found', lx + 32, y + rowH * 0.44, Math.max(9, rowH * 0.26), 'rgba(148,163,184,.9)', 'left');
      h.label(has ? 'owned' : open ? fmt(UPG[i].cost) : 'unlocks at ' + fmt(UPG[i].at), lx + lw - 10, y + rowH * 0.44, Math.max(9, rowH * 0.28), has ? '#86efac' : '#fde68a', 'right');
      ctx.globalAlpha = 1;
    }
    if (hidden > 0) h.label('+ ' + hidden + ' more rung' + (hidden === 1 ? '' : 's') + ' to find', lx + lw / 2, 108 + rows.length * rowH + rowH * 0.3, Math.max(9, rowH * 0.24), 'rgba(148,163,184,.75)', 'center');
    /* A pending fork is the one thing the field has to shout about, or the choice sits below the fold. */
    for (let fi = 0; fi < FORKS.length; fi++) {
      if (!this.forkOpen(fi)) continue;
      const f = FORKS[fi];
      ctx.fillStyle = 'rgba(251,191,36,.18)'; ctx.fillRect(lx + 6, H - 40, lw - 12, 26);
      ctx.strokeStyle = 'rgba(251,191,36,.55)'; ctx.lineWidth = 1; ctx.strokeRect(lx + 6, H - 40, lw - 12, 26);
      h.label('FORK', lx + 14, H - 27, 10, '#fbbf24', 'left');
      h.label(f.a.n + '  or  ' + f.b.n, lx + lw / 2 + 10, H - 27, 10, '#fde68a', 'center');
      break;
    }
    if (this.crate) C.draw(ctx, this.crate, this.crate.s, this.crate.gold);
    ctx.fillStyle = 'rgba(5,7,14,.85)'; ctx.fillRect(0, 0, W, 58);
    /* The row is laid out from measured widths, not fixed columns: a five-figure spark count used to run into
       the per-press figure at a wide viewport. */
    const st = fmt(this.sparks) + ' sparks';
    h.label(st, 14, 26, 22, '#fde68a', 'left');
    ctx.font = '800 22px system-ui';
    let hx = 14 + ctx.measureText(st).width + 12;
    const pt = fmt(this.power()) + ' / press';
    h.label(pt, hx, 26, 16, '#fdba74', 'left');
    ctx.font = '800 16px system-ui';
    hx += ctx.measureText(pt).width + 12;
    h.bar(14, 44, W - 28, 9, Math.min(1, this.life / this.target), '#7c2d12', '#fbbf24', '');
    h.label(fmt(this.life) + ' of ' + fmt(this.target) + ' struck', 14, 66, 11, 'rgba(226,232,240,.75)', 'left');
    if (this.auto() > 0) h.label(fmt(this.auto()) + ' / s', hx, 26, 13, '#86efac', 'left');
  };

  Tap.prototype.toolbarHTML = function () {
    const cards = UPG.map((u, i) => `<button class="tb-card" data-tool="u${i}"><b>${I.svg(u.ic, 14, '#fde68a')} ${esc(u.n)}</b><small>${esc(u.d)}</small><span class="tb-cost" data-ucost="${i}"></span></button>`).join('');
    const stoke = `<button class="tb-card over" data-tool="stoke" hidden><b>${I.svg('spark', 14, '#fde68a')} Stoke the forge</b><small>+10% per press, +2 / s</small><span class="tb-cost" data-stokecost></span></button>`;
    const forks = FORKS.map((f, fi) => ['a', 'b'].map((k, oi) =>
      `<button class="tb-card fork" data-tool="f${fi}${oi}" data-fork="${fi}" hidden><b>${I.svg(f[k].ic, 14, '#fde68a')} ${esc(f[k].n)}</b><small>${esc(f[k].d)}</small><span class="tb-cost">pick</span></button>`).join('')).join('');
    return `<div class="tb-group" data-forks>${forks}</div><div class="tb-group">${stoke}${cards}</div>`;
  };
  Tap.prototype.toolbarUpdate = function (tb) {
    const sb = tb.querySelector('[data-tool="stoke"]'), sc = tb.querySelector('[data-stokecost]');
    if (sb) {
      const on = this.overdriveOn();
      sb.hidden = !on;
      if (on) { sc.innerHTML = I.svg('spark', 11, '#fde68a') + ' ' + fmt(this.stokeCost()); sb.disabled = this.sparks < this.stokeCost(); }
    }
    for (let fi = 0; fi < FORKS.length; fi++) {
      const open = this.forkOpen(fi);
      for (let oi = 0; oi < 2; oi++) {
        const b = tb.querySelector(`[data-tool="f${fi}${oi}"]`);
        if (b) b.hidden = !open;
      }
    }
    for (let i = 0; i < UPG.length; i++) {
      const b = tb.querySelector(`[data-tool="u${i}"]`), c = tb.querySelector(`[data-ucost="${i}"]`);
      if (!b || !c) continue;
      const has = this.bought[i], open = this.life >= UPG[i].at;
      b.hidden = !this.shown(i);
      c.innerHTML = has ? 'owned' : open ? I.svg('spark', 11, '#fde68a') + ' ' + fmt(UPG[i].cost) : 'unlocks at ' + fmt(UPG[i].at);
      b.disabled = has || !open || this.sparks < UPG[i].cost;
    }
  };

  window.RunEngines.tap = {
    label: 'Button Clicker', icon: EMBLEM,
    goal: (d) => `Press the anvil in ${d.name}, build the combo, and strike ${fmt(TARGET)} sparks.`,
    controls: ['Click the anvil (or <kbd>Space</kbd>) to press', 'Keep pressing inside the window to stack the combo; it bleeds a step at a time, and the ceiling rises with every rung', 'Buy a rung of the ladder under the field when you can afford it', 'Pick one of two at each fork'],
    meta: (G) => [
      { k: 'gold', name: 'Cold start', icon: I.svg('spark', 16, '#fde68a'), desc: '+25 starting sparks', base: 120, max: Infinity },
      { k: 'dmg', name: 'Tempered hands', icon: I.svg('hammer', 16, '#fde68a'), desc: '+10% per press', base: 180, max: Infinity },
      { k: 'auto', name: 'Bellows boy', icon: I.svg('gear', 16, '#fde68a'), desc: '+0.2 / s from the start', base: 160, max: Infinity },
      { k: 'combo', name: 'Rhythm', icon: I.svg('anvil', 16, '#fde68a'), desc: 'combo builds 20% faster', base: 220, max: Infinity }
    ],
    create: (host, o) => new Tap(host, o)
  };
})();
