/* Engine: Business Clicker — serve a customer, buy the next business, watch the revenue climb.
 *
 * The shape is: a click earns coins, the first business costs ten of them, and every business you own pays
 * per second whether you click or not. Costs grow 1.15x per copy, so the shop is a ladder rather than a wall,
 * and the win is a lifetime-coin target that the difficulty scales. Everything the player has is in the run
 * save, so a reload picks up where it was. */
(function () {
  'use strict';
  const { W, H, esc } = window.RunHost;
  const BIZ = [
    { n: 'Lemon stall', i: '🍋', cost: 10, rate: 0.5 },
    { n: 'Bakery', i: '🥖', cost: 60, rate: 2 },
    { n: 'Smithy', i: '⚒️', cost: 320, rate: 8 },
    { n: 'Tavern', i: '🍺', cost: 1600, rate: 30 },
    { n: 'Trading post', i: '⚖️', cost: 8000, rate: 120 },
    { n: 'Guild hall', i: '🏛️', cost: 40000, rate: 500 }
  ];
  const GROW = 1.15, CLICK_GROW = 1.7, TARGET = 6000;
  const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : Math.floor(n).toLocaleString('en-US'));

  function Biz(host, o) {
    this.h = host; this.d = host.d; this.lvl = o.level; this.diff = o.diff;
    this.t = 0; this.over = false; this.flash = 0; this.pop = []; this.saveT = 0;
    const sv = (host.engLoad && host.engLoad()) || null;
    this.coins = sv ? sv.coins : 0;
    this.life = sv ? sv.life : 0;
    this.owned = sv && sv.owned && sv.owned.length === BIZ.length ? sv.owned.slice() : BIZ.map(() => 0);
    this.clickLv = sv ? sv.clickLv : 0;
    this.clicks = sv ? sv.clicks : 0;
    this.target = Math.round(TARGET * this.diff);
    this.h.banner('COIN & CASK', 'serve a customer, then buy the lemon stall', '#fde68a');
  }
  Biz.prototype.clickPow = function () { return 1 + this.clickLv; };
  Biz.prototype.income = function () { let s = 0; for (let i = 0; i < BIZ.length; i++) s += this.owned[i] * BIZ[i].rate; return s; };
  Biz.prototype.cost = function (i) { return Math.ceil(BIZ[i].cost * Math.pow(GROW, this.owned[i])); };
  Biz.prototype.upCost = function () { return Math.ceil(20 * Math.pow(CLICK_GROW, this.clickLv)); };
  Biz.prototype.save = function () { if (this.h.engSave) this.h.engSave({ coins: this.coins, life: this.life, owned: this.owned, clickLv: this.clickLv, clicks: this.clicks }); };
  Biz.prototype.serve = function () {
    if (this.over) return;
    const g = this.clickPow();
    this.coins += g; this.life += g; this.clicks++; this.flash = 1;
    this.pop.push({ x: this.bx + (Math.random() - 0.5) * 70, y: this.by - 8, t: 1, s: '+' + g });
  };
  Biz.prototype.buy = function (i) {
    if (this.over) return;
    const c = this.cost(i);
    if (this.coins < c) return;
    this.coins -= c; this.owned[i]++; this.save();
    this.h.text(this.bx, this.by - 40, BIZ[i].i + ' ' + BIZ[i].n, '#fde68a', 16);
  };
  Biz.prototype.buyClick = function () {
    if (this.over) return;
    const c = this.upCost();
    if (this.coins < c) return;
    this.coins -= c; this.clickLv++; this.save();
  };
  Biz.prototype.tool = function (id) {
    if (id === 'click') return this.buyClick();
    if (id[0] === 'b') return this.buy(+id.slice(1));
  };
  Biz.prototype.btnRect = function () { const s = Math.min(W * 0.30, H * 0.46); return { x: W * 0.08, y: (H + 60) / 2 - s / 2, w: s, h: s }; };
  Biz.prototype.pointer = function (type, x, y) {
    if (type !== 'down' || this.over) return;
    const r = this.btnRect();
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) this.serve();
  };
  Biz.prototype.key = function (e) { if (e.code === 'Space') { this.serve(); return; } return false; };

  Biz.prototype.update = function (dt) {
    if (this.over) return;
    this.t += dt;
    const inc = this.income();
    if (inc > 0) { const g = inc * dt; this.coins += g; this.life += g; }
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 4);
    for (const p of this.pop) { p.t -= dt * 1.6; p.y -= dt * 40; }
    this.pop = this.pop.filter((p) => p.t > 0);
    this.saveT += dt;
    if (this.saveT > 2) { this.saveT = 0; this.save(); }
    if (this.life >= this.target) this.end();
  };
  Biz.prototype.end = function () {
    this.over = true;
    const score = Math.round(this.life / 10) + this.clicks;
    this.h.banner('THE GUILD IS YOURS', '', '#fde68a');
    setTimeout(() => this.h.finish({
      win: true, score, sub: 'A lifetime of ' + fmt(this.life) + ' coins.',
      lines: [['Lifetime coins', fmt(this.life)], ['Per second', fmt(this.income())], ['Serves', this.clicks],
        ['Businesses', this.owned.reduce((a, b) => a + b, 0)], ['Time', Math.round(this.t) + 's']]
    }), 1300);
  };

  Biz.prototype.draw = function (ctx) {
    const h = this.h;
    h.drawBg(0.6, false, 3);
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
    ctx.save();
    ctx.fillStyle = '#78350f'; ctx.beginPath(); ctx.arc(this.bx, this.by - r.h * 0.16, r.h * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(this.bx, this.by - r.h * 0.16, r.h * 0.12 * 0.66, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    h.label('Serve', this.bx, this.by + r.h * 0.14, Math.max(15, r.h * 0.13), '#451a03', 'center');
    h.label('+' + this.clickPow() + ' coin' + (this.clickPow() === 1 ? '' : 's'), this.bx, this.by + r.h * 0.34, Math.max(12, r.h * 0.085), '#78350f', 'center');
    for (const p of this.pop) { ctx.globalAlpha = Math.max(0, p.t); h.label(p.s, p.x, p.y, 16, '#fde68a', 'center'); ctx.globalAlpha = 1; }
    const px = r.x + r.w + Math.max(16, W * 0.03), pw = W - px - Math.max(12, W * 0.02);
    ctx.fillStyle = 'rgba(5,7,14,.55)'; ctx.fillRect(px, 70, pw, H - 86);
    h.label('THE LEDGER', px + pw / 2, 88, 12, 'rgba(226,232,240,.7)', 'center');
    let y = 108;
    const rowH = Math.max(18, (H - 120) / (BIZ.length + 1));
    for (let i = 0; i < BIZ.length; i++) {
      const on = this.owned[i] > 0, can = this.coins >= this.cost(i);
      ctx.globalAlpha = on ? 1 : can ? 0.85 : 0.4;
      h.label(BIZ[i].i + '  ' + BIZ[i].n, px + 12, y, Math.max(11, rowH * 0.42), on ? '#fde68a' : '#cbd5e1', 'left');
      h.label('x' + this.owned[i], px + pw - 12, y, Math.max(11, rowH * 0.42), on ? '#86efac' : 'rgba(148,163,184,.8)', 'right');
      if (on) h.label('+' + fmt(this.owned[i] * BIZ[i].rate) + '/s', px + pw - 12, y + rowH * 0.38, Math.max(9, rowH * 0.3), '#86efac', 'right');
      ctx.globalAlpha = 1;
      y += rowH;
    }
    ctx.fillStyle = 'rgba(5,7,14,.85)'; ctx.fillRect(0, 0, W, 58);
    h.label(fmt(this.coins) + ' coins', 14, 26, 22, '#fde68a', 'left');
    h.label(fmt(this.income()) + ' / s', 168, 26, 17, '#86efac', 'left');
    h.bar(14, 44, W - 28, 9, Math.min(1, this.life / this.target), '#78350f', '#fbbf24', '');
    h.label(fmt(this.life) + ' of ' + fmt(this.target) + ' lifetime', 14, 66, 11, 'rgba(226,232,240,.75)', 'left');
  };

  Biz.prototype.toolbarHTML = function () {
    const cards = BIZ.map((b, i) => `<button class="tb-card" data-tool="b${i}"><b>${b.i} ${esc(b.n)}</b><small>+${b.rate} / s</small><span class="tb-cost" data-cost="${i}"></span><i class="tb-own" data-own="${i}"></i></button>`).join('');
    return `<div class="tb-group">${cards}<button class="tb-card wide" data-tool="click"><b>Sharper service</b><small data-clickpow></small><span class="tb-cost" data-clickcost></span></button></div>`;
  };
  Biz.prototype.toolbarUpdate = function (tb) {
    for (let i = 0; i < BIZ.length; i++) {
      const c = tb.querySelector(`[data-cost="${i}"]`), o = tb.querySelector(`[data-own="${i}"]`), btn = tb.querySelector(`[data-tool="b${i}"]`);
      if (!c || !btn) continue;
      const cost = this.cost(i);
      c.textContent = '🪙 ' + fmt(cost);
      if (o) o.textContent = this.owned[i] ? 'x' + this.owned[i] : '';
      btn.disabled = this.coins < cost;
    }
    const cc = tb.querySelector('[data-clickcost]'), cp = tb.querySelector('[data-clickpow]'), cb = tb.querySelector('[data-tool="click"]');
    if (cc) cc.textContent = '🪙 ' + fmt(this.upCost());
    if (cp) cp.textContent = '+' + this.clickPow() + ' -> +' + (this.clickPow() + 1) + ' per serve';
    if (cb) cb.disabled = this.coins < this.upCost();
  };

  window.RunEngines.biz = {
    label: 'Business Clicker', icon: '🪙',
    goal: (d) => `Serve customers, buy the businesses below the field, and grow ${d.name} from nothing to a lifetime of ${fmt(TARGET)} coins.`,
    controls: ['Click the counter (or <kbd>Space</kbd>) to serve', 'Buy a business under the field: it pays every second', 'Sharper service raises what one serve is worth'],
    meta: (G) => [
      { k: 'gold', name: 'Seed capital', icon: '💰', desc: '+40 starting coins', base: 120, max: Infinity },
      { k: 'click', name: 'Silver tongue', icon: '🗣️', desc: '+1 coin per serve', base: 200, max: Infinity },
      { k: 'rate', name: 'Guild contacts', icon: '📜', desc: '+10% business income', base: 180, max: Infinity },
      { k: 'keep', name: 'Savings book', icon: '📕', desc: 'keeps 25% of your coins between runs', base: 250, max: Infinity }
    ],
    create: (host, o) => new Biz(host, o)
  };
})();
