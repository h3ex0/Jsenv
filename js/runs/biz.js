/* Engine: Business Clicker — serve a customer, buy the next business, watch the revenue climb.
 *
 * The shape is: a click earns coins, the first business costs ten of them, and every business you own pays
 * per second whether you click or not. Costs grow 1.15x per copy, so the shop is a ladder rather than a wall,
 * and the win is a lifetime-coin target that the difficulty scales.
 *
 * Two things keep the run a set of decisions instead of one solved path. The ledger reveals itself: you see
 * what you own, the next thing you can buy, and the one after that once you are halfway to its price, so the
 * shop grows with you instead of opening as a wall of grey rows. And three forks ask you to pick one of two
 * ways to be good at the trade, at 15, 40 and 70 per cent of the target.
 *
 * Everything the player has is in the run save, so a reload picks up where it was. */
(function () {
  'use strict';
  const { esc } = window.RunHost;
  /* the field follows the screen on a phone; these are refreshed at the top of every draw */
  let W = window.RunHost.W, H = window.RunHost.H;
  const I = window.RunIcons;
  const C = window.RunCrate;
  const UI = window.RunUI;
  const P = UI.pal('coincask');
  /* The six tiers fit inside the target: the last one opens in the final stretch of a run, instead of
     sitting at a price the run can never reach. Each tier pays itself back in about forty seconds. */
  const BIZ = [
    { n: 'Lemon stall', k: 'scales', cost: 10, rate: 0.25 },
    { n: 'Bakery', k: 'loaf', cost: 28, rate: 0.8 },
    { n: 'Smithy', k: 'hammer', cost: 70, rate: 2 },
    { n: 'Tavern', k: 'mug', cost: 170, rate: 4.8 },
    { n: 'Trading post', k: 'ship', cost: 300, rate: 9 },
    { n: 'Guild hall', k: 'guild-hall', cost: 380, rate: 13 }
  ];
  /* The game's own emblem, and not one of the bundle's marks: the bundle dresses resources, upgrades and what
     is on screen, while a game keeps its own face - its tile, its thumbnail, the badge on its page. */
  const EMBLEM = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="4.4" y="6.2" width="10.4" height="12" rx="2.2" fill="#b45309"/><rect x="4.4" y="8.8" width="10.4" height="1.5" fill="#7c2d12"/><rect x="4.4" y="13.9" width="10.4" height="1.5" fill="#7c2d12"/><circle cx="17.6" cy="8.4" r="3.8" fill="#fbbf24" stroke="#78350f" stroke-width="1.3"/></svg>';
  /* Three forks, at 15 / 40 / 70 per cent of the target: two ways to run the shop, one of them. */
  const FORKS = [
    { at: 0.15, a: { n: 'Regulars', d: '+3 per serve', ic: 'mug', click: 3 }, b: { n: 'Wholesale', d: 'income x1.35', ic: 'scales', inc: 1.35 } },
    { at: 0.40, a: { n: 'The chain', d: '+10% income per business type', ic: 'guild-hall', chain: 0.10 }, b: { n: 'Street crier', d: 'each serve pays 2s of income', ic: 'spark', serveSec: 2 } },
    { at: 0.70, a: { n: 'Guild charter', d: 'income x1.7', ic: 'shield', inc: 1.7 }, b: { n: 'Open till late', d: 'serve x3', ic: 'hourglass', clickMult: 3 } }
  ];
  const GROW = 1.15, CLICK_GROW = 1.7, TARGET = 12000;
  const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : Math.floor(n).toLocaleString('en-US'));

  function Biz(host, o) {
    this.h = host; this.d = host.d; this.lvl = o.level; this.diff = o.diff;
    this.t = 0; this.over = false; this.flash = 0; this.pop = []; this.saveT = 0; this.forkShown = [false, false, false];
    this.crate = null; this.crateT = 12; this.crateN = 0;
    const sv = (host.engLoad && host.engLoad()) || null;
    this.coins = sv ? sv.coins : 0;
    this.life = sv ? sv.life : 0;
    this.owned = sv && sv.owned && sv.owned.length === BIZ.length ? sv.owned.slice() : BIZ.map(() => 0);
    this.picks = sv && sv.picks && sv.picks.length === FORKS.length ? sv.picks.slice() : FORKS.map(() => null);
    this.clickLv = sv ? sv.clickLv : 0;
    this.clicks = sv ? sv.clicks : 0;
    this.feasts = sv ? (sv.feasts || 0) : 0;
    this.overShown = false;
    this.viewT = -1;
    this.view = { coins: '0', income: '0', serve: '1', life: '0', target: '0' };
    this.target = Math.round(TARGET * this.diff);
    this.h.banner('COIN & CASK', 'serve a customer, then buy the lemon stall', '#fde68a');
  }
  Biz.prototype.forkFx = function () {
    const f = { click: 0, inc: 1, chain: 0, serveSec: 0, clickMult: 1 };
    for (let i = 0; i < FORKS.length; i++) {
      const k = this.picks[i]; if (k == null) continue;
      const o = FORKS[i][k === 0 ? 'a' : 'b'];
      if (o.click) f.click += o.click;
      if (o.inc) f.inc *= o.inc;
      if (o.chain) f.chain += o.chain;
      if (o.serveSec) f.serveSec += o.serveSec;
      if (o.clickMult) f.clickMult *= o.clickMult;
    }
    return f;
  };
  Biz.prototype.types = function () { let n = 0; for (let i = 0; i < BIZ.length; i++) if (this.owned[i] > 0) n++; return n; };
  Biz.prototype.clickPow = function () { const f = this.forkFx(); return (1 + this.clickLv + f.click + this.feasts) * f.clickMult; };
  Biz.prototype.income = function () {
    const f = this.forkFx();
    let s = 0; for (let i = 0; i < BIZ.length; i++) s += this.owned[i] * BIZ[i].rate;
    return s * f.inc * (1 + f.chain * this.types()) * (1 + 0.12 * this.feasts);
  };
  Biz.prototype.cost = function (i) { return Math.ceil(BIZ[i].cost * Math.pow(GROW, this.owned[i])); };
  Biz.prototype.upCost = function () { return Math.ceil(20 * Math.pow(CLICK_GROW, this.clickLv)); };
  Biz.prototype.save = function () {
    if (this.h.engSave) this.h.engSave({ coins: this.coins, life: this.life, owned: this.owned, picks: this.picks, clickLv: this.clickLv, clicks: this.clicks, feasts: this.feasts });
  };
  Biz.prototype.serve = function () {
    if (this.over) return;
    const f = this.forkFx();
    let g = this.clickPow();
    if (f.serveSec > 0) g += this.income() * f.serveSec;
    this.coins += g; this.life += g; this.clicks++; this.flash = 1;
    this.pop.push({ x: this.bx + (Math.random() - 0.5) * 70, y: this.by - 8, t: 1, s: '+' + fmt(g) });
  };
  Biz.prototype.buy = function (i) {
    if (this.over) return;
    const c = this.cost(i);
    if (this.coins < c) return;
    this.coins -= c; this.owned[i]++; this.save();
    this.h.text(this.bx, this.by - 40, BIZ[i].n.toUpperCase(), '#fde68a', 16);
  };
  Biz.prototype.buyClick = function () {
    if (this.over) return;
    const c = this.upCost();
    if (this.coins < c) return;
    this.coins -= c; this.clickLv++; this.save();
  };
  Biz.prototype.forkOpen = function (fi) { return this.picks[fi] == null && this.life >= this.target * FORKS[fi].at; };
  Biz.prototype.pick = function (fi, oi) {
    if (this.over || this.picks[fi] != null || !this.forkOpen(fi)) return;
    this.picks[fi] = oi; this.save();
    const o = FORKS[fi][oi === 0 ? 'a' : 'b'];
    this.h.banner(o.n.toUpperCase(), o.d + ' - taken', '#fde68a', 3);
  };
  /* ---------- overdrive ---------- */
  /* Once every tier is open there is still something to spend on: the Grand opening is a repeatable sink that
     lifts income and what a serve is worth, so a finished shop is a payoff instead of a countdown. */
  Biz.prototype.maxed = function () { return this.owned.every((n) => n > 0); };
  /* The payoff phase: the ladder done, or the last eighth of the target in sight. Either way there is a
     sink to spend on and the field shows it, so nobody finishes a run without seeing the endgame. */
  Biz.prototype.overdriveOn = function () { return this.maxed() || this.life >= this.target * 0.7; };
  Biz.prototype.feastCost = function () { return Math.ceil(250 * Math.pow(1.28, this.feasts)); };
  Biz.prototype.feast = function () {
    if (this.over || !this.overdriveOn()) return;
    const c = this.feastCost();
    if (this.coins < c) return;
    this.coins -= c; this.feasts++; this.save();
    this.h.banner('GRAND OPENING', '+' + Math.round(12 * this.feasts) + '% income, +' + this.feasts + ' per serve', '#fde68a', 2);
    this.h.text(this.bx, this.by - 56, 'OPENING ' + this.feasts, '#fde68a', 18);
  };

  /* ---------- the golden crate ---------- */
  Biz.prototype.crateBands = function () {
    const r = this.btnRect();
    return [
      { x0: r.x, x1: r.x + r.w, y0: 200, y1: r.y - 4 },
      { x0: r.x, x1: r.x + r.w, y0: r.y + r.h + 4, y1: H - 8 },
      { x0: 12, x1: Math.max(60, r.x - 4), y0: 200, y1: H - 8 },
      { x0: r.x + r.w + 4, x1: W - 12, y0: 200, y1: H - 8 }
    ];
  };
  Biz.prototype.crateDelay = function () {
    const k = this.maxed() ? 0.45 : 1;                 // during overdrive it comes round twice as often
    return (25 + Math.random() * 15) * k;
  };
  Biz.prototype.spawnCrate = function () {
    const s = C.size(this.h.canvas, W);
    /* both side strips fit on a phone, so the side a crate turns up on varies */
    const bands = this.crateBands(); if (Math.random() < 0.5) bands.reverse();
    const p = C.place(bands, s, Math.random);
    this.crateN++;
    this.crate = { x: p.x, y: p.y, life: 4, total: 4, age: 0, gold: this.crateN % 2 === 1, s: s };
  };
  Biz.prototype.collect = function () {
    const c = this.crate; if (!c) return;
    /* 15 seconds of what the shop is earning now, or half that instantly. Capped against the target: late in
       a run 15 seconds is a huge number, and an uncapped crate would decide the run instead of colouring it. */
    const rate = this.income() + this.clickPow() * 3;
    const g = c.gold ? Math.min(15 * rate, this.target * 0.05) : Math.min(7.5 * rate, this.target * 0.04);
    this.coins += g; this.life += g;
    this.pop.push({ x: c.x, y: c.y - 10, t: 1.2, s: '+' + fmt(g) + (c.gold ? ' income' : ' burst') });
    this.h.burst(c.x, c.y, 14, '#fde68a', 190);
    this.crate = null; this.crateT = this.crateDelay();
  };

  Biz.prototype.tool = function (id) {
    if (id === 'click') return this.buyClick();
    if (id === 'feast') return this.feast();
    if (id[0] === 'f') return this.pick(+id[1], +id[2]);
    if (id[0] === 'b') return this.buy(+id.slice(1));
  };
  Biz.prototype.btnRect = function () {
    /* the counter starts under the card at every width, is as big as that room allows, and is centred in
       the play area - the field left of the rail - so it can never sit under the rail or off to one side */
    const wideB = ((this.h.canvas.getBoundingClientRect().width) || 960) >= 620;
    const s = Math.round(UI.targetFit(H, wideB ? W * 0.30 : W * 0.42));
    const pw = UI.playW(W, wideB);
    return { x: Math.round(pw / 2 - s / 2), y: UI.targetY(H, s), w: s, h: s };
  };
  Biz.prototype.pointer = function (type, x, y) {
    if (type !== 'down' || this.over) return;
    /* on a wide screen the rail is the buying surface, so its rows are live */
    if (this.railRows) for (let k = 0; k < this.railRows.length; k++) {
      const r = this.railRows[k];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { this.buy(r.i); return; }
    }
    /* the counter wins every press that lands on it: a crate is never allowed to eat a serve */
    const r = this.btnRect();
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { this.serve(); return; }
    if (this.crate && C.hit(this.crate, x, y, this.crate.s)) this.collect();
  };
  Biz.prototype.key = function (e) { if (e.code === 'Space') { this.serve(); return; } return false; };

  Biz.prototype.update = function (dt) {
    if (this.over) return;
    this.t += dt;
    const inc = this.income();
    if (inc > 0) { const g = inc * dt; this.coins += g; this.life += g; }
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 4);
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
      this.h.banner('OVERDRIVE', 'every tier is open: the Grand opening is under the field', '#fbbf24', 3);
    }
    for (let fi = 0; fi < FORKS.length; fi++) {
      if (!this.forkShown[fi] && this.forkOpen(fi)) {
        this.forkShown[fi] = true;
        const f = FORKS[fi];
        this.h.banner('A FORK IN THE ROAD', 'pick one under the field: ' + f.a.n + ' or ' + f.b.n, '#fbbf24', 2);
      }
    }
    for (const p of this.pop) { p.t -= dt * 1.6; p.y -= dt * 40; }
    this.pop = this.pop.filter((p) => p.t > 0);
    this.saveT += dt;
    if (this.saveT > 2) { this.saveT = 0; this.save(); }
    /* the header reads a snapshot taken ten times a second, so the figures step instead of shivering */
    if (this.t - this.viewT > 0.1) { this.viewT = this.t; this.view = { coins: fmt(this.coins), income: fmt(this.income()), serve: fmt(this.clickPow()), life: fmt(this.life), target: fmt(this.target) }; }
    if (this.life >= this.target) this.end();
  };
  Biz.prototype.end = function () {
    this.over = true;
    const score = Math.round(this.life / 10) + this.clicks;
    this.h.banner('THE GUILD IS YOURS', '', '#fde68a');
    const fk = this.picks.filter((p) => p != null).length;
    setTimeout(() => this.h.finish({
      win: true, score, sub: 'A lifetime of ' + fmt(this.life) + ' coins.',
      lines: [['Lifetime coins', fmt(this.life)], ['Per second', fmt(this.income())], ['Serves', this.clicks],
        ['Businesses', this.owned.reduce((a, b) => a + b, 0)], ['Forks taken', fk + ' / ' + FORKS.length], ['Time', Math.round(this.t) + 's']]
    }), 1300);
  };

  /* ---------- what the ledger shows ---------- */
  /* Owned rows, the next one you can buy, and any tier you are halfway to affording. The rest are counted in
     one line, so the shop opens a tier at a time instead of as a wall. */
  Biz.prototype.shown = function (i) {
    if (this.owned[i] > 0) return true;
    if (i === this.nextIdx()) return true;
    return this.coins >= this.cost(i) * 0.5;
  };
  Biz.prototype.nextIdx = function () {
    for (let i = 0; i < BIZ.length; i++) if (this.owned[i] === 0) return i;
    return -1;
  };

  Biz.prototype.draw = function (ctx) {
    if (window.RunHost.field) { const f = window.RunHost.field(); W = f.w; H = f.h; }
    const h = this.h;
    h.drawBg(0.6, false, 3);
    ctx.fillStyle = P.wash; ctx.fillRect(0, 0, W, H);
    const r = this.btnRect();
    this.bx = r.x + r.w / 2; this.by = r.y + r.h / 2;
    ctx.save();
    ctx.fillStyle = this.flash > 0 ? 'rgba(253,230,138,.92)' : 'rgba(251,191,36,.85)';
    const rad = Math.min(28, r.w * 0.16);
    ctx.beginPath();
    ctx.moveTo(r.x + rad, r.y); ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rad);
    ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rad); ctx.arcTo(r.x, r.y + r.h, r.x, r.y, rad);
    ctx.arcTo(r.x, r.y, r.x + r.w, r.y, rad); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,53,15,.65)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
    I.draw(ctx, 'coin', this.bx, this.by - r.h * 0.16, r.h * 0.26, '#78350f', 2.4);
    h.label('Serve', this.bx, this.by + r.h * 0.14, Math.max(15, r.h * 0.13), '#451a03', 'center');
    h.label('+' + fmt(this.clickPow()) + ' coin' + (this.clickPow() === 1 ? '' : 's'), this.bx, this.by + r.h * 0.34, Math.max(12, r.h * 0.085), '#78350f', 'center');
    for (const p of this.pop) { ctx.globalAlpha = Math.max(0, p.t); h.label(p.s, p.x, p.y, 16, '#fde68a', 'center'); ctx.globalAlpha = 1; }
    /* Overdrive: the shop is finished and the street is busy. A gold rim round the counter and coins coming
       down over it, so a maxed ledger is something you can see and not only a bigger number. */
    if (this.overdriveOn()) {
      const pulse = 0.45 + 0.35 * Math.sin(this.t * 6);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,247,237,' + pulse.toFixed(2) + ')';
      ctx.lineWidth = 4;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(r.x - 4, r.y - 4, r.w + 8, r.h + 8, Math.min(30, r.w * 0.18));
      else ctx.rect(r.x - 4, r.y - 4, r.w + 8, r.h + 8);
      ctx.stroke();
      for (let i = 0; i < 14; i++) {
        const ph = ((this.t * 0.5) + i / 14) % 1;
        const x = r.x + ((i * 37) % Math.max(1, Math.round(r.w)));
        const y = r.y - 10 + ph * (r.h + 24);
        ctx.globalAlpha = (1 - ph) * 0.8;
        ctx.fillStyle = i % 2 ? '#fde68a' : '#fbbf24';
        ctx.beginPath(); ctx.arc(x, y, Math.max(1.6, r.w * 0.018), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      h.label('OVERDRIVE' + (this.feasts ? '  x' + this.feasts : ''), this.bx, r.y + r.h + 20, 13, '#fdba74', 'center');
    }
    if (this.crate) { C.fit(this.crate, this.crateBands(), this.crate.s); C.draw(ctx, this.crate, this.crate.s, this.crate.gold); }
    /* the rail: every tier, in the order they open, with no scrolling and no re-ordering */
    this.railRows = [];
    const showRail = ((this.h.canvas.getBoundingClientRect().width) || 960) >= 620;
    const lx = W * 0.58, lw = W - lx - 16;
    const forkOpen = FORKS.some((f, fi) => this.forkOpen(fi));
    const railTop = 66, railH = H - railTop - (forkOpen ? 54 : 16);
    if (showRail) { ctx.fillStyle = P.rail; ctx.fillRect(lx, railTop, lw, railH); }
    const gap = 5;
    const rowH = Math.max(28, (railH - 14 - gap * (BIZ.length - 1)) / BIZ.length);
    for (let i = 0; i < (showRail ? BIZ.length : 0); i++) {
      const y = railTop + 7 + i * (rowH + gap);
      this.railRows.push({ i: i, x: lx + 6, y: y, w: lw - 12, h: rowH });
      const cost = this.cost(i);
      UI.row(ctx, h, lx + 6, y, lw - 12, rowH, {
        p: P, name: BIZ[i].n, sub: '+' + BIZ[i].rate + ' / s  x' + this.owned[i], icon: BIZ[i].k,
        state: this.owned[i] > 0 ? 'owned' : 'open', price: fmt(cost), prog: this.coins / cost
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
    if (this.crate) { C.fit(this.crate, this.crateBands(), this.crate.s); C.draw(ctx, this.crate, this.crate.s, this.crate.gold); }
    /* the counter second, under the press target */
    const cw = W * 0.54 - 14;
    UI.counter(ctx, {
      p: P, x: 14, y: 66, w: cw, h: 108, size: 34,
      value: this.view.coins, unit: 'COINS',
      chips: [{ t: this.view.income + ' / s' }, { t: '+' + this.view.serve + ' / serve' }],
      prog: Math.min(1, this.life / this.target), note: this.view.life + ' of ' + this.view.target + ' lifetime'
    });
  };


  Biz.prototype.toolbarHTML = function () {
    const cards = BIZ.map((b, i) => UI.card({
      id: 'b' + i, name: b.n, sub: '+' + b.rate + ' / s', icon: I.svg(b.k, 13, 'currentColor'),
      state: this.owned[i] > 0 ? 'owned' : 'open', price: fmt(this.cost(i)), prog: this.coins / this.cost(i)
    })).join('');
    const forks = FORKS.map((f, fi) => ['a', 'b'].map((k, oi) =>
      `<button class="tb-card row can" data-tool="f${fi}${oi}" data-fork="${fi}" hidden><span class="r-name">${I.svg(f[k].ic, 13, 'currentColor')} ${esc(f[k].n)}</span><span class="r-sub">${esc(f[k].d)}</span><span class="r-price">pick</span></button>`).join('')).join('');
    const feast = `<button class="tb-card row" data-tool="feast" hidden><span class="r-name">${I.svg('crown', 13, 'currentColor')} Grand opening</span><span class="r-sub">+12% income, +1 per serve</span><span class="r-price" data-feastcost></span></button>`;
    const click = `<button class="tb-card row" data-tool="click"><span class="r-name">${I.svg('sword', 13, 'currentColor')} Sharper service</span><span class="r-sub" data-clickpow></span><span class="r-price" data-clickcost></span></button>`;
    return `<div class="tb-group rows" style="--acc:${P.accent}">${forks}${feast}${cards}${click}</div>`;
  };
  Biz.prototype.toolbarUpdate = function (tb) {
    const fb = tb.querySelector('[data-tool="feast"]'), fc = tb.querySelector('[data-feastcost]');
    if (fb) {
      const on = this.overdriveOn();
      fb.hidden = !on;
      if (on) { fc.textContent = fmt(this.feastCost()); fb.classList.toggle('can', this.coins >= this.feastCost()); fb.disabled = this.coins < this.feastCost(); }
    }
    for (let fi = 0; fi < FORKS.length; fi++) {
      const open = this.forkOpen(fi);
      for (let oi = 0; oi < 2; oi++) {
        const b = tb.querySelector(`[data-tool="f${fi}${oi}"]`);
        if (b) b.hidden = !open;
      }
    }
    for (let i = 0; i < BIZ.length; i++) {
      const b = tb.querySelector(`[data-tool="b${i}"]`);
      if (!b) continue;
      const has = this.owned[i] > 0, can = this.coins >= this.cost(i);
      b.classList.toggle('owned', has);
      b.classList.toggle('can', can && !has);
      const price = b.querySelector('.r-price');
      if (price) price.textContent = has ? 'OWNED' : fmt(this.cost(i));
      const sub = b.querySelector('.r-sub');
      if (sub) sub.textContent = has ? 'owned  x' + this.owned[i] : '+' + BIZ[i].rate + ' / s';
      b.disabled = this.coins < this.cost(i);
    }
    const cc = tb.querySelector('[data-clickcost]'), cp = tb.querySelector('[data-clickpow]'), cb = tb.querySelector('[data-tool="click"]');
    if (cc) cc.textContent = fmt(this.upCost());
    if (cp) cp.textContent = '+' + this.clickPow() + ' -> +' + (this.clickPow() + 1) + ' per serve';
    if (cb) { cb.classList.toggle('can', this.coins >= this.upCost()); cb.disabled = this.coins < this.upCost(); }
  };

  window.RunEngines.biz = {
    label: 'Business Clicker', icon: EMBLEM,
    goal: (d) => `Serve customers, open the businesses below the field, and grow ${d.name} from nothing to a lifetime of ${fmt(TARGET)} coins.`,
    controls: ['Click the counter (or <kbd>Space</kbd>) to serve', 'Open a business under the field: it pays every second', 'The ledger opens a tier at a time; Sharper service raises what one serve is worth', 'Pick one of two at each fork'],
    meta: (G) => [
      { k: 'gold', name: 'Seed capital', icon: I.svg('coin', 16, '#fde68a'), desc: '+40 starting coins', base: 120, max: Infinity },
      { k: 'click', name: 'Silver tongue', icon: I.svg('mug', 16, '#fde68a'), desc: '+1 coin per serve', base: 200, max: Infinity },
      { k: 'rate', name: 'Guild contacts', icon: I.svg('gear', 16, '#fde68a'), desc: '+10% business income', base: 180, max: Infinity },
      { k: 'keep', name: 'Savings book', icon: I.svg('tower', 16, '#fde68a'), desc: 'keeps 25% of your coins between runs', base: 250, max: Infinity }
    ],
    create: (host, o) => new Biz(host, o)
  };
})();
