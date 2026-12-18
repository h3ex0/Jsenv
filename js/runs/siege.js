/* Engine: Endless Siege — tower defense with no last wave.
 * Two lanes merge into one road that ends at your core. Waves never stop and get
 * harder forever; towers and research have no level cap. From wave 10 you may
 * Ascend: the run ends and pays Ascension Shards, spent on a permanent tree that
 * also has no cap. Losing pays half the shards.
 */
(function () {
  'use strict';
  const { W, rand, esc, rs } = window.RunHost;
  const E = window.Engine;
  const T = 60, COLS = 16, ROWS = 9, ASCEND_AT = 10;
  /* Map layouts: two lanes that merge into one road ending at the core. */
  const LAYOUTS = [
    { lanes: [[[-1, 2], [4, 2], [4, 5]], [[-1, 8], [4, 8], [4, 5]]], trunk: [[4, 5], [8, 5], [8, 2], [12, 2], [12, 7], [14, 7]], core: { c: 14, r: 7 } },
    { lanes: [[[-1, 7], [4, 7], [4, 4]], [[-1, 1], [4, 1], [4, 4]]], trunk: [[4, 4], [8, 4], [8, 7], [12, 7], [12, 2], [14, 2]], core: { c: 14, r: 2 } },
    { lanes: [[[-1, 3], [3, 3], [3, 6], [7, 6]], [[7, 0], [7, 6]]], trunk: [[7, 6], [10, 6], [10, 2], [13, 2], [13, 5], [14, 5]], core: { c: 14, r: 5 } }
  ];
  let LANES, TRUNK, CORE, PATHS, BLOCKED;
  const TOWERS = [
    { key: 'u0', cost: 50, dmg: 8, rate: 0.4, range: 130, kind: 'bolt', role: 'Rapid bolts' },
    { key: 'u1', cost: 110, dmg: 55, rate: 1.7, range: 250, kind: 'rail', role: 'Pierces armor' },
    { key: 'u2', cost: 85, dmg: 4, rate: 0.8, range: 130, kind: 'frost', role: 'Slows an area' },
    { key: 'u3', cost: 150, dmg: 30, rate: 1.5, range: 170, kind: 'mortar', splash: 70, role: 'Splash', wave: 8 },
    { key: 'u4', cost: 260, dmg: 24, rate: 1.1, range: 175, kind: 'chain', chains: 4, role: 'Chain lightning', wave: 16 }
  ];
  const RESEARCH = [
    { k: 'dmg', key: 'Z', icon: '🔥', name: 'Sharpen', desc: '+12% damage', base: 120, g: 1.55 },
    { k: 'rate', key: 'X', icon: '💨', name: 'Drill', desc: '+6% fire rate', base: 150, g: 1.6 },
    { k: 'vault', key: 'C', icon: '🏦', name: 'Treasury', desc: '+2% interest per wave', base: 100, g: 1.7 }
  ];
  const AFFIXES = [
    { k: 'shield', name: 'Shielded', desc: 'Armored hides' },
    { k: 'swift', name: 'Swift', desc: '+30% speed' },
    { k: 'regen', name: 'Regenerating', desc: 'Heal 3% per second' },
    { k: 'horde', name: 'Horde', desc: '60% more, weaker foes' }
  ];
  /* Permanent ascension tree: every node has unlimited levels. */
  const TREE = [
    { k: 'might', icon: '⚔️', name: 'Runic Might', desc: '+15% tower damage', base: 2, g: 1.32 },
    { k: 'chest', icon: '💰', name: 'War Chest', desc: '+75 starting gold', base: 1, g: 1.28 },
    { k: 'walls', icon: '🧱', name: 'Deep Walls', desc: '+5 core HP', base: 2, g: 1.35 },
    { k: 'haste', icon: '⚡', name: 'Quick Hands', desc: '+5% fire rate', base: 3, g: 1.4 },
    { k: 'bounty', icon: '🪙', name: 'Bounty', desc: '+10% gold per kill', base: 3, g: 1.38 },
    { k: 'warp', icon: '🌀', name: 'Warp Start', desc: 'Start 5 waves later, with gold to match', base: 6, g: 1.6 }
  ];
  const treeCost = (n, lv) => Math.ceil(n.base * Math.pow(n.g, lv));
  const resCost = (n, lv) => Math.ceil(n.base * Math.pow(n.g, lv));
  function asc(host) {
    const r = rs(host.id);
    if (!r.asc) r.asc = { shards: 0, total: 0, count: 0, bestWave: 0, lv: {} };
    return r.asc;
  }
  const shardsFor = (wave) => (wave < ASCEND_AT ? 0 : Math.floor(2 * Math.pow((wave - 5) / 5, 1.6)));
  const warpGold = (waves) => Math.round(waves * 55 * Math.pow(1.07, waves));

  /* ---------- paths ---------- */
  function buildPath(lane) {
    const nodes = lane.concat(TRUNK.slice(1));
    const pts = nodes.map(([c, r]) => [c * T + T / 2, r * T + T / 2]);
    let len = 0; const seg = [];
    for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); seg.push(l); len += l; }
    return { nodes, pts, seg, len };
  }
  function setLayout(i) {
    const L = LAYOUTS[i] || LAYOUTS[0];
    LANES = L.lanes; TRUNK = L.trunk; CORE = L.core;
    PATHS = LANES.map(buildPath);
    BLOCKED = new Set();
    for (const p of PATHS) for (let k = 0; k < p.nodes.length - 1; k++) {
      let [c, r] = p.nodes[k]; const [c2, r2] = p.nodes[k + 1];
      while (c !== c2 || r !== r2) { BLOCKED.add(c + ',' + r); c += Math.sign(c2 - c); r += Math.sign(r2 - r); }
      BLOCKED.add(c2 + ',' + r2);
    }
    for (let c = 13; c < 16; c++) for (let r = CORE.r - 1; r <= CORE.r + 1; r++) BLOCKED.add(c + ',' + r);
  }
  setLayout(0);
  function posAt(P, dist) {
    for (let i = 0; i < P.seg.length; i++) {
      if (dist <= P.seg[i]) { const k = dist / P.seg[i], a = P.pts[i], b = P.pts[i + 1]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; }
      dist -= P.seg[i];
    }
    return P.pts[P.pts.length - 1];
  }

  function Siege(host) {
    this.h = host; this.d = host.d; this.G = host.G;
    const m = (k) => host.metaLv(k), A = asc(host), a = (k) => A.lv[k] || 0;
    this.A = A;
    const th = window.runTheme(this.d.id, 'siege'); this.th = th;
    setLayout(th.layout || 0);
    this.core = th.core || 'the ' + this.d.gens[5].name;
    this.rnames = RESEARCH.map((n, i) => (th.research || [])[i] || n.name);
    this.dmgMul = (1 + 0.08 * m('dmg')) * (1 + 0.15 * a('might')) * (1 + 0.05 * A.count) * host.prestigeBonus();
    this.rateMul = 1 + 0.05 * a('haste');
    this.goldMul = (1 + 0.08 * m('salvage')) * (1 + 0.1 * a('bounty'));
    this.wave = 5 * a('warp');
    this.gold = 180 + 40 * m('gold') + 75 * a('chest') + warpGold(this.wave);
    this.lives = 20 + 2 * m('shield') + 5 * a('walls'); this.maxLives = this.lives;
    this.res = { dmg: 0, rate: 0, vault: 0 };
    this.towers = []; this.foes = []; this.shots = []; this.fx = [];
    this.queue = []; this.spawnT = 0; this.breakT = 0; this.kills = 0; this.t = 0; this.cleared = true;
    this.startWaveNo = this.wave; this.affix = null;
    this.place = null; this.sel = null; this.over = false;
  }

  Siege.prototype.unlocked = function (i) { return !TOWERS[i].wave || this.wave >= TOWERS[i].wave; };
  Siege.prototype.canAscend = function () { return this.wave >= ASCEND_AT && !this.over; };
  Siege.prototype.startWave = function () {
    if (this.queue.length || this.over) return;
    if (this.wave > this.startWaveNo && this.breakT > 0) {
      const bonus = Math.round(this.breakT * 4 + (this.foes.length ? 15 + this.wave : 0));
      this.gold += bonus; this.h.text(W / 2, 92, `Early call +${bonus} gold`, '#fde68a', 16);
    }
    this.wave++; this.breakT = 0; this.cleared = false;
    const w = this.wave;
    this.affix = w >= 12 && w % 10 !== 0 ? AFFIXES[(w * 7) % AFFIXES.length] : null;
    let n = Math.min(40, 6 + Math.floor(w * 1.5));
    if (this.affix && this.affix.k === 'horde') n = Math.round(n * 1.6);
    for (let i = 0; i < n; i++) {
      const r = Math.random();
      let kind = w >= 3 && i % 3 === 2 ? 'f1' : w % 4 === 0 && i % 2 ? 'fast' : 'f0';
      if (w >= 12 && r < 0.10) kind = 'healer';
      else if (w >= 9 && r < 0.22) kind = 'shielded';
      else if (w >= 6 && r < 0.32) kind = 'splitter';
      this.queue.push(kind);
    }
    if (w % 10 === 0) for (let b = 0; b < 1 + Math.floor(w / 30); b++) this.queue.push('boss');
    for (const t of TOWERS) if (t.wave === w) this.h.text(W / 2, 120, `New tower unlocked: ${this.d.gens[+t.key[1]].name}`, '#86efac', 18, 2.2);
    const boss = w % 10 === 0;
    this.h.banner((boss ? 'BOSS WAVE ' : 'WAVE ') + w, boss ? this.d.boss + ' leads the assault!' : this.affix ? `${this.affix.name}: ${this.affix.desc}` : n + ' enemies incoming', boss ? '#ff6b6b' : this.affix ? '#fdba74' : '#93c5fd');
  };
  Siege.prototype.spawn = function (kind) {
    const w = this.wave, s = Math.pow(1.15, w - 1), af = this.affix ? this.affix.k : '';
    const base = kind === 'boss' ? { sk: 'boss', hp: 900, speed: 28, h: 96, gold: 120, leak: 10 }
      : kind === 'f1' ? { sk: 'f1', hp: 80, speed: 40, h: 58, gold: 9, leak: 2, armor: 3 }
      : kind === 'fast' ? { sk: 'f0', hp: 14, speed: 105, h: 36, gold: 3, leak: 1 }
        : kind === 'shielded' ? { sk: 'f1', hp: 60, speed: 44, h: 56, gold: 11, leak: 2, shield: 85, tag: '🔷' }
          : kind === 'healer' ? { sk: 'f1', hp: 70, speed: 38, h: 56, gold: 12, leak: 2, mend: 9, tag: '✚' }
            : kind === 'splitter' ? { sk: 'f0', hp: 70, speed: 52, h: 50, gold: 8, leak: 1, split: true, tag: '🪓' }
              : { sk: 'f0', hp: 24, speed: 60, h: 44, gold: 4, leak: 1 };
    let hp = base.hp * s * (af === 'horde' ? 0.7 : 1), speed = base.speed * (af === 'swift' ? 1.3 : 1);
    const armor = ((base.armor || 0) + (af === 'shield' ? 4 : 0)) * Math.sqrt(s);
    const gold = Math.round(base.gold * Math.pow(1.06, w));
    const lane = kind === 'boss' ? (this.queue.length % 2) : (this.spawnN = (this.spawnN || 0) + 1) % 2;
    this.foes.push({ kind, sk: base.sk, P: PATHS[lane], dist: -20, hp, max: hp, speed, h: base.h, gold, leak: base.leak, armor, shield: (base.shield || 0) * s, mend: base.mend || 0, split: !!base.split, tag: base.tag,
      regen: af === 'regen' ? 0.03 : 0, slow: 0, flash: 0, x: -50, y: 0 });
  };

  /* ---------- input ---------- */
  Siege.prototype.cell = function (x, y) { return [Math.floor(x / T), Math.floor(y / T)]; };
  Siege.prototype.buildable = function (c, r) {
    return c >= 0 && r >= 1 && c < COLS && r < ROWS && !BLOCKED.has(c + ',' + r) && !this.towers.some((t) => t.c === c && t.r === r);
  };
  Siege.prototype.pointer = function (type, x, y, e) {
    if (type !== 'down') return;
    if (e && e.button === 2) { this.place = null; this.sel = null; return; }
    const [c, r] = this.cell(x, y);
    const t = this.towers.find((q) => q.c === c && q.r === r);
    if (t) { this.sel = t; this.place = null; return; }
    if (this.place != null) {
      const def = TOWERS[this.place];
      if (!this.buildable(c, r)) { this.h.text(x, y - 20, "Can't build here", '#fca5a5', 13); return; }
      if (this.gold < def.cost) { this.h.text(x, y - 20, 'Not enough gold', '#fca5a5', 13); return; }
      this.gold -= def.cost;
      const nt = { type: this.place, c, r, x: c * T + T / 2, y: r * T + T / 2, lv: 1, cd: 0, spent: def.cost, ang: 0, kick: 0 };
      this.towers.push(nt);
      this.h.burst(nt.x, nt.y, 16, `hsl(${this.d.hue} 90% 70%)`, 160);
      if (!this.h.keys.ShiftLeft && !this.h.keys.ShiftRight) this.place = null;
      return;
    }
    this.sel = null;
  };
  Siege.prototype.key = function (e) {
    const n = +e.key;
    if (n >= 1 && n <= TOWERS.length) { if (this.unlocked(n - 1)) { this.place = n - 1; this.sel = null; } }
    else if (e.code === 'KeyN' || e.code === 'Space') this.startWave();
    else if (e.code === 'KeyU' && this.sel) this.upgrade();
    else if (e.code === 'KeyS' && this.sel) this.sell();
    else if (e.code === 'KeyA') this.ascend();
    else if (e.code === 'KeyZ') this.research('dmg');
    else if (e.code === 'KeyX') this.research('rate');
    else if (e.code === 'KeyC') this.research('vault');
    else if (e.code === 'Escape') { this.place = null; this.sel = null; }
    else return false;
  };
  Siege.prototype.upCost = function (t) { return Math.round(TOWERS[t.type].cost * 0.7 * Math.pow(1.5, t.lv - 1)); };
  Siege.prototype.upgrade = function () {
    const t = this.sel; if (!t) return;
    const c = this.upCost(t); if (this.gold < c) return;
    this.gold -= c; t.spent += c; t.lv++;
    this.h.burst(t.x, t.y, 24, '#fde68a', 200); this.h.text(t.x, t.y - 40, 'LEVEL ' + t.lv, '#fde68a', 15);
  };
  Siege.prototype.sell = function () {
    const t = this.sel; if (!t) return;
    this.gold += Math.round(t.spent * 0.7); this.towers.splice(this.towers.indexOf(t), 1); this.sel = null;
  };
  Siege.prototype.research = function (k) {
    const n = RESEARCH.find((x) => x.k === k), c = resCost(n, this.res[k]);
    if (this.gold < c) return;
    this.gold -= c; this.res[k]++;
    this.h.text(W / 2, 140, `${n.icon} ${this.rnames[RESEARCH.indexOf(n)]} → ${this.res[k]}`, '#fde68a', 17);
  };
  Siege.prototype.ascend = function () { if (this.canAscend()) this.end(true); };

  Siege.prototype.toolbarHTML = function () {
    const d = this.d;
    return `<div class="tb-group">${TOWERS.map((tw, i) => `
      <button class="tb-card" data-tool="t${i}" title="${esc(d.gens[+tw.key[1]].name)}: ${tw.role}">
        <span class="tb-key">${i + 1}</span><img src="assets/sprites/${d.id}/${tw.key}.webp" alt="" onerror="this.replaceWith('${d.gens[+tw.key[1]].icon}')">
        <b>${esc(d.gens[+tw.key[1]].name)}</b><small>${tw.role}</small><span class="tb-cost">🪙 ${tw.cost}</span>
        <span class="tb-lock" data-lock>🔒 Wave ${tw.wave || 0}</span>
      </button>`).join('')}</div>
      <div class="tb-group">
        <div class="tb-sel" data-sel></div>
        <div class="tb-research">${RESEARCH.map((n, i) => `<button class="btn tiny" data-tool="r-${n.k}" title="${esc(n.desc)}"><span class="tb-key">${n.key}</span>${n.icon} ${esc(this.rnames[i])} <b data-rl></b><small data-rc></small></button>`).join('')}</div>
        <button class="tb-card wide" data-tool="wave"><span class="tb-key">N</span><b>⏩ Next wave</b><small data-wv></small></button>
        <button class="tb-card wide ult" data-tool="ascend"><span class="tb-key">A</span><b>✨ Ascend</b><small data-as></small></button>
      </div>`;
  };
  Siege.prototype.tool = function (t) {
    if (/^t\d$/.test(t)) { const i = +t[1]; if (this.unlocked(i)) { this.place = this.place === i ? null : i; this.sel = null; } }
    if (t === 'wave') this.startWave();
    if (t === 'ascend') this.ascend();
    if (t === 'up') this.upgrade();
    if (t === 'sell') this.sell();
    if (t.startsWith('r-')) this.research(t.slice(2));
  };
  Siege.prototype.toolbarUpdate = function (tb) {
    tb.querySelectorAll('[data-tool^="t"]').forEach((b) => {
      const i = +b.dataset.tool[1], un = this.unlocked(i);
      b.disabled = !un || this.gold < TOWERS[i].cost; b.classList.toggle('aiming', this.place === i);
      b.querySelector('[data-lock]').style.display = un ? 'none' : '';
    });
    tb.querySelectorAll('[data-tool^="r-"]').forEach((b) => {
      const n = RESEARCH.find((x) => 'r-' + x.k === b.dataset.tool), c = resCost(n, this.res[n.k]);
      b.disabled = this.gold < c; b.querySelector('[data-rl]').textContent = 'Lv ' + this.res[n.k]; b.querySelector('[data-rc]').textContent = '🪙 ' + E.fmt(c);
    });
    const wv = tb.querySelector('[data-tool="wave"]');
    wv.disabled = this.queue.length > 0;
    wv.querySelector('[data-wv]').textContent = this.queue.length ? 'Wave in progress' : this.wave === this.startWaveNo ? 'Start the first wave' : this.foes.length ? 'Stack it now for bonus gold' : `Auto in ${Math.ceil(this.breakT)}s · early bonus`;
    const as = tb.querySelector('[data-tool="ascend"]');
    as.disabled = !this.canAscend();
    as.querySelector('[data-as]').textContent = this.canAscend() ? `Cash in now: +${shardsFor(this.wave)} shards` : `Available from wave ${ASCEND_AT}`;
    const sel = tb.querySelector('[data-sel]');
    const sig = this.sel ? this.sel.type + ':' + this.sel.lv + ':' + (this.gold >= this.upCost(this.sel)) : 'none';
    if (sel.dataset.sig !== sig) {
      sel.dataset.sig = sig;
      if (!this.sel) sel.innerHTML = '<small class="muted">Click a tower to upgrade it. Levels never cap.<br>Shift-click to place several.</small>';
      else {
        const t = this.sel, nm = this.d.gens[+TOWERS[t.type].key[1]].name, s = this.stats(t);
        sel.innerHTML = `<b>${esc(nm)} · Lv ${t.lv}</b><small class="muted">${E.fmt(s.dmg)} dmg</small>
          <button class="btn tiny" data-tool="up" ${this.gold < this.upCost(t) ? 'disabled' : ''}>⬆ Upgrade [U] 🪙 ${E.fmt(this.upCost(t))}</button>
          <button class="btn tiny" data-tool="sell">Sell [S] +${E.fmt(Math.round(t.spent * 0.7))}</button>`;
      }
    }
  };

  /* ---------- simulation ---------- */
  Siege.prototype.stats = function (t) {
    const d = TOWERS[t.type], k = Math.pow(1.5, t.lv - 1);
    return { dmg: d.dmg * k * this.dmgMul * (1 + 0.12 * this.res.dmg) * this.h.recruitBonus(+d.key[1]),
      rate: d.rate / (this.rateMul * (1 + 0.06 * this.res.rate)), range: d.range * Math.min(1.5, 1 + 0.05 * (t.lv - 1)),
      kind: d.kind, splash: d.splash, chains: d.chains };
  };
  Siege.prototype.update = function (dt) {
    if (this.over) return;
    this.t += dt;
    if (!this.queue.length && !this.foes.length && this.wave > this.startWaveNo) {
      if (!this.cleared) {
        this.cleared = true;
        const clear = 20 + 5 * this.wave, cap = 25 + 12 * this.wave;
        const interest = Math.min(cap, Math.floor(this.gold * 0.02 * this.res.vault));
        this.gold += clear + interest;
        this.h.text(W / 2, 92, `Wave ${this.wave} cleared +${clear}${interest ? ` · interest +${interest}` : ''}`, '#86efac', 17);
        this.breakT = 7;
      }
      this.breakT -= dt;
      if (this.breakT <= 0) { this.breakT = 0; this.startWave(); }
    }
    if (this.queue.length) { this.spawnT -= dt; if (this.spawnT <= 0) { this.spawn(this.queue.shift()); this.spawnT = this.queue[0] === 'boss' ? 2.2 : Math.max(0.3, 0.7 - this.wave * 0.005); } }
    for (const f of this.foes) {
      f.flash = Math.max(0, f.flash - dt); f.slow = Math.max(0, f.slow - dt);
      if (f.regen) f.hp = Math.min(f.max, f.hp + f.max * f.regen * dt);
      f.dist += f.speed * (f.slow > 0 ? 0.55 : 1) * dt;
      [f.x, f.y] = posAt(f.P, f.dist);
      if (f.dist >= f.P.len) {
        f.hp = 0; f.leaked = true; this.lives -= f.leak; this.h.shake(8); this.h.flash(0.15);
        this.h.text(f.x, f.y - 40, '-' + f.leak + ' ❤', '#f87171', 18);
      }
    }
    for (const t of this.towers) {
      const s = this.stats(t);
      t.cd -= dt; t.kick = Math.max(0, t.kick - dt * 5);
      let tgt = null, best = -1;
      for (const f of this.foes) if (f.hp > 0 && f.dist > 0 && Math.hypot(f.x - t.x, f.y - t.y) <= s.range && f.dist > best) { best = f.dist; tgt = f; }
      if (tgt) t.ang = Math.atan2(tgt.y - t.y, tgt.x - t.x);
      if (!tgt || t.cd > 0) continue;
      t.cd = s.rate; t.kick = 1;
      if (s.kind === 'rail') { this.hit(tgt, s.dmg, false, true); this.fx.push({ k: 'beam', x1: t.x, y1: t.y - 20, x2: tgt.x, y2: tgt.y, life: 0.15 }); }
      else if (s.kind === 'frost') { for (const f of this.foes) if (Math.hypot(f.x - t.x, f.y - t.y) <= s.range) { f.slow = 1.5; this.hit(f, s.dmg, true); } this.fx.push({ k: 'ring', x: t.x, y: t.y, r: s.range, life: 0.35 }); }
      else if (s.kind === 'chain') {
        const pts = [[t.x, t.y - 22]], hit = new Set(); let cur = tgt, dmg = s.dmg;
        for (let j = 0; j <= s.chains && cur; j++) {
          hit.add(cur); this.hit(cur, dmg); pts.push([cur.x, cur.y]); dmg *= 0.8;
          let nx = null, nd = 120; for (const f of this.foes) if (!hit.has(f) && f.hp > 0) { const dd = Math.hypot(f.x - cur.x, f.y - cur.y); if (dd < nd) { nd = dd; nx = f; } }
          cur = nx;
        }
        this.fx.push({ k: 'zap', pts, life: 0.2 });
      } else this.shots.push({ x: t.x, y: t.y - 22, tgt, dmg: s.dmg, splash: s.splash, kind: s.kind, sx: t.x, sy: t.y - 22, p: 0 });
    }
    for (const s of this.shots) {
      if (s.kind === 'mortar') {
        s.p += dt / 0.7; const tx = s.tgt.x, ty = s.tgt.y;
        s.x = s.sx + (tx - s.sx) * s.p; s.y = s.sy + (ty - s.sy) * s.p - Math.sin(Math.PI * s.p) * 90;
        if (s.p >= 1) { s.done = true; for (const f of this.foes) if (Math.hypot(f.x - tx, f.y - ty) < s.splash) this.hit(f, s.dmg); this.h.burst(tx, ty, 22, '#fb923c', 220); this.fx.push({ k: 'ring', x: tx, y: ty, r: s.splash, life: 0.3, c: '#fb923c' }); }
      } else {
        const dx = s.tgt.x - s.x, dy = s.tgt.y - s.y, dd = Math.hypot(dx, dy), st = 700 * dt;
        if (dd < st + 6 || s.tgt.hp <= 0) { s.done = true; if (s.tgt.hp > 0) this.hit(s.tgt, s.dmg); }
        else { s.x += dx / dd * st; s.y += dy / dd * st; }
      }
    }
    this.shots = this.shots.filter((s) => !s.done);
    for (const f of this.foes) if (f.mend) for (const o of this.foes) if (o !== f && o.hp > 0 && o.hp < o.max && Math.abs(o.dist - f.dist) < 90) o.hp = Math.min(o.max, o.hp + f.mend * dt);
    for (const f of this.foes) if (f.hp <= 0 && !f.leaked && !f.paid) {
      f.paid = true; this.kills++;
      const g = Math.round(f.gold * this.goldMul); this.gold += g;
      this.h.text(f.x, f.y - 30, '+' + g, '#fde68a', 13);
      this.h.anim.die({ x: f.x, y: f.y + f.h * 0.4 }, f.sk, f.h, { fromX: CORE.c * T + T, boss: f.kind === 'boss', color: f.kind === 'boss' ? '#fde68a' : '#fdba74', flip: f.x < CORE.c * T + T });
      if (f.kind === 'boss') { this.h.banner('BOSS SLAIN', 'The siege goes on…', '#fde68a'); this.h.shake(20); }
      if (f.split) { // a splitter breaks into two fast ones on the same spot
        for (let k = 0; k < 2; k++) {
          this.foes.push({ kind: 'fast', sk: 'f0', P: f.P, dist: f.dist, hp: f.max * 0.3, max: f.max * 0.3, speed: 108, h: 34, gold: 2, leak: 1, armor: 0, shield: 0, slow: 0, flash: 0, x: f.x, y: f.y });
        }
        this.h.text(f.x, f.y - 44, 'SPLITS', '#fdba74', 13);
      }
    }
    this.foes = this.foes.filter((f) => f.hp > 0);
    for (const x of this.fx) x.life -= dt;
    this.fx = this.fx.filter((x) => x.life > 0);
    if (this.lives <= 0) this.end(false);
  };
  Siege.prototype.hit = function (f, dmg, quiet, pierce, src) {
    let d = pierce ? dmg : Math.max(dmg * 0.25, dmg - (f.armor || 0));
    if (f.shield > 0) { // a shield takes the damage first and breaks visibly
      const soak = Math.min(f.shield, d); f.shield -= soak; d -= soak;
      if (f.shield <= 0) this.h.burst(f.x, f.y - f.h * 0.5, 12, '#93c5fd', 200);
    }
    f.hp -= d; f.flash = 0.08;
    if (!quiet) this.h.anim.hit(f, src ? src.x : f.x - 20, src ? src.y : f.y, Math.random() < 0.55 ? E.fmt(Math.round(d)) : null, { color: '#fff', size: 12 });
  };
  Siege.prototype.end = function (ascended) {
    if (this.over) return;
    this.over = true;
    const A = this.A, full = shardsFor(this.wave), shards = ascended ? full : Math.floor(full / 2);
    A.shards += shards; A.total += shards; if (ascended) A.count++;
    const newBest = this.wave > A.bestWave; if (newBest) A.bestWave = this.wave;
    E.save();
    const score = Math.round(Math.pow(this.wave, 1.5) * 40 + this.kills * 4);
    this.h.banner(ascended ? 'ASCENDED' : (this.core + ' has fallen').toUpperCase(), ascended ? `+${shards} Ascension shards` : '', ascended ? '#fde68a' : '#f87171');
    setTimeout(() => this.h.finish({ win: ascended, title: ascended ? 'ASCENDED' : 'DEFEAT', score,
      sub: ascended ? `You ascended at wave ${this.wave}. The siege will be waiting.` : `Overrun on wave ${this.wave}.${newBest ? ' New highest wave!' : ''}`,
      extra: `+${shards} ✨ Ascension shards${ascended ? '' : ' (half, because the forge fell)'} · spend them in the tree on the menu`,
      lines: [['Wave reached', this.wave + (newBest ? ' (best)' : '')], ['Highest wave ever', A.bestWave], ['Enemies slain', this.kills], ['Towers built', this.towers.length],
        ['Strongest tower', 'Lv ' + Math.max(0, ...this.towers.map((t) => t.lv))], ['Ascensions', A.count]] }), 1400);
  };
  Siege.prototype.giveUp = function () { this.end(false); };

  /* ---------- drawing ---------- */
  Siege.prototype.draw = function (ctx) {
    const h = this.h, hue = this.d.hue, th = this.th || {};
    const roadHue = th.roadHue != null ? th.roadHue : hue;
    h.drawBg(0.55, false, 3);
    // the world's own ground under the siege
    if (th.tint) {
      const n = parseInt(String(th.tint).slice(1), 16);
      ctx.fillStyle = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${th.tintA != null ? th.tintA : 0.45})`;
      ctx.fillRect(0, 0, W, ROWS * T);
      const deco = th.deco;
      for (let i = 0; i < 40; i++) {
        const x = ((i * 89 + this.t * 14 * (0.4 + (i % 5) * 0.2)) % (W + 40)) - 20;
        const y = 20 + ((i * 71) % 500) + Math.sin(this.t * 0.8 + i) * 14;
        if (deco === 'sparks') { ctx.fillStyle = `rgba(255,${150 + (i % 4) * 20},70,${0.12 + (i % 3) * 0.06})`; ctx.beginPath(); ctx.arc(x, y, 1.4 + (i % 2), 0, Math.PI * 2); ctx.fill(); }
        else if (deco === 'leaves') { ctx.fillStyle = `rgba(150,220,130,${0.10 + (i % 4) * 0.04})`; ctx.fillRect(x, y, 4, 2); }
        else if (deco === 'motes') { ctx.fillStyle = `rgba(190,160,255,${0.10 + (i % 4) * 0.05})`; ctx.beginPath(); ctx.arc(x, y, 1 + (i % 2), 0, Math.PI * 2); ctx.fill(); }
      }
    }
    ctx.strokeStyle = th.tint ? 'rgba(255,255,255,.035)' : 'rgba(255,255,255,.05)'; ctx.lineWidth = 1;
    for (let c = 0; c <= COLS; c++) { ctx.beginPath(); ctx.moveTo(c * T, T); ctx.lineTo(c * T, 540); ctx.stroke(); }
    for (let r = 1; r <= ROWS; r++) { ctx.beginPath(); ctx.moveTo(0, r * T); ctx.lineTo(W, r * T); ctx.stroke(); }
    // roads: dark bed, warm stone, marching dashes
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const road = (P) => { ctx.beginPath(); P.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); };
    ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = T * 0.86; PATHS.forEach(road);
    ctx.strokeStyle = `hsla(${roadHue},45%,32%,.55)`; ctx.lineWidth = T * 0.7; PATHS.forEach(road);
    ctx.setLineDash([10, 14]); ctx.lineDashOffset = -this.t * 40; ctx.strokeStyle = `hsla(${roadHue},90%,75%,.55)`; ctx.lineWidth = 3; PATHS.forEach(road);
    ctx.restore();
    // core: the forge heart, pulsing, with an HP bar
    const cx = CORE.c * T + T, cy = CORE.r * T + T / 2, pulse = 1 + 0.05 * Math.sin(this.t * 3);
    const g = ctx.createRadialGradient(cx, cy - 20, 10, cx, cy - 20, 110 * pulse);
    g.addColorStop(0, 'rgba(255,170,60,.55)'); g.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = g; ctx.fillRect(cx - 120, cy - 140, 240, 240);
    h.sprite('u5', cx, cy + 40, 110 * pulse, { glow: 'rgba(255,140,40,.9)', glowSize: 30 });
    h.anim.bar(this, cx - 50, cy - 86, 100, 10, this.lives / this.maxLives, '#dc2626', '#f97316', `${Math.max(0, this.lives)} / ${this.maxLives}`);
    // lane gates
    for (const L of LANES) { const [c, r] = L[0]; ctx.fillStyle = 'rgba(248,113,113,.3)'; if (c < 0) ctx.fillRect(0, r * T, 8, T); else ctx.fillRect(c * T, 0, T, 8); }
    // placement preview
    const p = h.pointer, [pc, pr] = this.cell(p.x, p.y);
    if (this.place != null) {
      const ok = this.buildable(pc, pr), def = TOWERS[this.place];
      ctx.fillStyle = ok ? 'rgba(74,222,128,.18)' : 'rgba(248,113,113,.22)'; ctx.fillRect(pc * T, pr * T, T, T);
      ctx.strokeStyle = ok ? 'rgba(74,222,128,.6)' : 'rgba(248,113,113,.6)'; ctx.beginPath(); ctx.arc(pc * T + T / 2, pr * T + T / 2, def.range, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.6; h.sprite(def.key, pc * T + T / 2, pr * T + T - 4, 54, { shadow: false }); ctx.globalAlpha = 1;
    }
    // towers
    for (const t of this.towers) {
      const s = this.stats(t), tier = Math.min(6, Math.floor((t.lv - 1) / 5));
      const ring = ['#a8a29e', '#86efac', '#60a5fa', '#c084fc', '#fbbf24', '#f87171', '#f0abfc'][tier];
      ctx.fillStyle = 'rgba(28,20,14,.9)'; ctx.strokeStyle = ring; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(t.x, t.y + 14, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (this.sel === t) { ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(t.x, t.y, s.range, 0, Math.PI * 2); ctx.stroke(); }
      ctx.strokeStyle = '#e7e5e4'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(t.x, t.y - 4);
      ctx.lineTo(t.x + Math.cos(t.ang) * (22 - t.kick * 6), t.y - 4 + Math.sin(t.ang) * (22 - t.kick * 6)); ctx.stroke();
      h.sprite(TOWERS[t.type].key, t.x, t.y + 24, 56, { shadow: false, glow: tier ? ring : null, glowSize: 8 + tier * 3 });
      if (t.lv > 1) h.label('' + t.lv, t.x + 20, t.y + 30, 12, ring, 'center');
    }
    // enemies
    for (const f of this.foes.slice().sort((a, b) => a.y - b.y)) {
      if (f.dist < 0) continue;
      if (f.tag) h.label(f.tag, f.x, f.y - f.h * 0.7, 12, '#e2e8f0', 'center');
      if (f.shield > 0) { ctx.save(); ctx.strokeStyle = 'rgba(147,197,253,.85)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(f.x, f.y + f.h * 0.2, f.h * 0.5, f.h * 0.55, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
      h.anim.sprite(f.sk, f, f.x, f.y + f.h * 0.4, f.h, { flash: f.flash, tint: f.slow > 0 ? 'hue-rotate(160deg) saturate(1.6)' : f.kind === 'fast' ? 'saturate(1.8) brightness(1.2)' : null, glow: f.kind === 'boss' ? 'rgba(255,60,60,.8)' : f.regen ? 'rgba(74,222,128,.7)' : null, glowSize: 22 });
      h.anim.bar(f, f.x - 18, f.y - f.h * 0.65, 36, 4, f.hp / f.max, '#ef4444', '#f97316');
    }
    // projectiles + fx
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const s of this.shots) { ctx.fillStyle = s.kind === 'mortar' ? '#fb923c' : '#fde68a'; ctx.beginPath(); ctx.arc(s.x, s.y, s.kind === 'mortar' ? 7 : 4, 0, Math.PI * 2); ctx.fill(); }
    for (const x of this.fx) {
      ctx.globalAlpha = Math.min(1, x.life / 0.2);
      if (x.k === 'beam') { ctx.strokeStyle = '#fef3c7'; ctx.lineWidth = 4 * x.life / 0.15; ctx.beginPath(); ctx.moveTo(x.x1, x.y1); ctx.lineTo(x.x2, x.y2); ctx.stroke(); }
      if (x.k === 'ring') { ctx.strokeStyle = x.c || '#7dd3fc'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x.x, x.y, x.r * (1.1 - x.life), 0, Math.PI * 2); ctx.stroke(); }
      if (x.k === 'zap') { ctx.strokeStyle = '#a5b4fc'; ctx.lineWidth = 3; ctx.beginPath(); x.pts.forEach(([a, b], i) => (i ? ctx.lineTo(a + rand(-5, 5), b + rand(-5, 5)) : ctx.moveTo(a, b))); ctx.stroke(); }
    }
    ctx.restore(); ctx.globalAlpha = 1;
    // HUD
    let x = 10;
    x += h.pill(`🪙 ${E.fmt(Math.floor(this.gold))} gold`, x, 16, '#fde68a') + 8;
    x += h.pill(`🌊 Wave ${this.wave} · ∞`, x, 16, '#93c5fd') + 8;
    if (this.affix) x += h.pill(`⚠ ${this.affix.name}`, x, 16, '#fdba74') + 8;
    x += h.pill(`☠ ${this.kills}`, x, 16) + 8;
    x += h.pill(`🏆 Best wave ${this.A.bestWave}`, x, 16, '#c4b5fd') + 8;
    if (this.canAscend()) h.pill(`✨ Ascend now: +${shardsFor(this.wave)}`, x, 16, '#fde68a');
    if (this.wave === this.startWaveNo) h.label('Build towers (keys 1–5), then press N to start the siege', W / 2, 92, 16, '#e5e7eb', 'center');
  };

  /* ---------- engine registration + ascension tree on the menu ---------- */
  window.RunEngines.siege = {
    label: 'Endless Siege', icon: '♾️', endless: true,
    goal: (d) => `The siege never ends. Hold ${window.runTheme(d.id, 'siege').core || 'the ' + d.gens[5].name} against ${d.boss}'s waves for as long as you can. Towers and research have no level cap. From wave ${ASCEND_AT} you can Ascend to cash the run in for shards that make every later run stronger.`,
    controls: ['<kbd>1</kbd>–<kbd>5</kbd> pick tower, click to build', 'Click a tower: <kbd>U</kbd> upgrade (no cap), <kbd>S</kbd> sell', '<kbd>Z</kbd><kbd>X</kbd><kbd>C</kbd> research', '<kbd>N</kbd> next wave · <kbd>A</kbd> ascend · <kbd>P</kbd> pause'],
    meta: (G) => [
      { k: 'gold', name: 'Supply Cache', icon: '📦', desc: '+40 starting gold', base: 100, max: Infinity },
      { k: 'dmg', name: 'Temper ' + G[1] + 's', icon: G[2], desc: '+8% tower damage', base: 180, max: Infinity },
      { k: 'shield', name: 'Ramparts', icon: G[4], desc: '+2 core HP', base: 140, max: Infinity },
      { k: 'salvage', name: G[7] + ' Salvage', icon: G[8], desc: '+8% gold per kill', base: 200, max: Infinity }
    ],
    menuExtra: (host) => {
      const A = asc(host), lv = (k) => A.lv[k] || 0;
      return `<div class="asc-tree">
        <div class="asc-head">✨ Ascension · <b>${E.fmt(A.shards)}</b> shards · ${A.count} ascension${A.count === 1 ? '' : 's'} (+${A.count * 5}% damage) · best wave <b>${A.bestWave}</b></div>
        <div class="asc-grid">${TREE.map((n) => {
          const c = treeCost(n, lv(n.k));
          return `<button class="asc-node" data-asc="${n.k}" ${A.shards < c ? 'disabled' : ''}><b>${n.icon} ${esc(n.name)} <span>Lv ${lv(n.k)}</span></b><small>${esc(n.desc)}</small><span class="cost">✨ ${E.fmt(c)}</span></button>`;
        }).join('')}</div>
        ${lv('warp') ? `<div class="muted small">Warp Start: your next run begins at wave ${5 * lv('warp') + 1}.</div>` : ''}
      </div>`;
    },
    menuBind: (host, ov) => {
      ov.querySelectorAll('[data-asc]').forEach((b) => b.onclick = () => {
        const A = asc(host), n = TREE.find((x) => x.k === b.dataset.asc), lv = A.lv[n.k] || 0, c = treeCost(n, lv);
        if (A.shards < c) return;
        A.shards -= c; A.lv[n.k] = lv + 1; E.save(); host.menu();
      });
    },
    create: (host) => new Siege(host)
  };
})();
