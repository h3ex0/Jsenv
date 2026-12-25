/* Engine: Tower Defense — build and upgrade towers along a path, survive 25 waves and the boss. */
(function () {
  'use strict';
  const { W, H, rand, esc } = window.RunHost;
  const T = 60, COLS = 16, ROWS = 9, WAVES = 30;
  /* The keep's art box on the board: 150 world units across, with a 140 ceiling on the height and a margin
     from the board's edge so the whole castle stays inside it. At a 390-wide page the board is drawn at 0.38,
     so 150 units is about 57 screen pixels - the smallest that still reads as a castle. */
  const KEEP_W = 150, KEEP_H_MAX = 140, KEEP_EDGE = 6;
  const LAYOUTS = [
    [[-1, 2], [3, 2], [3, 7], [7, 7], [7, 3], [11, 3], [11, 7], [14, 7], [14, 4], [15, 4]],
    [[-1, 7], [2, 7], [2, 2], [6, 2], [6, 6], [9, 6], [9, 2], [13, 2], [13, 7], [15, 7]],
    [[5, 0], [5, 3], [1, 3], [1, 7], [8, 7], [8, 2], [12, 2], [12, 6], [14, 6], [14, 3], [15, 3]],
    [[-1, 4], [4, 4], [4, 1], [8, 1], [8, 8], [11, 8], [11, 4], [15, 4]]
  ];
  let PATH = LAYOUTS[0];
  /* The rapid-fire tower was three times the raw damage per gold of the mortar and the chain tower, so a board
     of nothing but rapid fire beat a built-out one. Its damage is down and the towers whose value is an effect
     rather than a number are up: the choice is meant to be what the board does, not which tower has the best
     damage per gold. */
  const TOWERS = [
    { key: 'u0', cost: 50, dmg: 6, rate: 0.35, range: 125, kind: 'bolt', role: 'Rapid fire' },
    { key: 'u1', cost: 100, dmg: 62, rate: 1.6, range: 240, kind: 'rail', role: 'Sniper' },
    { key: 'u2', cost: 80, dmg: 5, rate: 0.7, range: 130, kind: 'cryo', slow: 0.5, role: 'Slows enemies' },
    { key: 'u3', cost: 140, dmg: 36, rate: 1.4, range: 165, kind: 'mortar', splash: 70, role: 'Splash damage', tier: 3 },
    // the fifth and sixth units join the defence as the waves get harder
    { key: 'u4', cost: 220, dmg: 30, rate: 1.1, range: 170, kind: 'chain', chains: 4, role: 'Chain lightning', wave: 6 },
    { key: 'u5', cost: 260, dmg: 0, rate: 0, range: 135, kind: 'aura', boost: 0.35, role: '+35% damage to towers in range', wave: 10 }
  ];

  /* Late-game tuning in one block, because every balance pass so far has had to hunt these through five call
     sites. window.__tdTune overrides any of them, set before the page loads, which is how the harness sweeps them. */
  const TUNE = Object.assign({
    POOL: 1.15,           // the enemy pool's step per wave
    LATE_W: 16,           // the wave the late ramp starts
    LATE_RAMP: 1.15,      // the pool's step per wave past LATE_W
    LEAK_W: 8,            // the wave a leak starts costing more than its card says
    LEAK_K: 1.0,          // extra leak damage per wave past LEAK_W
    LEAK_SCALE: 0.5,      // a breach's life cost: a minor enemy costs one life, a brute two and a half
    LEAK_CAP: 4,          // the most a leak can be multiplied, so one breach cannot eat a whole run
    CLIMB_AT: 0.18,       // climbers come up this share of the route back from the gate
    CLIMB_HP: 6,          // multiplier on a climber's pool-scaled health
    CLIMB_PER_WAVE: 1,    // climbers per wave from wave 15
    REPAIRS: 3,           // wall patches a run: the whole budget, so a leak costs a life that stays lost
    PATCH_HEAL: 0.25,     // share of the wall one patch restores
    COMBINE_PAYS: 1       // a merge pays for the level it grants
  }, (typeof window !== 'undefined' && window.__tdTune) || {});

  /* Every tower picks a path at level 4: two named builds per tower, and the choice is visible on the
     tower and in its panel, so a run is a plan rather than a pile of the same turret. */
  const PATHS = {
    u0: [{ k: 'rapid', name: 'Rapid Fire', desc: 'fires in 60% of the time', mod: { rate: 0.6 },
      cap: { name: 'Gatling', desc: 'fires in 70% of that time again', mod: { rate: 0.7, dmg: 1.15 } } },
      { k: 'heavy', name: 'Heavy Bolts', desc: '+80% damage', mod: { dmg: 1.8 },
      cap: { name: 'Siege Bolts', desc: '+35% damage again', mod: { dmg: 1.35 } } }],
    u1: [{ k: 'pierce', name: 'Piercer', desc: '+70% damage', mod: { dmg: 1.7 },
      cap: { name: 'Railspike', desc: '+30% damage again', mod: { dmg: 1.3 } } },
      { k: 'sight', name: 'Longshot', desc: '+45% range', mod: { range: 1.45 },
      cap: { name: 'Overwatch', desc: '+25% range again', mod: { range: 1.25 } } }],
    u2: [{ k: 'deep', name: 'Deep Freeze', desc: '+50% damage, longer slow', mod: { dmg: 1.5, slow: 2.4 },
      cap: { name: 'Absolute Zero', desc: '+20% damage, slower still', mod: { dmg: 1.2, slow: 2.8 } } },
      { k: 'nova', name: 'Frost Nova', desc: '+35% range', mod: { range: 1.35 },
      cap: { name: 'Blizzard', desc: '+30% range again', mod: { range: 1.3 } } }],
    u3: [{ k: 'siege', name: 'Siege', desc: '+30% damage, +50% splash', mod: { dmg: 1.3, splash: 1.5 },
      cap: { name: 'Siegebreaker', desc: '+25% damage, +30% splash', mod: { dmg: 1.25, splash: 1.3 } } },
      { k: 'cluster', name: 'Cluster', desc: '+80% splash, fires faster', mod: { rate: 0.75, splash: 1.8 },
      cap: { name: 'Cluster Storm', desc: 'fires faster again, +30% splash', mod: { rate: 0.8, splash: 1.3 } } }],
    u4: [{ k: 'storm', name: 'Storm', desc: '+3 chain jumps', mod: { chains: 3 },
      cap: { name: 'Thunderhead', desc: '+2 jumps, +20% damage', mod: { chains: 2, dmg: 1.2 } } },
      { k: 'volt', name: 'Volt', desc: '+80% damage', mod: { dmg: 1.8 },
      cap: { name: 'High Voltage', desc: '+35% damage again', mod: { dmg: 1.35 } } }],
    u5: [{ k: 'command', name: 'Command', desc: '+0.2 boost to towers in range', mod: { boost: 0.2 },
      cap: { name: 'War Room', desc: '+0.15 boost again', mod: { boost: 0.15 } } },
      { k: 'wide', name: 'Wide Aura', desc: '+50% range', mod: { range: 1.5 },
      cap: { name: 'Beacon', desc: '+30% range again', mod: { range: 1.3 } } }]
  };
  const PATH_LV = 4, CAP_LV = 8;
  function buildPath() {
    PATH = LAYOUTS[TD_LAYOUT] || LAYOUTS[0];
    const pts = PATH.map(([c, r]) => [c * T + T / 2, r * T + T / 2]);
    const cells = new Set();
    for (let i = 0; i < PATH.length - 1; i++) {
      let [c, r] = PATH[i]; const [c2, r2] = PATH[i + 1];
      while (c !== c2 || r !== r2) { cells.add(c + ',' + r); c += Math.sign(c2 - c); r += Math.sign(r2 - r); }
      cells.add(c2 + ',' + r2);
    }
    let len = 0; const seg = [];
    for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); seg.push(l); len += l; }
    return { pts, cells, seg, len };
  }
  let TD_LAYOUT = 0, P = buildPath();
  function posAt(dist) {
    for (let i = 0; i < P.seg.length; i++) {
      if (dist <= P.seg[i]) { const k = dist / P.seg[i], a = P.pts[i], b = P.pts[i + 1]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; }
      dist -= P.seg[i];
    }
    return P.pts[P.pts.length - 1];
  }

  function TD(host, o) {
    this.h = host; this.d = host.d; this.G = host.G; this.lvl = o.level; this.diff = o.diff;
    this.th = window.runTheme(this.d.id, 'td');
    TD_LAYOUT = this.th.path || 0; P = buildPath();
    const m = (k) => host.metaLv(k);
    this.dmgMul = (1 + 0.08 * m('dmg')) * host.prestigeBonus();
    this.goldMul = 1 + 0.1 * m('salvage');
    this.gold = 160 + 40 * m('gold');
    this.maxLives = 20 + 2 * m('shield');
    const exit = P.pts[P.pts.length - 1];
    /* lives are the castle's health, and the wall can only be patched a few times a run: a board that has
       failed used to heal its own leaks back for forty minutes, because repair cost less than the late gold
       income. Three patches is the whole budget, so a leak now costs a life that stays lost. */
    this.castle = { x: exit[0], y: exit[1], hp: this.maxLives * 6, max: this.maxLives * 6, patches: TUNE.REPAIRS, hitT: 0, lvl: 0, spent: 0 };
    this.towers = []; this.foes = []; this.shots = []; this.fx = [];
    this.wave = 0; this.queue = []; this.spawnT = 0; this.breakT = 8; this.kills = 0; this.t = 0;
    this.leaks = {}; // breaches by kind, so a balance pass can see what actually gets through
    this.place = null; this.sel = null; this.over = false;
    this.ocT = 0; this.ocCd = 0;
  }

  TD.prototype.unlocked = function (i) { const d = TOWERS[i]; return (!d.tier || this.h.owned(d.tier) > 0) && (!d.wave || this.wave >= d.wave); };
  TD.prototype.lockText = function (i) {
    const d = TOWERS[i];
    if (d.tier && !(this.h.owned(d.tier) > 0)) return 'Locked: unlock ' + this.d.gens[d.tier].name;
    if (d.wave && this.wave < d.wave) return 'Locked: from wave ' + d.wave;
    return '';
  };
  TD.prototype.startWave = function () {
    if (this.wave >= WAVES || this.queue.length) return;
    if (this.breakT > 0 && this.wave > 0) { const bonus = Math.round(this.breakT * 3); this.gold += bonus; this.h.text(W / 2, 90, `Early call +${bonus} gold`, '#fde68a', 16); }
    this.wave++; this.breakT = 0;
    const w = this.wave, n = 8 + w * 2 + Math.max(0, w - 25) * 6; // the last five waves carry six extra bodies each
    for (let i = 0; i < n; i++) {
      const r = Math.random();
      let kind = 'f0';
      if (w >= 21 && r < 0.06) kind = 'summoner';
      else if (w >= 8 && r < 0.16) kind = 'sapper';
      else if (w >= 14 && r < 0.21) kind = 'ghost';
      else if (w >= 13 && r < 0.26) kind = 'brute';
      else if (w >= 11 && r < 0.33) kind = 'splitter';
      else if (w >= 9 && r < 0.40) kind = 'healer';
      else if (w >= 8 && r < 0.48) kind = 'shielded';
      else if (w >= 6 && r < 0.57) kind = 'armored';
      else if (w >= 4 && r < 0.66) kind = 'swarm';
      else if (w >= 3 && r < 0.76) kind = 'fast';
      else if (w % 3 === 0 && i % 3 === 2) kind = 'f1';
      this.queue.push(kind);
      if (kind === 'swarm') { this.queue.push('swarm'); this.queue.push('swarm'); } // swarms come in threes
    }
    if (w === WAVES) this.queue.push('boss');
    /* The climbers are counted, not rolled: from wave 15 one comes up at the wall every wave, and from 28 a
       second one joins it. A counted climber is what makes a late wave cost a good board a life or two - a
       rolled one is a coin toss that can hand a weak board a clean wave. */
    if (w >= 15) for (let i = 0, n2 = TUNE.CLIMB_PER_WAVE + (w >= 28 ? 1 : 0); i < n2; i++) this.queue.push('breacher');
    const champWave = w === 10 || w === 20;
    if (champWave) this.queue.push('champion');
    if (w % 5 === 0 && w < WAVES) { this.queue.unshift('warden'); this.h.banner(champWave ? 'CHAMPION WAVE' : 'WARDEN', champWave ? 'a champion walks with this one - break the escort first' : 'it shields everything near it - kill it first', champWave ? '#fbbf24' : '#f0abfc'); }
    else this.h.banner(w === WAVES ? 'FINAL WAVE' : 'WAVE ' + w, w === WAVES ? this.d.boss + ' is coming!' : n + ' enemies incoming', w === WAVES ? '#ff6b6b' : '#93c5fd');
    /* The climbers get the banner on the wave they first appear, even when that wave is also a warden wave. */
    if (w === 15) this.h.banner('FROM THE WALL', 'they come up at the gate itself', '#fbbf24');
  };
  /* The enemy pool grows 13% a wave (and again past 25), and the difficulty multiplies it, but a kill paid a
     flat bounty: at wave 16 the pool was 6.4x wave 1 while the bounty was still 1x, so the gold per point of
     enemy HP fell every wave and the run died in one wave - 20 of 20 lives lost at wave 16 with 15 waves
     untouched before it. The bounty now follows the pool at its square root, half its growth: the player still
     has to spend better every wave, the wave still gets harder, but the economy tracks the thing it fights. */
  TD.prototype.poolMul = function () {
    const w = this.wave;
    return Math.pow(TUNE.POOL, Math.min(w, TUNE.LATE_W) - 1) * Math.pow(TUNE.LATE_RAMP, Math.max(0, w - TUNE.LATE_W)) * this.diff;
  };
  TD.prototype.spawn = function (kind) {
    /* One ramp for the whole run: 13% a wave. Waves 26-30 used to run at 6% so they would not double the
       wall in front of a line that just cleared 25, and an automated policy then walked all 30 waves
       without losing a life, so the last five are back on the same ramp and carry two extra bodies each. */
    const w = this.wave, s = this.poolMul();
    const b = kind === 'warden' ? { hp: 380, speed: 34, h: 82, gold: 140, leak: 6, armor: 2, art: 'f9', tag: '🛡 WARDEN', warden: true }
      : kind === 'champion' ? { hp: 780, speed: 34, h: 84, gold: 150, leak: 7, armor: 5, art: 'boss', tag: '★ CHAMPION', champ: true }
      : kind === 'boss' ? { hp: 2200, speed: 30, h: 96, gold: 250, leak: 12, art: 'boss' }
      : kind === 'breacher' ? { hp: (240 + w * 12) * TUNE.CLIMB_HP, speed: 46, h: 66, gold: 30 + w, leak: 1, armor: 5, art: 'f1', tag: '🪜 CLIMBER', breacher: true }
      : kind === 'sapper' ? { hp: 70, speed: 118, h: 46, gold: 16 + w, leak: 2, art: 'f2', tag: '💥', sapper: true }
      : kind === 'summoner' ? { hp: 260, speed: 30, h: 72, gold: 34 + w, leak: 2, art: 'f8', tag: '🌀', summon: 3.5 }
      : kind === 'ghost' ? { hp: 130, speed: 64, h: 62, gold: 18 + w, leak: 2, art: 'f7', tag: '👻', ghost: true }
      : kind === 'f1' ? { hp: 95, speed: 42, h: 58, gold: 12 + w, leak: 2, armor: 3, art: 'f1' }
        : kind === 'fast' ? { hp: 16, speed: 112, h: 40, gold: 5 + Math.floor(w / 2), leak: 1, art: 'f6', tag: '💨' }
          : kind === 'armored' ? { hp: 150, speed: 30, h: 66, gold: 16 + w, leak: 3, armor: 9, art: 'f4', tag: '🛡' }
            : kind === 'shielded' ? { hp: 70, speed: 46, h: 54, gold: 13 + w, leak: 2, shield: 90, art: 'f7', tag: '🔷' }
              : kind === 'healer' ? { hp: 80, speed: 38, h: 56, gold: 15 + w, leak: 2, mend: 10, art: 'f8', tag: '✚' }
      : kind === 'swarm' ? { hp: 13, speed: 128, h: 34, gold: 3 + Math.floor(w / 3), leak: 1, art: 'f5', tag: '🐜' }
      : kind === 'splitter' ? { hp: 190, speed: 40, h: 62, gold: 18 + w, leak: 2, split: 2, art: 'f3', tag: '🧬' }
      : kind === 'brute' ? { hp: 520, speed: 22, h: 88, gold: 34 + w, leak: 5, armor: 6, art: 'f4', tag: '🦍' }
                : { hp: 26, speed: 62, h: 44, gold: 4 + Math.floor(w / 2), leak: 1, art: 'f0' };
    const foe = Object.assign({}, b, { kind, dist: -20, hp: b.hp * s, max: b.hp * s, slow: 0, flash: 0, shield: (b.shield || 0) * s, armor: (b.armor || 0) * Math.sqrt(s) });
    /* The climber does not walk the whole road: it comes up at the wall. It used to come up at 86% of the
       route, which put it behind every tower on a long route and made board quality irrelevant to it. It now
       comes up CLIMB_AT of the route back from the gate, which is the stretch the board can cover, so whether
       it gets in is a question about the board. */
    if (b.breacher) {
      foe.dist = Math.max(0, P.len * (1 - TUNE.CLIMB_AT));
      const [bx, by] = posAt(foe.dist);
      foe.x = bx; foe.y = by;
      this.h.burst(bx, by, 22, '#d6c39a', 210); this.h.shake(4);
      this.h.text(bx, by - 46, 'FROM THE WALL', '#fbbf24', 14, 1.2);
    }
    this.foes.push(foe);
  };

  /* ---------- input ---------- */
  TD.prototype.cell = function (x, y) { return [Math.floor(x / T), Math.floor(y / T)]; };
  TD.prototype.buildable = function (c, r) {
    return c >= 0 && r >= 1 && c < COLS && r < ROWS && !P.cells.has(c + ',' + r) && !this.towers.some((t) => t.c === c && t.r === r);
  };
  TD.prototype.pointer = function (type, x, y, e) {
    if (type !== 'down') return;
    if (e && e.button === 2) { this.place = null; this.sel = null; return; }
    if (Math.abs(x - this.keepCx()) < KEEP_W / 2 && Math.abs(y - (this.castle.y - 40)) < 90) { this.sel = 'castle'; this.place = null; return; }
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
  TD.prototype.key = function (e) {
    if (this.sel === 'castle') { if (e.code === 'KeyU') this.repair(); else if (e.code === 'KeyS') this.fortify(); else if (e.code === 'KeyX') this.sel = null; else return false; return; }
    const n = +e.key;
    if (n >= 1 && n <= TOWERS.length) { if (this.unlocked(n - 1)) { this.place = n - 1; this.sel = null; } }
    else if (e.code === 'KeyN' || e.code === 'Space') this.startWave();
    else if (e.code === 'KeyU' && this.sel) this.upgrade();
    else if (e.code === 'KeyS' && this.sel) this.sell();
    else if (e.code === 'KeyC' && this.sel) this.combine();
    else if (e.code === 'KeyT' && this.sel) this.cycleMode();
    else if (e.code === 'KeyR') this.overcharge();
    else if (e.code === 'KeyX') { this.place = null; this.sel = null; }
    else return false;
  };
  const MODES = [['first', 'first on the path'], ['last', 'last on the path'], ['strong', 'strongest'], ['close', 'nearest to the tower']];
  TD.prototype.cycleMode = function () {
    const t = this.sel; if (!t || t === 'castle') return;
    const i = MODES.findIndex((m) => m[0] === (t.mode || 'first'));
    t.mode = MODES[(i + 1) % MODES.length][0];
    this.h.text(t.x, t.y - 40, 'Target: ' + MODES[(i + 1) % MODES.length][1], '#93c5fd', 14);
    this.h.burst(t.x, t.y - 20, 6, '#93c5fd', 120);
  };
  /* Overcharge: one button the player times, doubling every tower's rate for six seconds. */
  TD.prototype.overcharge = function () {
    if (this.ocCd > 0 || this.over) return;
    this.ocCd = 45; this.ocT = 6;
    this.h.banner('OVERCHARGE', 'every tower fires at double rate for 6s', '#fde68a');
    this.h.shake(8);
    for (const t of this.towers) this.h.burst(t.x, t.y - 20, 10, '#fde68a', 200);
  };
  /* No cap: each level costs more, none are forbidden. Damage grows 1.5x a level and the price grows 1.5x
     with it, so the gold per point of damage is the same at level 2 and level 12: a tower is tall because the
     run paid for it level by level, and stacking one tower is no cheaper per point than spreading across the
     board. The old lv^1.35 price against 1.6x damage made each level cheaper per point than the last, which
     is why one kind of tower, levelled to the cap, beat a built-out board in every measured run. */
  TD.prototype.upCost = function (t) { return Math.round(TOWERS[t.type].cost * 0.8 * Math.pow(1.5, t.lv - 1)); };
  TD.prototype.upgrade = function () {
    const t = this.sel; if (!t || t === 'castle') return;
    const c = this.upCost(t); if (this.gold < c) return;
    this.gold -= c; t.spent += c; t.lv++;
    this.h.burst(t.x, t.y, 24, '#fde68a', 200); this.h.text(t.x, t.y - 40, 'LEVEL ' + t.lv, '#fde68a', 15);
  };
  TD.prototype.sell = function () {
    const t = this.sel; if (!t || t === 'castle') return;
    this.gold += Math.round(t.spent * 0.7); this.towers.splice(this.towers.indexOf(t), 1); this.sel = null;
  };

  TD.prototype.toolbarHTML = function () {
    const d = this.d;
    return `<div class="tb-group">${TOWERS.map((tw, i) => `
      <button class="tb-card" data-tool="t${i}" title="${esc(d.gens[+tw.key[1]].name)}: ${tw.role}">
        <span class="tb-key">${i + 1}</span><img src="assets/sprites/${d.id}/${tw.key}.webp" alt="" onerror="this.replaceWith('${d.gens[+tw.key[1]].icon}')">
        <b>${esc(d.gens[+tw.key[1]].name)}</b><small>${tw.role}</small><span class="tb-cost">${tw.cost}</span>
        <span class="tb-lock" data-lock></span><img class="ui-ic" src="assets/ui/build.png" alt="" onerror="this.style.display='none'">
      </button>`).join('')}</div>
      <div class="tb-group">
        <div class="tb-sel" data-sel></div>
        <button class="tb-card wide ult" data-tool="wave"><span class="tb-key">N</span><b>Call next wave</b><small data-wv></small></button>
        <button class="tb-card wide" data-tool="oc"><span class="tb-key">R</span><b>Overcharge</b><small data-oc></small><i class="tb-cd" data-occd></i></button>
      </div>`;
  };
  /* Two towers of the same kind standing next to each other merge into one a level higher: the pair
     gives up one spot on the board and keeps everything both of them were worth. */
  TD.prototype.partner = function (t) {
    return this.towers.find((o) => o !== t && o.type === t.type && o.lv === t.lv && Math.abs(o.c - t.c) + Math.abs(o.r - t.r) === 1);
  };
  /* A merge used to hand the surviving tower a level for nothing, and only a board of one kind could harvest
     that: ten of a kind merged into six, each a level up, worth thousands of gold a mixed board could never
     claim. It now pays for the level it grants, so merging frees a cell instead of buying damage. */
  TD.prototype.combineCost = function (t) { return TUNE.COMBINE_PAYS ? this.upCost(t) : 0; };
  TD.prototype.combine = function () {
    const t = this.sel; if (!t || t === 'castle') return;
    const o = this.partner(t); if (!o) return;
    const fee = this.combineCost(t); if (this.gold < fee) return;
    this.gold -= fee; t.spent += fee;
    this.towers = this.towers.filter((x) => x !== o);
    t.lv += 1; t.spent += o.spent;
    this.h.burst(t.x, t.y, 26, '#fde68a', 240); this.h.shake(6);
    this.h.text(t.x, t.y - 30, 'COMBINED · Lv ' + t.lv, '#fde68a', 16);
  };
  TD.prototype.setPath = function (k) {
    const t = this.sel; if (!t || t === 'castle' || t.path) return;
    if (t.lv < PATH_LV) return;
    if (!PATHS['u' + t.type].some((p) => p.k === k)) return;
    t.path = k;
    const nm = PATHS['u' + t.type].find((p) => p.k === k).name;
    this.h.burst(t.x, t.y, 30, '#a7f3d0', 240); this.h.shake(5);
    this.h.text(t.x, t.y - 44, nm.toUpperCase(), '#a7f3d0', 16);
  };
  TD.prototype.repairCost = function () { return 70 + 30 * this.castle.lvl; };
  TD.prototype.fortCost = function () { return 140 + 70 * this.castle.lvl; };
  TD.prototype.repair = function () {
    const c = this.repairCost();
    if (this.gold < c || this.castle.hp >= this.castle.max || this.castle.patches <= 0) return;
    this.gold -= c; this.castle.patches--; this.castle.hp = Math.min(this.castle.max, this.castle.hp + this.castle.max * TUNE.PATCH_HEAL);
    this.h.burst(this.keepCx(), this.castle.y - 40, 26, '#4ade80', 220); this.h.text(this.keepCx(), this.castle.y - 110, 'WALLS REPAIRED', '#4ade80', 15);
  };
  TD.prototype.fortify = function () {
    const c = this.fortCost(); if (this.gold < c) return;
    this.gold -= c; this.castle.lvl++;
    this.maxLives += 2; this.castle.max += 12; this.castle.hp = Math.min(this.castle.max, this.castle.hp + 12);
    this.h.burst(this.keepCx(), this.castle.y - 50, 34, '#93c5fd', 260); this.h.shake(6);
    this.h.text(this.keepCx(), this.castle.y - 116, 'FORTIFIED · ' + this.maxLives + ' lives', '#93c5fd', 15);
  };
  TD.prototype.tool = function (t) {
    if (t === 'repair') return this.repair();
    if (t === 'fort') return this.fortify();
    if (t.indexOf('path:') === 0) return this.setPath(t.slice(5));
    if (t[0] === 't') { const i = +t[1]; if (this.unlocked(i)) { this.place = this.place === i ? null : i; this.sel = null; } }
    if (t === 'wave') this.startWave();
    if (t === 'up') this.upgrade();
    if (t === 'sell') this.sell();
    if (t === 'mode') this.cycleMode();
    if (t === 'oc') this.overcharge();
    if (t === 'comb') this.combine();
  };
  TD.prototype.toolbarUpdate = function (tb) {
    tb.querySelectorAll('[data-tool^="t"]').forEach((b) => { const i = +b.dataset.tool[1]; b.disabled = !this.unlocked(i) || this.gold < TOWERS[i].cost; b.classList.toggle('aiming', this.place === i);
      const lk = b.querySelector('[data-lock]'), txt = this.lockText(i); if (lk.textContent !== txt) { lk.textContent = txt; lk.hidden = !txt; } });
    const wv = tb.querySelector('[data-tool="wave"]');
    wv.disabled = this.queue.length > 0 || this.wave >= WAVES;
    wv.querySelector('[data-wv]').textContent = this.wave >= WAVES ? 'Final wave reached' : this.queue.length ? 'Wave in progress' : this.wave === 0 ? 'Build with 1-4, then start' : `Auto in ${Math.ceil(this.breakT)}s · early bonus`;
    const oc = tb.querySelector('[data-tool="oc"]');
    if (oc) {
      oc.disabled = this.ocCd > 0;
      oc.querySelector('[data-oc]').textContent = this.ocT > 0 ? 'live ' + this.ocT.toFixed(1) + 's' : this.ocCd > 0 ? 'ready in ' + Math.ceil(this.ocCd) + 's' : 'double rate, 6s';
      oc.querySelector('[data-occd]').style.height = (this.ocCd / 45 * 100) + '%';
    }
    const sel = tb.querySelector('[data-sel]');
    const t0 = this.sel;
    const sig = !t0 ? 'none' : t0 === 'castle'
      ? 'c:' + Math.round(this.castle.hp) + ':' + this.castle.lvl + ':' + this.gold
      : t0.type + ':' + t0.lv + ':' + (t0.path || '-') + ':' + (this.gold >= this.upCost(t0)) + ':' + (t0.mode || 'first') + ':' + (this.partner(t0) ? 'p' : '-') + ':' + Math.ceil(t0.disabledT || 0);
    if (sel.dataset.sig !== sig) {
      sel.dataset.sig = sig;
      if (!t0) sel.innerHTML = '<small class="muted">Click a tower to upgrade or sell it.<br>Click the castle to repair or fortify it.<br>Shift-click to place several.</small>';
      else if (t0 === 'castle') {
        const c = this.castle, hp = Math.max(0, Math.round(c.hp)), pct = Math.round(c.hp / c.max * 100);
        sel.innerHTML = `<b>The castle · ${pct}%</b>
          <small class="muted">${hp} / ${c.max} wall HP · ${this.livesNow()} of ${this.maxLives} lives</small>
          <button class="btn tiny" data-tool="repair" ${this.gold < this.repairCost() || c.hp >= c.max || c.patches <= 0 ? 'disabled' : ''}>Repair ${Math.round(TUNE.PATCH_HEAL * 100)}% [U] ${this.repairCost()} · ${c.patches} patch${c.patches === 1 ? '' : 'es'} left</button>
          <button class="btn tiny" data-tool="fort" ${this.gold < this.fortCost() ? 'disabled' : ''}>Fortify +2 lives [S] ${this.fortCost()}</button>`;
      } else {
        const t = t0, nm = this.d.gens[+TOWERS[t.type].key[1]].name, now = this.stats(t), nxt = this.stats(t, t.lv + 1);
        const path = this.pathOf(t);
        const grow = `dmg ${Math.round(now.dmg)} → ${Math.round(nxt.dmg)} · range ${Math.round(now.range)} → ${Math.round(nxt.range)}`;
        const pick = this.pathUp(t)
          ? `<small class="muted">Level ${PATH_LV}: choose this tower's build (permanent)</small>` + PATHS['u' + t.type].map((pp, i) =>
            `<button class="btn tiny path" data-tool="path:${pp.k}">${i ? '②' : '①'} ${esc(pp.name)}<small>${esc(pp.desc)}</small></button>`).join('')
          : `<small class="muted">${path ? esc(path.name) + ' build · ' : ''}next level: ${grow}</small>`
            + (path && path.cap ? `<small class="muted" style="color:${t.lv >= CAP_LV ? '#a7f3d0' : '#fde68a'}">${t.lv >= CAP_LV ? '✦ ' + esc(path.cap.name) + ' - ' + esc(path.cap.desc) : 'Level ' + CAP_LV + ' capstone: ' + esc(path.cap.name) + ' (' + esc(path.cap.desc) + ')'}</small>` : '');
        sel.innerHTML = `<b><img class="ui-ic" src="assets/ui/level.png" alt="" onerror="this.style.display='none'"> ${esc(nm)} · Lv ${t.lv}${path ? ' · ' + esc(path.name) : ''}</b>
          ${t.disabledT > 0 ? `<small class="muted" style="color:#fca5a5">Knocked out by a sapper: back in ${Math.ceil(t.disabledT)}s</small>` : ''}
          ${pick}
          <button class="btn tiny" data-tool="up" ${this.gold < this.upCost(t) ? 'disabled' : ''}><img class="ui-ic" src="assets/ui/upgrade.png" alt="" onerror="this.style.display='none'"> Lv ${t.lv + 1} [U] ${this.upCost(t)}</button>
          <button class="btn tiny" data-tool="sell"><img class="ui-ic" src="assets/ui/sell.png" alt="" onerror="this.style.display='none'"> Sell [S] +${Math.round(t.spent * 0.7)}</button>
          <button class="btn tiny" data-tool="mode">Target: ${esc((MODES.find((m) => m[0] === (t.mode || 'first')) || MODES[0])[1])} [T]</button>
          <button class="btn tiny" data-tool="comb" ${!this.partner(t) || this.gold < this.combineCost(t) ? 'disabled' : ''}>Combine [C] ${this.partner(t) ? '→ Lv ' + (t.lv + 1) + ' · ' + this.combineCost(t) : 'needs a neighbour'}</button>`;
      }
    }
  };

  /* ---------- simulation ---------- */
  TD.prototype.pathOf = function (t) { return t.path ? PATHS['u' + t.type].find((p) => p.k === t.path) : null; };
  TD.prototype.stats = function (t, lv) {
    const d = TOWERS[t.type], L = lv == null ? t.lv : lv, k = Math.pow(1.5, L - 1);
    const pt = this.pathOf(t) || { mod: {} };
    // the capstone stacks on the build the tower took at level 4, once it reaches level 8
    const pm = (L >= CAP_LV && pt.cap) ? mergeMod(pt.mod, pt.cap.mod) : pt.mod;
    // support towers in range add their boost (each upgrade level adds half again)
    let boost = 1;
    for (const a of this.towers) if (a !== t && TOWERS[a.type].kind === 'aura' && Math.hypot(a.x - t.x, a.y - t.y) <= this.auraRange(a)) boost += (TOWERS[a.type].boost + ((this.pathOf(a) || { mod: {} }).mod.boost || 0)) * (1 + 0.5 * (a.lv - 1));
    const range = d.kind === 'aura' ? this.auraRange(t, L) : d.range * Math.min(2.2, 1 + 0.1 * (L - 1));
    return { dmg: d.dmg * k * this.dmgMul * this.h.recruitBonus(+d.key[1]) * boost * (pm.dmg || 1), rate: d.rate * (pm.rate || 1), range: range * (pm.range || 1),
      kind: d.kind, slow: d.slow ? (pm.slow || d.slow) : 0, splash: d.splash ? d.splash * (pm.splash || 1) : 0, chains: (d.chains || 0) + (pm.chains || 0), boost: boost > 1 };
  };
  TD.prototype.pathUp = function (t) { return t.lv >= PATH_LV && !t.path; };
  /* Two sets of modifiers on one tower: multipliers multiply, the additive ones add, and a slow takes
     the longer of the two, so a capstone sharpens the build instead of replacing it. */
  function mergeMod(a, b) {
    const o = Object.assign({}, a);
    for (const k in b) {
      if (k === 'chains' || k === 'boost') o[k] = (o[k] || 0) + b[k];
      else if (k === 'slow') o[k] = Math.max(o[k] || 0, b[k]);
      else o[k] = (o[k] == null ? 1 : o[k]) * b[k];
    }
    return o;
  }
  TD.prototype.capstone = function (t) { const pt = this.pathOf(t); return pt && pt.cap ? pt.cap : null; };
  TD.prototype.auraRange = function (a, lv) { const L = lv == null ? a.lv : lv; return TOWERS[a.type].range * (1 + 0.1 * (L - 1)) * ((this.pathOf(a) || { mod: {} }).mod.range || 1); };
  TD.prototype.update = function (dt) {
    if (this.over) return;
    this.t += dt;
    /* the first wave comes on its own: a player who never presses the button used to sit on an empty board for
       as long as they liked, which reads as a broken game rather than a choice */
    if (this.wave === 0 && this.t > 3 && !this.queue.length && !this.foes.length) this.startWave();
    if (this.wave > 0 && !this.queue.length && !this.foes.length && this.wave < WAVES) {
      if (this.breakT <= 0) this.breakT = 12;
      this.breakT -= dt;
      if (this.breakT <= 0.01) { this.breakT = 0; this.startWave(); }
    }
    if (this.queue.length) { this.spawnT -= dt; if (this.spawnT <= 0) { this.spawn(this.queue.shift()); this.spawnT = this.queue[0] === 'boss' ? 2.5 : 0.75; } }
    const born = [];
    for (const f of this.foes) {
      f.flash = Math.max(0, f.flash - dt); f.slow = Math.max(0, f.slow - dt);
      const sm = (f.slow > 0 && !f.ghost) ? 0.55 : 1; // a ghost is not slowed by anything
      if (f.sapper && f.hp > 0) { // it leaves the road for the nearest working tower and blows it out
        let near = null, nd = 140;
        for (const t of this.towers) { if (t.disabledT > 0) continue; const dd = Math.hypot(t.x - f.x, t.y - f.y); if (dd < nd) { nd = dd; near = t; } }
        if (near) {
          const dx = near.x - f.x, dy = near.y - f.y, dd = Math.hypot(dx, dy) || 1, st = f.speed * sm * dt;
          if (dd <= st + 12) { this.detonate(f, near); continue; }
          f.x += dx / dd * st; f.y += dy / dd * st;
          continue;
        }
      }
      f.dist += f.speed * sm * dt;
      if (f.dist > P.len - 26) {
        if (!f.atGate) { f.atGate = true; f.stop = P.len - 26 - (this.foes.filter((o) => o.atGate && o !== f).length % 4) * 16; }
        f.dist = Math.min(f.dist, f.stop);
      }
      [f.x, f.y] = posAt(f.dist);
      if (f.summon && f.hp > 0) {
        f.summonT = (f.summonT == null ? f.summon : f.summonT) - dt;
        if (f.summonT <= 0 && this.foes.length + born.length < 70) {
          f.summonT = f.summon;
          const hp = Math.max(10, f.max * 0.1);
          born.push({ kind: 'swarm', art: 'f5', tag: '🐜', hp, max: hp, speed: 112, h: 32, gold: 2, leak: 1, armor: 0, shield: 0, slow: 0, flash: 0, dist: Math.max(0, f.dist - 46), x: f.x, y: f.y, summoned: true });
          this.h.text(f.x, f.y - f.h - 14, 'SUMMON', '#f0abfc', 12, 0.6);
        }
      }
    }
    if (born.length) this.foes.push(...born);
    // only a body standing at the wall and swinging takes the castle down
    for (const f of this.foes) {
      if (!f.atGate || f.hp <= 0) continue;
      f.cd = (f.cd || 0) - dt;
      if (f.cd > 0) continue;
      f.cd = 1.1;
      f.hits = (f.hits || 0) + 1;
      this.h.anim.lunge(f, this.castle.x, f.y, f.h * 0.22);
      /* A leak costs more every wave past LEAK_W, so a board that has failed is over in a wave or two instead
         of dripping for forty minutes. A climber is the exception: it always costs exactly one life, so a good
         board bleeds a little every late wave instead of losing everything to one missed climber. */
      const dmg = f.breacher ? 6 : f.leak * 2 * TUNE.LEAK_SCALE * this.leakMul();
      this.castle.hp -= dmg; this.castle.hitT = 0.3;
      this.h.text(this.keepCx() + rand(-30, 30), this.castle.y - 92, '-' + Math.round(dmg), '#f87171', 16, 0.7);
      this.h.burst(this.keepCx() - 26, this.castle.y - 6, 9, '#f87171', 190);
      this.h.shake(4); this.h.flash(0.05);
      // three swings and it is inside: the wall pays for the breach, then the enemy is gone
      if (f.hits >= 3) { f.hp = 0; f.leaked = true; this.leaks[f.kind] = (this.leaks[f.kind] || 0) + 1; this.h.text(this.keepCx() - 40, this.castle.y - 40, 'BREACH', '#fca5a5', 13, 0.6); }
    }
    if (this.castle.hitT > 0) this.castle.hitT = Math.max(0, this.castle.hitT - dt);
    this.ocT = Math.max(0, this.ocT - dt); this.ocCd = Math.max(0, this.ocCd - dt);
    for (const t of this.towers) {
      if (t.disabledT > 0) { t.disabledT = Math.max(0, t.disabledT - dt); t.kick = 0; continue; } // knocked out by a sapper
      const s = this.stats(t);
      t.cd -= dt; t.kick = Math.max(0, t.kick - dt * 5);
      if (s.kind === 'aura') { t.pulse = (t.pulse || 0) + dt; continue; } // support only: it never fires
      // every tower picks its own target: first along the path, last, strongest, or nearest to it
      const mode = t.mode || 'first';
      let tgt = null, best = -Infinity;
      for (const f of this.foes) {
        if (f.hp <= 0) continue;
        const d = Math.hypot(f.x - t.x, f.y - t.y);
        if (d > s.range) continue;
        const score = mode === 'last' ? -f.dist : mode === 'strong' ? f.hp : mode === 'close' ? -d : f.dist;
        if (score > best) { best = score; tgt = f; }
      }
      if (tgt) t.ang = Math.atan2(tgt.y - t.y, tgt.x - t.x);
      if (tgt && t.cd <= 0) {
        t.cd = s.rate * (this.ocT > 0 ? 0.5 : 1); t.kick = 1;
        if (s.kind !== 'cryo') this.h.anim.lunge(t, tgt.x, tgt.y, 7);
        if (s.kind === 'rail') { this.hit(tgt, s.dmg, false, t); this.h.anim.impact(tgt.x, tgt.y, { style: 'bolt', color: '#a5f3fc' }); this.fx.push({ k: 'beam', x1: t.x, y1: t.y - 20, x2: tgt.x, y2: tgt.y, life: 0.15 }); }
        else if (s.kind === 'chain') {
          const pts = [[t.x, t.y - 22]], hit = new Set(); let cur = tgt, dmg = s.dmg;
          for (let j = 0; j <= s.chains && cur; j++) {
            hit.add(cur); this.hit(cur, dmg, false, j ? null : t); pts.push([cur.x, cur.y]); dmg *= 0.8;
            let nx = null, nd = 120; for (const f of this.foes) if (!hit.has(f) && f.hp > 0) { const dd = Math.hypot(f.x - cur.x, f.y - cur.y); if (dd < nd) { nd = dd; nx = f; } }
            cur = nx;
          }
          this.fx.push({ k: 'zap', pts, life: 0.2 });
        }
        else if (s.kind === 'cryo') { for (const f of this.foes) if (Math.hypot(f.x - t.x, f.y - t.y) <= s.range) { if (!f.ghost) f.slow = 1.5; this.hit(f, s.dmg, true); } this.fx.push({ k: 'ring', x: t.x, y: t.y, r: s.range, life: 0.35 }); }
        else this.shots.push({ x: t.x, y: t.y - 22, tgt, dmg: s.dmg, splash: s.splash, kind: s.kind, sx: t.x, sy: t.y - 22, p: 0, style: s.kind === 'mortar' ? 'fireball' : window.RunAnim.styleFor(this.d.gens[+TOWERS[t.type].key[1]].name), color: s.kind === 'mortar' ? '#fb923c' : `hsl(${this.d.hue} 95% 70%)`, size: s.kind === 'mortar' ? 0.95 : 0.65 });
      }
    }
    for (const s of this.shots) {
      if (s.kind === 'mortar') {
        s.p += dt / 0.7; const tx = s.tgt.x, ty = s.tgt.y;
        s.x = s.sx + (tx - s.sx) * s.p; s.y = s.sy + (ty - s.sy) * s.p - Math.sin(Math.PI * s.p) * 90;
        if (s.p >= 1) { s.done = true; for (const f of this.foes) if (Math.hypot(f.x - tx, f.y - ty) < s.splash) this.hit(f, s.dmg, false, { x: tx, y: ty }); this.h.anim.impact(tx, ty, s); this.h.burst(tx, ty, 12, '#fb923c', 220); this.fx.push({ k: 'ring', x: tx, y: ty, r: s.splash, life: 0.3, c: '#fb923c' }); }
      } else {
        const dx = s.tgt.x - s.x, dy = s.tgt.y - s.y, dd = Math.hypot(dx, dy), st = 700 * dt;
        if (dd < st + 6 || s.tgt.hp <= 0) { s.done = true; if (s.tgt.hp > 0) { this.hit(s.tgt, s.dmg, false, { x: s.sx, y: s.sy }); this.h.anim.impact(s.x, s.y, s); } }
        else { s.x += dx / dd * st; s.y += dy / dd * st; }
      }
    }
    this.shots = this.shots.filter((s) => !s.done);
    for (const f of this.foes) if (f.hp <= 0 && !f.leaked && !f.paid) {
      f.paid = true; this.kills++;
      if (f.split && !f.splitting) {
        for (let i = 0; i < f.split; i++) {
          const hp = Math.max(12, f.max * 0.26);
          this.foes.push({ kind: 'swarm', art: 'f5', tag: '🐜', hp, max: hp, speed: 108, h: 34, gold: 3, leak: 1, armor: 0, shield: 0, slow: 0, flash: 0, dist: f.dist, atGate: f.atGate, splitting: true, x: f.x, y: f.y });
        }
        this.h.text(f.x, f.y - f.h - 22, 'SPLIT', '#f0abfc', 14);
      }
      const g = Math.round(f.gold * this.goldMul * Math.sqrt(this.poolMul())); this.gold += g;
      this.h.text(f.x, f.y - 30, '+' + g, '#fde68a', 13);
      this.h.anim.die({ x: f.x, y: f.y + f.h * 0.4 }, f.art || f.kind, f.h, { boss: f.kind === 'boss', color: f.kind === 'boss' ? '#fde68a' : '#c4b5fd', flip: f.x > W / 2 });
      if (f.kind === 'boss') { this.h.banner('BOSS DESTROYED', '', '#fde68a'); this.h.shake(20); }
      else if (f.kind === 'champion') { this.h.banner('CHAMPION DOWN', '', '#fbbf24'); this.h.shake(12); }
    }
    this.foes = this.foes.filter((f) => f.hp > 0);
    for (const x of this.fx) x.life -= dt;
    this.fx = this.fx.filter((x) => x.life > 0);
    if (this.castle.hp <= 0) this.end(false);
    else if (this.wave >= WAVES && !this.queue.length && !this.foes.length) this.end(true);
  };
  /* A sapper that reaches a tower: it dies, and the tower is out of the fight for nine seconds. */
  TD.prototype.detonate = function (f, t) {
    f.hp = 0; f.paid = true; f.blown = true;
    t.disabledT = 9;
    this.h.burst(t.x, t.y, 28, '#fb923c', 250); this.h.shake(7); this.h.flash(0.06);
    this.h.text(t.x, t.y - 48, 'TOWER DOWN 9s', '#fca5a5', 14, 1.4);
  };
  TD.prototype.rankUp = function (f) {
    f.rank = (f.rank || 1) + 1; f.max *= 1.3; f.hp = Math.min(f.max, f.hp * 1.3 + f.max * 0.08);
    f.armor = (f.armor || 0) + 1.5; f.gold = Math.round((f.gold || 4) * 1.25);
    this.h.burst(f.x, f.y - f.h * 0.5, 10, '#f0abfc', 200);
  };
  TD.prototype.wardenShield = function (f) {
    if (f.warden) return 1;
    for (const o of this.foes) if (o.warden && o.hp > 0 && Math.hypot(o.x - f.x, o.y - f.y) < 190) return 0.45;
    return 1;
  };
  TD.prototype.hit = function (f, dmg, quiet, src) {
    dmg *= this.wardenShield(f);
    let d = Math.max(dmg * 0.25, dmg - (f.armor || 0));
    if (f.shield > 0) { // a shield takes the damage before the body does
      const soak = Math.min(f.shield, d); f.shield -= soak; d -= soak;
      if (f.shield <= 0) this.h.burst(f.x, f.y - f.h * 0.5, 12, '#93c5fd', 200);
    }
    f.hp -= d; f.flash = 0.08;
    if (!quiet) this.h.anim.hit(f, src ? src.x : f.x - 20, src ? src.y : f.y, Math.random() < 0.55 ? Math.round(d).toString() : null, { color: '#fff', size: 12 });
  };
  TD.prototype.leakMul = function () { return Math.min(TUNE.LEAK_CAP, 1 + TUNE.LEAK_K * Math.max(0, this.wave - TUNE.LEAK_W)); };
  TD.prototype.livesNow = function () { return Math.max(0, Math.ceil(this.castle.hp / 6)); };
  TD.prototype.end = function (win) {
    this.over = true;
    const score = win ? 1500 * this.lvl + this.livesNow() * 60 + this.kills * 6 + Math.round(this.gold * 0.5) : this.wave * 120 + this.kills * 6;
    this.h.banner(win ? (this.th.won || 'DEFENSES HELD') : 'DEFENSES BREACHED', '', win ? '#fde68a' : '#f87171');
    setTimeout(() => this.h.finish({ win, score, sub: win ? `All ${WAVES} waves repelled.` : `Overrun on wave ${this.wave}.`,
      lines: [['Waves', this.wave + ' / ' + WAVES], ['Lives left', this.livesNow() + ' / ' + this.maxLives], ['Enemies destroyed', this.kills], ['Towers built', this.towers.length], ['Gold left', Math.floor(this.gold)]] }), 1400);
  };
  TD.prototype.giveUp = function () { this.end(false); };

  /* ---------- drawing ---------- */
  /** A tower's art changes with its tier, so an upgraded tower looks upgraded on the board. */
  TD.prototype.towerArt = function (t) {
    const tier = t.lv >= 7 ? 3 : t.lv >= 4 ? 2 : 1;
    return 'tw' + t.type + (tier > 1 ? '_t' + tier : '');
  };
  /* The castle stands at the path's exit, pulled left far enough that the whole 150-wide art clears the board's
     right edge by KEEP_EDGE. Everything that points at the castle - the art, the wall bar, the click target,
     the damage numbers - goes through this, so none of them can drift apart. */
  TD.prototype.keepCx = function () {
    return Math.max(KEEP_W / 2 + KEEP_EDGE, Math.min(this.castle.x - 16, W - KEEP_W / 2 - KEEP_EDGE));
  };
  TD.prototype.castleArt = function () { const k = this.castle.hp / this.castle.max; return k > 0.66 ? 'keep_player_intact' : k > 0.33 ? 'keep_player_damaged' : 'keep_player_ruined'; };
  /** The castle at the end of the route: it takes the damage, so it is on screen taking it. */
  /* Painted keep, like Eldoria's. The flat drawing in js/runs/castle.js is behind the same flag. */
  const FLAT_KEEP = false;
  TD.prototype.drawCastle = function (ctx) {
    if (FLAT_KEEP && window.RunCastle) {
      const cc = this.castle, base2 = cc.y + T * 0.4, cx2 = Math.min(cc.x - 16, W - 58), k2 = Math.max(0, cc.hp / cc.max);
      ctx.save();
      window.RunCastle.flat(ctx, { x: cx2, base: base2, w: 104, h: 150, hue: this.d.hue,
        stage: k2 > 0.66 ? 1 : k2 > 0.33 ? 2 : 3, side: 1, enemy: false, t: this.t });
      ctx.restore();
      return;
    }
    const c = this.castle, hue = this.d.hue, base = c.y + T * 0.4, art = this.castleArt(), cx = this.keepCx();
    const k = Math.max(0, c.hp / c.max);
    /* the art box: 150 units across, the height following the art's own aspect inside a 140 ceiling */
    const aTD = this.h.aspect(art) || 1.1;
    const hTD = Math.min(KEEP_H_MAX, KEEP_W / aTD);
    // wall health over the gate
    this.h.anim.bar(c, cx - 60, base - hTD - 16, 120, 7, k, '#f87171', '#fbbf24', Math.round(k * 100) + '%');
    if (this.sel === 'castle') { ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.setLineDash([5, 6]); ctx.lineWidth = 2; ctx.strokeRect(cx - KEEP_W / 2 - 4, base - hTD - 26, KEEP_W + 8, hTD + 26); ctx.setLineDash([]); }
    if (this.h.hasArt(art)) {
      ctx.save();
      if (c.hitT > 0) ctx.filter = 'brightness(1.7) saturate(0.7)';
      /* anchored on the art's structure baseline, which sits nine canvas pixels above the canvas bottom */
      this.h.sprite(art, cx, base + hTD * (378 - 369) / 378, hTD, { shadow: 'soft' });
      ctx.restore();
    } else {
      // geometric keep until the art loads: same silhouette, so the scene reads either way
      const dmg = 1 - k;
      ctx.save();
      ctx.fillStyle = `hsl(${hue} 22% ${30 - dmg * 10}%)`; ctx.strokeStyle = `hsl(${hue} 30% ${52 - dmg * 14}%)`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx - 44, base); ctx.lineTo(cx - 44, base - 84); ctx.lineTo(cx - 30, base - 84); ctx.lineTo(cx - 30, base - 96);
      ctx.lineTo(cx - 12, base - 96); ctx.lineTo(cx - 12, base - 84); ctx.lineTo(cx + 12, base - 84); ctx.lineTo(cx + 12, base - 96);
      ctx.lineTo(cx + 30, base - 96); ctx.lineTo(cx + 30, base - 84); ctx.lineTo(cx + 44, base - 84); ctx.lineTo(cx + 44, base); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = `hsl(${hue} 20% ${18 - dmg * 6}%)`; ctx.fillRect(cx - 10, base - 40, 20, 40);
      if (dmg > 0.4) { ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx - 26, base - 78); ctx.lineTo(cx - 18, base - 54); ctx.lineTo(cx - 28, base - 30); ctx.stroke(); }
      if (dmg > 0.7) { ctx.beginPath(); ctx.moveTo(cx + 20, base - 70); ctx.lineTo(cx + 12, base - 46); ctx.lineTo(cx + 24, base - 22); ctx.stroke(); }
      ctx.restore();
    }
    if (c.hitT > 0) { ctx.save(); ctx.globalAlpha = c.hitT / 0.3; ctx.fillStyle = 'rgba(248,113,113,.25)'; ctx.fillRect(cx - KEEP_W / 2, base - hTD, KEEP_W, hTD); ctx.restore(); }
  };
  TD.prototype.draw = function (ctx) {
    const h = this.h, hue = this.d.hue, th = this.th || {};
    const pathHue = th.pathHue != null ? th.pathHue : hue;
    h.drawBg(0.55, false, 3);
    // terrain: the world's own ground under the board
    if (th.groundA) {
      const tg = ctx.createLinearGradient(0, 0, W * 0.4, H);
      tg.addColorStop(0, this.tint(th.groundA, 0.72)); tg.addColorStop(1, this.tint(th.groundB, 0.9));
      ctx.fillStyle = tg; ctx.fillRect(0, 0, W, H);
      this.drawTerrain(ctx, th.deco);
    }
    // build grid
    ctx.strokeStyle = th.groundA ? 'rgba(255,255,255,.035)' : 'rgba(255,255,255,.05)'; ctx.lineWidth = 1;
    for (let c = 0; c <= COLS; c++) { ctx.beginPath(); ctx.moveTo(c * T, T); ctx.lineTo(c * T, H); ctx.stroke(); }
    for (let r = 1; r <= ROWS; r++) { ctx.beginPath(); ctx.moveTo(0, r * T); ctx.lineTo(W, r * T); ctx.stroke(); }
    // path
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = T * 0.86; ctx.beginPath(); P.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    ctx.strokeStyle = `hsla(${pathHue},60%,45%,.35)`; ctx.lineWidth = T * 0.7; ctx.stroke();
    if (th.pathStyle === 'solid') {
      ctx.strokeStyle = `hsla(${pathHue},70%,60%,.22)`; ctx.lineWidth = T * 0.5; ctx.stroke();
      ctx.strokeStyle = `hsla(${pathHue},90%,78%,.35)`; ctx.lineWidth = 2; ctx.stroke();
    } else if (th.pathStyle === 'dots') {
      ctx.setLineDash([3, 22]); ctx.lineDashOffset = -this.t * 60; ctx.strokeStyle = `hsla(${pathHue},95%,80%,.6)`; ctx.lineWidth = 6; ctx.stroke();
    } else {
      ctx.setLineDash([10, 14]); ctx.lineDashOffset = -this.t * 40; ctx.strokeStyle = `hsla(${pathHue},90%,75%,.5)`; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
    // the castle stands where the route ends
    this.drawCastle(ctx);
    // hover placement
    const p = h.pointer, [pc, pr] = this.cell(p.x, p.y);
    if (this.place != null) {
      const ok = this.buildable(pc, pr), def = TOWERS[this.place];
      ctx.fillStyle = ok ? 'rgba(74,222,128,.18)' : 'rgba(248,113,113,.22)'; ctx.fillRect(pc * T, pr * T, T, T);
      ctx.strokeStyle = ok ? 'rgba(74,222,128,.6)' : 'rgba(248,113,113,.6)'; ctx.beginPath(); ctx.arc(pc * T + T / 2, pr * T + T / 2, def.range, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.6; h.sprite(def.key, pc * T + T / 2, pr * T + T - 4, 54, { shadow: false }); ctx.globalAlpha = 1;
    }
    // towers
    for (const t of this.towers) {
      const s = this.stats(t);
      ctx.fillStyle = `hsla(${hue},50%,20%,.9)`; ctx.strokeStyle = `hsl(${hue} 80% ${45 + t.lv * 8}%)`; ctx.lineWidth = 2 + t.lv;
      ctx.beginPath(); ctx.arc(t.x, t.y + 14, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (this.sel === t) { ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(t.x, t.y, s.range, 0, Math.PI * 2); ctx.stroke(); }
      if (s.kind === 'aura') { // a slow pulse shows the area it empowers
        const k = (t.pulse || 0) % 2 / 2; ctx.strokeStyle = `hsla(${hue},90%,70%,${0.45 * (1 - k)})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(t.x, t.y, s.range * k, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([4, 8]); ctx.strokeStyle = `hsla(${hue},90%,70%,.25)`; ctx.beginPath(); ctx.arc(t.x, t.y, s.range, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(t.x, t.y - 4);
        ctx.lineTo(t.x + Math.cos(t.ang) * (22 - t.kick * 6), t.y - 4 + Math.sin(t.ang) * (22 - t.kick * 6)); ctx.stroke();
      }
      h.anim.sprite(this.towerArt(t), t, t.x, t.y + 24, 56 + (t.lv >= 4 ? 4 : 0) + (t.lv >= 7 ? 4 : 0), { shadow: false, still: true });
      if (t.disabledT > 0) { // a tower a sapper got: dark, with the seconds it stays down
        ctx.save(); ctx.globalAlpha = 0.62; ctx.fillStyle = '#0a0a0f';
        ctx.beginPath(); ctx.arc(t.x, t.y + 8, 26, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        ctx.fillStyle = 'rgba(252,165,165,.95)'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
        ctx.fillText(Math.ceil(t.disabledT) + 's', t.x, t.y - 30);
        ctx.fillStyle = 'rgba(120,120,130,.5)'; ctx.beginPath(); ctx.arc(t.x, t.y - 14, 7, 0, Math.PI * 2); ctx.fill();
      }
      const pt = this.pathOf(t);
      if (pt) { ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.arc(t.x + 22, t.y - 18, 9, 0, Math.PI * 2); ctx.fill(); this.h.label(pt.name[0], t.x + 22, t.y - 18, 12, '#a7f3d0', 'center'); }
      if (pt && pt.cap && t.lv >= CAP_LV) { // a capstone tower wears a star, so the board shows which ones are finished
        ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.arc(t.x + 22, t.y - 38, 8, 0, Math.PI * 2); ctx.fill();
        this.h.label('✦', t.x + 22, t.y - 38, 12, '#fde68a', 'center');
      }
      if (s.boost) { ctx.fillStyle = `hsl(${hue} 95% 70%)`; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center'; ctx.fillText('▲', t.x + 20, t.y - 22); }
      for (let i = 0; i < t.lv; i++) { ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(t.x - 10 + i * 10, t.y + 36, 3, 0, Math.PI * 2); ctx.fill(); }
    }
    // enemies
    for (const f of this.foes.slice().sort((a, b) => a.y - b.y)) {
      h.anim.sprite(f.art || f.kind, f, f.x, f.y + f.h * 0.4, f.h, { flash: f.flash, tint: f.slow > 0 ? 'hue-rotate(160deg) saturate(1.6)' : null, glow: f.kind === 'boss' ? 'rgba(255,60,60,.8)' : f.kind === 'champion' ? 'rgba(251,191,36,.75)' : null, glowSize: 26 });
      if (f.tag) h.label(f.tag, f.x, f.y - f.h * 0.7, 12, '#e2e8f0', 'center');
      if (f.rank > 1) h.label(['', 'I', 'II', 'III', 'IV', 'V'][f.rank], f.x, f.y - f.h * 0.95, 13, '#f0abfc', 'center');
      if (f.shield > 0) { ctx.save(); ctx.strokeStyle = 'rgba(147,197,253,.85)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(f.x, f.y + f.h * 0.2, f.h * 0.5, f.h * 0.55, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
      if (f.warden) { // the shield it projects is drawn, so you can see what it is protecting
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(f.x, f.y, 10, f.x, f.y, 190);
        g.addColorStop(0, 'rgba(240,171,252,.22)'); g.addColorStop(0.7, 'rgba(240,171,252,.10)'); g.addColorStop(1, 'rgba(240,171,252,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, 190, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(240,171,252,${0.35 + 0.15 * Math.sin(this.t * 4)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(f.x, f.y, 190, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      h.anim.bar(f, f.x - 18, f.y - f.h * 0.65, 36, 4, f.hp / f.max, '#ef4444', '#f97316');
    }
    // projectiles + fx
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const s of this.shots) h.anim.missile(s);
    for (const x of this.fx) {
      ctx.globalAlpha = x.life / 0.35;
      if (x.k === 'beam') { ctx.strokeStyle = '#a5f3fc'; ctx.lineWidth = 4 * x.life / 0.15; ctx.beginPath(); ctx.moveTo(x.x1, x.y1); ctx.lineTo(x.x2, x.y2); ctx.stroke(); }
      if (x.k === 'zap') { ctx.strokeStyle = '#c4b5fd'; ctx.lineWidth = 3; ctx.beginPath(); x.pts.forEach(([a, b], i) => (i ? ctx.lineTo(a + rand(-4, 4), b + rand(-4, 4)) : ctx.moveTo(a, b))); ctx.stroke(); }
      if (x.k === 'ring') { ctx.strokeStyle = x.c || '#7dd3fc'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x.x, x.y, x.r * (1.1 - x.life), 0, Math.PI * 2); ctx.stroke(); }
    }
    ctx.restore(); ctx.globalAlpha = 1;
    // HUD
    let x = 10;
    x += h.pill(`${Math.floor(this.gold)} gold`, x, 16, '#fde68a') + 8;
    x += h.pill(`${this.livesNow()} / ${this.maxLives} lives`, x, 16, '#fca5a5') + 8;
    x += h.pill(`Wave ${this.wave} / ${WAVES}`, x, 16, '#93c5fd') + 8;
    h.pill(`${this.kills} · Lv ${this.lvl}`, x, 16);
    /* The board fills the field now, so the how-to line lives in the toolbar with the buttons
       instead of being drawn across the bottom rows. */
  };

  /** A hex colour at a given alpha, for laying a world's own ground over its art. */
  TD.prototype.tint = function (hex, a) {
    const n = parseInt(String(hex).slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  function tseed(i) { const v = Math.sin(i * 91.7 + 47.3) * 43758.5453; return v - Math.floor(v); }

  /** Clutter for the world, kept off the route so it never hides a tower or a lane. */
  TD.prototype.drawTerrain = function (ctx, deco) {
    if (!deco) return;
    const onRoute = (x, y) => {
      for (let i = 0; i < P.pts.length - 1; i++) {
        const a = P.pts[i], b = P.pts[i + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy || 1;
        let k = ((x - a[0]) * dx + (y - a[1]) * dy) / len;
        k = Math.max(0, Math.min(1, k));
        const px = a[0] + dx * k, py = a[1] + dy * k;
        if ((x - px) * (x - px) + (y - py) * (y - py) < (T * 0.62) * (T * 0.62)) return true;
      }
      return false;
    };
    ctx.save();
    for (let i = 0; i < 54; i++) {
      const x = tseed(i) * W, y = T * 0.6 + tseed(i + 30) * (H - T * 0.6 - 8);
      if (onRoute(x, y)) continue;
      if (deco === 'ice') {
        const hh = 9 + tseed(i + 7) * 15;
        ctx.fillStyle = 'rgba(190,230,255,.15)';
        ctx.beginPath(); ctx.moveTo(x, y - hh); ctx.lineTo(x - hh * 0.42, y); ctx.lineTo(x + hh * 0.42, y); ctx.fill();
        ctx.strokeStyle = 'rgba(225,245,255,.2)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y - hh); ctx.lineTo(x, y); ctx.stroke();
      } else if (deco === 'crates') {
        const w = 11 + tseed(i + 3) * 9;
        ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fillRect(x - w / 2, y - w * 0.7, w, w * 0.7);
        ctx.strokeStyle = 'rgba(255,255,255,.11)'; ctx.lineWidth = 1; ctx.strokeRect(x - w / 2, y - w * 0.7, w, w * 0.7);
      } else if (deco === 'plants') {
        ctx.strokeStyle = 'rgba(130,220,140,.2)'; ctx.lineWidth = 2;
        for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + k * 7, y - 9, x + k * 13, y - 3); ctx.stroke(); }
      } else if (deco === 'lamps') {
        const lg = ctx.createRadialGradient(x, y, 0, x, y, 15);
        lg.addColorStop(0, 'rgba(255,225,150,.32)'); lg.addColorStop(1, 'rgba(255,225,150,0)');
        ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,240,200,.45)'; ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  };

  window.RunEngines.td = {
    label: 'Tower Defense', icon: '🗼',
    goal: (d) => `Hold the line for ${WAVES} waves. Build and upgrade towers along the route, survive the champions on waves 10 and 20, and stop ${d.boss} in the final wave.`,
    controls: ['<kbd>1</kbd>–<kbd>6</kbd> pick tower, click to build', 'Click a tower: <kbd>U</kbd> upgrade, <kbd>S</kbd> sell, <kbd>T</kbd> targeting', '<kbd>N</kbd> call next wave early', '<kbd>R</kbd> overcharge (all towers double rate 6s)', '<kbd>P</kbd> pause'],
    meta: (G) => [
      { k: 'gold', name: 'Supply Drop', icon: '📦', desc: '+40 starting gold', base: 120, max: Infinity },
      { k: 'dmg', name: 'Overcharge ' + G[1] + 's', icon: G[2], desc: '+8% tower damage', base: 200, max: Infinity },
      { k: 'shield', name: 'Reinforced Walls', icon: G[4], desc: '+2 lives', base: 150, max: Infinity },
      { k: 'salvage', name: G[7] + ' Salvage', icon: G[8], desc: '+10% gold per kill', base: 220, max: Infinity }
    ],
    metaNames: (id) => ({ shield: window.runTheme(id, 'td').lives }),
    create: (host, o) => new TD(host, o)
  };
})();
