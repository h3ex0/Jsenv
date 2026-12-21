/* Engine: Button Clicker — one anvil, one press, and a ladder of upgrades that changes what a press is worth.
 *
 * The reason to press rather than wait is the combo: presses inside three quarters of a second of each other
 * stack up to x3, and the stack decays the moment you stop, so a good press is a rhythm and not a number.
 * The ladder is eight steps: each one is visible from the start with its price, so the next thing to want is
 * always on screen. Progress lives in the run save. */
(function () {
  'use strict';
  const { W, H } = window.RunHost;

  // Drawn marks, not emoji: every glyph here is a path, so it renders the same on any device.
  const SVG = {
    spark: '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M8 1.6l1.7 4.7 4.7 1.7-4.7 1.7L8 14.4 6.3 9.7 1.6 8l4.7-1.7z" fill="#fde68a"/></svg>',
    anvil: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2 4.6h11.2c-.6 1.6-1.8 2.4-3.6 2.4H8.2v1.6h2.6v1.4H5.2v-1.4h1.6V7H6.2C3.9 7 2.6 6 2 4.6z" fill="#cbd5e1"/><rect x="4.4" y="11.4" width="7.2" height="1.4" rx=".6" fill="#94a3b8"/></svg>',
    hammer: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="2.6" y="3.4" width="10.8" height="4" rx="1" fill="#cbd5e1"/><rect x="7.1" y="7" width="1.9" height="6.4" rx=".8" fill="#a16207"/></svg>'
  };
  const TARGET = 6000;
  const UPG = [
    { n: 'Heavier hammer', d: '+1 per press', cost: 25, at: 0, power: 1 },
    { n: 'Bellows', d: '+0.5 / s', cost: 80, at: 0, auto: 0.5 },
    { n: 'Steel head', d: '+2 per press', cost: 200, at: 60, power: 2 },
    { n: 'Apprentice', d: '+2 / s', cost: 500, at: 260, auto: 2 },
    { n: 'Quench', d: '+60% per press', cost: 700, at: 900, mult: 1.6 },
    { n: 'Forge crew', d: 'x1.5 per press, +3 / s', cost: 1600, at: 2400, mult: 1.5, auto: 3 },
    { n: 'Masterwork', d: '+8 per press', cost: 1200, at: 2400, power: 8 },
    { n: 'Guild contract', d: 'x2 per press', cost: 1800, at: 3600, mult: 2 }
  ];
  const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : Math.floor(n).toLocaleString('en-US'));

  function Tap(host, o) {
    this.h = host; this.d = host.d; this.lvl = o.level; this.diff = o.diff;
    this.t = 0; this.over = false; this.pressT = 0; this.streak = 0; this.heat = 0; this.pop = []; this.saveT = 0;
    const sv = (host.engLoad && host.engLoad()) || null;
    this.sparks = sv ? sv.sparks : 0;
    this.life = sv ? sv.life : 0;
    this.bought = sv && sv.bought && sv.bought.length === UPG.length ? sv.bought.slice() : UPG.map(() => false);
    this.presses = sv ? sv.presses : 0;
    this.target = Math.round(TARGET * this.diff);
    this.h.banner('SPARKFORGE', 'press the anvil: every press counts', '#fde68a');
  }
  Tap.prototype.power = function () {
    let p = 1, m = 1;
    for (let i = 0; i < UPG.length; i++) if (this.bought[i]) { if (UPG[i].power) p += UPG[i].power; if (UPG[i].mult) m *= UPG[i].mult; }
    return p * m;
  };
  Tap.prototype.auto = function () { let a = 0; for (let i = 0; i < UPG.length; i++) if (this.bought[i] && UPG[i].auto) a += UPG[i].auto; return a; };
  Tap.prototype.combo = function () { return 1 + Math.min(2, this.streak * 0.05); };
  Tap.prototype.save = function () { if (this.h.engSave) this.h.engSave({ sparks: this.sparks, life: this.life, bought: this.bought, presses: this.presses }); };
  Tap.prototype.press = function () {
    if (this.over) return;
    if (this.t - this.pressT < 0.75) this.streak++; else this.streak = 0;
    this.pressT = this.t; this.presses++; this.heat = 1;
    const g = this.power() * this.combo();
    this.sparks += g; this.life += g;
    this.pop.push({ x: this.cx + (Math.random() - 0.5) * 90, y: this.cy - 40, t: 1, s: '+' + fmt(g) + (this.combo() > 1.05 ? ' x' + this.combo().toFixed(1) : '') });
  };
  Tap.prototype.buy = function (i) {
    if (this.over || this.bought[i]) return;
    if (this.life < UPG[i].at || this.sparks < UPG[i].cost) return;
    this.sparks -= UPG[i].cost; this.bought[i] = true; this.save();
    this.h.text(this.cx, this.cy - 60, UPG[i].n.toUpperCase(), '#fde68a', 18);
  };
  Tap.prototype.tool = function (id) { if (id[0] === 'u') this.buy(+id.slice(1)); };
  Tap.prototype.UPGat = function (i) { return UPG[i].at; };
  Tap.prototype.upCostAt = function (i) { return UPG[i].cost; };
  Tap.prototype.pointer = function (type, x, y) {
    if (type !== 'down' || this.over) return;
    if (Math.hypot(x - this.cx, y - this.cy) <= this.cr) this.press();
  };
  Tap.prototype.key = function (e) { if (e.code === 'Space') { this.press(); return; } return false; };
  Tap.prototype.update = function (dt) {
    if (this.over) return;
    this.t += dt;
    const a = this.auto();
    if (a > 0) { const g = a * dt; this.sparks += g; this.life += g; }
    if (this.t - this.pressT > 0.75 && this.streak > 0) this.streak = 0;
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
    setTimeout(() => this.h.finish({
      win: true, score: Math.round(this.life / 8) + this.presses,
      sub: fmt(this.life) + ' sparks struck.',
      lines: [['Sparks', fmt(this.life)], ['Presses', this.presses], ['Best combo', 'x' + this.combo().toFixed(1)],
        ['Upgrades', this.bought.filter(Boolean).length + ' / ' + UPG.length], ['Time', Math.round(this.t) + 's']]
    }), 1300);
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
    if (k > 1.05) h.label('x' + k.toFixed(1) + ' COMBO', this.cx, this.cy - this.cr - 16, Math.max(14, this.cr * 0.2), '#fdba74', 'center');
    for (const p of this.pop) { ctx.globalAlpha = Math.max(0, p.t); h.label(p.s, p.x, p.y, 16, '#fde68a', 'center'); ctx.globalAlpha = 1; }
    // the ladder, drawn so the next thing to want is always visible
    const lx = W * 0.58, lw = W - lx - 16;
    ctx.fillStyle = 'rgba(5,7,14,.55)'; ctx.fillRect(lx, 70, lw, H - 86);
    h.label('THE LADDER', lx + lw / 2, 88, 12, 'rgba(226,232,240,.7)', 'center');
    const rowH = Math.max(16, (H - 120) / UPG.length);
    for (let i = 0; i < UPG.length; i++) {
      const y = 106 + i * rowH, has = this.bought[i], open = this.life >= UPG[i].at, can = open && this.sparks >= UPG[i].cost;
      ctx.globalAlpha = has ? 1 : can ? 0.95 : open ? 0.6 : 0.3;
      const sz = Math.max(10, rowH * 0.38);
      h.label((has ? '✓ ' : open ? '• ' : '· ') + UPG[i].n, lx + 10, y, sz, has ? '#86efac' : '#e2e8f0', 'left');
      h.label(UPG[i].d, lx + 10, y + rowH * 0.44, Math.max(9, rowH * 0.3), 'rgba(148,163,184,.9)', 'left');
      h.label(has ? 'owned' : open ? fmt(UPG[i].cost) : 'unlocks ' + fmt(UPG[i].at), lx + lw - 10, y + rowH * 0.44, Math.max(9, rowH * 0.32), has ? '#86efac' : '#fde68a', 'right');
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = 'rgba(5,7,14,.85)'; ctx.fillRect(0, 0, W, 58);
    h.label(fmt(this.sparks) + ' sparks', 14, 26, 22, '#fde68a', 'left');
    h.label(fmt(this.power()) + ' / press', 168, 26, 16, '#fdba74', 'left');
    h.bar(14, 44, W - 28, 9, Math.min(1, this.life / this.target), '#7c2d12', '#fbbf24', '');
    h.label(fmt(this.life) + ' of ' + fmt(this.target) + ' struck', 14, 66, 11, 'rgba(226,232,240,.75)', 'left');
    if (this.auto() > 0) h.label(fmt(this.auto()) + ' / s', 340, 26, 13, '#86efac', 'left');
  };

  Tap.prototype.toolbarHTML = function () {
    const cards = UPG.map((u, i) => `<button class="tb-card" data-tool="u${i}"><b>${u.n}</b><small>${u.d}</small><span class="tb-cost" data-ucost="${i}"></span></button>`).join('');
    return `<div class="tb-group">${cards}</div>`;
  };
  Tap.prototype.toolbarUpdate = function (tb) {
    for (let i = 0; i < UPG.length; i++) {
      const b = tb.querySelector(`[data-tool="u${i}"]`), c = tb.querySelector(`[data-ucost="${i}"]`);
      if (!b || !c) continue;
      const has = this.bought[i], open = this.life >= UPG[i].at;
      c.innerHTML = has ? 'owned' : open ? SVG.spark + ' ' + fmt(UPG[i].cost) : 'unlocks at ' + fmt(UPG[i].at);
      b.disabled = has || !open || this.sparks < UPG[i].cost;
    }
  };

  window.RunEngines.tap = {
    label: 'Button Clicker', icon: SVG.anvil,
    goal: (d) => `Press the anvil in ${d.name}, build the combo, and strike ${fmt(TARGET)} sparks.`,
    controls: ['Click the anvil (or <kbd>Space</kbd>) to press', 'Press again within 0.75s to stack the combo, up to x3', 'Buy a rung of the ladder under the field when you can afford it'],
    meta: (G) => [
      { k: 'gold', name: 'Cold start', icon: SVG.spark, desc: '+25 starting sparks', base: 120, max: Infinity },
      { k: 'dmg', name: 'Tempered hands', icon: SVG.hammer, desc: '+10% per press', base: 180, max: Infinity },
      { k: 'auto', name: 'Bellows boy', icon: SVG.spark, desc: '+0.2 / s from the start', base: 160, max: Infinity },
      { k: 'combo', name: 'Rhythm', icon: SVG.anvil, desc: 'combo builds 20% faster', base: 220, max: Infinity }
    ],
    create: (host, o) => new Tap(host, o)
  };
})();
