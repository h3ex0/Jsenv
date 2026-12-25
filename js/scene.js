/* Realm Hub scene engine — animated canvas battlefield driven by the combat engine.
 * Hero fights the current foe in front; the army fires volleys from behind.
 * Every number shown comes from Combat events (real damage, real loot).
 */
(function () {
  'use strict';
  const E = window.Engine, C = window.Combat;
  const rand = (a, b) => a + Math.random() * (b - a);
  const TAU = Math.PI * 2;

  /* ---------- image cache ---------- */
  const cache = {};
  function img(src) {
    if (!src) return null;                       // nothing to load: the art does not exist
    let c = cache[src];
    if (!c) {
      c = cache[src] = { im: new Image(), ok: false, bad: false };
      c.im.onload = () => { c.ok = true; };
      c.im.onerror = () => { c.bad = true; };
      c.im.src = src;
    }
    return c.ok ? c.im : null;
  }
  function preload(id) {
    img(`assets/art/${id}.webp`);
    const all = window.SPRITE_MANIFEST, m = all && all[id];
    if (all && !m) return;                       // a world with no sprite folder has none of them
    ['u0', 'u1', 'u2', 'u3', 'u4', 'u5', 'f0', 'f1', 'boss', 'hero', 'weapon']
      .filter((k) => !m || m[k])
      .forEach((k) => img(`assets/sprites/${id}/${k}.webp`));
  }

  const FX_BY_ID = { frostbite: 'snow', abyssal: 'bubbles', emberfall: 'embers', dragonspire: 'embers', voidwalkers: 'stars',
    starforge: 'stars', mechalegion: 'sparks', neonsyndicate: 'rain', wasteland: 'dust', wildwest: 'dust', samurai: 'petals',
    jadedragon: 'petals', elvencanopy: 'leaves', feralwilds: 'leaves', beastmaster: 'leaves', necropolis: 'wisps',
    moonlitcoven: 'wisps', shadowguild: 'rain', celestial: 'motes', olympus: 'motes', chronowardens: 'motes', pixelpaladins: 'pixels',
    tidebound: 'spray', clockwork: 'steam', ironforge: 'embers' };
  const SEASON_TINT = ['rgba(255,170,90,0.10)', 'rgba(120,70,200,0.16)', 'rgba(0,0,20,0.38)'];

  function Scene(canvas, def, hooks) {
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.d = def; this.id = def.id; this.hooks = hooks || {};
    this.allies = []; this.shots = []; this.parts = []; this.texts = []; this.ambient = []; this.slashes = []; this.rings = [];
    this.shake = 0; this.t = 0; this.flashScreen = 0; this.banner = null; this.wb = null;
    this.fx = FX_BY_ID[def.id] || 'motes'; this.hue = def.hue; this.running = false;
    this.heroA = { lunge: 0, hurt: 0, alpha: 1, glow: 0 };
    this.foeA = null; this.dying = [];
    preload(def.id);
    this.resize();
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas.parentElement);
    for (let i = 0; i < 40; i++) this.ambient.push(this.newAmbient(true));
    C.drain(def.id);
  }

  Scene.prototype.resize = function () {
    const r = this.c.parentElement.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = r.width; this.H = r.height; this.dpr = dpr;
    this.c.width = Math.round(r.width * dpr); this.c.height = Math.round(r.height * dpr);
    this.ground = this.H * 0.9;
    this.heroX = this.W * 0.45; this.heroY = this.ground - this.H * 0.02; this.heroH = this.H * 0.4;
    this.foeX = this.W * 0.68;
    this.allies.forEach((a) => this.placeAlly(a));
  };

  Scene.prototype.start = function () {
    if (this.running) return;
    this.running = true; this.last = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
      this.update(dt); this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  };
  Scene.prototype.stop = function () { this.running = false; cancelAnimationFrame(this.raf); this._ro.disconnect(); };

  /* ---------- army roster ---------- */
  const PER_TIER = [4, 3, 3, 2, 2, 2];
  Scene.prototype.syncRoster = function () {
    const s = E.st(this.id);
    for (let t = 0; t < 6; t++) {
      const want = Math.min(PER_TIER[t], s.gens[t] > 0 ? Math.ceil(Math.log2(s.gens[t] + 1)) : 0);
      const have = this.allies.filter((a) => a.tier === t);
      for (let k = have.length; k < want; k++) this.addAlly(t, k, this.t > 0.5);
      for (let k = want; k < have.length; k++) this.allies.splice(this.allies.indexOf(have[k]), 1);
    }
  };
  Scene.prototype.addAlly = function (tier, slot, fancy) {
    const a = { tier, slot, phase: Math.random() * TAU, lunge: 0, born: this.t, jx: rand(-1, 1), jy: Math.random() };
    this.placeAlly(a); this.allies.push(a);
    if (fancy) { this.burst(a.x, a.y - a.h / 2, 24, `hsl(${this.hue} 90% 70%)`, 220); this.text(a.x, a.y - a.h - 10, 'NEW RECRUIT', '#a7f3d0', 14, 1.2); }
  };
  Scene.prototype.placeAlly = function (a) {
    const W = this.W, H = this.H;
    a.h = H * (0.17 + a.tier * 0.03);
    a.x = W * (0.33 - a.tier * 0.05) - a.slot * W * 0.03 + a.jx * W * 0.01;
    a.y = this.ground - a.jy * H * 0.1 - (a.slot % 2) * H * 0.05 - H * 0.04;
  };

  /* ---------- effects ---------- */
  Scene.prototype.burst = function (x, y, n, color, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = rand(0.2, 1) * speed;
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, life: rand(0.4, 0.9), max: 0.9, color, size: rand(2, 5), g: 600 });
    }
  };
  Scene.prototype.coins = function (x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI, 0), v = rand(120, 320);
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.6, max: 1.6, coin: true, size: rand(14, 20), g: 500, home: rand(0.35, 0.6) });
    }
  };
  Scene.prototype.text = function (x, y, s, color, size, life) {
    this.texts.push({ x, y, s, color: color || '#fff', size: size || 18, life: life || 1, max: life || 1, vy: -50 });
    if (this.texts.length > 60) this.texts.shift();
  };
  Scene.prototype.showBanner = function (title, sub, color) { this.banner = { title, sub, color: color || '#fff', life: 2.2 }; };
  Scene.prototype.slash = function (x, y, big, color) {
    this.slashes.push({ x, y, a: rand(-0.6, 0.6), life: 0.28, big, color: color || '#fff' });
  };

  /** Where the current foe is (for clicks and projectiles). */
  Scene.prototype.foePos = function () {
    const f = this.foeA;
    if (!f) return null;
    return { x: f.x, y: f.y - f.h * 0.5, h: f.h };
  };

  /** Player clicked the battlefield (value = currency earned, dmg = combat damage). */
  Scene.prototype.strike = function (x, y, value, crit, dmg) {
    const p = this.foePos();
    const tx = p ? p.x - p.h * 0.1 : x, ty = p ? p.y : y;
    this.heroA.lunge = 1;
    this.slash(tx, ty, crit, crit ? '#ffd166' : '#fff');
    this.burst(tx, ty, crit ? 30 : 12, crit ? '#ffd166' : `hsl(${this.hue} 90% 75%)`, crit ? 380 : 240);
    if (dmg) this.text(tx + rand(-25, 25), ty - 20, (crit ? 'CRIT ' : '') + E.fmt(dmg), crit ? '#ffd166' : '#fff', crit ? 30 : 20, 0.8);
    this.text(x, y - 10, '+' + E.fmt(value) + ' ' + this.d.curIcon, '#fde68a', 14, 0.9);
    if (crit) this.shake = Math.max(this.shake, 10);
    if (this.foeA) { this.foeA.flash = 0.12; this.foeA.kb = 10; }
  };

  /* ---------- world boss (twist) ---------- */
  Scene.prototype.setBoss = function (b) {
    if (b) { this.wb = b; this.foeA = this.makeFoeAnim('boss', true); this.showBanner('WORLD BOSS', this.d.boss, '#ff6b6b'); this.shake = 12; }
    else if (this.wb) { this.wb = null; if (this.foeA && this.foeA.world) { this.foeA.escape = true; this.dying.push(this.foeA); this.foeA = null; } }
  };
  Scene.prototype.bossDefeated = function () {
    const f = this.foeA;
    this.wb = null;
    if (f) { this.burst(f.x, f.y - f.h / 2, 90, '#ffd166', 520); this.coins(f.x, f.y - f.h / 2, 30); f.dead = 0.001; this.dying.push(f); this.foeA = null; }
    this.shake = 22; this.flashScreen = 0.5;
    this.showBanner('VICTORY!', this.d.boss + ' defeated', '#ffd166');
  };

  Scene.prototype.makeFoeAnim = function (kind, world) {
    const H = this.H;
    const h = kind === 'boss' ? H * 0.6 : kind === 'f1' ? H * 0.36 : H * 0.28;
    return { kind, x: this.W + h * 0.6, y: this.ground - H * 0.02, h, flash: 0, kb: 0, lunge: 0, phase: Math.random() * TAU, world: !!world };
  };

  /* ---------- combat events -> visuals ---------- */
  Scene.prototype.handle = function (ev) {
    const d = this.d, H = this.H, p = this.foePos();
    switch (ev.t) {
      case 'spawn':
        if (!this.wb) this.foeA = this.makeFoeAnim(ev.kind);
        if (ev.kind === 'boss') { this.showBanner('BOSS FIGHT', ev.name + ' · 30s', '#ff6b6b'); this.shake = 12; }
        break;
      case 'hit': {
        if (this.wb || !p) break;
        if (ev.src === 'hero') {
          this.heroA.lunge = 1;
          this.slash(p.x - p.h * 0.1, p.y, ev.crit, ev.crit ? '#ffd166' : `hsl(${this.hue} 90% 85%)`);
          this.text(p.x + rand(-20, 20), p.y - p.h * 0.3, (ev.crit ? 'CRIT ' : '') + E.fmt(ev.dmg), ev.crit ? '#ffd166' : '#fff', ev.crit ? 26 : 18, 0.8);
          if (this.foeA) { this.foeA.flash = 0.1; this.foeA.kb = 8; }
          if (ev.crit) this.shake = Math.max(this.shake, 6);
        } else if (ev.src === 'army') {
          this.volley(1);
        } else if (ev.src === 'skill' || ev.src === 'ult') {
          this.text(p.x, p.y - p.h * 0.4, E.fmt(ev.dmg), ev.src === 'ult' ? '#f0abfc' : '#fb923c', ev.src === 'ult' ? 40 : 32, 1.2);
        }
        break;
      }
      case 'hurt': {
        const hx = this.heroX, hy = this.heroY - this.heroH * 0.6;
        if (this.foeA) this.foeA.lunge = 1;
        if (ev.blocked) { this.text(hx, hy - 20, 'BLOCKED', '#86efac', 16, 0.8); this.rings.push({ x: hx, y: hy, r: this.heroH * 0.45, life: 0.4, color: '#86efac' }); }
        else { this.heroA.hurt = 0.25; this.text(hx + rand(-20, 20), hy - 10, '-' + E.fmt(ev.dmg), '#f87171', 18, 0.9); this.burst(hx + 10, hy, 8, '#ef4444', 180); }
        break;
      }
      case 'kill': {
        const f = this.foeA;
        if (f) {
          f.dead = 0.001; this.dying.push(f); this.foeA = null;
          this.burst(f.x, f.y - f.h / 2, ev.kind === 'boss' ? 80 : 26, `hsl(${this.hue} 70% 65%)`, ev.kind === 'boss' ? 480 : 300);
          this.coins(f.x, f.y - f.h / 2, ev.kind === 'boss' ? 25 : ev.kind === 'f1' ? 9 : 5);
          this.text(f.x, f.y - f.h - 6, '+' + E.fmt(ev.cur) + ' ' + d.curIcon, '#ffd166', 18, 1.4);
          const G = C.gear(this.id);
          this.text(f.x + 30, f.y - f.h + 18, '+' + ev.mat + ' ' + G[8] + ' ' + G[7], '#a5f3fc', 14, 1.4);
          if (ev.kind === 'boss') { this.shake = 20; this.flashScreen = 0.4; this.showBanner('BOSS DEFEATED', ev.name, '#ffd166'); }
        }
        break;
      }
      case 'level':
        this.heroA.glow = 1.5;
        this.rings.push({ x: this.heroX, y: this.heroY - this.heroH * 0.5, r: this.heroH * 0.7, life: 0.8, color: '#fde047' });
        this.burst(this.heroX, this.heroY - this.heroH * 0.5, 50, '#fde047', 360);
        this.text(this.heroX, this.heroY - this.heroH - 20, 'LEVEL ' + ev.lv + '!', '#fde047', 26, 1.6);
        break;
      case 'stage':
        if (!ev.boss) this.showBanner('STAGE ' + ev.stage, (ev.stage % 10 === 0 ? 'Boss ahead!' : C.gear(this.id)[9] + ' territory'), `hsl(${this.hue} 90% 80%)`);
        break;
      case 'down':
        this.heroA.alpha = 0.25;
        this.showBanner(ev.boss ? 'BOSS WON' : 'DEFEATED', 'Retreating one stage · respawning…', '#f87171');
        if (this.foeA) { this.foeA.retreat = true; this.dying.push(this.foeA); this.foeA = null; }
        break;
      case 'bossfail':
        this.showBanner('TIME UP', 'The boss escaped. Get stronger and retry!', '#f87171');
        if (this.foeA) { this.foeA.retreat = true; this.dying.push(this.foeA); this.foeA = null; }
        break;
      case 'respawn':
        this.heroA.alpha = 1; this.heroA.glow = 1;
        this.rings.push({ x: this.heroX, y: this.heroY - this.heroH * 0.5, r: this.heroH * 0.6, life: 0.6, color: '#93c5fd' });
        break;
      case 'skill':
        this.skillFx(ev.k);
        break;
    }
  };

  Scene.prototype.skillFx = function (k) {
    const p = this.foePos(), hx = this.heroX, hy = this.heroY - this.heroH * 0.55;
    if (k === 0 && p) {
      this.heroA.lunge = 1.4;
      for (let i = 0; i < 3; i++) setTimeout(() => this.slash(p.x - 10 + i * 10, p.y - 20 + i * 20, true, '#fb923c'), i * 70);
      this.burst(p.x, p.y, 40, '#fb923c', 420); this.shake = 14;
    }
    if (k === 1) {
      this.rings.push({ x: hx, y: hy, r: this.heroH * 0.5, life: 3, color: '#86efac', shield: true });
      this.burst(hx, hy, 40, '#86efac', 260);
      this.text(hx, hy - this.heroH * 0.6, 'SECOND WIND', '#86efac', 20, 1.2);
    }
    if (k === 2) {
      this.flashScreen = 0.6; this.shake = 26;
      this.showBanner(C.gear(this.id)[11].toUpperCase(), 'Ultimate', '#f0abfc');
      this.volley(this.allies.length * 2 + 6);
      if (p) { this.burst(p.x, p.y, 120, '#f0abfc', 600); this.rings.push({ x: p.x, y: p.y, r: p.h, life: 0.7, color: '#f0abfc' }); }
    }
  };

  Scene.prototype.volley = function (n) {
    const p = this.foePos(); if (!p || !this.allies.length) return;
    for (let i = 0; i < n; i++) {
      const a = this.allies[Math.floor(Math.random() * this.allies.length)];
      a.lunge = 1;
      this.shots.push({ x: a.x + a.h * 0.2, y: a.y - a.h * 0.6, tier: a.tier, sp: 560 + a.tier * 40, trail: [], delay: i * 0.04 });
    }
  };

  /* ---------- ambient ---------- */
  Scene.prototype.newAmbient = function (anywhere) {
    const W = this.W || 800, H = this.H || 400, fx = this.fx;
    const p = { x: Math.random() * W, y: anywhere ? Math.random() * H : -10, s: rand(1, 3), a: rand(0.3, 0.9), ph: Math.random() * TAU };
    if (['bubbles', 'embers', 'wisps', 'steam', 'sparks'].includes(fx)) { p.y = anywhere ? Math.random() * H : H + 10; p.vy = -rand(15, 50); p.vx = rand(-10, 10); }
    else if (fx === 'stars') { p.vx = -rand(60, 220); p.vy = 0; p.x = anywhere ? p.x : W + 10; p.y = Math.random() * H * 0.8; }
    else if (fx === 'rain') { p.vx = -60; p.vy = rand(500, 700); }
    else if (fx === 'spray') { p.vx = rand(40, 90); p.vy = rand(10, 40); p.x = anywhere ? p.x : -10; p.y = rand(H * 0.3, H); }
    else { p.vx = rand(-20, 20); p.vy = rand(10, 40); }
    if (fx === 'motes' || fx === 'pixels' || fx === 'dust') { p.vy *= 0.4; if (!anywhere) p.y = Math.random() * H; }
    return p;
  };

  /* ---------- update ---------- */
  Scene.prototype.update = function (dt) {
    this.t += dt;
    const W = this.W, H = this.H;
    if (Math.floor(this.t * 2) !== Math.floor((this.t - dt) * 2)) this.syncRoster();
    for (const ev of C.drain(this.id)) this.handle(ev);

    // keep a foe on screen matching combat state
    const cb = C.cs(this.id);
    if (!this.foeA && !this.wb && cb.foe && !cb.dead) this.foeA = this.makeFoeAnim(cb.foe.kind);

    // world boss: army volleys deal real damage through the hook
    if (this.wb && this.foeA && Math.random() < dt * 4) this.volley(1);

    const f = this.foeA;
    if (f) {
      f.flash = Math.max(0, f.flash - dt); f.kb = Math.max(0, f.kb - dt * 50); f.lunge = Math.max(0, f.lunge - dt * 4);
      const stopX = f.kind === 'boss' ? W * 0.74 : this.foeX;
      if (f.x > stopX) f.x = Math.max(stopX, f.x - dt * W * 0.5);
    }
    for (const g of this.dying) { g.dead = (g.dead || 0) + dt; if (g.retreat || g.escape) g.x += dt * W * 0.6; }
    this.dying = this.dying.filter((g) => g.dead < 1);

    const ha = this.heroA;
    ha.lunge = Math.max(0, ha.lunge - dt * 5); ha.hurt = Math.max(0, ha.hurt - dt); ha.glow = Math.max(0, ha.glow - dt);
    if (cb.dead) ha.alpha = 0.25; else ha.alpha = Math.min(1, ha.alpha + dt * 2);
    for (const a of this.allies) a.lunge = Math.max(0, a.lunge - dt * 4);

    // projectiles
    const p = this.foePos();
    for (const s of this.shots) {
      if (s.delay > 0) { s.delay -= dt; continue; }
      if (!p) { s.done = true; continue; }
      const dx = p.x - s.x, dy = p.y - s.y, dist = Math.hypot(dx, dy), step = s.sp * dt;
      s.trail.push([s.x, s.y]); if (s.trail.length > 8) s.trail.shift();
      if (dist <= step + 10) {
        s.done = true;
        this.burst(p.x - 10, p.y + rand(-20, 20), 5, `hsl(${this.hue + s.tier * 25} 90% 70%)`, 150);
        if (this.foeA) this.foeA.flash = Math.max(this.foeA.flash, 0.05);
        if (this.wb && this.hooks.onBossHit) {
          const dmg = E.rate(this.id) * 0.04;
          this.hooks.onBossHit(dmg);
          if (Math.random() < 0.3) this.text(p.x + rand(-40, 0), p.y - 40, E.fmt(dmg || 1), '#ffb4a2', 15, 0.7);
        }
      } else { s.x += (dx / dist) * step; s.y += (dy / dist) * step; }
    }
    this.shots = this.shots.filter((s) => !s.done);
    if (this.shots.length > 80) this.shots.splice(0, this.shots.length - 80);

    // particles + text
    const wx = 70, wy = 46;
    for (const q of this.parts) {
      q.life -= dt;
      if (q.coin && q.max - q.life > q.home) {
        const ddx = wx - q.x, ddy = wy - q.y, dd = Math.hypot(ddx, ddy) || 1;
        q.vx += (ddx / dd) * 2600 * dt; q.vy += (ddy / dd) * 2600 * dt; q.vx *= 0.9; q.vy *= 0.9;
        if (dd < 24) q.life = 0;
      } else q.vy += q.g * dt;
      q.x += q.vx * dt; q.y += q.vy * dt;
    }
    this.parts = this.parts.filter((q) => q.life > 0);
    if (this.parts.length > 700) this.parts.splice(0, this.parts.length - 700);
    for (const t of this.texts) { t.life -= dt; t.y += t.vy * dt; t.vy *= 0.97; }
    this.texts = this.texts.filter((t) => t.life > 0);
    for (const s of this.slashes) s.life -= dt;
    this.slashes = this.slashes.filter((s) => s.life > 0);
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter((r) => r.life > 0);
    if (this.banner) { this.banner.life -= dt; if (this.banner.life <= 0) this.banner = null; }
    for (let i = 0; i < this.ambient.length; i++) {
      const q = this.ambient[i];
      q.x += (q.vx + Math.sin(this.t + q.ph) * 12) * dt; q.y += q.vy * dt;
      if (q.y > H + 20 || q.y < -30 || q.x < -30 || q.x > W + 30) this.ambient[i] = this.newAmbient(false);
    }
    this.shake = Math.max(0, this.shake - dt * 40);
    this.flashScreen = Math.max(0, this.flashScreen - dt * 1.5);
  };

  /* ---------- draw ---------- */
  Scene.prototype.sprite = function (key, fallback, x, y, h, o) {
    o = o || {};
    const ctx = this.ctx, src = `assets/sprites/${this.id}/${key}.webp`;
    let im = img(src);
    if (!im && key === 'hero' && cache[src].bad) im = img(`assets/sprites/${this.id}/u2.webp`);
    ctx.save();
    ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(x, y, h * 0.22, h * 0.05, 0, 0, TAU); ctx.fill();
    if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = o.glowSize || 25; }
    if (o.flash > 0) ctx.filter = 'brightness(2.6) saturate(0.3)';
    else if (o.hurt > 0) ctx.filter = 'sepia(1) saturate(6) hue-rotate(-40deg)';
    ctx.translate(x, y);
    if (o.flip) ctx.scale(-1, 1);
    if (o.rot) ctx.rotate(o.rot);
    if (im) { const w = h * im.width / im.height; ctx.drawImage(im, -w / 2, -h, w, h); }
    else { ctx.font = `${Math.round(h * 0.6)}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(fallback, 0, 0); }
    ctx.restore();
  };

  Scene.prototype.bar = function (x, y, w, h, k, c1, c2, label) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
    const g = ctx.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, c1); g.addColorStop(1, c2);
    ctx.fillStyle = g; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, k)), h);
    if (label) { ctx.font = `800 ${Math.max(10, h - 3)}px system-ui`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x + w / 2, y + h / 2 + 0.5); }
  };

  Scene.prototype.draw = function () {
    const ctx = this.ctx, W = this.W, H = this.H, d = this.d, t = this.t, cb = C.cs(this.id);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.save();
    if (this.shake > 0) ctx.translate(rand(-1, 1) * this.shake * 0.5, rand(-1, 1) * this.shake * 0.5);

    const bg = img(`assets/art/${d.id}.webp`);
    if (bg) {
      const sc = Math.max(W / bg.width, H / bg.height) * 1.12, bw = bg.width * sc, bh = bg.height * sc;
      ctx.drawImage(bg, (W - bw) / 2 + Math.sin(t * 0.05) * (bw - W) * 0.45, (H - bh) / 2 + Math.cos(t * 0.04) * (bh - H) * 0.3, bw, bh);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, `hsl(${d.hue} 50% 22%)`); g.addColorStop(1, `hsl(${d.hue} 40% 8%)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    let g = ctx.createLinearGradient(0, H * 0.35, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.7)');
    ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, H + 40);
    g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, H + 40);
    if (d.twist === 'season') { ctx.fillStyle = SEASON_TINT[E.season().i]; ctx.fillRect(-20, -20, W + 40, H + 40); }
    this.drawAmbient();

    // army (back), sorted by depth
    this.allies.slice().sort((a, b) => a.y - b.y).forEach((a) => {
      const age = t - a.born, drop = age < 0.4 ? (1 - age / 0.4) * 60 : 0;
      const bob = Math.sin(t * 2.2 + a.phase) * 2;
      this.sprite('u' + a.tier, d.gens[a.tier].icon, a.x + a.lunge * 10, a.y + bob - drop, a.h * (1 + Math.sin(t * 2.2 + a.phase) * 0.012), { alpha: Math.min(1, age * 3) });
    });

    // dying / retreating foes
    for (const f of this.dying) {
      const al = Math.max(0, 1 - f.dead);
      this.sprite(f.kind, f.kind === 'boss' ? '👹' : '👺', f.x, f.y - (f.retreat || f.escape ? 0 : f.dead * 40), f.h, { alpha: al, flash: f.retreat ? 0 : 0.1, rot: f.retreat || f.escape ? 0 : f.dead * 0.6 });
    }

    // hero
    const ha = this.heroA, hb = Math.sin(t * 2.5) * 2;
    const hx = this.heroX + ha.lunge * 26 - (ha.hurt > 0 ? 8 : 0);
    if (ha.glow > 0) { const rg = ctx.createRadialGradient(hx, this.heroY - this.heroH / 2, 0, hx, this.heroY - this.heroH / 2, this.heroH * 0.8); rg.addColorStop(0, `rgba(253,224,71,${0.5 * Math.min(1, ha.glow)})`); rg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = rg; ctx.fillRect(hx - this.heroH, this.heroY - this.heroH * 1.4, this.heroH * 2, this.heroH * 1.6); }
    this.sprite('hero', C.gear(this.id)[2], hx, this.heroY + hb, this.heroH, { alpha: ha.alpha, hurt: ha.hurt, glow: `hsla(${this.hue},90%,60%,0.7)`, glowSize: 18 });

    // current foe
    const f = this.foeA;
    if (f) {
      const bob = Math.sin(t * 3 + f.phase) * 3;
      const fx = f.x + f.kb - f.lunge * 30;
      this.sprite(f.kind, f.kind === 'boss' ? '👹' : '👺', fx, f.y + bob, f.h * (f.kind === 'boss' ? 1 + Math.sin(t * 2) * 0.015 : 1), { flash: f.flash, glow: f.kind === 'boss' ? 'rgba(255,60,60,0.8)' : f.kind === 'f1' ? 'rgba(250,204,21,0.5)' : null, glowSize: f.kind === 'boss' ? 40 : 16 });
      // HP bar from the real fight (or the world boss)
      let k = 1, name = '';
      if (this.wb) { k = this.wb.hp / this.wb.max; name = d.boss; }
      else if (cb.foe) { k = cb.foe.hp / cb.foe.max; name = cb.foe.name + (cb.foe.kind === 'f1' ? ' (Elite)' : ''); }
      if (f.kind !== 'boss') {
        const bw = Math.max(90, f.h * 0.6);
        ctx.font = '700 12px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = f.kind === 'f1' ? '#fde047' : '#fff';
        ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 3; ctx.strokeText(name, fx, f.y - f.h - 22); ctx.fillText(name, fx, f.y - f.h - 22);
        this.bar(fx - bw / 2, f.y - f.h - 14, bw, 7, k, '#ef4444', '#f97316');
      }
    }

    // hero bars
    const h = C.hero(this.id), bw = Math.max(110, this.heroH * 0.5), bx = this.heroX - bw / 2, by = this.heroY - this.heroH - 26;
    this.bar(bx, by, bw, 9, cb.heroHp / h.maxHp, '#22c55e', '#86efac');
    this.bar(bx, by + 12, bw, 4, cb.xp / C.xpNeed(cb.heroLv), '#3b82f6', '#93c5fd');
    ctx.font = '800 12px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 3;
    const hl = `Lv ${cb.heroLv} ${C.gear(this.id)[0]}`;
    ctx.strokeText(hl, this.heroX, by - 8); ctx.fillText(hl, this.heroX, by - 8);
    if (cb.dead > 0) { ctx.font = '800 16px system-ui'; ctx.fillStyle = '#fca5a5'; ctx.fillText('Respawning ' + Math.ceil(cb.dead) + 's', this.heroX, this.heroY - this.heroH * 0.5); }

    // projectiles + slashes + rings
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const s of this.shots) {
      if (s.delay > 0) continue;
      const col = `hsl(${(this.hue + s.tier * 25) % 360} 95% 65%)`;
      ctx.strokeStyle = col; ctx.lineWidth = 2 + s.tier * 0.6; ctx.lineCap = 'round';
      ctx.beginPath(); s.trail.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.lineTo(s.x, s.y);
      ctx.globalAlpha = 0.6; ctx.stroke(); ctx.globalAlpha = 1;
      const r = 4 + s.tier * 1.3, gr = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 3);
      gr.addColorStop(0, '#fff'); gr.addColorStop(0.3, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(s.x, s.y, r * 3, 0, TAU); ctx.fill();
    }
    for (const s of this.slashes) {
      const k = 1 - s.life / 0.28;
      ctx.strokeStyle = s.color; ctx.lineWidth = (s.big ? 10 : 6) * (1 - k); ctx.globalAlpha = 1 - k;
      ctx.beginPath(); ctx.arc(s.x - 30, s.y, (s.big ? 70 : 50) + k * 20, s.a - 1.0, s.a - 1.0 + 2.0 * Math.min(1, k * 3)); ctx.stroke();
    }
    for (const r of this.rings) {
      ctx.globalAlpha = r.shield ? 0.35 + 0.15 * Math.sin(t * 8) : Math.max(0, r.life);
      ctx.strokeStyle = r.color; ctx.lineWidth = r.shield ? 3 : 4;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.shield ? r.r : r.r * (1.3 - r.life * 0.5), 0, TAU); ctx.stroke();
      if (r.shield) { ctx.fillStyle = r.color; ctx.globalAlpha *= 0.25; ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    for (const q of this.parts) {
      if (q.coin) continue;
      ctx.globalAlpha = Math.max(0, q.life / q.max); ctx.fillStyle = q.color;
      ctx.beginPath(); ctx.arc(q.x, q.y, q.size, 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const q of this.parts) if (q.coin) { ctx.font = `${q.size | 0}px serif`; ctx.fillText(d.curIcon, q.x, q.y); }

    for (const tx of this.texts) {
      ctx.globalAlpha = Math.min(1, (tx.life / tx.max) * 2);
      ctx.font = `900 ${tx.size}px system-ui, sans-serif`;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(tx.s, tx.x, tx.y);
      ctx.fillStyle = tx.color; ctx.fillText(tx.s, tx.x, tx.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // HUD: stage + boss bar (unshaken)
    const isBoss = this.wb || (cb.foe && cb.foe.kind === 'boss');
    if (isBoss && (this.foeA)) {
      const bw2 = Math.min(480, W * 0.55), bx2 = (W - bw2) / 2;
      let k = 0, label = '';
      if (this.wb) { k = this.wb.hp / this.wb.max; label = `👹 WORLD BOSS ${d.boss} · ${Math.ceil(Math.max(0, (this.wb.until - Date.now()) / 1000))}s`; }
      else { k = cb.foe.hp / cb.foe.max; label = `👹 ${cb.foe.name} · ${E.fmt(Math.max(0, cb.foe.hp))} HP · ${Math.ceil(cb.bossLeft)}s`; }
      this.bar(bx2, 16, bw2, 20, k, '#dc2626', '#f97316', label);
    } else {
      ctx.font = '800 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const label = `STAGE ${cb.stage}${cb.stage % 10 === 0 ? ' · BOSS' : ` · ${Math.min(cb.kills, C.KILLS_PER_STAGE)}/${C.KILLS_PER_STAGE}`}${cb.auto ? '' : ' · FARMING'}`;
      const tw = ctx.measureText(label).width + 28;
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect((W - tw) / 2, 12, tw, 26, 13) : ctx.rect((W - tw) / 2, 12, tw, 26); ctx.fill();
      ctx.fillStyle = cb.auto ? '#fff' : '#fde68a'; ctx.fillText(label, W / 2, 25);
    }
    if (this.banner) {
      const b = this.banner, a = Math.min(1, b.life * 2, (2.2 - b.life) * 6);
      ctx.globalAlpha = a;
      const gy = H * 0.36;
      const gg = ctx.createLinearGradient(0, 0, W, 0);
      gg.addColorStop(0, 'rgba(0,0,0,0)'); gg.addColorStop(0.5, 'rgba(0,0,0,0.65)'); gg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gg; ctx.fillRect(0, gy - 34, W, 72);
      ctx.font = '900 34px system-ui'; ctx.fillStyle = b.color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(b.title, W / 2, gy - 6); ctx.fillText(b.title, W / 2, gy - 6);
      ctx.font = '700 14px system-ui'; ctx.fillStyle = '#e5e7eb'; ctx.fillText(b.sub, W / 2, gy + 22);
      ctx.globalAlpha = 1;
    }
    if (this.flashScreen > 0) { ctx.fillStyle = `rgba(255,255,255,${this.flashScreen * 0.5})`; ctx.fillRect(0, 0, W, H); }
  };

  Scene.prototype.drawAmbient = function () {
    const ctx = this.ctx, fx = this.fx, t = this.t;
    ctx.save();
    if (fx !== 'rain' && fx !== 'stars') ctx.globalCompositeOperation = 'lighter';
    for (const p of this.ambient) {
      ctx.globalAlpha = p.a * (0.6 + 0.4 * Math.sin(t * 2 + p.ph));
      if (fx === 'rain') { ctx.strokeStyle = 'rgba(160,200,255,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 4, p.y + 14); ctx.stroke(); continue; }
      if (fx === 'stars') { ctx.strokeStyle = '#cfe3ff'; ctx.lineWidth = p.s * 0.6; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.s * 8, p.y); ctx.stroke(); continue; }
      const col = { snow: '#fff', bubbles: 'rgba(170,230,255,0.9)', embers: '#ff8a3d', sparks: '#7dd3fc', wisps: '#c084fc', petals: '#f9a8d4',
        leaves: '#86efac', dust: '#d6b98c', motes: '#fde68a', pixels: `hsl(${(p.ph * 60) | 0} 90% 65%)`, spray: '#bae6fd', steam: '#e5e7eb' }[fx] || '#fff';
      ctx.fillStyle = col;
      if (fx === 'pixels') { ctx.fillRect(p.x, p.y, p.s * 2, p.s * 2); continue; }
      if (fx === 'bubbles') { ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.x, p.y, p.s * 2, 0, TAU); ctx.stroke(); continue; }
      if (fx === 'leaves' || fx === 'petals') { ctx.beginPath(); ctx.ellipse(p.x, p.y, p.s * 2.2, p.s, t + p.ph, 0, TAU); ctx.fill(); continue; }
      ctx.beginPath(); ctx.arc(p.x, p.y, fx === 'steam' || fx === 'wisps' ? p.s * 3 : p.s, 0, TAU); ctx.fill();
    }
    ctx.restore();
  };

  window.Scene = Scene;
  window.SceneAssets = { img, preload };
})();
