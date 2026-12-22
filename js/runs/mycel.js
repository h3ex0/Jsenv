/* Engine: Position Clicker — Mycelium.
 *
 * A small bed of cells. Pressing one plants or feeds the spore in it, and what that spore pays depends on who it
 * touches: every neighbouring spore thickens the chain, and a spore in the middle of a full bed is worth far more
 * than one in a corner. So where you press matters more than how often - a player who fills the middle first and
 * works outwards beats one who drums on the same cell.
 *
 * The ladder, the forks, the revealing ledger, the golden crate and the overdrive sink are the shared layer;
 * the bed and its chains are this game's own. */
(function () {
  'use strict';
  const { esc } = window.RunHost;
  /* the field follows the screen on a phone; these are refreshed at the top of every draw */
  let W = window.RunHost.W, H = window.RunHost.H;
  const I = window.RunIcons;
  const C = window.RunCrate;
  const UI = window.RunUI;
  const P = UI.pal('mycel');

  const TARGET = 22000;
  const N = 4;                                   // the bed is N x N cells
  const RULE = { income: 0.05, chain: 0.4, burst: 2.2, maxLevel: 12, curve: 0.7 };
  const UPG = [
    { n: 'Rich compost', d: '+40% income', cost: 40, at: 0, inc: 1.25, ic: 'loaf' },
    { n: 'Deep roots', d: '+30% income', cost: 110, at: 0, inc: 1.2, ic: 'tower' },
    { n: 'Wide hyphae', d: '+0.2 chain per neighbour', cost: 320, at: 90, chain: 0.2, ic: 'gear' },
    { n: 'Spore burst', d: 'x2 what a press pays', cost: 780, at: 390, burst: 2, ic: 'spark' },
    { n: 'Damp cellar', d: '+35% income', cost: 1400, at: 1350, inc: 1.2, ic: 'mug' },
    { n: 'Night growth', d: '+35% income', cost: 1100, at: 3000, inc: 1.2, ic: 'hourglass' },
    { n: 'Mother spore', d: 'x1.6 income', cost: 2300, at: 3300, mult: 1.35, ic: 'crown' },
    { n: 'Old log', d: '+0.2 chain per neighbour', cost: 2500, at: 3600, chain: 0.2, ic: 'anvil' }
  ];
  const FORKS = [
    { at: 0.15, a: { n: 'Thick walls', d: '+0.2 chain per neighbour', ic: 'shield', chain: 0.2 }, b: { n: 'Fast spores', d: '+50% income', ic: 'spark', inc: 1.3 } },
    { at: 0.40, a: { n: 'Compost tea', d: 'x2 what a press pays', ic: 'loaf', burst: 2 }, b: { n: 'Sun trap', d: '+45% income', ic: 'scales', inc: 1.25 } },
    { at: 0.70, a: { n: 'Elder grove', d: 'x1.7 income', ic: 'crown', inc: 1.4 }, b: { n: 'Deep bed', d: '+0.3 chain per neighbour', ic: 'guild-hall', chain: 0.3 } }
  ];
  const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : Math.floor(n).toLocaleString('en-US'));

  function Mycel(host, o) {
    this.h = host; this.d = host.d; this.lvl = o.level; this.diff = o.diff;
    this.t = 0; this.over = false; this.saveT = 0; this.pop = []; this.planted = 0;
    this.forkShown = [false, false, false]; this.crate = null; this.crateT = 12; this.crateN = 0;
    const sv = (host.engLoad && host.engLoad()) || null;
    this.nuts = sv ? sv.nuts : 0;
    this.life = sv ? sv.life : 0;
    this.cells = sv && sv.cells && sv.cells.length === N * N ? sv.cells.slice() : new Array(N * N).fill(0);
    this.bought = sv && sv.bought && sv.bought.length === UPG.length ? sv.bought.slice() : UPG.map(() => false);
    this.picks = sv && sv.picks && sv.picks.length === FORKS.length ? sv.picks.slice() : FORKS.map(() => null);
    this.presses = sv ? sv.presses : 0;
    this.stokes = sv ? (sv.stokes || 0) : 0;
    this.overShown = false;
    this.viewT = -1;
    this.view = { nuts: '0', income: '0', planted: 0, life: '0', target: '0' };
    this.target = Math.round(TARGET * this.diff);
    this.h.banner('MYCELIUM', 'press a cell to seed it: neighbours thicken the chain', '#a7f3d0');
  }
  Mycel.prototype.forkFx = function () {
    const f = { chain: 0, inc: 1, burst: 1 };
    for (let i = 0; i < FORKS.length; i++) {
      const k = this.picks[i]; if (k == null) continue;
      const o = FORKS[i][k === 0 ? 'a' : 'b'];
      if (o.chain) f.chain += o.chain;
      if (o.inc) f.inc *= o.inc;
      if (o.burst) f.burst *= o.burst;
    }
    return f;
  };
  Mycel.prototype.rungs = function () { let n = 0; for (let i = 0; i < UPG.length; i++) if (this.bought[i]) n++; return n; };
  Mycel.prototype.chainMult = function () {
    let c = RULE.chain;
    for (let i = 0; i < UPG.length; i++) if (this.bought[i] && UPG[i].chain) c += UPG[i].chain;
    return c + this.forkFx().chain;
  };
  Mycel.prototype.incMult = function () {
    let v = 1;
    for (let i = 0; i < UPG.length; i++) if (this.bought[i]) { if (UPG[i].inc) v *= UPG[i].inc; if (UPG[i].mult) v *= UPG[i].mult; }
    return v * this.forkFx().inc * (1 + 0.12 * this.stokes);
  };
  Mycel.prototype.burstMult = function () {
    let b = 1;
    for (let i = 0; i < UPG.length; i++) if (this.bought[i] && UPG[i].burst) b *= UPG[i].burst;
    return b * this.forkFx().burst;
  };
  Mycel.prototype.neighbours = function (i) {
    const r = Math.floor(i / N), c = i % N;
    let n = 0;
    if (r > 0 && this.cells[i - N] > 0) n++;
    if (r < N - 1 && this.cells[i + N] > 0) n++;
    if (c > 0 && this.cells[i - 1] > 0) n++;
    if (c < N - 1 && this.cells[i + 1] > 0) n++;
    return n;
  };
  Mycel.prototype.chain = function (i) { return 1 + this.chainMult() * this.neighbours(i); };
  Mycel.prototype.income = function () {
    let s = 0;
    /* a cell yields with the 0.7 power of its level, so the twelfth level of one spore is worth less than the
       first level of a new one: the bed is won by spreading, not by drumming on one square */
    for (let i = 0; i < N * N; i++) if (this.cells[i] > 0) s += Math.pow(this.cells[i], RULE.curve) * RULE.income * this.chain(i);
    return s * this.incMult();
  };
  Mycel.prototype.save = function () {
    if (this.h.engSave) this.h.engSave({ nuts: this.nuts, life: this.life, cells: this.cells, bought: this.bought, picks: this.picks, presses: this.presses, stokes: this.stokes });
  };
  Mycel.prototype.press = function (i) {
    if (this.over || i == null) return;
    this.presses++;
    if (this.cells[i] < RULE.maxLevel) { this.cells[i] += 1; if (this.cells[i] === 1) this.planted++; }
    const g = Math.round(this.chain(i) * RULE.burst * this.burstMult() * this.incMult());
    this.nuts += g; this.life += g;
    this.pop.push({ x: this.cellX(i % N), y: this.cellY(Math.floor(i / N)) - 10, t: 1, s: '+' + fmt(g) });
  };
  Mycel.prototype.buy = function (k) {
    if (this.over || this.bought[k]) return;
    if (this.life < UPG[k].at || this.nuts < UPG[k].cost) return;
    this.nuts -= UPG[k].cost; this.bought[k] = true; this.save();
    this.h.text(W * 0.3, 150, UPG[k].n.toUpperCase(), '#a7f3d0', 18);
  };
  Mycel.prototype.forkOpen = function (fi) { return this.picks[fi] == null && this.life >= this.target * FORKS[fi].at; };
  Mycel.prototype.pick = function (fi, oi) {
    if (this.over || this.picks[fi] != null || !this.forkOpen(fi)) return;
    this.picks[fi] = oi; this.save();
    const o = FORKS[fi][oi === 0 ? 'a' : 'b'];
    this.h.banner(o.n.toUpperCase(), o.d + ' - taken', '#a7f3d0', 3);
  };
  /* ---------- overdrive ---------- */
  Mycel.prototype.maxed = function () { return this.bought.every(Boolean); };
  Mycel.prototype.overdriveOn = function () { return this.maxed() || this.life >= this.target * 0.7; };
  Mycel.prototype.stokeCost = function () { return Math.ceil(450 * Math.pow(1.45, this.stokes)); };
  Mycel.prototype.stoke = function () {
    if (this.over || !this.overdriveOn()) return;
    const c = this.stokeCost();
    if (this.nuts < c) return;
    this.nuts -= c; this.stokes++; this.save();
    this.h.banner('FED', '+' + Math.round(12 * this.stokes) + '% income', '#a7f3d0', 2);
  };
  /* ---------- the golden crate ---------- */
  /* crates only ever land in the lane under the bed, never on a cell */
  Mycel.prototype.crateBands = function () {
    return [
      { x0: this.gx, x1: this.gx + N * this.cs, y0: this.gy + N * this.cs + 4, y1: H - 6 }
    ];
  };
  Mycel.prototype.crateDelay = function () { return (25 + Math.random() * 15) * (this.overdriveOn() ? 0.45 : 1); };
  Mycel.prototype.spawnCrate = function () {
    const s = C.size(this.h.canvas, W);
    const p = C.place(this.crateBands(), s, Math.random);
    this.crateN++;
    this.crate = { x: p.x, y: p.y, life: 4, total: 4, age: 0, gold: this.crateN % 2 === 1, s: s };
  };
  Mycel.prototype.collect = function () {
    const c = this.crate; if (!c) return;
    const rate = this.income() + this.burstMult() * 2;
    const g = Math.round(c.gold ? Math.min(15 * rate, this.target * 0.05) : Math.min(7.5 * rate, this.target * 0.04));
    this.nuts += g; this.life += g;
    this.pop.push({ x: c.x, y: c.y - 10, t: 1.2, s: '+' + fmt(g) + (c.gold ? ' income' : ' burst') });
    this.h.burst(c.x, c.y, 14, '#a7f3d0', 190);
    this.crate = null; this.crateT = this.crateDelay();
  };
  Mycel.prototype.tool = function (id) {
    if (id[0] === 'u') return this.buy(+id.slice(1));
    if (id[0] === 'f') return this.pick(+id[1], +id[2]);
    if (id === 'stoke') return this.stoke();
  };
  Mycel.prototype.UPGat = function (k) { return UPG[k].at; };
  Mycel.prototype.upCostAt = function (k) { return UPG[k].cost; };
  Mycel.prototype.cellX = function (c) { return this.gx + c * this.cs + this.cs / 2; };
  Mycel.prototype.cellY = function (r) { return this.gy + r * this.cs + this.cs / 2; };
  Mycel.prototype.cellAt = function (x, y) {
    const c = Math.floor((x - this.gx) / this.cs), r = Math.floor((y - this.gy) / this.cs);
    if (c < 0 || c >= N || r < 0 || r >= N) return -1;
    return r * N + c;
  };
  Mycel.prototype.pointer = function (type, x, y) {
    if (type !== 'down' || this.over) return;
    /* on a wide screen the rail is the buying surface, so its rows are live */
    if (this.railRows) for (let k = 0; k < this.railRows.length; k++) {
      const r = this.railRows[k];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { this.buy(r.i); return; }
    }
    if (this.crate && C.hit(this.crate, x, y, this.crate.s)) { this.collect(); return; }
    const i = this.cellAt(x, y);
    if (i >= 0) this.press(i);
  };
  Mycel.prototype.key = function (e) {
    if (e.code !== 'Space') return;
    /* the keyboard presses the fattest cell: the one with the most neighbours, or the first empty one */
    let best = -1, bestScore = -1;
    for (let i = 0; i < N * N; i++) {
      const score = this.cells[i] > 0 ? this.chain(i) * (1 + this.cells[i] * 0.02) : 0.5;
      if (score > bestScore) { bestScore = score; best = i; }
    }
    this.press(best);
  };
  Mycel.prototype.update = function (dt) {
    if (this.over) return;
    this.t += dt;
    const inc = this.income();
    if (inc > 0) { const g = inc * dt; this.nuts += g; this.life += g; }
    if (this.crate) {
      this.crate.age += dt; this.crate.life -= dt;
      if (this.crate.life <= 0) { this.crate = null; this.crateT = this.crateDelay(); }
    } else {
      this.crateT -= dt;
      if (this.crateT <= 0) this.spawnCrate();
    }
    for (let fi = 0; fi < FORKS.length; fi++) {
      if (!this.forkShown[fi] && this.forkOpen(fi)) {
        this.forkShown[fi] = true;
        const f = FORKS[fi];
        this.h.banner('A FORK IN THE BED', 'pick one under the field: ' + f.a.n + ' or ' + f.b.n, '#fbbf24', 2);
      }
    }
    if (!this.overShown && this.overdriveOn()) {
      this.overShown = true;
      this.h.banner('OVERDRIVE', 'the bed is grown out: Feed it under the field', '#fbbf24', 3);
    }
    for (const p of this.pop) { p.t -= dt * 1.4; p.y -= dt * 45; }
    this.pop = this.pop.filter((p) => p.t > 0);
    this.saveT += dt;
    if (this.saveT > 2) { this.saveT = 0; this.save(); }
    /* the header reads a snapshot taken ten times a second, so the figures step instead of shivering */
    if (this.t - this.viewT > 0.1) { this.viewT = this.t; this.view = { nuts: fmt(this.nuts), income: fmt(this.income()), planted: this.planted, life: fmt(this.life), target: fmt(this.target) }; }
    if (this.life >= this.target) this.end();
  };
  Mycel.prototype.end = function () {
    this.over = true;
    this.h.banner('THE BED IS FULL', '', '#a7f3d0');
    const fk = this.picks.filter((p) => p != null).length;
    setTimeout(() => this.h.finish({
      win: true, score: Math.round(this.life / 8) + this.presses,
      sub: fmt(this.life) + ' nutrients drawn.',
      lines: [['Nutrients', fmt(this.life)], ['Presses', this.presses], ['Cells seeded', this.planted + ' / ' + (N * N)],
        ['Per second', fmt(this.income())], ['Upgrades', this.bought.filter(Boolean).length + ' / ' + UPG.length],
        ['Forks taken', fk + ' / ' + FORKS.length], ['Time', Math.round(this.t) + 's']]
    }), 1300);
  };

  /* ---------- what the ladder shows ---------- */
  Mycel.prototype.nextIdx = function () {
    let open = -1, soon = -1, soonAt = Infinity;
    for (let k = 0; k < UPG.length; k++) {
      if (this.bought[k]) continue;
      if (this.life >= UPG[k].at) { if (open < 0 || UPG[k].cost < UPG[open].cost) open = k; }
      else if (UPG[k].at < soonAt) { soonAt = UPG[k].at; soon = k; }
    }
    return open >= 0 ? open : soon;
  };
  Mycel.prototype.queue = function () {
    const q = [];
    for (let k = 0; k < UPG.length; k++) if (!this.bought[k] && this.life < UPG[k].at) q.push(k);
    q.sort((a, b) => UPG[a].at - UPG[b].at);
    return q;
  };
  Mycel.prototype.shown = function (k) {
    if (this.bought[k]) return true;
    if (this.life >= UPG[k].at) return true;
    return this.queue().indexOf(k) < 2;
  };

  Mycel.prototype.draw = function (ctx) {
    if (window.RunHost.field) { const f = window.RunHost.field(); W = f.w; H = f.h; }
    const h = this.h;
    h.drawBg(0.62, false, 3);
    ctx.fillStyle = P.wash; ctx.fillRect(0, 0, W, H);
    const wideM0 = ((this.h.canvas.getBoundingClientRect().width) || 960) >= 620;
    /* the bed leaves a lane under itself so a crate always has somewhere to land that is not a cell */
    this.lane = wideM0 ? 46 : 64;
    this.cs = Math.min(wideM0 ? W * 0.12 : W * 0.21, (H - 236 - this.lane) / N);
    const wideM = ((this.h.canvas.getBoundingClientRect().width) || 960) >= 620;
    this.gx = Math.round(UI.playW(W, wideM) / 2 - (N * this.cs) / 2);
    this.gy = 214;
    /* a crate can never sit on a cell: if a relayout moved the bed under one, it is nudged into the lane */
    if (this.crate) {
      const half = this.crate.s * 0.62;
      const laneY = this.gy + N * this.cs + 4 + half;
      if (this.crate.y < laneY) this.crate.y = laneY;
      const x0 = this.gx + half, x1 = this.gx + N * this.cs - half;
      if (x1 > x0) { if (this.crate.x < x0) this.crate.x = x0; if (this.crate.x > x1) this.crate.x = x1; }
      C.keep(this.crate, W, H, 0);
    }
    const bw = N * this.cs;
    /* the bed */
    ctx.save();
    ctx.fillStyle = 'rgba(6,20,14,.55)';
    if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(this.gx - 8, this.gy - 8, bw + 16, bw + 16, 14); ctx.fill(); }
    else ctx.fillRect(this.gx - 8, this.gy - 8, bw + 16, bw + 16);
    ctx.restore();
    for (let i = 0; i < N * N; i++) {
      const c = i % N, r = Math.floor(i / N);
      const x = this.gx + c * this.cs, y = this.gy + r * this.cs;
      const lvl = this.cells[i];
      const ch = lvl > 0 ? this.chain(i) : 0;
      ctx.save();
      ctx.fillStyle = lvl > 0 ? 'rgba(74,222,128,' + Math.min(0.85, 0.18 + 0.12 * lvl) + ')' : 'rgba(148,163,184,.12)';
      ctx.strokeStyle = lvl > 0 ? 'rgba(167,243,208,.85)' : 'rgba(148,163,184,.35)';
      ctx.lineWidth = lvl > 0 ? 2.5 : 1.5;
      ctx.beginPath();
      const pad = this.cs * 0.06;
      if (ctx.roundRect) ctx.roundRect(x + pad, y + pad, this.cs - pad * 2, this.cs - pad * 2, this.cs * 0.16);
      else ctx.rect(x + pad, y + pad, this.cs - pad * 2, this.cs - pad * 2);
      ctx.fill(); ctx.stroke();
      ctx.restore();
      if (lvl > 0) {
        I.draw(ctx, 'spark', x + this.cs / 2, y + this.cs / 2 - this.cs * 0.10, this.cs * 0.34, '#052e16', 2.6);
        h.label(String(lvl), x + this.cs / 2, y + this.cs / 2 + this.cs * 0.22, Math.max(11, this.cs * 0.2), '#ecfdf5', 'center');
        if (this.neighbours(i) > 0) h.label('x' + ch.toFixed(1), x + this.cs - this.cs * 0.1, y + this.cs * 0.14, Math.max(8, this.cs * 0.12), '#a7f3d0', 'right');
      }
    }
    if (this.maxed()) {
      const pulse = 0.4 + 0.3 * Math.sin(this.t * 6);
      ctx.save();
      ctx.strokeStyle = 'rgba(167,243,208,' + pulse.toFixed(2) + ')'; ctx.lineWidth = 3;
      if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(this.gx - 12, this.gy - 12, bw + 24, bw + 24, 18); ctx.stroke(); }
      ctx.restore();
    }
    for (const p of this.pop) { ctx.globalAlpha = Math.max(0, p.t); h.label(p.s, p.x, p.y, 15, '#a7f3d0', 'center'); ctx.globalAlpha = 1; }
    /* the captions sit above the bed: under it they ran into the field's bottom edge on a phone */
    if (this.overdriveOn()) h.label('OVERDRIVE' + (this.stokes ? '  x' + this.stokes : ''), this.gx + bw, this.gy - 18, 12, '#a7f3d0', 'right');
    /* the rail: every rung, in the order they open, with no scrolling and no re-ordering */
    this.railRows = [];
    const showRail = ((this.h.canvas.getBoundingClientRect().width) || 960) >= 620;
    const lx = W * 0.58, lw = W - lx - 16;
    const forkOpen = FORKS.some((f, fi) => this.forkOpen(fi));
    const railTop = 66, railH = H - railTop - (forkOpen ? 54 : 16);
    if (showRail) { ctx.fillStyle = P.rail; ctx.fillRect(lx, railTop, lw, railH); }
    const gap = 5;
    const rowH = Math.max(28, (railH - 14 - gap * (UPG.length - 1)) / UPG.length);
    for (let i = 0; i < (showRail ? UPG.length : 0); i++) {
      const y = railTop + 7 + i * (rowH + gap);
      this.railRows.push({ i: i, x: lx + 6, y: y, w: lw - 12, h: rowH });
      const has = this.bought[i], open = this.life >= UPG[i].at;
      UI.row(ctx, h, lx + 6, y, lw - 12, rowH, {
        p: P, name: UPG[i].n, sub: UPG[i].d, icon: UPG[i].ic,
        state: has ? 'owned' : open ? 'open' : 'locked',
        price: fmt(UPG[i].cost), unlock: fmt(UPG[i].at), prog: this.nuts / UPG[i].cost
      });
    }
    for (let fi = 0; showRail && fi < FORKS.length; fi++) {
      if (!this.forkOpen(fi)) continue;
      const f = FORKS[fi];
      ctx.fillStyle = 'rgba(245,181,61,.16)'; ctx.fillRect(lx + 6, H - 42, lw - 12, 26);
      ctx.strokeStyle = P.accent; ctx.lineWidth = 1; ctx.strokeRect(lx + 6, H - 42, lw - 12, 26);
      h.label('FORK', lx + 14, H - 29, 10, P.accent, 'left');
      /* the chip only ever draws inside the rail, and the names shrink to fit it rather than run past it */
      const ftxt = f.a.n + '  or  ' + f.b.n, favail = Math.max(40, lw - 74);
      const fsize = Math.max(8, Math.min(10, favail / Math.max(1, ftxt.length * 0.58)));
      h.label(ftxt, lx + 46 + (lw - 56) / 2, H - 29, fsize, P.text, 'center');
      break;
    }
    if (this.crate) C.draw(ctx, this.crate, this.crate.s, this.crate.gold);
    /* the counter second, under the press target */
    const cw = W * 0.54 - 14;
    UI.counter(ctx, {
      p: P, x: 14, y: 66, w: cw, h: 108, size: 34,
      value: this.view.nuts, unit: 'NUTRIENTS',
      chips: [{ t: this.view.income + ' / s' }, { t: this.view.planted + ' / 16 seeded' }],
      prog: Math.min(1, this.life / this.target), note: this.view.life + ' of ' + this.view.target + ' drawn'
    });
  };


  Mycel.prototype.toolbarHTML = function () {
    const cards = UPG.map((u, i) => UI.card({
      id: 'u' + i, name: u.n, sub: u.d, icon: I.svg(u.ic, 13, 'currentColor'),
      state: this.bought[i] ? 'owned' : this.life >= u.at ? 'open' : 'locked',
      price: fmt(u.cost), unlock: fmt(u.at), prog: this.nuts / u.cost
    })).join('');
    const forks = FORKS.map((f, fi) => ['a', 'b'].map((k, oi) =>
      `<button class="tb-card row can" data-tool="f${fi}${oi}" data-fork="${fi}" hidden><span class="r-name">${I.svg(f[k].ic, 13, 'currentColor')} ${esc(f[k].n)}</span><span class="r-sub">${esc(f[k].d)}</span><span class="r-price">pick</span></button>`).join('')).join('');
    const sink = `<button class="tb-card row" data-tool="stoke" hidden><span class="r-name">${I.svg('spark', 13, 'currentColor')} Feed the bed</span><span class="r-sub">+12% income</span><span class="r-price" data-stokecost></span></button>`;
    return `<div class="tb-group rows" style="--acc:${P.accent}">${forks}${sink}${cards}</div>`;
  };
  Mycel.prototype.toolbarUpdate = function (tb) {
    const sb = tb.querySelector('[data-tool="stoke"]'), sc = tb.querySelector('[data-stokecost]');
    if (sb) {
      const on = this.overdriveOn();
      sb.hidden = !on;
      if (on) { sc.textContent = fmt(this.stokeCost()); sb.classList.toggle('can', this.nuts >= this.stokeCost()); sb.disabled = this.nuts < this.stokeCost(); }
    }
    for (let fi = 0; fi < FORKS.length; fi++) {
      const open = this.forkOpen(fi);
      for (let oi = 0; oi < 2; oi++) {
        const b = tb.querySelector(`[data-tool="f${fi}${oi}"]`);
        if (b) b.hidden = !open;
      }
    }
    for (let i = 0; i < UPG.length; i++) {
      const b = tb.querySelector(`[data-tool="u${i}"]`);
      if (!b) continue;
      const has = this.bought[i], open = this.life >= UPG[i].at, can = open && this.nuts >= UPG[i].cost;
      b.classList.toggle('owned', has);
      b.classList.toggle('locked', !has && !open);
      b.classList.toggle('can', can && !has);
      const price = b.querySelector('.r-price');
      if (price) price.textContent = has ? 'OWNED' : open ? fmt(UPG[i].cost) : 'unlocks at ' + fmt(UPG[i].at);
      const sub = b.querySelector('.r-sub');
      if (sub) sub.textContent = has ? 'owned' : UPG[i].d;
      b.disabled = has || !open || this.nuts < UPG[i].cost;
    }
  };

  const EMBLEM = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3c4.4 0 8 2.6 8 5.6 0 1-.8 1.6-2 1.6H6c-1.2 0-2-.6-2-1.6C4 5.6 7.6 3 12 3z" fill="#4ade80"/><path d="M9.6 10.2h4.8v5.2c0 1.6-.9 2.6-2.4 2.6s-2.4-1-2.4-2.6z" fill="#e2e8f0"/><path d="M3 19.4c3-1.6 6-1.6 9 0s6 1.6 9 0" fill="none" stroke="#a7f3d0" stroke-width="1.4" stroke-linecap="round"/></svg>';
  window.RunEngines.mycel = {
    label: 'Position Clicker', icon: EMBLEM,
    goal: (d) => `Seed the bed in ${d.name}, chain the spores so their neighbours pay, and draw ${fmt(TARGET)} nutrients.`,
    controls: ['Click a cell to seed it, or to feed the spore already there', 'A spore pays more for every neighbour it touches, so the middle of the bed beats a corner', 'The bed pays every second on its own; pressing adds to it', 'Buy a rung of the bed under the field when you can afford it'],
    meta: (G) => [
      { k: 'gold', name: 'Spore jar', icon: I.svg('loaf', 16, '#a7f3d0'), desc: '+40 starting nutrients', base: 120, max: Infinity },
      { k: 'click', name: 'Thick walls', icon: I.svg('shield', 16, '#a7f3d0'), desc: '+0.1 chain per neighbour', base: 200, max: Infinity },
      { k: 'rate', name: 'Damp corner', icon: I.svg('gear', 16, '#a7f3d0'), desc: '+10% income', base: 180, max: Infinity },
      { k: 'keep', name: 'Old log', icon: I.svg('tower', 16, '#a7f3d0'), desc: 'keeps 25% of your nutrients between runs', base: 250, max: Infinity }
    ],
    create: (host, o) => new Mycel(host, o)
  };
})();
