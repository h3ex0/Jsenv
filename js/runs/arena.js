/* Engine: Arena — real-time survival. Move, auto-attack, pick upgrades on level up, beat the boss. */
(function () {
  'use strict';
  const { W, H, rand, esc } = window.RunHost;
  const TOP = 50, BOSS_AT = 150;
  const UPS = [
    { id: 'dmg', icon: '🔥', name: 'Power Surge', desc: '+25% damage', f: (p) => { p.dmg *= 1.25; } },
    { id: 'rate', icon: '⚡', name: 'Rapid Fire', desc: '+18% attack speed', f: (p) => { p.rate *= 0.85; } },
    { id: 'multi', icon: '🔱', name: 'Split Shot', desc: '+1 projectile', f: (p) => { p.multi++; } },
    { id: 'pierce', icon: '🏹', name: 'Piercing', desc: 'Shots pass through +1 enemy', f: (p) => { p.pierce++; } },
    { id: 'speed', icon: '💨', name: 'Swiftness', desc: '+12% move speed', f: (p) => { p.speed *= 1.12; } },
    { id: 'hp', icon: '❤️', name: 'Toughness', desc: '+25 max HP, heal 25', f: (p) => { p.max += 25; p.hp += 25; } },
    { id: 'orb', icon: '🌀', name: 'Orbiting Blade', desc: '+1 orb circling you', f: (p) => { p.orbs++; } },
    { id: 'magnet', icon: '🧲', name: 'Magnetism', desc: '+50% pickup range', f: (p) => { p.magnet *= 1.5; } },
    { id: 'regen', icon: '💚', name: 'Regeneration', desc: '+1.5 HP per second', f: (p) => { p.regen += 1.5; } },
    { id: 'nova', icon: '💥', name: 'Nova', desc: 'Periodic blast around you', f: (p) => { p.nova++; } }
  ];

  /* Allies: the other five units fight beside the hero all of them, from the first run. */
  const ALLIES = [
    { t: 1, role: 'Bolts', hp: 60, dmg: 0.7, rate: 0.7, range: 300, kind: 'shot' },
    { t: 2, role: 'Tank: draws enemies', hp: 220, dmg: 0.5, rate: 0.6, range: 60, kind: 'melee' },
    { t: 3, role: 'Splash', hp: 70, dmg: 1.2, rate: 1.5, range: 280, kind: 'lob', splash: 70 },
    { t: 4, role: 'Heals the party', hp: 90, dmg: 0, rate: 0, range: 0, kind: 'heal', heal: 2.5 },
    { t: 5, role: 'Heavy blows', hp: 300, dmg: 2.2, rate: 1.4, range: 75, kind: 'melee', splash: 60 }
  ];
  // drawn sizes: big enough to read as characters on a painted stage
  const HERO_H = 108, ALLY_H = 84, RESPAWN = 15, SPACE = 78;

  function Arena(host, o) {
    this.h = host; this.d = host.d; this.G = host.G; this.lvl = o.level; this.diff = o.diff;
    const m = (k) => host.metaLv(k), pb = host.prestigeBonus();
    this.p = { x: W / 2, y: (H + TOP) / 2, hp: 0, max: Math.round((100 + 10 * m('hp')) * pb), speed: 200 * (1 + 0.05 * m('speed')), dmg: 10 * (1 + 0.1 * m('dmg')) * pb,
      rate: 0.55, cd: 0, multi: 1, pierce: 0, orbs: 0, magnet: 70, regen: 0, nova: 0, novaT: 4, inv: 0, face: 1, xp: 0, need: 5, level: 1, xpMul: 1 + 0.1 * m('xp'), picks: [],
      dashCd: 0, dashT: 0, dashDir: { x: 1, y: 0 }, surgeT: 0, wardT: 0,
      abCd: [0, 0, 0], slowT: 0, castT: 0 };
    this.p.hp = this.p.max;
    this.foes = []; this.shots = []; this.bullets = []; this.gems = []; this.rings = []; this.drops = [];
    // the steered hero is one unit; the other five fill the ally roles in order
    this.hero = host.heroTier(); this.shotColor = `hsl(${host.d.hue} 95% 70%)`;
    this.tiers = [0, 1, 2, 3, 4, 5].filter((t) => t !== this.hero);
    this.allies = ALLIES.map((a, i) => Object.assign({}, a, { t: this.tiers[i] })).filter((a) => host.owned(a.t) > 0).map((a, i, all) => {
      const mult = host.recruitBonus(a.t) * pb, hp = Math.round(a.hp * mult);
      return Object.assign({}, a, { key: 'u' + a.t, slot: i * Math.PI * 2 / all.length, x: this.p.x, y: this.p.y, hp, max: hp, mult, cd: rand(0, 1), inv: 0, down: 0, face: 1, lv: 0, kx: 0, kills: 0 });
    });
    this.lobs = [];
    this.t = 0; this.spawnT = 1; this.kills = 0; this.boss = null; this.bossDead = false; this.choosing = false; this.over = false;
    this.press = 0; this.pressT = 0; this.pressFlash = 0;
  }

  Arena.prototype.spawn = function (kind) {
    const side = Math.floor(rand(0, 4));
    const x = side === 0 ? -30 : side === 1 ? W + 30 : rand(0, W), y = side === 2 ? TOP - 20 : side === 3 ? H + 30 : rand(TOP, H);
    const k = this.diff * (1 + this.t / 120);
    const b = kind === 'boss' ? { hp: 1500 * this.diff, speed: 48, h: 190, dmg: 25, r: 50, xp: 40 }
      : kind === 'elite' ? { hp: 190 * k, speed: 54, h: 124, dmg: 19, r: 30, xp: 14, art: 'f1', elite: true }
      : kind === 'shield' ? { hp: 85 * k, speed: 48, h: 82, dmg: 12, r: 23, xp: 5, art: 'f1', shield: 55 * k, tag: '🔷' }
        : kind === 'bomber' ? { hp: 34 * k, speed: 104, h: 58, dmg: 30, r: 17, xp: 4, art: 'f0', bomb: true, tag: '💣' }
          : kind === 'mender' ? { hp: 70 * k, speed: 40, h: 74, dmg: 4, r: 20, xp: 6, art: 'f1', mend: 7, tag: '✚' }
            : kind === 'f1' ? { hp: 55 * k, speed: 62, h: 80, dmg: 11, r: 20, xp: 4, shooter: this.t > 50 && Math.random() < 0.5 }
        : { hp: 16 * k, speed: 80 + rand(-10, 10), h: 62, dmg: 5, r: 15, xp: 1 };
    const f = Object.assign({ kind, x, y, max: b.hp, flash: 0, shootT: rand(1.5, 3) }, b);
    this.foes.push(f);
    if (kind === 'boss') { this.boss = f; this.h.banner(this.d.boss.toUpperCase(), 'Defeat it to win!', '#ff6b6b'); this.h.shake(16); }
    if (kind === 'elite') { this.h.banner('ELITE', 'it hits three times as hard: kill it or get clear', '#f0abfc'); this.h.shake(7); }
  };

  /* Three abilities on their own cooldowns. The swarm is endless, so the only decisions are when to
     spend each one and which part of the field to spend it on. */
  const ABS = [
    { id: 'blast', key: '4', icon: '💥', name: 'Blast', cd: 18, tint: '#fb923c' },
    { id: 'mend', key: '5', icon: '💚', name: 'Mend', cd: 30, tint: '#4ade80' },
    { id: 'slow', key: '6', icon: '🕸', name: 'Slow', cd: 24, tint: '#7dd3fc' }
  ];
  Arena.prototype.cast = function (i) {
    const p = this.p, a = ABS[i];
    if (!a || p.abCd[i] > 0 || this.choosing || this.over) return;
    p.abCd[i] = a.cd; p.castT = 0.4;
    if (a.id === 'blast') {
      const r = 210;
      this.rings.push({ x: p.x, y: p.y - 20, r, life: 0.4 });
      this.h.shake(14); this.h.flash(0.2);
      for (const f of this.foes) if (Math.hypot(f.x - p.x, f.y - p.y) < r) this.hurt(f, p.dmg * 4 + 30);
    } else if (a.id === 'mend') {
      p.hp = Math.min(p.max, p.hp + p.max * 0.35);
      for (const al of this.allies) if (al.down > 0) { al.down = 0; al.hp = al.max * 0.5; }
      this.h.burst(p.x, p.y - 40, 16, '#4ade80', 260);
    } else {
      p.slowT = 4;
      for (const f of this.foes) if (Math.hypot(f.x - p.x, f.y - p.y) < 320) this.h.burst(f.x, f.y - f.h * 0.4, 4, '#7dd3fc', 120);
    }
  };
  Arena.prototype.key = function (e) {
    if (/^Digit[456]$/.test(e.code)) { this.cast(+e.code.slice(5) - 4); return true; }
    if (/Arrow|Key[WASD]|Space/.test(e.code)) return true; return false;
  };

  Arena.prototype.update = function (dt) {
    if (this.over || this.choosing) return;
    this.t += dt;
    const p = this.p, K = this.h.keys;
    // movement: keyboard, or hold the mouse to steer
    let mx = (K.KeyD || K.ArrowRight ? 1 : 0) - (K.KeyA || K.ArrowLeft ? 1 : 0), my = (K.KeyS || K.ArrowDown ? 1 : 0) - (K.KeyW || K.ArrowUp ? 1 : 0);
    if (!mx && !my && this.h.pointer.down) { const dx = this.h.pointer.x - p.x, dy = this.h.pointer.y - p.y, dd = Math.hypot(dx, dy); if (dd > 12) { mx = dx / dd; my = dy / dd; } }
    const ml = Math.hypot(mx, my) || 1;
    p.x = Math.max(24, Math.min(W - 24, p.x + mx / ml * p.speed * dt));
    p.y = Math.max(TOP + 80, Math.min(H - 10, p.y + my / ml * p.speed * dt));
    if (mx) p.face = Math.sign(mx);
    // dash: a short burst with i-frames, so the swarm can be cut through instead of only walked around
    p.dashCd = Math.max(0, p.dashCd - dt);
    if (K.Space && p.dashCd <= 0 && !this.choosing) {
      const dx0 = mx || p.face, dy0 = my, l = Math.hypot(dx0, dy0) || 1;
      p.dashDir = { x: dx0 / l, y: dy0 / l }; p.dashT = 0.17; p.dashCd = 2.2; p.inv = Math.max(p.inv, 0.34);
      this.rings.push({ x: p.x, y: p.y - 20, r: 64, life: 0.4 });
      this.h.burst(p.x, p.y - 30, 10, '#93c5fd', 220);
    }
    if (p.dashT > 0) {
      p.dashT = Math.max(0, p.dashT - dt);
      p.x = Math.max(24, Math.min(W - 24, p.x + p.dashDir.x * 860 * dt));
      p.y = Math.max(TOP + 80, Math.min(H - 10, p.y + p.dashDir.y * 860 * dt));
    }
    p.inv = Math.max(0, p.inv - dt); p.hp = Math.min(p.max, p.hp + p.regen * dt);
    for (let i = 0; i < p.abCd.length; i++) p.abCd[i] = Math.max(0, p.abCd[i] - dt);
    p.slowT = Math.max(0, p.slowT - dt); p.castT = Math.max(0, p.castT - dt);
    // spawning
    this.spawnT -= dt;
    if (this.spawnT <= 0 && !this.bossDead) {
      this.spawnT = Math.max(0.28, 1.4 - this.t * 0.0055) * (this.boss ? 3 : 1);
      /* The spawn interval tightens all run - 1.4s at the start to a 0.28s floor - and that acceleration was
         the one thing the arena never told the player about: the elites arrive with a banner, but the field
         getting thicker does not. press is that curve as 0..1, and each fifth of it is a visible step. */
      const base = Math.max(0.28, 1.4 - this.t * 0.0055);
      this.press = Math.min(1, Math.max(0, (1.4 - base) / (1.4 - 0.28)));
      const tier = Math.min(5, Math.floor(this.press * 5 + 1e-6));
      if (tier > this.pressT) {
        this.pressT = tier; this.pressFlash = 1.2;
        this.h.text(W / 2, TOP + 34, 'THE SWARM THICKENS', '#fdba74', 18);
      }
      if (this.pressFlash > 0) this.pressFlash = Math.max(0, this.pressFlash - dt);
      if (this.foes.length < 140) {
        const r = Math.random();
        let kind = 'f0';
        if (r < 0.05 && this.t > 35) kind = 'elite';
        else if (r < 0.10 && this.t > 25) kind = 'bomber';
        else if (r < 0.16 && this.t > 45) kind = 'shield';
        else if (r < 0.20 && this.t > 65) kind = 'mender';
        else if (r < 0.34 + this.t * 0.0015) kind = 'f1';
        this.spawn(kind);
      }
    }
    if (!this.boss && !this.bossDead && this.t >= BOSS_AT) this.spawn('boss');
    // the boss is a pattern, not a health bar: it marks the ground you are standing on, then hits it
    if (this.boss) {
      const b = this.boss;
      if (b.tel) {
        b.tel.t -= dt;
        if (b.tel.t <= 0) {
          const r = 140;
          this.rings.push({ x: b.tel.x, y: b.tel.y, r, life: 0.4 });
          this.h.shake(15); this.h.flash(0.15);
          if (Math.hypot(p.x - b.tel.x, p.y - 20 - b.tel.y) < r) this.ouch(24 * this.diff, b.tel.x, b.tel.y);
          for (let i = 0; i < 5; i++) this.h.burst(b.tel.x + rand(-110, 110), b.tel.y + rand(-40, 40), 10, '#f87171', 240);
          b.tel = null; b.patT = b.hp < b.max * 0.5 ? 4.5 : 7.5;
        }
      } else {
        b.patT = (b.patT == null ? 6 : b.patT) - dt;
        if (b.patT <= 0) b.tel = { x: p.x, y: p.y - 20, t: 1.15 };
      }
    }
    // auto-attack nearest
    p.cd -= dt;
    if (p.cd <= 0 && this.foes.length) {
      let tgt = null, best = 1e9;
      for (const f of this.foes) { const d = (f.x - p.x) ** 2 + (f.y - p.y) ** 2; if (d < best) { best = d; tgt = f; } }
      if (best < 420 * 420) {
        p.cd = p.rate * (p.surgeT > 0 ? 0.5 : 1);
        this.h.anim.lunge(p, tgt.x, tgt.y, 14);
        const a0 = Math.atan2(tgt.y - p.y, tgt.x - p.x);
        for (let i = 0; i < p.multi; i++) {
          const a = a0 + (i - (p.multi - 1) / 2) * 0.18;
          this.shots.push({ x: p.x, y: p.y - 46, vx: Math.cos(a) * 520, vy: Math.sin(a) * 520, life: 1.2, pierce: p.pierce, hit: new Set(), style: this.missileOf(this.hero), color: this.shotColor, size: 0.8 });
        }
      }
    }
    // orbiting flames
    for (let i = 0; i < p.orbs; i++) {
      const a = this.t * 3 + i * Math.PI * 2 / p.orbs, ox = p.x + Math.cos(a) * 70, oy = p.y - 25 + Math.sin(a) * 70;
      for (const f of this.foes) if ((f.x - ox) ** 2 + (f.y - f.h * 0.4 - oy) ** 2 < (f.r + 14) ** 2 && (!f.orbT || f.orbT < this.t)) { f.orbT = this.t + 0.4; this.hurt(f, p.dmg * 0.8); }
    }
    if (p.nova) { p.novaT -= dt; if (p.novaT <= 0) { p.novaT = Math.max(1.5, 5 - p.nova * 0.6); const r = 110 + p.nova * 25; this.rings.push({ x: p.x, y: p.y - 20, r, life: 0.4 }); for (const f of this.foes) if (Math.hypot(f.x - p.x, f.y - p.y) < r) this.hurt(f, p.dmg * (1 + p.nova * 0.5)); } }
    this.updateAllies(dt);
    // shots
    for (const s of this.shots) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      for (const f of this.foes) {
        if (s.life <= 0 || s.hit.has(f) || f.hp <= 0) continue;
        if ((f.x - s.x) ** 2 + (f.y - f.h * 0.45 - s.y) ** 2 < (f.r + 8) ** 2) { s.hit.add(f); this.hurt(f, s.ally ? s.dmg : p.dmg, s, true); this.h.anim.impact(s.x, s.y, s); if (s.pierce-- <= 0) s.life = 0; }
      }
    }
    this.shots = this.shots.filter((s) => s.life > 0 && s.x > -20 && s.x < W + 20 && s.y > 0 && s.y < H + 20);
    // foes chase, push apart, shoot
    for (const f of this.foes) {
      f.flash = Math.max(0, f.flash - dt);
      // mobs rank up on their own: survive long enough and the same grunt comes back stronger
      if (!f.boss && (f.rank || 1) < 5) {
        f.life = (f.life || 0) + dt;
        if (f.life > 14) { f.life = 0; this.rankUp(f); }
      }
      if (f.mend) { // a mender heals the swarm around it
        for (const o of this.foes) if (o !== f && o.hp > 0 && o.hp < o.max && Math.hypot(o.x - f.x, o.y - f.y) < 150) o.hp = Math.min(o.max, o.hp + f.mend * dt);
      }
      if (f.bomb) { // a bomber runs at you and bursts: kill it at range or take the hit
        const bd = Math.hypot(p.x - f.x, p.y - f.y);
        if (bd < 66) {
          f.hp = 0;
          this.rings.push({ x: f.x, y: f.y, r: 92, life: 0.4 });
          this.h.burst(f.x, f.y - 20, 20, '#fb923c', 300); this.h.shake(10);
          if (bd < 92) this.ouch(f.dmg, f.x, f.y);
          continue;
        }
      }
      // chase whoever is nearest: the hero or a standing ally (the tank pulls harder)
      let tx = p.x, ty = p.y, tb = Math.hypot(p.x - f.x, p.y - f.y), ta = null;
      if (f.kind !== 'boss') for (const a of this.allies) { if (a.down > 0) continue; const d = Math.hypot(a.x - f.x, a.y - f.y) * (a.t === 2 ? 0.6 : 1); if (d < tb) { tb = d; tx = a.x; ty = a.y; ta = a; } }
      const ddx = tx - f.x, ddy = ty - f.y, dl = Math.hypot(ddx, ddy) || 1;
      const fs = f.speed * (p.slowT > 0 && Math.hypot(f.x - p.x, f.y - p.y) < 320 ? 0.35 : 1);
      f.x += ddx / dl * fs * dt; f.y += ddy / dl * fs * dt;
      const dx = p.x - f.x, dy = p.y - f.y, dd = Math.hypot(dx, dy) || 1;
      if (dd < f.r + 18 && p.inv <= 0) { this.h.anim.lunge(f, p.x, p.y, 12); this.ouch(f.dmg * Math.sqrt(this.diff), f.x, f.y); }
      for (const a of this.allies) if (a.down <= 0 && a.inv <= 0 && Math.hypot(a.x - f.x, a.y - f.y) < f.r + 16) { this.h.anim.lunge(f, a.x, a.y, 12); this.allyHurt(a, f.dmg * Math.sqrt(this.diff), f); }
      if (f.shooter || f.kind === 'boss') {
        f.shootT -= dt;
        if (f.shootT <= 0) {
          if (f.kind === 'boss') { f.shootT = 2.6; const n = 14, off = rand(0, 1); for (let i = 0; i < n; i++) { const a = (i + off) * Math.PI * 2 / n; this.bullets.push({ x: f.x, y: f.y - 60, vx: Math.cos(a) * 170, vy: Math.sin(a) * 170, life: 5, dmg: 14, style: 'orb', color: '#f43f5e', size: 1.4 }); } }
          else { f.shootT = 3; const a = Math.atan2(dy, dx); this.bullets.push({ x: f.x, y: f.y - 30, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200, life: 4, dmg: 9, style: 'orb', color: '#f43f5e', size: 1.1 }); }
        }
      }
    }
    for (let i = 0; i < this.foes.length; i++) for (let j = i + 1; j < this.foes.length; j++) {
      const a = this.foes[i], b = this.foes[j], dx = b.x - a.x, dy = b.y - a.y, min = (a.r + b.r) * 0.9, d2 = dx * dx + dy * dy;
      if (d2 < min * min && d2 > 0.01) { const d = Math.sqrt(d2), push = (min - d) / 2; a.x -= dx / d * push; a.y -= dy / d * push; b.x += dx / d * push; b.y += dy / d * push; }
    }
    for (const b of this.bullets) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if ((b.x - p.x) ** 2 + (b.y - (p.y - 44)) ** 2 < 22 * 22 && p.inv <= 0) { this.ouch(b.dmg * Math.sqrt(this.diff), b.x, b.y); this.h.anim.impact(b.x, b.y, b); b.life = 0; }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
    // deaths + xp
    for (const f of this.foes) if (f.hp <= 0) {
      this.kills++;
      const k = f.lastHit;
      if (k && k.slot != null && k.t != null) this.allyKill(k);
      this.gems.push({ x: f.x, y: f.y - 10, v: f.xp });
      this.h.anim.die(f, f.art || f.kind, f.h, { fromX: p.x, boss: f.kind === 'boss', color: f.kind === 'boss' ? '#fde68a' : '#fb923c', flip: f.x < p.x });
      if (f.elite) { // an elite leaves something worth crossing the field for
        this.drops.push({ x: f.x, y: f.y - 16, kind: Math.random() < 0.5 ? 'surge' : 'ward', life: 16, bob: rand(0, 6) });
        this.h.text(f.x, f.y - f.h - 30, 'PICKUP DROPPED', '#f0abfc', 13);
      }
      if (f.kind === 'boss') { this.bossDead = true; this.boss = null; this.h.flash(0.6); this.h.shake(26); this.end(true); }
    }
    this.foes = this.foes.filter((f) => f.hp > 0);
    for (const g of this.gems) {
      const dx = p.x - g.x, dy = p.y - 20 - g.y, dd = Math.hypot(dx, dy);
      if (dd < p.magnet) { g.x += dx / dd * 420 * dt; g.y += dy / dd * 420 * dt; }
      if (dd < 20) { g.taken = true; this.gainXp(g.v); }
    }
    this.gems = this.gems.filter((g) => !g.taken);
    if (this.gems.length > 200) this.gems.splice(0, this.gems.length - 200);
    // pickups: walk over one and the run changes for ten seconds
    for (const d of this.drops) {
      d.life -= dt; d.bob += dt;
      const dx = p.x - d.x, dy = p.y - 20 - d.y, dd = Math.hypot(dx, dy) || 1;
      if (dd < 160) { d.x += dx / dd * 300 * dt; d.y += dy / dd * 300 * dt; }
      if (dd < 26) {
        d.taken = true;
        if (d.kind === 'surge') { p.surgeT = 10; this.h.banner('OVERDRIVE', 'fire rate doubled for 10s', '#fde68a'); }
        else { p.wardT = 10; this.h.banner('WARD', 'half damage taken for 10s', '#7dd3fc'); }
        this.h.shake(6); this.h.burst(p.x, p.y - 40, 14, d.kind === 'surge' ? '#fde68a' : '#7dd3fc', 240);
      }
    }
    this.drops = this.drops.filter((d) => !d.taken && d.life > 0);
    p.surgeT = Math.max(0, p.surgeT - dt); p.wardT = Math.max(0, p.wardT - dt);
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter((r) => r.life > 0);
  };
  Arena.prototype.updateAllies = function (dt) {
    const p = this.p, n = this.allies.length;
    for (const a of this.allies) {
      if (a.down > 0) { a.down -= dt; if (a.down <= 0) { a.hp = a.max; a.x = p.x + rand(-60, 60); a.y = p.y + 40; a.inv = 1.5; this.h.text(p.x, p.y - 120, this.d.gens[a.t].name + ' returns', '#86efac', 14); } continue; }
      a.inv = Math.max(0, a.inv - dt); a.cd -= dt;
      // hold a place in a ring around the hero, turning slowly; the tank and heavy step out towards nearby enemies
      const ang = a.slot + this.t * 0.4, rr = n > 3 ? 150 : 125;
      let gx = p.x + Math.cos(ang) * rr, gy = p.y + Math.sin(ang) * rr * 0.68;
      let tgt = null, best = 1e9;
      for (const f of this.foes) { const d = Math.hypot(f.x - a.x, f.y - a.y); if (d < best) { best = d; tgt = f; } }
      if (a.kind === 'melee' && tgt && best < 170 && Math.hypot(tgt.x - p.x, tgt.y - p.y) < 260) { gx = tgt.x; gy = tgt.y; }
      const dx = gx - a.x, dy = gy - a.y, dl = Math.hypot(dx, dy), sp = p.speed * 1.05 * dt;
      if (dl > 2) { const k = Math.min(1, sp / dl); a.x += dx * k; a.y += dy * k; if (Math.abs(dx) > 1) a.face = Math.sign(dx); }
      a.x = Math.max(20, Math.min(W - 20, a.x)); a.y = Math.max(TOP + 30, Math.min(H - 10, a.y));
      // keep a body's width between party members (and off the hero)
      for (const o of this.allies) {
        if (o === a || o.down > 0) continue;
        const ox = a.x - o.x, oy = (a.y - o.y) * 1.4, od = Math.hypot(ox, oy);
        if (od < SPACE && od > 0.01) { const k = (SPACE - od) / od * 0.5; a.x += ox * k; a.y += oy / 1.4 * k; }
      }
      { const ox = a.x - p.x, oy = (a.y - p.y) * 1.4, od = Math.hypot(ox, oy) || 0.01; if (od < SPACE + 8) { const k = (SPACE + 8 - od) / od; a.x += ox * k; a.y += oy / 1.4 * k; } }
      a.x = Math.max(20, Math.min(W - 20, a.x)); a.y = Math.max(TOP + 70, Math.min(H - 10, a.y));
      if (a.kind === 'heal') { // mends the hero and the others nearby
        if (Math.hypot(p.x - a.x, p.y - a.y) < 220) p.hp = Math.min(p.max, p.hp + a.heal * a.mult * dt);
        for (const o of this.allies) if (o !== a && o.down <= 0 && Math.hypot(o.x - a.x, o.y - a.y) < 220) o.hp = Math.min(o.max, o.hp + a.heal * 2 * a.mult * dt);
        a.glowT = (a.glowT || 0) + dt; continue;
      }
      if (!tgt || best > a.range || a.cd > 0) continue;
      a.cd = a.rate;
      const dmg = p.dmg * a.dmg * a.mult;
      if (a.kind === 'shot') { const an = Math.atan2(tgt.y - tgt.h * 0.45 - (a.y - 44), tgt.x - a.x); this.h.anim.lunge(a, tgt.x, tgt.y); this.shots.push({ x: a.x, y: a.y - 44, vx: Math.cos(an) * 480, vy: Math.sin(an) * 480, life: 1, pierce: 0, hit: new Set(), ally: true, src: a, dmg, style: this.missileOf(a.t), color: '#93c5fd', size: 0.7 }); }
      else if (a.kind === 'lob') { this.h.anim.lunge(a, tgt.x, tgt.y); this.lobs.push({ x: a.x, y: a.y - 60, sx: a.x, sy: a.y - 60, tx: tgt.x, ty: tgt.y - 10, p: 0, dmg, r: a.splash, src: a, style: 'fireball', color: '#fb923c', size: 0.9 }); }
      else { // melee: strike, with a sweep for the heavy
        this.hurt(tgt, dmg, a);
        if (a.splash) for (const f of this.foes) if (f !== tgt && Math.hypot(f.x - tgt.x, f.y - tgt.y) < a.splash) this.hurt(f, dmg * 0.6);
      }
    }
    for (const l of this.lobs) {
      l.p += dt / 0.6; l.x = l.sx + (l.tx - l.sx) * l.p; l.y = l.sy + (l.ty - l.sy) * l.p - Math.sin(Math.PI * l.p) * 80;
      if (l.p >= 1) { l.done = true; for (const f of this.foes) if (Math.hypot(f.x - l.tx, f.y - l.ty) < l.r) this.hurt(f, l.dmg, { x: l.tx, y: l.ty, src: l.src }, true); this.h.anim.impact(l.tx, l.ty, l); this.rings.push({ x: l.tx, y: l.ty, r: l.r, life: 0.4 }); }
    }
    this.lobs = this.lobs.filter((l) => !l.done);
  };
  /* Heroes level on their own kills: every kill a hero lands counts toward its next level, and a level
     is real - more damage, more health, a numeral over its head. */
  Arena.prototype.allyNeed = function (a) { return 4 + a.lv * 3; };
  Arena.prototype.allyKill = function (a) {
    a.kills++; a.kx++;
    if (a.kx < this.allyNeed(a)) return;
    a.kx = 0; a.lv++;
    a.mult *= 1.22; a.max = Math.round(a.max * 1.2); a.hp = Math.min(a.max, a.hp * 1.2 + 12);
    this.h.text(a.x, a.y - ALLY_H - 34, `${this.d.gens[a.t].name} Lv ${a.lv}`, '#6ee7b7', 15);
    this.h.burst(a.x, a.y - 30, 14, '#34d399', 200);
  };
  Arena.prototype.missileOf = function (t) { return window.RunAnim.styleFor(this.d.gens[t].name); };
  Arena.prototype.allyHurt = function (a, dmg, from) {
    a.hp -= dmg; a.inv = 0.5;
    this.h.anim.hit(a, from ? from.x : null, from ? from.y : null, '-' + Math.round(dmg), { color: '#fca5a5', size: 13 });
    if (a.hp <= 0) { a.down = RESPAWN; this.h.anim.die(a, a.key, ALLY_H, { fromX: from ? from.x : a.x + 30, color: '#94a3b8', flip: a.face < 0 }); this.h.text(a.x, a.y - 70, this.d.gens[a.t].name + ' falls', '#fca5a5', 14); }
  };
  Arena.prototype.rankUp = function (f) {
    f.rank = (f.rank || 1) + 1; f.max *= 1.3; f.hp = Math.min(f.max, f.hp * 1.3 + f.max * 0.1);
    f.dmg *= 1.2; f.h *= 1.07; f.xp = Math.round((f.xp || 1) * 1.3);
    this.h.burst(f.x, f.y - f.h * 0.5, 10, '#f0abfc', 200);
  };
  /* src is whoever or whatever struck: a body for a melee blow (it lunges), a missile for a ranged one. */
  Arena.prototype.hurt = function (f, dmg, src, ranged) {
    let d = dmg * rand(0.9, 1.1); f.flash = 0.08;
    if (f.shield > 0) { // a shield eats the hit and breaks with a ring you can see
      const soak = Math.min(f.shield, d); f.shield -= soak; d -= soak;
      if (f.shield <= 0) this.h.burst(f.x, f.y - f.h * 0.5, 12, '#93c5fd', 220);
    }
    f.hp -= d;
    if (src) f.lastHit = ranged ? (src.ally || src.src ? src.src : this.p) : src;
    const crit = d > 40 || Math.random() < 0.08;
    if (src && !ranged) this.h.anim.lunge(src, f.x, f.y);
    this.h.anim.hit(f, src ? src.x : f.x - 20, src ? src.y : f.y, Math.round(d) || null, { crit: d >= 1 && crit && (f.kind === 'boss' || Math.random() < 0.5) });
  };
  Arena.prototype.ouch = function (dmg, fx, fy) {
    if (this.p.wardT > 0) dmg *= 0.5;
    const p = this.p;
    p.hp -= dmg; p.inv = 0.6; this.h.shake(8);
    this.h.anim.hit(p, fx == null ? p.x - 30 : fx, fy == null ? p.y : fy, '-' + Math.round(dmg), { color: '#f87171', size: 18 });
    if (p.hp <= 0) this.end(false);
  };
  Arena.prototype.gainXp = function (v) {
    const p = this.p;
    p.xp += v * p.xpMul;
    if (p.xp >= p.need) { p.xp -= p.need; p.level++; p.need = Math.round(p.need * 1.32 + 2); this.levelUp(); }
  };
  Arena.prototype.levelUp = function () {
    this.choosing = true;
    const th = window.runTheme(this.d.id, 'arena');
    const pool = UPS.slice().sort(() => Math.random() - 0.5).slice(0, 3).map((u) => Object.assign({}, u, { name: th[u.id] || u.name }));
    const ov = this.h.overlay;
    ov.className = 'run-overlay show dim';
    ov.innerHTML = `<div class="run-card"><div class="run-kicker">Level ${this.p.level}</div><h2>Choose an upgrade</h2>
      <div class="perk-row">${pool.map((u, i) => `<button class="perk" data-i="${i}"><span>${u.icon}</span><b>${esc(u.name)}</b><small>${esc(u.desc)}</small><kbd>${i + 1}</kbd></button>`).join('')}</div></div>`;
    const pickIt = (i) => {
      const u = pool[i]; u.f(this.p); this.p.picks.push(u.icon);
      ov.className = 'run-overlay'; ov.innerHTML = ''; this.choosing = false;
      window.removeEventListener('keydown', onKey);
      this.h.text(this.p.x, this.p.y - 90, u.name, '#fde68a', 18);
    };
    const onKey = (e) => { const n = +e.key; if (n >= 1 && n <= 3) pickIt(n - 1); };
    window.addEventListener('keydown', onKey);
    ov.querySelectorAll('.perk').forEach((b) => b.onclick = () => pickIt(+b.dataset.i));
  };
  Arena.prototype.end = function (win) {
    if (this.over) return;
    this.over = true;
    const t = Math.floor(this.t);
    const score = this.kills * 10 + t * 5 + this.p.level * 50 + (win ? 2500 * this.lvl : 0);
    this.h.banner(win ? 'CHAMPION OF THE SPIRE' : 'YOU WERE OVERWHELMED', '', win ? '#fde68a' : '#f87171');
    setTimeout(() => this.h.finish({ win, score, sub: win ? `${this.d.boss} has fallen in ${t}s.` : `Survived ${t}s.`,
      lines: [['Survived', t + 's'], ['Enemies slain', this.kills], ['Level reached', this.p.level], ['Upgrades', this.p.picks.join(' ') || 'none']] }), 1300);
  };
  Arena.prototype.giveUp = function () { this.end(false); };

  Arena.prototype.toolbarHTML = function () {
    return `<div class="tb-group"><div class="tb-sel"><b>Move</b> <small>WASD / arrows, or hold the mouse on the arena</small></div>
      <div class="tb-sel"><b>Attack</b> <small>Automatic: aims at the nearest enemy</small></div></div>
      <div class="tb-group">${ALLIES.map((a, i) => { const t = this.tiers[i], on = this.allies.some((x) => x.t === t); return `
        <div class="tb-card ally${on ? '' : ' off'}" data-ally="${t}" title="${esc(this.d.gens[t].name)}: ${a.role}">
          <img src="assets/sprites/${this.d.id}/u${t}.webp" alt="" onerror="this.replaceWith('${this.d.gens[t].icon}')">
          <b>${esc(this.d.gens[t].name)}</b><small data-st>${a.role}</small>
        </div>`; }).join('')}</div>
      <div class="tb-group"><div class="tb-sel" data-picks></div></div>`;
  };
  Arena.prototype.toolbarUpdate = function (tb) {
    for (const a of this.allies) {
      const el = tb.querySelector(`[data-ally="${a.t}"] [data-st]`);
      const txt = a.down > 0 ? `Back in ${Math.ceil(a.down)}s` : `Lv ${a.lv} · ${a.kx}/${this.allyNeed(a)} kills`;
      if (el && el.textContent !== txt) el.textContent = txt;
    }
    const el = tb.querySelector('[data-picks]'), sig = this.p.picks.join('');
    if (el.dataset.sig !== sig) { el.dataset.sig = sig; el.innerHTML = sig ? `<b>Upgrades</b> <span class="perk-icons">${sig}</span>` : '<small class="muted">Level up by collecting gems to choose upgrades.</small>'; }
  };

  /* ---------- the floor: each world fights on its own ground ---------- */
  Arena.prototype.drawFloor = function (ctx) {
    const f = (window.runTheme(this.d.id, 'arena') || {}), hue = this.d.hue;
    const hex = (c, a) => { const n = parseInt(String(c).slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
    if (f.floor) {
      const g = ctx.createRadialGradient(W / 2, (H + TOP) / 2, 40, W / 2, (H + TOP) / 2, W * 0.62);
      g.addColorStop(0, hex(f.floor[0], 0.66)); g.addColorStop(1, hex(f.floor[1], 0.9));
      ctx.fillStyle = g; ctx.fillRect(0, TOP, W, H - TOP);
    }
    ctx.save();
    if (f.grid === 'tiles') { // chunky pixel floor
      for (let y = TOP; y < H; y += 40) for (let x = ((y / 40) % 2) * 40; x < W; x += 80) {
        ctx.fillStyle = 'rgba(255,255,255,.035)'; ctx.fillRect(x, y, 40, 40);
      }
    } else if (f.grid === 'neon') {
      ctx.strokeStyle = 'rgba(255,60,220,.22)'; ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 70) { ctx.beginPath(); ctx.moveTo(x, TOP); ctx.lineTo(x, H); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(60,240,255,.16)';
      for (let y = TOP; y < H; y += 70) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    } else if (f.grid === 'rings') {
      ctx.strokeStyle = `hsla(${hue},80%,65%,.14)`; ctx.lineWidth = 1;
      for (let r = 80; r < W * 0.7; r += 70) { ctx.beginPath(); ctx.ellipse(W / 2, (H + TOP) / 2, r, r * 0.62, 0, 0, Math.PI * 2); ctx.stroke(); }
    } else if (f.grid === 'rays') {
      ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 2;
      for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8 + this.t * 0.05;
        ctx.beginPath(); ctx.moveTo(W / 2, (H + TOP) / 2); ctx.lineTo(W / 2 + Math.cos(a) * W, (H + TOP) / 2 + Math.sin(a) * W); ctx.stroke(); }
    } else if (f.grid !== 'none') {
      ctx.strokeStyle = `hsla(${hue},80%,60%,.15)`; ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 60) { ctx.beginPath(); ctx.moveTo(x, TOP); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = TOP; y < H; y += 60) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    }
    // drifting bits that belong to the world
    const deco = f.deco;
    if (deco) for (let i = 0; i < 34; i++) {
      const sx = ((i * 137.5) % 100) / 100, sy = ((i * 61.7) % 100) / 100;
      const drift = (this.t * (0.02 + (i % 5) * 0.006)) % 1;
      const x = sx * W + Math.sin(this.t * 0.5 + i) * 8, y = TOP + ((sy + drift) % 1) * (H - TOP);
      if (deco === 'embers' || deco === 'ash') { ctx.fillStyle = `rgba(255,${140 + (i % 5) * 12},60,${0.16 + (i % 3) * 0.06})`; ctx.beginPath(); ctx.arc(x, y, 1.6 + (i % 3), 0, Math.PI * 2); ctx.fill(); }
      else if (deco === 'pixels') { ctx.fillStyle = `rgba(140,220,255,.13)`; ctx.fillRect(x, y, 3, 3); }
      else if (deco === 'rain') { ctx.strokeStyle = 'rgba(120,220,255,.10)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 2, y + 14); ctx.stroke(); }
      else if (deco === 'motes' || deco === 'stars') { ctx.fillStyle = `rgba(255,255,255,${0.10 + (i % 4) * 0.05})`; ctx.beginPath(); ctx.arc(x, y, 1 + (i % 2), 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
  };

  Arena.prototype.draw = function (ctx) {
    const h = this.h, p = this.p;
    h.drawBg(0.58, false, 3);
    // a soft dark vignette at the edges so the fight reads over a busy painting; the centre stays untouched
    const vg = ctx.createRadialGradient(W / 2, (H + TOP) / 2, H * 0.32, W / 2, (H + TOP) / 2, W * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.42)');
    ctx.fillStyle = vg; ctx.fillRect(0, TOP, W, H - TOP);
    this.drawFloor(ctx);
    for (const d of this.drops) { // a pickup reads as a lantern on the floor, not a gem
      const col = d.kind === 'surge' ? '#fde68a' : '#7dd3fc', yy = d.y - 10 + Math.sin(d.bob * 3) * 4;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const gr = ctx.createRadialGradient(d.x, yy, 2, d.x, yy, 26);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(d.x, yy, 26, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      h.label(d.kind === 'surge' ? '⚡' : '🛡', d.x, yy, 16, '#fff', 'center');
    }
    for (const g of this.gems) { ctx.fillStyle = g.v > 3 ? '#f0abfc' : '#67e8f9'; ctx.beginPath(); ctx.moveTo(g.x, g.y - 6); ctx.lineTo(g.x + 5, g.y); ctx.lineTo(g.x, g.y + 6); ctx.lineTo(g.x - 5, g.y); ctx.fill(); }
    const actors = this.foes.map((f) => ({ y: f.y, f })).concat([{ y: p.y, me: true }], this.allies.filter((a) => a.down <= 0).map((a) => ({ y: a.y, ally: a }))).sort((a, b) => a.y - b.y);
    for (const a of actors) {
      if (a.ally) {
        const al = a.ally;
        if (al.kind === 'heal') { const k = (al.glowT || 0) % 1.6 / 1.6; ctx.strokeStyle = `rgba(134,239,172,${0.35 * (1 - k)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(al.x, al.y, 220 * k, 220 * k * 0.7, 0, 0, Math.PI * 2); ctx.stroke(); }
        h.anim.sprite(al.key, al, al.x, al.y, ALLY_H, { flip: al.face < 0, alpha: al.inv > 0 && Math.floor(this.t * 20) % 2 ? 0.5 : 1, glow: 'rgba(0,0,0,.85)', glowSize: 8, shadow: 'soft' });
        if (al.hp < al.max) h.anim.bar(al, al.x - 20, al.y - ALLY_H - 8, 32, 4, al.hp / al.max, '#16a34a', '#4ade80');
        if (al.lv > 0) h.label('Lv ' + al.lv, al.x, al.y - ALLY_H - (al.hp < al.max ? 22 : 12), 12, '#6ee7b7', 'center');
      }
      else if (a.me) {
        if (p.inv > 0) { // a dash reads as a bright shell for as long as it protects you
          ctx.save(); ctx.globalCompositeOperation = 'lighter';
          const gr = ctx.createRadialGradient(p.x, p.y - HERO_H * 0.45, 4, p.x, p.y - HERO_H * 0.45, 66);
          gr.addColorStop(0, 'rgba(147,197,253,.30)'); gr.addColorStop(1, 'rgba(147,197,253,0)');
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(p.x, p.y - HERO_H * 0.45, 66, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        }
        h.anim.sprite('u' + this.hero, p, p.x, p.y, HERO_H, { flip: p.face < 0, alpha: p.inv > 0 && Math.floor(this.t * 20) % 2 ? 0.4 : 1, glow: `hsla(${this.d.hue},90%,60%,.7)`, shadow: 'soft' });
      }
      else {
        const f = a.f;
        if (f.tag) h.label(f.tag, f.x, f.y - f.h - 12, 13, '#e2e8f0', 'center');
        if (f.rank > 1) h.label(['', 'I', 'II', 'III', 'IV', 'V'][f.rank], f.x, f.y - f.h - 26, 14, '#f0abfc', 'center');
        if (f.shield > 0) { // the shield reads as a ring until it breaks
          ctx.save(); ctx.strokeStyle = 'rgba(147,197,253,.85)'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.ellipse(f.x, f.y - f.h * 0.5, f.w ? f.w * 0.6 : 22, f.h * 0.55, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        }
        if (f.elite) { // an elite wears a ring you can pick out of a crowd
          ctx.save(); ctx.strokeStyle = 'rgba(240,171,252,.75)'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.ellipse(f.x, f.y - 4, f.r + 10, 8, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        }
        h.anim.sprite(f.art || f.kind, f, f.x, f.y, f.h, { flip: f.x < p.x, flash: f.flash, glow: f.kind === 'boss' ? 'rgba(255,60,60,.8)' : f.elite ? 'rgba(240,171,252,.75)' : f.shooter ? 'rgba(250,204,21,.6)' : 'rgba(0,0,0,.6)', glowSize: f.kind === 'boss' ? 40 : f.elite ? 24 : 8, shadow: 'soft' });
        if (f.elite && f.hp < f.max) h.anim.bar(f, f.x - 24, f.y - f.h - 10, 48, 5, f.hp / f.max, '#a21caf', '#f0abfc');
      }
    }
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const l of this.lobs) h.anim.missile(l);
    for (const s of this.shots) h.anim.missile(s);
    for (let i = 0; i < p.orbs; i++) { const a = this.t * 3 + i * Math.PI * 2 / p.orbs, ox = p.x + Math.cos(a) * 70, oy = p.y - 25 + Math.sin(a) * 70; const gr = ctx.createRadialGradient(ox, oy, 0, ox, oy, 16); gr.addColorStop(0, '#fff'); gr.addColorStop(0.4, '#f97316'); gr.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(ox, oy, 16, 0, Math.PI * 2); ctx.fill(); }
    for (const b of this.bullets) h.anim.missile(b);
    for (const r of this.rings) { ctx.globalAlpha = r.life / 0.4; ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(r.x, r.y, r.r * (1.2 - r.life), 0, Math.PI * 2); ctx.stroke(); }
    ctx.restore(); ctx.globalAlpha = 1;
    // HUD
    ctx.fillStyle = 'rgba(5,7,14,.85)'; ctx.fillRect(0, 0, W, TOP - 6);
    h.anim.bar(p, 12, 10, 200, 20, p.hp / p.max, '#16a34a', '#4ade80', `HP ${Math.max(0, Math.ceil(p.hp))} / ${p.max}`);
    h.bar(222, 10, 200, 20, p.xp / p.need, '#2563eb', '#67e8f9', `Level ${p.level}`);
    let x = 434;
    const left = Math.max(0, BOSS_AT - this.t);
    x += h.pill(this.boss ? '👹 BOSS FIGHT' : `⏱ Boss in ${Math.ceil(left)}s`, x, 9, this.boss ? '#fca5a5' : '#fde68a') + 6;
    x += h.pill(`☠ ${this.kills}`, x, 9) + 6;
    x += h.pill(p.dashCd > 0 ? `💨 ${p.dashCd.toFixed(0)}s` : '💨', x, 9, p.dashCd > 0 ? '#94a3b8' : '#7dd3fc') + 6;
    for (let i = 0; i < ABS.length; i++) {
      const a = ABS[i], cd = p.abCd[i];
      x += h.pill(cd > 0 ? `${a.icon} ${cd.toFixed(0)}s` : a.icon, x, 9, cd > 0 ? '#94a3b8' : a.tint) + 6;
    }
    if (p.surgeT > 0) x += h.pill(`⚡ ${Math.ceil(p.surgeT)}s`, x, 9, '#fde68a') + 6;
    if (p.wardT > 0) x += h.pill(`🛡 ${Math.ceil(p.wardT)}s`, x, 9, '#7dd3fc') + 6;
    h.pill(`Lv ${this.lvl}`, x, 9);
    /* The field tightens as the swarm thickens: a border that closes in a few pixels a step, and five pips
       that fill in the corner. Both are sized off the field so a phone reads them at a glance. */
    /* The field tightens as the swarm thickens: a border that closes in a few pixels a step, and five pips
       that fill in the corner. Both are sized in screen pixels (the field is drawn at its own scale), so a
       phone reads them at a glance instead of getting a 5px smear. */
    const sc = Math.max(1, W / (ctx.canvas.clientWidth || W));
    const pr = this.press || 0, inset = pr * 16 * sc;
    ctx.save();
    ctx.strokeStyle = pr > 0.6 ? 'rgba(248,113,113,.62)' : 'rgba(253,186,116,.5)';
    ctx.lineWidth = Math.max(2, 2.5 * sc);
    ctx.globalAlpha = 0.45 + 0.55 * pr;
    ctx.strokeRect(inset + 3 * sc, TOP + inset + 3 * sc, W - (inset + 3 * sc) * 2, H - TOP - (inset + 3 * sc) * 2);
    ctx.restore();
    const pipW = 13 * sc, pipH = 17 * sc, gap = 5 * sc, totalW = 5 * pipW + 4 * gap;
    const py = H - pipH - 10 * sc;
    for (let i = 0; i < 5; i++) {
      const on = pr >= (i + 1) / 5 - 1e-6;
      ctx.fillStyle = on ? (i < 3 ? '#fbbf24' : '#f87171') : 'rgba(255,255,255,.18)';
      ctx.fillRect(W - 12 * sc - totalW + i * (pipW + gap), py, pipW, pipH);
    }
    if (this.pressFlash > 0) { ctx.fillStyle = `rgba(253,186,116,${0.3 * this.pressFlash})`; ctx.fillRect(W - 12 * sc - totalW - 5 * sc, py - 5 * sc, totalW + 10 * sc, pipH + 10 * sc); }
    h.label('SWARM', W - 12 * sc, py - 11 * sc, 11 * sc, 'rgba(255,255,255,.85)', 'right');
    if (this.boss) h.anim.bar(this.boss, W / 2 - 220, TOP + 8, 440, 16, this.boss.hp / this.boss.max, '#dc2626', '#f97316', this.d.boss);
    if (this.boss && this.boss.tel) { // the mark is on the floor before the hit, so it can be walked out of
      const tl = this.boss.tel, k = 1 - tl.t / 1.15, r = 140;
      ctx.save();
      ctx.fillStyle = `rgba(248,113,113,${0.12 + 0.24 * k})`;
      ctx.beginPath(); ctx.ellipse(tl.x, tl.y, r, r * 0.62, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(255,235,235,${0.45 + 0.5 * k})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(tl.x, tl.y, r * (0.35 + 0.65 * k), r * 0.62 * (0.35 + 0.65 * k), 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      h.label('SLAM', tl.x, tl.y - r * 0.62 - 14, 14, '#fecaca', 'center');
    }
    if (this.t < 5) h.label('WASD / arrows to move · attacks are automatic · collect gems to level up', W / 2, H - 30, 15, '#e5e7eb', 'center');
  };

  window.RunEngines.arena = {
    label: 'Arena Survival', icon: '🏟️',
    goal: (d) => `Survive the swarm as the ${d.gens[window.RunHost.heroTier(d.id)].name}, with every unit you have unlocked fighting beside you. Attacks fire automatically, so focus on dodging, collect gems to level up, then defeat ${d.boss} when it arrives at 2:30.`,
    controls: ['<kbd>WASD</kbd>/arrows or hold mouse to move', '<kbd>Space</kbd> dash (i-frames, 2.2s)', '<kbd>4</kbd> blast · <kbd>5</kbd> mend · <kbd>6</kbd> slow', 'Attacks are automatic', '<kbd>1</kbd>–<kbd>3</kbd> pick upgrades', '<kbd>P</kbd> pause'],
    meta: (G) => [
      { k: 'hp', name: G[3], icon: G[4], desc: '+10 max HP', base: 120, max: Infinity },
      { k: 'dmg', name: 'Temper ' + G[1], icon: G[2], desc: '+10% damage', base: 180, max: Infinity },
      { k: 'speed', name: 'Footwork', icon: '💨', desc: '+5% move speed', base: 150, max: Infinity },
      { k: 'xp', name: G[5], icon: G[6], desc: '+10% XP from gems', base: 200, max: Infinity }
    ],
    metaNames: (id) => ({ speed: window.runTheme(id, 'arena').train }),
    create: (host, o) => new Arena(host, o)
  };
})();
