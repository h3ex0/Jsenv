/* Engine: Push-Your-Luck Clicker — Kiln.
 *
 * Every press stokes the batch: heat climbs, and so does what the batch is worth when you take it. Banking pays
 * the batch and starts a fresh one. Pressing on is a bet, because the crack chance rises with the heat, and a
 * cracked batch pays nothing at all. The number under the gauge is the honest odds, so the decision is the
 * player's and never a surprise.
 *
 * The ladder, the forks, the revealing ledger, the golden crate and the overdrive sink are the same layer the
 * other clickers use; only the press mechanic is this game's own. */
(function () {
  'use strict';
  const { esc } = window.RunHost;
  /* the field follows the screen on a phone; these are refreshed at the top of every draw */
  let W = window.RunHost.W, H = window.RunHost.H;
  const I = window.RunIcons;
  const C = window.RunCrate;
  const UI = window.RunUI;
  const P = UI.pal('kiln');

  const TARGET = 5000;
  /* crack: chance per press at heat h = crack * h^1.9, capped. bank: value of a batch at heat h. */
  const RULE = { crack: 0.0075, cap: 0.92, bank: 1.15 };
  const UPG = [
    { n: 'Taller kiln', d: '+1 heat per press', cost: 40, at: 0, heat: 1, ic: 'tower' },
    { n: 'Sifted clay', d: '+35% batch value', cost: 110, at: 0, val: 1.35, ic: 'scales' },
    { n: 'Draught door', d: '-15% crack chance', cost: 300, at: 90, resist: 0.15, ic: 'gear' },
    { n: 'Salt glaze', d: '+50% batch value', cost: 780, at: 390, val: 1.5, ic: 'crown' },
    { n: 'Second chamber', d: '+1 heat per press', cost: 1400, at: 1350, heat: 1, ic: 'guild-hall' },
    { n: 'Guild kiln', d: '-25% crack chance', cost: 1100, at: 3000, resist: 0.25, ic: 'shield' },
    { n: 'Royal commission', d: 'x2 batch value', cost: 2300, at: 3300, mult: 2, ic: 'mug' },
    { n: 'Master potter', d: '+60% batch value', cost: 2500, at: 3600, val: 1.6, ic: 'sword' }
  ];
  const FORKS = [
    { at: 0.15, a: { n: 'Steady hands', d: '-25% crack chance', ic: 'shield', resist: 0.25 }, b: { n: 'Hotter fire', d: '+1 heat per press', ic: 'spark', heat: 1 } },
    { at: 0.40, a: { n: 'Deep shelves', d: '+40% batch value', ic: 'anvil', val: 1.4 }, b: { n: 'Dry wood', d: 'banking keeps 20% of the heat', ic: 'hourglass', keep: 0.2 } },
    { at: 0.70, a: { n: "Master's mark", d: '+60% batch value', ic: 'crown', val: 1.6 }, b: { n: 'Guild buyer', d: 'cracked batches pay 40%', ic: 'die', crackPay: 0.4 } }
  ];
  const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : Math.floor(n).toLocaleString('en-US'));

  function Kiln(host, o) {
    this.h = host; this.d = host.d; this.lvl = o.level; this.diff = o.diff;
    this.t = 0; this.over = false; this.heat = 0; this.saveT = 0; this.pop = []; this.cracks = 0;
    this.forkShown = [false, false, false]; this.crate = null; this.crateT = 12; this.crateN = 0;
    const sv = (host.engLoad && host.engLoad()) || null;
    this.pots = sv ? sv.pots : 0;
    this.life = sv ? sv.life : 0;
    this.bought = sv && sv.bought && sv.bought.length === UPG.length ? sv.bought.slice() : UPG.map(() => false);
    this.picks = sv && sv.picks && sv.picks.length === FORKS.length ? sv.picks.slice() : FORKS.map(() => null);
    this.presses = sv ? sv.presses : 0;
    this.banks = sv ? sv.banks : 0;
    this.stokes = sv ? (sv.stokes || 0) : 0;
    this.overShown = false;
    this.viewT = -1;
    this.view = { pots: '0', batch: '0', risk: '0', life: '0', target: '0' };
    this.target = Math.round(TARGET * this.diff);
    this.h.banner('KILN', 'press to stoke the batch, bank before it cracks', '#fdba74');
  }
  Kiln.prototype.forkFx = function () {
    const f = { resist: 0, heat: 0, val: 1, keep: 0, crackPay: 0 };
    for (let i = 0; i < FORKS.length; i++) {
      const k = this.picks[i]; if (k == null) continue;
      const o = FORKS[i][k === 0 ? 'a' : 'b'];
      if (o.resist) f.resist += o.resist;
      if (o.heat) f.heat += o.heat;
      if (o.val) f.val *= o.val;
      if (o.keep) f.keep += o.keep;
      if (o.crackPay) f.crackPay += o.crackPay;
    }
    return f;
  };
  Kiln.prototype.rungs = function () { let n = 0; for (let i = 0; i < UPG.length; i++) if (this.bought[i]) n++; return n; };
  Kiln.prototype.heatGain = function () {
    let g = 1;
    for (let i = 0; i < UPG.length; i++) if (this.bought[i] && UPG[i].heat) g += UPG[i].heat;
    return g + this.forkFx().heat;
  };
  Kiln.prototype.valueMult = function () {
    let v = 1;
    for (let i = 0; i < UPG.length; i++) if (this.bought[i]) { if (UPG[i].val) v *= UPG[i].val; if (UPG[i].mult) v *= UPG[i].mult; }
    return v * this.forkFx().val * (1 + 0.12 * this.stokes);
  };
  Kiln.prototype.resist = function () {
    let r = 0;
    for (let i = 0; i < UPG.length; i++) if (this.bought[i] && UPG[i].resist) r += UPG[i].resist;
    return Math.min(0.75, r + this.forkFx().resist);
  };
  Kiln.prototype.batch = function () { return this.heat <= 0 ? 0 : Math.round(Math.pow(this.heat, 1.7) * RULE.bank * this.valueMult()); };
  Kiln.prototype.risk = function () { return Math.min(RULE.cap, RULE.crack * Math.pow(this.heat + 1, 1.9)) * (1 - this.resist()); };
  Kiln.prototype.save = function () {
    if (this.h.engSave) this.h.engSave({ pots: this.pots, life: this.life, bought: this.bought, picks: this.picks, presses: this.presses, banks: this.banks, stokes: this.stokes });
  };
  Kiln.prototype.press = function () {
    if (this.over) return;
    this.presses++;
    this.heat += this.heatGain();
    if (Math.random() < this.risk()) {
      /* cracked: the batch is lost, and the field says so */
      const lost = this.batch();
      const pay = Math.round(lost * this.forkFx().crackPay);
      if (pay > 0) { this.pots += pay; this.life += pay; }
      this.cracks++;
      this.heat = 0;
      this.h.banner('CRACKED', pay > 0 ? 'the guild buyer takes the shards: +' + fmt(pay) : 'the batch is lost', '#f87171', 3);
      this.h.shake(6);
      return;
    }
    this.pop.push({ x: this.cx + (Math.random() - 0.5) * 80, y: this.cy - 30, t: 1, s: '+' + fmt(this.batch()) });
  };
  Kiln.prototype.bank = function () {
    if (this.over || this.heat <= 0) return;
    const v = this.batch();
    this.pots += v; this.life += v; this.banks++;
    this.h.text(this.cx, this.cy - 50, '+' + fmt(v) + ' BATCHED', '#fde68a', 18);
    const keep = this.forkFx().keep;
    this.heat = keep > 0 ? Math.floor(this.heat * keep) : 0;
    this.save();
  };
  Kiln.prototype.buy = function (i) {
    if (this.over || this.bought[i]) return;
    if (this.life < UPG[i].at || this.pots < UPG[i].cost) return;
    this.pots -= UPG[i].cost; this.bought[i] = true; this.save();
    this.h.text(this.cx, this.cy - 70, UPG[i].n.toUpperCase(), '#fde68a', 18);
  };
  Kiln.prototype.forkOpen = function (fi) { return this.picks[fi] == null && this.life >= this.target * FORKS[fi].at; };
  Kiln.prototype.pick = function (fi, oi) {
    if (this.over || this.picks[fi] != null || !this.forkOpen(fi)) return;
    this.picks[fi] = oi; this.save();
    const o = FORKS[fi][oi === 0 ? 'a' : 'b'];
    this.h.banner(o.n.toUpperCase(), o.d + ' - taken', '#fde68a', 3);
  };
  /* ---------- overdrive ---------- */
  Kiln.prototype.maxed = function () { return this.bought.every(Boolean); };
  Kiln.prototype.overdriveOn = function () { return this.maxed() || this.life >= this.target * 0.85; };
  Kiln.prototype.stokeCost = function () { return Math.ceil(500 * Math.pow(1.5, this.stokes)); };
  Kiln.prototype.stoke = function () {
    if (this.over || !this.overdriveOn()) return;
    const c = this.stokeCost();
    if (this.pots < c) return;
    this.pots -= c; this.stokes++; this.save();
    this.h.banner('STOKED', '+' + Math.round(12 * this.stokes) + '% batch value', '#fde68a', 2);
  };
  /* ---------- the golden crate ---------- */
  Kiln.prototype.crateBands = function () {
    return [
      { x0: 12, x1: W * 0.56, y0: this.cy + this.cr + 4, y1: H - 8 },
      { x0: 12, x1: Math.max(60, this.cx - this.cr - 4), y0: 200, y1: H - 8 },
      { x0: 12, x1: W * 0.56, y0: 62, y1: Math.max(96, this.cy - this.cr - 4) }
    ];
  };
  Kiln.prototype.crateDelay = function () { return (25 + Math.random() * 15) * (this.overdriveOn() ? 0.45 : 1); };
  Kiln.prototype.spawnCrate = function () {
    const s = C.size(this.h.canvas, W);
    const p = C.place(this.crateBands(), s, Math.random);
    this.crateN++;
    this.crate = { x: p.x, y: p.y, life: 4, total: 4, age: 0, gold: this.crateN % 2 === 1, s: s };
  };
  Kiln.prototype.collect = function () {
    const c = this.crate; if (!c) return;
    const rate = (this.batch() / Math.max(1, 4)) + this.valueMult() * 3;
    const g = Math.round(c.gold ? Math.min(15 * rate, this.target * 0.05) : Math.min(7.5 * rate, this.target * 0.04));
    this.pots += g; this.life += g;
    this.pop.push({ x: c.x, y: c.y - 10, t: 1.2, s: '+' + fmt(g) + (c.gold ? ' batch' : ' burst') });
    this.h.burst(c.x, c.y, 14, '#fde68a', 190);
    this.crate = null; this.crateT = this.crateDelay();
  };
  Kiln.prototype.tool = function (id) {
    if (id[0] === 'u') return this.buy(+id.slice(1));
    if (id[0] === 'f') return this.pick(+id[1], +id[2]);
    if (id === 'stoke') return this.stoke();
  };
  Kiln.prototype.UPGat = function (i) { return UPG[i].at; };
  Kiln.prototype.upCostAt = function (i) { return UPG[i].cost; };
  /* the bank button sits directly under the kiln, inside the same thumb reach as STOKE */
  Kiln.prototype.bankRect = function () { const w = Math.min(W * 0.34, 240), h = this.bankH || Math.max(44, Math.min(56, H * 0.10)); return { x: Math.round(this.cx - w / 2), y: Math.round(Math.min(this.cy + this.cr * 0.95 + 30, H - 6 - h)), w: w, h: h }; };
  Kiln.prototype.pointer = function (type, x, y) {
    if (type !== 'down' || this.over) return;
    /* on a wide screen the rail is the buying surface, so its rows are live */
    if (this.railRows) for (let k = 0; k < this.railRows.length; k++) {
      const r = this.railRows[k];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { this.buy(r.i); return; }
    }
    if (this.crate && C.hit(this.crate, x, y, this.crate.s)) { this.collect(); return; }
    const b = this.bankRect();
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) { this.bank(); return; }
    if (Math.hypot(x - this.cx, y - this.cy) <= this.cr) this.press();
  };
  Kiln.prototype.key = function (e) {
    if (e.code === 'Space') { this.press(); return; }
    if (e.code === 'Enter' || e.code === 'KeyB') { this.bank(); return; }
    return false;
  };
  Kiln.prototype.update = function (dt) {
    if (this.over) return;
    this.t += dt;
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
        this.h.banner('A FORK IN THE KILN', 'pick one under the field: ' + f.a.n + ' or ' + f.b.n, '#fbbf24', 2);
      }
    }
    if (!this.overShown && this.overdriveOn()) {
      this.overShown = true;
      this.h.banner('OVERDRIVE', 'the kiln is built out: Stoke it under the field', '#fbbf24', 3);
    }
    for (const p of this.pop) { p.t -= dt * 1.4; p.y -= dt * 45; }
    this.pop = this.pop.filter((p) => p.t > 0);
    this.saveT += dt;
    if (this.saveT > 2) { this.saveT = 0; this.save(); }
    /* the header reads a snapshot taken ten times a second, so the figures step instead of shivering */
    if (this.t - this.viewT > 0.1) { this.viewT = this.t; this.view = { pots: fmt(this.pots), batch: fmt(this.batch()), risk: Math.round(this.risk() * 100), life: fmt(this.life), target: fmt(this.target) }; }
    if (this.life >= this.target) this.end();
  };
  Kiln.prototype.end = function () {
    this.over = true;
    this.h.banner('THE KILN HOLDS', '', '#fde68a');
    const fk = this.picks.filter((p) => p != null).length;
    setTimeout(() => this.h.finish({
      win: true, score: Math.round(this.life / 8) + this.presses,
      sub: fmt(this.life) + ' pots fired.',
      lines: [['Pots fired', fmt(this.life)], ['Presses', this.presses], ['Batches banked', this.banks], ['Cracked', this.cracks],
        ['Upgrades', this.bought.filter(Boolean).length + ' / ' + UPG.length], ['Forks taken', fk + ' / ' + FORKS.length], ['Time', Math.round(this.t) + 's']]
    }), 1300);
  };

  /* ---------- what the ladder shows ---------- */
  Kiln.prototype.nextIdx = function () {
    let open = -1, soon = -1, soonAt = Infinity;
    for (let i = 0; i < UPG.length; i++) {
      if (this.bought[i]) continue;
      if (this.life >= UPG[i].at) { if (open < 0 || UPG[i].cost < UPG[open].cost) open = i; }
      else if (UPG[i].at < soonAt) { soonAt = UPG[i].at; soon = i; }
    }
    return open >= 0 ? open : soon;
  };
  Kiln.prototype.queue = function () {
    const q = [];
    for (let i = 0; i < UPG.length; i++) if (!this.bought[i] && this.life < UPG[i].at) q.push(i);
    q.sort((a, b) => UPG[a].at - UPG[b].at);
    return q;
  };
  Kiln.prototype.shown = function (i) {
    if (this.bought[i]) return true;
    if (this.life >= UPG[i].at) return true;
    return this.queue().indexOf(i) < 2;
  };

  Kiln.prototype.draw = function (ctx) {
    if (window.RunHost.field) { const f = window.RunHost.field(); W = f.w; H = f.h; }
    const h = this.h;
    h.drawBg(0.6, false, 3);
    ctx.fillStyle = P.wash; ctx.fillRect(0, 0, W, H);
    const wideK = ((this.h.canvas.getBoundingClientRect().width) || 960) >= 620;
    this.cx = Math.round(UI.playW(W, wideK) / 2);
    this.cr = Math.min(wideK ? W * 0.13 : W * 0.21, H * 0.24, (H - (wideK ? 308 : 340)) / 2.4);
    /* the kiln and the BANK button under it are one block, centred together in the room below the card,
       so BANK stays in the same thumb reach and never hangs off the bottom of a short field */
    this.bankH = Math.max(44, Math.min(56, H * 0.10));
    const kTop = UI.targetTop(), kAvail = Math.max(80, H - 8 - kTop);
    this.cy = Math.max(kTop + this.cr * 1.25,
      Math.round(kTop + (kAvail - (this.cr * 2.15 + 30 + this.bankH)) / 2 + this.cr * 1.25));
    /* the kiln: a domed oven with a mouth that runs hotter as the batch climbs */
    const heatK = Math.min(1, this.heat / 24);
    ctx.save();
    ctx.fillStyle = '#3f2a1a';
    ctx.beginPath();
    ctx.moveTo(this.cx - this.cr, this.cy + this.cr * 0.9);
    ctx.lineTo(this.cx - this.cr, this.cy - this.cr * 0.1);
    ctx.quadraticCurveTo(this.cx, this.cy - this.cr * 1.25, this.cx + this.cr, this.cy - this.cr * 0.1);
    ctx.lineTo(this.cx + this.cr, this.cy + this.cr * 0.9);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 3; ctx.stroke();
    const g = ctx.createRadialGradient(this.cx, this.cy + this.cr * 0.3, 4, this.cx, this.cy + this.cr * 0.3, this.cr * 0.7);
    g.addColorStop(0, 'rgba(254,240,138,' + (0.55 + 0.45 * heatK) + ')');
    g.addColorStop(1, 'rgba(220,38,38,' + (0.35 + 0.55 * heatK) + ')');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(this.cx, this.cy + this.cr * 0.35, this.cr * 0.62, this.cr * 0.55, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (this.maxed()) {
      const pulse = 0.45 + 0.35 * Math.sin(this.t * 6);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,247,237,' + pulse.toFixed(2) + ')'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(this.cx, this.cy + this.cr * 0.35, this.cr * 0.74, this.cr * 0.66, 0, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 14; i++) {
        const ph = ((this.t * 0.5) + i / 14) % 1;
        const x = this.cx + Math.cos(i * 2.1) * this.cr * 0.7;
        const y = this.cy - ph * this.cr * 1.8;
        ctx.globalAlpha = (1 - ph) * 0.8; ctx.fillStyle = i % 2 ? '#fde68a' : '#fb923c';
        ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    h.label('STOKE', this.cx, this.cy + this.cr * 0.95, 13, '#fde68a', 'center');
    /* the heat gauge sits under the counter card, where nothing can collide with it */
    const gx = 14, gy = 196, gw = W * 0.54 - 14, gh = 10;
    const r = Math.round(this.risk() * 100);
    h.bar(gx, gy, gw, gh, Math.min(1, this.heat / 30), '#7c2d12', '#f59e0b', '');
    h.label('HEAT ' + Math.floor(this.heat) + ' / 30', gx, gy + 24, 12, '#fdba74', 'left');
    h.label(r + '% crack next', gx + gw, gy + 24, 12, r > 45 ? '#f87171' : r > 20 ? '#fbbf24' : '#86efac', 'right');
    /* the bank button */
    const b = this.bankRect();
    ctx.save();
    ctx.fillStyle = this.heat > 0 ? 'rgba(253,230,138,.92)' : 'rgba(120,113,108,.5)';
    const rad = Math.min(20, b.h * 0.35);
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(b.x, b.y, b.w, b.h, rad); else ctx.rect(b.x, b.y, b.w, b.h);
    ctx.fill(); ctx.strokeStyle = 'rgba(69,26,3,.7)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
    h.label('BANK ' + fmt(this.batch()), b.x + b.w / 2, b.y + b.h / 2, Math.max(14, b.h * 0.34), this.heat > 0 ? '#451a03' : 'rgba(255,255,255,.55)', 'center');
    for (const p of this.pop) { ctx.globalAlpha = Math.max(0, p.t); h.label(p.s, p.x, p.y, 15, '#fde68a', 'center'); ctx.globalAlpha = 1; }
    if (this.overdriveOn()) h.label('OVERDRIVE' + (this.stokes ? '  x' + this.stokes : ''), this.cx, this.cy - this.cr * 1.3, 13, '#fdba74', 'center');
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
        price: fmt(UPG[i].cost), unlock: fmt(UPG[i].at), prog: this.pots / UPG[i].cost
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
      value: this.view.pots, unit: 'POTS',
      chips: [{ t: 'BATCH ' + this.view.batch }, { t: 'NEXT ' + this.view.risk + ' CRACK' }],
      prog: Math.min(1, this.life / this.target), note: this.view.life + ' of ' + this.view.target + ' fired'
    });
  };


  Kiln.prototype.toolbarHTML = function () {
    const cards = UPG.map((u, i) => UI.card({
      id: 'u' + i, name: u.n, sub: u.d, icon: I.svg(u.ic, 13, 'currentColor'),
      state: this.bought[i] ? 'owned' : this.life >= u.at ? 'open' : 'locked',
      price: fmt(u.cost), unlock: fmt(u.at), prog: this.pots / u.cost
    })).join('');
    const forks = FORKS.map((f, fi) => ['a', 'b'].map((k, oi) =>
      `<button class="tb-card row can" data-tool="f${fi}${oi}" data-fork="${fi}" hidden><span class="r-name">${I.svg(f[k].ic, 13, 'currentColor')} ${esc(f[k].n)}</span><span class="r-sub">${esc(f[k].d)}</span><span class="r-price">pick</span></button>`).join('')).join('');
    const sink = `<button class="tb-card row" data-tool="stoke" hidden><span class="r-name">${I.svg('spark', 13, 'currentColor')} Stoke the fire</span><span class="r-sub">+12% batch value</span><span class="r-price" data-stokecost></span></button>`;
    return `<div class="tb-group rows" style="--acc:${P.accent}">${forks}${sink}${cards}</div>`;
  };
  Kiln.prototype.toolbarUpdate = function (tb) {
    const sb = tb.querySelector('[data-tool="stoke"]'), sc = tb.querySelector('[data-stokecost]');
    if (sb) {
      const on = this.overdriveOn();
      sb.hidden = !on;
      if (on) { sc.textContent = fmt(this.stokeCost()); sb.classList.toggle('can', this.pots >= this.stokeCost()); sb.disabled = this.pots < this.stokeCost(); }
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
      const has = this.bought[i], open = this.life >= UPG[i].at, can = open && this.pots >= UPG[i].cost;
      b.classList.toggle('owned', has);
      b.classList.toggle('locked', !has && !open);
      b.classList.toggle('can', can && !has);
      const price = b.querySelector('.r-price');
      if (price) price.textContent = has ? 'OWNED' : open ? fmt(UPG[i].cost) : 'unlocks at ' + fmt(UPG[i].at);
      const sub = b.querySelector('.r-sub');
      if (sub) sub.textContent = has ? 'owned' : UPG[i].d;
      b.disabled = has || !open || this.pots < UPG[i].cost;
    }
  };

  const EMBLEM = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5.5 11c0-4 2.9-7 6.5-7s6.5 3 6.5 7v5.2c0 2.1-2.9 3.6-6.5 3.6s-6.5-1.5-6.5-3.6V11z" fill="#b45309"/><path d="M9 11.6c0-1.4 1.3-2.2 1.3-3.6 1.4 1.1 2.9 2.2 2.9 3.9 0 1.4-1 2.3-2.1 2.3S9 13 9 11.6z" fill="#fb923c"/><rect x="4" y="8.2" width="16" height="1.6" rx=".8" fill="#7c2d12"/></svg>';
  window.RunEngines.kiln = {
    label: 'Push Your Luck', icon: EMBLEM,
    goal: (d) => `Stoke the batch in ${d.name}, bank it before the crack chance bites, and fire ${fmt(TARGET)} pots.`,
    controls: ['Click the kiln (or <kbd>Space</kbd>) to add heat', 'Click BANK (or <kbd>B</kbd>) to take the batch: the odds under the gauge are the next press', 'A cracked batch pays nothing, so the last press is always a bet', 'Buy a rung of the kiln yard under the field when you can afford it'],
    meta: (G) => [
      { k: 'gold', name: 'Dry wood', icon: I.svg('spark', 16, '#fde68a'), desc: '+60 starting pots', base: 120, max: Infinity },
      { k: 'dmg', name: 'Sure hands', icon: I.svg('shield', 16, '#fde68a'), desc: '-4% crack chance', base: 180, max: Infinity },
      { k: 'auto', name: 'Old apprentice', icon: I.svg('gear', 16, '#fde68a'), desc: '+1 heat per press', base: 160, max: Infinity },
      { k: 'combo', name: 'Glaze recipe', icon: I.svg('crown', 16, '#fde68a'), desc: '+8% batch value', base: 220, max: Infinity }
    ],
    create: (host, o) => new Kiln(host, o)
  };
})();
