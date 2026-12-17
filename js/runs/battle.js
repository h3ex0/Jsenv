/* Engine: Lane Battle — deploy units, manage gold, destroy the enemy fortress. */
(function () {
  'use strict';
  const { W, H, rand, esc } = window.RunHost;
  const GROUND = 470;
  /* Drawn size of units against the stage: characters are a real presence on the ground line. */
  const UNIT_SCALE = 1.7, BOSS_SCALE = 1.4, CASTLE_SCALE = 1.35;
  const ROLES = ['Melee', 'Ranged', 'Tank', 'Splash caster', 'Healer', 'Siege'];
  const UNITS = [
    { cost: 25, hp: 70, dmg: 9, rate: 0.9, range: 52, speed: 62, h: 70 },
    { cost: 40, hp: 45, dmg: 11, rate: 1.1, range: 200, speed: 52, h: 72, ranged: true },
    { cost: 75, hp: 270, dmg: 15, rate: 1.1, range: 54, speed: 44, h: 86 },
    { cost: 120, hp: 90, dmg: 30, rate: 1.6, range: 220, speed: 40, h: 84, ranged: true, splash: 55 },
    { cost: 190, hp: 420, dmg: 28, rate: 1.0, range: 56, speed: 42, h: 96, heal: 12 },
    { cost: 320, hp: 950, dmg: 70, rate: 1.3, range: 80, speed: 46, h: 118, splash: 70 }
  ];
  const FREE_TIERS = 3;

  function Battle(host, o) {
    this.h = host; this.lvl = o.level; this.diff = o.diff; this.d = host.d; this.G = host.G;
    const m = (k) => host.metaLv(k);
    this.arms = (1 + 0.08 * m('arms')) * host.prestigeBonus();
    this.gold = 120 + 40 * m('gold');
    this.income = 10 * (1 + 0.1 * m('tactics'));
    this.incLv = 0;
    this.keep = { hp: 1500 * (1 + 0.15 * m('fort')), max: 1500 * (1 + 0.15 * m('fort')), x: 70, cd: 0, dmg: 14 * (1 + 0.15 * m('fort')) };
    this.fort = { hp: 2000 * this.diff, max: 2000 * this.diff, x: 890, cd: 0, dmg: 13 * this.diff };
    this.units = []; this.foes = []; this.shots = [];
    this.spawnT = 3; this.t = 0; this.kills = 0; this.bossOut = false; this.dealt = 0;
    this.abilCd = 0; this.abilMax = 35 / (1 + 0.08 * m('tactics')); this.aiming = false;
    this.over = false;
  }

  Battle.prototype.unlocked = function (t) { return t < FREE_TIERS || this.h.owned(t) > 0; };
  Battle.prototype.costOf = function (t) { return UNITS[t].cost; };
  Battle.prototype.deploy = function (t) {
    if (this.over || !this.unlocked(t)) return;
    const u = UNITS[t], c = this.costOf(t);
    if (this.gold < c) { this.h.text(160, GROUND - 120, 'Not enough gold', '#fca5a5', 14); return; }
    this.gold -= c;
    const mult = this.arms * this.h.recruitBonus(t);
    this.units.push({ side: 1, tier: t, key: 'u' + t, x: this.keep.x + 70, y: GROUND - rand(0, 34), hp: u.hp * mult, max: u.hp * mult,
      dmg: u.dmg * mult, rate: u.rate, range: u.range, speed: u.speed, h: u.h * UNIT_SCALE, ranged: u.ranged, splash: u.splash, heal: u.heal ? u.heal * mult : 0, cd: 0.3, flash: 0, lunge: 0 });
    this.h.burst(this.keep.x + 40, GROUND - 40, 10, `hsl(${this.d.hue} 90% 70%)`, 160);
  };
  Battle.prototype.spawnFoe = function (kind) {
    const k = this.diff, T = this.t;
    const ramp = 1 + T * 0.006;
    const base = kind === 'boss' ? { hp: 1300, dmg: 30, rate: 1.6, range: 95, speed: 24, h: 160, splash: 70, gold: 250 }
      : kind === 'f1' ? { hp: 200, dmg: 19, rate: 1.1, range: 56, speed: 40, h: 96, gold: 30 }
        : { hp: 50, dmg: 7, rate: 0.9, range: 50, speed: 52, h: 72, gold: 10 };
    this.foes.push(Object.assign({}, base, { h: base.h * (kind === 'boss' ? BOSS_SCALE : UNIT_SCALE), side: -1, key: kind, x: this.fort.x - 70, y: GROUND - rand(0, 34), hp: base.hp * k * ramp, max: base.hp * k * ramp,
      dmg: base.dmg * k * Math.sqrt(ramp), cd: 0.5, flash: 0, lunge: 0, boss: kind === 'boss' }));
    if (kind === 'boss') { this.h.banner(this.d.boss.toUpperCase(), 'The enemy champion takes the field!', '#ff6b6b'); this.h.shake(14); }
  };

  Battle.prototype.useAbility = function (x) {
    if (this.abilCd > 0) return;
    this.abilCd = this.abilMax; this.aiming = false;
    this.h.flash(0.4); this.h.shake(20);
    this.h.banner(this.G[11].toUpperCase(), '', '#f0abfc');
    for (const f of this.foes) {
      if (Math.abs(f.x - x) < 150) {
        const dmg = f.boss ? f.max * 0.12 : f.max * 0.45 + 60;
        this.hurt(f, dmg, true);
      }
    }
    for (let i = 0; i < 6; i++) this.h.burst(x + rand(-120, 120), GROUND - rand(10, 60), 25, '#f0abfc', 380);
  };

  Battle.prototype.hurt = function (u, dmg, big) {
    u.hp -= dmg; u.flash = 0.1;
    if (u.side === -1) this.dealt += 0;
    this.h.text(u.x + rand(-12, 12), u.y - u.h - 8, Math.round(dmg).toString(), u.side === 1 ? '#fca5a5' : big ? '#fde68a' : '#fff', big ? 20 : 13, 0.7);
  };

  /* ---------- toolbar ---------- */
  Battle.prototype.toolbarHTML = function () {
    const d = this.d;
    return `<div class="tb-group">${UNITS.map((u, t) => `
      <button class="tb-card" data-tool="u${t}" title="${esc(d.gens[t].name)}: ${ROLES[t]}">
        <span class="tb-key">${t + 1}</span>
        <img src="assets/sprites/${d.id}/u${t}.webp" alt="" onerror="this.replaceWith('${d.gens[t].icon}')">
        <b>${esc(d.gens[t].name)}</b><small>${ROLES[t]}</small><span class="tb-cost">🪙 ${u.cost}</span>
        ${this.unlocked(t) ? '' : `<span class="tb-lock">🔒 Recruit 1 in Camp</span>`}
      </button>`).join('')}</div>
      <div class="tb-group">
        <button class="tb-card wide" data-tool="income"><span class="tb-key">I</span><b>📈 Raise income</b><small data-inc></small><span class="tb-cost" data-inccost></span></button>
        <button class="tb-card wide ult" data-tool="ability"><span class="tb-key">Q</span><b>🌟 ${esc(this.G[11])}</b><small>Click the lane to strike</small><i class="tb-cd"></i></button>
      </div>`;
  };
  Battle.prototype.incCost = function () { return Math.round(90 * Math.pow(1.6, this.incLv)); };
  Battle.prototype.tool = function (t) {
    if (t[0] === 'u') this.deploy(+t[1]);
    if (t === 'income') this.raiseIncome();
    if (t === 'ability' && this.abilCd <= 0) this.aiming = !this.aiming;
  };
  Battle.prototype.raiseIncome = function () {
    const c = this.incCost();
    if (this.gold < c) return;
    this.gold -= c; this.incLv++; this.income += 4;
    this.h.text(160, GROUND - 150, '+4 gold/s', '#fde68a', 16);
  };
  Battle.prototype.toolbarUpdate = function (tb) {
    tb.querySelectorAll('[data-tool^="u"]').forEach((b) => { const t = +b.dataset.tool[1]; b.disabled = !this.unlocked(t) || this.gold < this.costOf(t); });
    const inc = tb.querySelector('[data-tool="income"]');
    inc.disabled = this.gold < this.incCost();
    inc.querySelector('[data-inc]').textContent = `+4/s (now ${Math.round(this.income)}/s)`;
    inc.querySelector('[data-inccost]').textContent = '🪙 ' + this.incCost();
    const ab = tb.querySelector('[data-tool="ability"]');
    ab.disabled = this.abilCd > 0; ab.classList.toggle('aiming', this.aiming);
    ab.querySelector('.tb-cd').style.height = (this.abilCd / this.abilMax * 100) + '%';
  };
  Battle.prototype.key = function (e) {
    const n = +e.key;
    if (n >= 1 && n <= 6) this.deploy(n - 1);
    else if (e.code === 'KeyI') this.raiseIncome();
    else if (e.code === 'KeyQ') { if (this.abilCd <= 0) this.aiming = !this.aiming; }
    else return false;
  };
  Battle.prototype.pointer = function (type, x) {
    if (type === 'down' && this.aiming) this.useAbility(x);
  };

  /* ---------- simulation ---------- */
  Battle.prototype.update = function (dt) {
    if (this.over) return;
    this.t += dt;
    this.gold += this.income * dt;
    this.abilCd = Math.max(0, this.abilCd - dt);
    // enemy spawns, escalating
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = Math.max(1.4, 4.8 - this.t * 0.02) * rand(0.8, 1.2);
      this.spawnFoe(Math.random() < 0.12 + this.t * 0.003 ? 'f1' : 'f0');
      if (this.t > 40 && Math.random() < 0.3) this.spawnFoe('f0');
    }
    if (!this.bossOut && (this.t > 120 || this.fort.hp < this.fort.max * 0.5)) { this.bossOut = true; this.spawnFoe('boss'); }

    const all = this.units.concat(this.foes);
    for (const u of all) {
      u.flash = Math.max(0, u.flash - dt); u.lunge = Math.max(0, u.lunge - dt * 4); u.cd -= dt;
      const enemies = u.side === 1 ? this.foes : this.units;
      // nearest enemy ahead
      let tgt = null, best = 1e9;
      for (const e of enemies) { const dx = (e.x - u.x) * u.side; if (dx > -20 && dx < best) { best = dx; tgt = e; } }
      const base = u.side === 1 ? this.fort : this.keep;
      const baseDist = Math.abs(base.x - u.x) - 55;
      if (tgt && best <= u.range) this.attack(u, tgt, dt);
      else if (baseDist <= u.range) this.attackBase(u, base);
      else u.x += u.side * u.speed * dt;
      // healers mend nearby friends
      if (u.heal) for (const f of (u.side === 1 ? this.units : this.foes)) if (f !== u && Math.abs(f.x - u.x) < 90 && f.hp < f.max) f.hp = Math.min(f.max, f.hp + u.heal * dt);
    }
    // base turrets
    this.turret(this.keep, this.foes, 1, dt);
    this.turret(this.fort, this.units, -1, dt);
    // projectiles
    for (const s of this.shots) {
      const tx = s.tgt.x, ty = s.tgt.y - (s.tgt.h || 60) * 0.55;
      const dx = tx - s.x, dy = ty - s.y, dist = Math.hypot(dx, dy), step = 520 * dt;
      if (dist < step + 6 || s.tgt.hp <= 0) { s.done = true; if (s.tgt.hp > 0) this.impact(s, tx, ty); }
      else { s.t = (s.t || 0) + dt; s.x += dx / dist * step; s.y += dy / dist * step - Math.sin(s.t * 6) * 0.5; }
    }
    this.shots = this.shots.filter((s) => !s.done);
    // deaths
    for (const f of this.foes) if (f.hp <= 0) {
      this.kills++; this.gold += f.gold;
      this.h.text(f.x, f.y - f.h - 20, '+' + f.gold + ' 🪙', '#fde68a', 14);
      this.h.burst(f.x, f.y - f.h / 2, f.boss ? 80 : 16, '#fca5a5', f.boss ? 420 : 220);
      if (f.boss) { this.h.banner('CHAMPION SLAIN', '+' + f.gold + ' gold', '#fde68a'); this.h.shake(18); }
    }
    for (const u of this.units) if (u.hp <= 0) this.h.burst(u.x, u.y - u.h / 2, 12, `hsl(${this.d.hue} 80% 70%)`, 180);
    this.foes = this.foes.filter((f) => f.hp > 0);
    this.units = this.units.filter((u) => u.hp > 0);

    if (this.fort.hp <= 0) this.end(true);
    else if (this.keep.hp <= 0) this.end(false);
  };
  Battle.prototype.attack = function (u, tgt) {
    if (u.cd > 0) return;
    u.cd = u.rate; u.lunge = 1;
    if (u.ranged) this.shots.push({ x: u.x + u.side * 20, y: u.y - u.h * 0.7, tgt, dmg: u.dmg, splash: u.splash, side: u.side, color: u.side === 1 ? `hsl(${this.d.hue} 95% 70%)` : '#f87171' });
    else { this.hurt(tgt, u.dmg * rand(0.9, 1.1)); if (u.splash) this.splash(tgt, u.dmg * 0.6, u.splash, u.side); this.h.burst(tgt.x - u.side * 10, tgt.y - tgt.h * 0.5, 4, '#fff', 120); }
  };
  Battle.prototype.attackBase = function (u, base) {
    if (u.cd > 0) return;
    u.cd = u.rate; u.lunge = 1;
    const dmg = u.dmg * (u.boss ? 2 : 1);
    base.hp -= dmg;
    if (u.side === 1) this.dealt += dmg;
    this.h.text(base.x + rand(-20, 20), GROUND - 170, Math.round(dmg).toString(), u.side === 1 ? '#fde68a' : '#f87171', 14, 0.7);
    this.h.burst(base.x - u.side * 30, GROUND - 90, 6, '#fbbf24', 160);
    if (u.side === -1) this.h.shake(3);
  };
  Battle.prototype.impact = function (s, x, y) {
    this.hurt(s.tgt, s.dmg * rand(0.9, 1.1));
    if (s.splash) { this.splash(s.tgt, s.dmg * 0.6, s.splash, s.side); this.h.burst(x, y, 18, s.color, 220); }
    else this.h.burst(x, y, 5, s.color, 120);
  };
  Battle.prototype.splash = function (center, dmg, r, side) {
    for (const e of (side === 1 ? this.foes : this.units)) if (e !== center && Math.abs(e.x - center.x) < r) this.hurt(e, dmg);
  };
  Battle.prototype.turret = function (base, enemies, side, dt) {
    base.cd -= dt;
    if (base.cd > 0) return;
    const tgt = enemies.find((e) => Math.abs(e.x - base.x) < 190);
    if (!tgt) return;
    base.cd = 1.4;
    this.shots.push({ x: base.x, y: GROUND - 250, tgt, dmg: base.dmg, side, color: side === 1 ? '#93c5fd' : '#fb7185' });
  };

  Battle.prototype.end = function (win) {
    this.over = true;
    const t = Math.round(this.t);
    const score = win ? 1000 * this.lvl + Math.round(this.keep.hp / this.keep.max * 600) + this.kills * 15 + Math.max(0, 300 - t) * 3
      : Math.round(this.dealt * 0.35) + this.kills * 15;
    this.h.banner(win ? 'FORTRESS FALLS!' : 'YOUR KEEP IS LOST', '', win ? '#fde68a' : '#f87171');
    this.h.shake(24);
    setTimeout(() => this.h.finish({ win, score, sub: win ? `The ${this.d.boss}'s fortress is in ruins.` : 'The enemy broke through your walls.',
      lines: [['Time', t + 's'], ['Enemies slain', this.kills], ['Keep HP left', Math.max(0, Math.round(this.keep.hp / this.keep.max * 100)) + '%'],
        ['Fortress damage', Math.round((1 - Math.max(0, this.fort.hp) / this.fort.max) * 100) + '%'], ['Income level', this.incLv]] }), 1400);
  };

  /* ---------- drawing ---------- */
  Battle.prototype.drawCastle = function (ctx, x, hp, max, side, col) {
    const base = GROUND + 6, w = 110, h = 190;
    ctx.save();
    // the castle is drawn at its design size, scaled about its base to stand up against bigger units
    ctx.translate(x, base); ctx.scale(CASTLE_SCALE, CASTLE_SCALE); ctx.translate(-x, -base);
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(x, base, 80, 14, 0, 0, Math.PI * 2); ctx.fill();
    const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
    g.addColorStop(0, `hsl(${col} 18% 22%)`); g.addColorStop(0.5, `hsl(${col} 16% 38%)`); g.addColorStop(1, `hsl(${col} 18% 20%)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - w / 2, base - h, w, h);
    ctx.fillRect(x - w / 2 - 14, base - h * 0.62, 30, h * 0.62); ctx.fillRect(x + w / 2 - 16, base - h * 0.62, 30, h * 0.62);
    for (let i = 0; i < 5; i++) ctx.fillRect(x - w / 2 + i * 25, base - h - 14, 14, 14);
    ctx.fillStyle = '#0b0b10'; ctx.beginPath(); ctx.arc(x, base - 34, 22, Math.PI, 0); ctx.fillRect(x - 22, base - 34, 44, 34); ctx.fill();
    ctx.fillStyle = 'rgba(255,200,120,.8)'; ctx.fillRect(x - 30, base - h + 40, 10, 16); ctx.fillRect(x + 20, base - h + 40, 10, 16);
    // damage cracks
    const k = 1 - hp / max;
    ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 2;
    for (let i = 0; i < Math.floor(k * 8); i++) { ctx.beginPath(); ctx.moveTo(x - 40 + i * 11, base - h + 20 + i * 13); ctx.lineTo(x - 30 + i * 9, base - h + 50 + i * 12); ctx.stroke(); }
    // flag
    ctx.strokeStyle = '#ddd'; ctx.beginPath(); ctx.moveTo(x, base - h - 14); ctx.lineTo(x, base - h - 60); ctx.stroke();
    ctx.fillStyle = side === 1 ? `hsl(${this.d.hue} 80% 55%)` : '#dc2626';
    const wv = Math.sin(this.t * 6) * 4;
    ctx.beginPath(); ctx.moveTo(x, base - h - 60); ctx.lineTo(x + side * 34, base - h - 52 + wv); ctx.lineTo(x, base - h - 42); ctx.fill();
    ctx.restore();
    if (k > 0.5 && Math.random() < 0.3) this.h.burst(x + rand(-40, 40), base - h + rand(0, 60), 1, '#f97316', 60, -60);
  };

  Battle.prototype.draw = function (ctx) {
    const h = this.h;
    h.drawBg(0.5, true, 2.5);
    const g = ctx.createLinearGradient(0, GROUND - 60, 0, H);
    // a painted stage already has its own ground, so only shade it lightly for contrast
    const k = /\/stage\//.test(h.bgSrc()) ? 0.45 : 1;
    g.addColorStop(0, 'rgba(10,12,20,0)'); g.addColorStop(0.4, `rgba(10,12,20,${0.55 * k})`); g.addColorStop(1, `rgba(10,12,20,${0.9 * k})`);
    ctx.fillStyle = g; ctx.fillRect(0, GROUND - 60, W, H);
    ctx.fillStyle = `hsla(${this.d.hue}, 30%, 35%, .35)`; ctx.fillRect(0, GROUND + 4, W, 3);
    this.drawCastle(ctx, this.keep.x, this.keep.hp, this.keep.max, 1, this.d.hue);
    this.drawCastle(ctx, this.fort.x, this.fort.hp, this.fort.max, -1, 0);
    const all = this.units.concat(this.foes).sort((a, b) => a.y - b.y);
    for (const u of all) {
      const bob = Math.sin(this.t * 8 + u.x * 0.05) * (u.cd > 0 ? 0 : 1.5);
      h.sprite(u.key, u.x + u.lunge * 10 * u.side, u.y + bob, u.h, { flash: u.flash, glow: u.boss ? 'rgba(255,60,60,.8)' : 'rgba(0,0,0,.85)', glowSize: u.boss ? 30 : 10 });
      if (u.hp < u.max) h.bar(u.x - 20, u.y - u.h - 8, 40, 4, u.hp / u.max, u.side === 1 ? '#22c55e' : '#ef4444');
    }
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const s of this.shots) {
      const gr = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.splash ? 14 : 8);
      gr.addColorStop(0, '#fff'); gr.addColorStop(0.35, s.color); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(s.x, s.y, s.splash ? 14 : 8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // HUD
    h.bar(20, 16, 300, 18, this.keep.hp / this.keep.max, '#16a34a', '#4ade80', `Your keep ${Math.max(0, Math.round(this.keep.hp))}`);
    h.bar(W - 440, 16, 300, 18, this.fort.hp / this.fort.max, '#dc2626', '#f97316', `Enemy fortress ${Math.max(0, Math.round(this.fort.hp))}`);
    let x = 20;
    x += h.pill(`🪙 ${Math.floor(this.gold)}  (+${Math.round(this.income)}/s)`, x, 44, '#fde68a') + 8;
    x += h.pill(`⚔️ ${this.kills} slain`, x, 44) + 8;
    h.pill(`⏱ ${Math.floor(this.t)}s · Lv ${this.lvl}`, x, 44);
    if (this.aiming) {
      const p = h.pointer;
      ctx.strokeStyle = '#f0abfc'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
      ctx.strokeRect(p.x - 150, GROUND - 150, 300, 170); ctx.setLineDash([]);
      h.label('Click to cast ' + this.G[11], p.x, GROUND - 165, 14, '#f0abfc', 'center');
    }
    if (this.t < 6) h.label('Deploy units with the cards below (keys 1–6) →', 200, 110, 15, '#e5e7eb');
  };

  window.RunEngines.battle = {
    label: 'Lane Battle', icon: '⚔️',
    goal: (d) => `Deploy your army down the lane and destroy the enemy fortress before ${d.boss}'s forces break your keep.`,
    controls: ['<kbd>1</kbd>–<kbd>6</kbd> deploy units', '<kbd>I</kbd> raise income', '<kbd>Q</kbd> ultimate, then click to aim', '<kbd>P</kbd> pause'],
    meta: (G) => [
      { k: 'gold', name: 'War Chest', icon: '💰', desc: '+40 starting gold', base: 120, max: 10 },
      { k: 'arms', name: 'Forge ' + G[1] + 's', icon: G[2], desc: '+8% unit damage and HP', base: 200, max: 15 },
      { k: 'fort', name: 'Fortify Keep', icon: '🏰', desc: '+15% keep HP and archer damage', base: 150, max: 10 },
      { k: 'tactics', name: 'Battle Tactics', icon: '📜', desc: '+10% income, ultimate recharges faster', base: 250, max: 8 }
    ],
    create: (host, o) => new Battle(host, o)
  };
})();
