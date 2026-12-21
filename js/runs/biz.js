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
    { n: 'Lemon stall', k: 'lemon', cost: 10, rate: 0.5 },
    { n: 'Bakery', k: 'loaf', cost: 60, rate: 2 },
    { n: 'Smithy', k: 'hammer', cost: 320, rate: 8 },
    { n: 'Tavern', k: 'mug', cost: 1600, rate: 30 },
    { n: 'Trading post', k: 'scales', cost: 8000, rate: 120 },
    { n: 'Guild hall', k: 'hall', cost: 40000, rate: 500 }
  ];

  // Drawn marks, not emoji: every glyph in this game is a path so it renders the same on any device.
  const SVG = {
    coin: '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><circle cx="8" cy="8" r="6.4" fill="#fbbf24" stroke="#78350f" stroke-width="1.6"/><circle cx="8" cy="8" r="2.8" fill="#78350f" opacity=".5"/></svg>',
    lemon: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><ellipse cx="8" cy="9" rx="6" ry="4.6" fill="#fde68a" transform="rotate(-18 8 9)"/><path d="M10 4.4c1.2-1 2.6-1 3.2-.6-.4.9-1.6 1.5-3.2.6z" fill="#86efac"/></svg>',
    loaf: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="2" y="5" width="12" height="7.5" rx="3.4" fill="#d6a35a"/><path d="M5 7.2l1.6 3M8 6.8l1.6 3.2M11 7.2l1.2 2.4" stroke="#7c4a13" stroke-width="1.1" stroke-linecap="round"/></svg>',
    hammer: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="2.6" y="3.4" width="10.8" height="4" rx="1" fill="#cbd5e1"/><rect x="7.1" y="7" width="1.9" height="6.4" rx=".8" fill="#a16207"/></svg>',
    mug: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3.4" y="4.6" width="6.6" height="8" rx="1.4" fill="#fbbf24"/><path d="M10.4 6.4h1.6a1.8 1.8 0 0 1 0 3.6h-1.6" fill="none" stroke="#fbbf24" stroke-width="1.5"/></svg>',
    scales: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="7.4" y="2.4" width="1.2" height="10.4" fill="#e2e8f0"/><rect x="3" y="3.4" width="10" height="1.2" fill="#e2e8f0"/><circle cx="4.2" cy="9.4" r="2.1" fill="#cbd5e1"/><circle cx="11.8" cy="9.4" r="2.1" fill="#cbd5e1"/></svg>',
    hall: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 1.8l6 3.4H2z" fill="#e2e8f0"/><rect x="3.2" y="6" width="1.6" height="7.6" fill="#cbd5e1"/><rect x="7.2" y="6" width="1.6" height="7.6" fill="#cbd5e1"/><rect x="11.2" y="6" width="1.6" height="7.6" fill="#cbd5e1"/></svg>',
    spark: '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M8 1.6l1.7 4.7 4.7 1.7-4.7 1.7L8 14.4 6.3 9.7 1.6 8l4.7-1.7z" fill="#fde68a"/></svg>',
    anvil: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2 4.6h11.2c-.6 1.6-1.8 2.4-3.6 2.4H8.2v1.6h2.6v1.4H5.2v-1.4h1.6V7H6.2C3.9 7 2.6 6 2 4.6z" fill="#cbd5e1"/><rect x="4.4" y="11.4" width="7.2" height="1.4" rx=".6" fill="#94a3b8"/></svg>'
  };
  // the same marks on the canvas, for the in-field ledger and ladder
  function drawIcon(ctx, k, cx, cy, s, col) {
    const h = s / 2;
    ctx.save(); ctx.translate(cx, cy); ctx.fillStyle = col || '#e2e8f0'; ctx.strokeStyle = col || '#e2e8f0';
    ctx.lineWidth = Math.max(1, s * 0.13); ctx.lineJoin = 'round';
    if (k === 'lemon') { ctx.beginPath(); ctx.ellipse(0, h * 0.1, h * 0.95, h * 0.72, -0.3, 0, 6.3); ctx.fill(); }
    else if (k === 'loaf') { ctx.beginPath(); ctx.moveTo(-h, h * 0.45); ctx.quadraticCurveTo(-h, -h * 0.7, 0, -h * 0.7); ctx.quadraticCurveTo(h, -h * 0.7, h, h * 0.45); ctx.closePath(); ctx.fill(); }
    else if (k === 'hammer') { ctx.fillRect(-h * 0.95, -h * 0.6, h * 1.9, h * 0.55); ctx.fillRect(-h * 0.16, -h * 0.1, h * 0.32, h * 1.0); }
    else if (k === 'mug') { ctx.fillRect(-h * 0.6, -h * 0.55, h * 1.15, h * 1.15); ctx.beginPath(); ctx.arc(h * 0.62, 0, h * 0.34, -1.3, 1.3); ctx.stroke(); }
    else if (k === 'scales') { ctx.fillRect(-h * 0.1, -h * 0.75, h * 0.2, h * 1.5); ctx.fillRect(-h * 0.75, -h * 0.72, h * 1.5, h * 0.18); ctx.beginPath(); ctx.arc(-h * 0.55, h * 0.35, h * 0.32, 0, 6.3); ctx.fill(); ctx.beginPath(); ctx.arc(h * 0.55, h * 0.35, h * 0.32, 0, 6.3); ctx.fill(); }
    else if (k === 'hall') { ctx.beginPath(); ctx.moveTo(0, -h * 0.85); ctx.lineTo(h * 0.95, -h * 0.2); ctx.lineTo(-h * 0.95, -h * 0.2); ctx.closePath(); ctx.fill(); for (let i = -1; i <= 1; i++) ctx.fillRect(i * h * 0.5 - h * 0.1, -h * 0.1, h * 0.2, h * 0.9); }
    else if (k === 'coin') { ctx.beginPath(); ctx.arc(0, 0, h * 0.9, 0, 6.3); ctx.fill(); ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.arc(0, 0, h * 0.4, 0, 6.3); ctx.fill(); }
    ctx.restore();
  }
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
      drawIcon(ctx, BIZ[i].k, px + 20, y - Math.max(3, rowH * 0.12), Math.max(10, rowH * 0.34), on ? '#fde68a' : '#cbd5e1');
      h.label(BIZ[i].n, px + 34, y, Math.max(11, rowH * 0.42), on ? '#fde68a' : '#cbd5e1', 'left');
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
    const cards = BIZ.map((b, i) => `<button class="tb-card" data-tool="b${i}"><b>${SVG[b.k] || ''} ${esc(b.n)}</b><small>+${b.rate} / s</small><span class="tb-cost" data-cost="${i}"></span><i class="tb-own" data-own="${i}"></i></button>`).join('');
    return `<div class="tb-group">${cards}<button class="tb-card wide" data-tool="click"><b>Sharper service</b><small data-clickpow></small><span class="tb-cost" data-clickcost></span></button></div>`;
  };
  Biz.prototype.toolbarUpdate = function (tb) {
    for (let i = 0; i < BIZ.length; i++) {
      const c = tb.querySelector(`[data-cost="${i}"]`), o = tb.querySelector(`[data-own="${i}"]`), btn = tb.querySelector(`[data-tool="b${i}"]`);
      if (!c || !btn) continue;
      const cost = this.cost(i);
      c.innerHTML = SVG.coin + ' ' + fmt(cost);
      if (o) o.textContent = this.owned[i] ? 'x' + this.owned[i] : '';
      btn.disabled = this.coins < cost;
    }
    const cc = tb.querySelector('[data-clickcost]'), cp = tb.querySelector('[data-clickpow]'), cb = tb.querySelector('[data-tool="click"]');
    if (cc) cc.innerHTML = SVG.coin + ' ' + fmt(this.upCost());
    if (cp) cp.textContent = '+' + this.clickPow() + ' -> +' + (this.clickPow() + 1) + ' per serve';
    if (cb) cb.disabled = this.coins < this.upCost();
  };

  window.RunEngines.biz = {
    label: 'Business Clicker', icon: SVG.coin,
    goal: (d) => `Serve customers, buy the businesses below the field, and grow ${d.name} from nothing to a lifetime of ${fmt(TARGET)} coins.`,
    controls: ['Click the counter (or <kbd>Space</kbd>) to serve', 'Buy a business under the field: it pays every second', 'Sharper service raises what one serve is worth'],
    meta: (G) => [
      { k: 'gold', name: 'Seed capital', icon: SVG.coin, desc: '+40 starting coins', base: 120, max: Infinity },
      { k: 'click', name: 'Silver tongue', icon: SVG.mug, desc: '+1 coin per serve', base: 200, max: Infinity },
      { k: 'rate', name: 'Guild contacts', icon: SVG.scales, desc: '+10% business income', base: 180, max: Infinity },
      { k: 'keep', name: 'Savings book', icon: SVG.hall, desc: 'keeps 25% of your coins between runs', base: 250, max: Infinity }
    ],
    create: (host, o) => new Biz(host, o)
  };
})();
