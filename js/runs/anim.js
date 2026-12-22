/* Shared animation layer for every run engine.
 *
 * One instance lives on the host (host.anim). Engines keep their own simulation and call in here
 * for how things move: idle breathing, attack lunges, hit recoil, deaths, travelling projectiles,
 * impact bursts, floating damage numbers and health bars that drain instead of snapping.
 * All timing runs on game time (host.t), so pause and the 2x/5x speed setting apply.
 *
 * Durations (seconds of game time):
 *   idle     2.4 s breathing cycle: bob of 2% of body height, 2% vertical scale pulse, phase offset per unit
 *   lunge    0.26 s: 0.08 s out toward the target (ease-out), 0.18 s settling back (ease-in-out)
 *   hit      0.12 s white flash; 0.22 s recoil away from the attacker, 7% of body height (12% on a crit)
 *   number   0.9 s float up and fade (crits 1.1 s); pops in at 1.7x size over the first 0.12 s
 *   death    0.6 s fade, tip over up to 0.5 rad away from the killer, sink 12% of height; puff of dust
 *   bar      main fill eases down in about 0.25 s; a pale chip lingers 0.35 s, then drains at 1.2 bars/s
 */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const T = { idle: 2.4, out: 0.08, back: 0.18, flash: 0.12, recoil: 0.22, death: 0.6, chipWait: 0.35 };
  const easeOut = (k) => 1 - (1 - k) * (1 - k), easeInOut = (k) => k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;

  /** Which missile a unit fires, read from its name: bows loose arrows, casters throw fire, machines fire bolts. */
  const STYLE_RULES = [
    [/arch|ranger|bow|hunt|sniper|elf|scout|treeguard|cowboy|ninja|cherub|samurai/i, 'arrow'],
    [/mage|witch|wizard|fire|phoenix|dragon|drake|wyrm|imp|salamander|meteor|volcano|lich|sorcer|ember|candle|magma/i, 'fireball'],
    [/drone|mech|robot|bot|tank|turret|walker|automaton|frigate|satellite|cannon|gun|engine|laser|cyber|runner|net/i, 'bolt'],
    [/ice|frost|snow|blizzard|glacier|penguin/i, 'shard']
  ];
  function styleFor(name) { for (const [re, s] of STYLE_RULES) if (re.test(name || '')) return s; return 'orb'; }

  function Anim(host) { this.h = host; this.shots = []; this.dead = []; }

  Anim.prototype.st = function (a) {
    return a.an || (a.an = { seed: Math.random() * TAU, lungeAt: -9, lx: 0, ly: 0, hitAt: -9, hx: 0, hy: 0, crit: false, bk: null, ck: null, chipAt: 0, barT: null });
  };

  /* ---------- actor motion ---------- */
  /** Start an attack lunge from a towards (tx, ty). reach is in px (default 18% of height, set per call). */
  Anim.prototype.lunge = function (a, tx, ty, reach) {
    const s = this.st(a), dx = tx - a.x, dy = (ty == null ? a.y : ty) - a.y, d = Math.hypot(dx, dy) || 1, r = reach == null ? (a.h || 60) * 0.18 : reach;
    s.lungeAt = this.h.t; s.lx = dx / d * r; s.ly = dy / d * r * 0.5;
  };
  /** a was hit from (fx, fy): flash, recoil away, and float the damage number. */
  Anim.prototype.hit = function (a, fx, fy, dmg, o) {
    o = o || {};
    const s = this.st(a), dx = a.x - (fx == null ? a.x - 1 : fx), dy = a.y - (fy == null ? a.y : fy), d = Math.hypot(dx, dy) || 1, k = (a.h || 60) * (o.crit ? 0.12 : 0.07);
    s.hitAt = this.h.t; s.hx = dx / d * k; s.hy = dy / d * k * 0.4; s.crit = !!o.crit;
    if (dmg != null) this.number(a.x + (Math.random() - 0.5) * 16, a.y - (a.h || 60) - 6, dmg, o);
    // the shake follows the size of the blow, and a crit or a heavy hit freezes the world for a beat
    const mag = typeof dmg === 'number' ? Math.abs(dmg) : 12;
    this.h.shake(Math.max(2, Math.min(14, (o.crit ? 5 : 3) + mag * 0.11)));
    if (o.crit) this.h.hitStop(0.07); else if (typeof dmg === 'number' && dmg >= 60) this.h.hitStop(0.04);
    if (o.crit) this.h.burst(a.x, a.y - (a.h || 60) * 0.55, 12, o.spark || '#fde68a', 260, 380);
  };
  /** Position offset, scale and flash for drawing actor a of height h right now. */
  Anim.prototype.pose = function (a, h, still) {
    const s = this.st(a), t = this.h.t;
    // feet dust: any actor that has moved since last frame kicks a little grit up now and then
    const lx = s.px, ly = s.py;
    if (lx != null && Math.abs(a.x - lx) + Math.abs(a.y - ly) > 1.2 && t - (s.dustAt || -9) > 0.26) {
      s.dustAt = t; this.h.burst(a.x, a.y - 2, 2, 'rgba(190,180,160,.55)', 40, 90);
    }
    s.moving = lx != null && Math.abs(a.x - lx) > 0.35;
    s.px = a.x; s.py = a.y;
    const ph = (t / T.idle) * TAU + s.seed, br = still ? 0 : Math.sin(ph);
    let x = 0, y = br * -h * 0.02, sx = 1 - br * 0.008, sy = 1 + br * 0.02;
    // a walking actor steps: two footfalls a beat, a small rise on each and a lean into the stride
    if (!still && s.moving) {
      const st = t * 9 + s.seed, step = Math.abs(Math.sin(st));
      y -= step * h * 0.035; x += Math.sin(st) * h * 0.012 * (a.side || 1);
      sy *= 1 + 0.02 * (1 - step); sx *= 1 - 0.012 * (1 - step);
    }
    const lt = t - s.lungeAt, out = T.out, back = T.back;
    if (lt >= 0 && lt < out + back) { const k = lt < out ? easeOut(lt / out) : 1 - easeInOut((lt - out) / back); x += s.lx * k; y += s.ly * k; sx *= 1 + 0.06 * k; sy *= 1 - 0.04 * k; }
    const ht = t - s.hitAt;
    if (ht >= 0 && ht < T.recoil) { const k = Math.sin(Math.PI * ht / T.recoil); x += s.hx * k; y += s.hy * k; sx *= 1 - 0.05 * k; sy *= 1 + 0.03 * k; }
    return { x, y, sx, sy, flash: ht >= 0 && ht < T.flash ? 0.15 : 0 };
  };
  /** Draw a sprite with its current pose; o is passed through to host.sprite. */
  Anim.prototype.sprite = function (key, a, x, y, h, o) {
    const p = this.pose(a, h, o && o.still), ctx = this.h.ctx;
    ctx.save();
    ctx.translate(x + p.x, y + p.y); ctx.scale(p.sx, p.sy); ctx.translate(-(x + p.x), -(y + p.y));
    this.h.sprite(key, x + p.x, y + p.y, h, Object.assign({}, o, { flash: Math.max(p.flash, (o && o.flash) || 0) }));
    ctx.restore();
    return p;
  };

  /* ---------- numbers ---------- */
  Anim.prototype.number = function (x, y, dmg, o) {
    o = o || {};
    const n = typeof dmg === 'number' ? Math.round(dmg).toString() : dmg;
    if (o.crit) this.h.text(x, y - 6, n + '!', '#fde047', (o.size || 15) * 1.7, 1.1);
    else this.h.text(x, y, n, o.color || '#fff', o.size || 15, 0.9);
  };

  /* ---------- deaths ---------- */
  /** a dies: it fades and tips over instead of vanishing. fx is the killer's x (it falls away from it). */
  Anim.prototype.die = function (a, key, h, o) {
    o = o || {};
    const dir = o.fromX == null ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(a.x - o.fromX) || 1;
    this.dead.push({ key, x: a.x, y: a.y, h, dir, at: this.h.t, flip: !!o.flip, tint: o.tint });
    if (this.dead.length > 60) this.dead.shift();
    this.h.burst(a.x, a.y - h * 0.3, o.boss ? 70 : 14, o.color || 'rgba(200,200,210,1)', o.boss ? 380 : 150, 120);
    if (o.boss) { this.h.shake(18); this.h.flash(0.35); }
  };

  /* ---------- projectiles ---------- */
  /** Fire a missile from (x, y) at target tgt (an object with x, y, h; followed while it lives) or at a fixed point.
   *  style: arrow | bolt | fireball | shard | orb. onHit(x, y) runs when it lands. */
  Anim.prototype.shoot = function (o) {
    const s = Object.assign({ speed: 560, style: 'orb', color: '#fde68a', size: 1, trail: [], life: 3 }, o);
    s.tx = o.tx; s.ty = o.ty; s.born = this.h.t; s.ox = o.x; s.oy = o.y;
    this.shots.push(s);
    return s;
  };
  Anim.prototype.aimOf = function (s) {
    if (s.tgt && !(s.tgt.hp <= 0) && !s.tgt.down) { s.tx = s.tgt.x; s.ty = s.tgt.y - (s.tgt.h || 60) * (s.aimAt == null ? 0.55 : s.aimAt); }
    return [s.tx, s.ty];
  };
  Anim.prototype.update = function (dt) {
    for (const s of this.shots) {
      const [tx, ty] = this.aimOf(s), dx = tx - s.x, dy = ty - s.y, d = Math.hypot(dx, dy), step = s.speed * dt;
      /* The streak is measured in pixels behind the missile, not in samples: on a dropped frame six samples
         covered half the lane and an arrow read as a spear. */
      const streak = (s.style === 'fireball' ? 64 : 40) * s.size, cap = s.style === 'fireball' ? 9 : 6;
      s.trail.push([s.x, s.y]);
      while (s.trail.length > cap || (s.trail.length > 1 && Math.hypot(s.x - s.trail[0][0], s.y - s.trail[0][1]) > streak)) s.trail.shift();
      s.life -= dt;
      if (d <= step + 4 || s.life <= 0) {
        s.done = true; s.x = tx; s.y = ty;
        this.impact(tx, ty, s);
        if (s.onHit) s.onHit(tx, ty);
      } else {
        s.x += dx / d * step; s.y += dy / d * step;
        s.ang = Math.atan2(dy, dx);
      }
    }
    this.shots = this.shots.filter((s) => !s.done);
    this.dead = this.dead.filter((c) => this.h.t - c.at < T.death);
  };
  Anim.prototype.impact = function (x, y, s) {
    const big = s.style === 'fireball' || s.splash;
    this.h.burst(x, y, big ? 16 : 7, s.color, big ? 220 : 140, 300);
    // sparks fly fast and short, debris falls slow and heavy
    this.h.burst(x, y, big ? 10 : 5, '#fff7d6', big ? 420 : 260, 520);
    this.h.burst(x, y, big ? 7 : 4, 'rgba(90,70,50,.9)', big ? 130 : 90, 700);
    if (s.big) this.h.shake(6);
  };

  /* ---------- health bars ---------- */
  /** A health bar that eases down, with a pale chip showing what was just lost. Bar state lives on obj. */
  Anim.prototype.bar = function (obj, x, y, w, hh, k, c1, c2, label) {
    const s = this.st(obj), t = this.h.t;
    k = Math.max(0, Math.min(1, k));
    if (s.bk == null) { s.bk = k; s.ck = k; s.barT = t; }
    const dt = Math.max(0, Math.min(0.1, t - s.barT)); s.barT = t;
    if (k < s.ck && k < s.bk - 0.001 && s.bk >= s.ck - 0.001) s.chipAt = t; // fresh damage restarts the chip's wait
    s.bk = k > s.bk ? k : s.bk + (k - s.bk) * Math.min(1, dt * 12);
    if (k > s.ck) s.ck = k; else if (t - s.chipAt > T.chipWait) s.ck = Math.max(s.bk, s.ck - dt * 1.2);
    const ctx = this.h.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(x - 1, y - 1, w + 2, hh + 2);
    ctx.fillStyle = 'rgba(255,240,200,.85)'; ctx.fillRect(x, y, w * s.ck, hh);
    const g = ctx.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, c1); g.addColorStop(1, c2 || c1);
    ctx.fillStyle = g; ctx.fillRect(x, y, w * s.bk, hh);
    if (label) { ctx.font = `800 ${Math.max(9, hh - 3)}px system-ui`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x + w / 2, y + hh / 2 + 0.5); }
  };

  /* ---------- drawing (called by the host after the engine draws) ---------- */
  Anim.prototype.draw = function (ctx) {
    const t = this.h.t;
    for (const c of this.dead) {
      const k = Math.min(1, (t - c.at) / T.death), e = easeOut(k);
      ctx.save(); ctx.globalAlpha = 1 - k;
      ctx.translate(c.x, c.y + c.h * 0.12 * e); ctx.rotate(c.dir * 0.5 * e); ctx.translate(-c.x, -c.y);
      this.h.sprite(c.key, c.x, c.y, c.h, { flip: c.flip, shadow: false, tint: 'grayscale(.5) brightness(.8)' });
      ctx.restore();
    }
    ctx.save();
    for (const s of this.shots) drawShot(ctx, s, t, this.h);
    ctx.restore();
  };
  /** Draw a missile the engine flies itself (straight skill shots, homing tower shots, lobbed shells) with the shared
   *  look: painted art, a short trail, turned along its real path. s needs x, y; style, color and size are optional.
   *  The engine keeps the hit test, so its balance does not move. Call impact(x, y, s) when it lands. */
  Anim.prototype.missile = function (s) {
    if (!s.style) s.style = 'orb';
    if (!s.color) s.color = '#fde68a';
    if (!s.size) s.size = 1;
    if (!s.trail) { s.trail = []; s.born = this.h.t; s.ox = s.x; s.oy = s.y; s.px = s.x; s.py = s.y; if (s.vx != null) s.ang = Math.atan2(s.vy, s.vx); }
    const dx = s.x - s.px, dy = s.y - s.py;
    if (dx * dx + dy * dy > 0.25) { s.ang = Math.atan2(dy, dx); s.trail.push([s.px, s.py]); s.px = s.x; s.py = s.y; }
    const streak = (s.style === 'fireball' ? 64 : 40) * s.size;
    while (s.trail.length > 9 || (s.trail.length > 1 && Math.hypot(s.x - s.trail[0][0], s.y - s.trail[0][1]) > streak)) s.trail.shift();
    const ctx = this.h.ctx;
    ctx.save(); drawShot(ctx, s, this.h.t, this.h); ctx.restore();
  };
  const PROJ_ART = { arrow: 'proj_arrow', bolt: 'proj_bolt', fireball: 'proj_fire', shard: 'proj_shard' };
  function drawShot(ctx, s, t, host) {
    const ang = s.ang || 0, z = s.size;
    // muzzle flash right where the shot left the hand, for a blink
    if (s.born != null && s.ox != null && t - s.born < 0.09) {
      const k = 1 - (t - s.born) / 0.09;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const fr = 16 * z * (0.6 + k);
      const fg = ctx.createRadialGradient(s.ox, s.oy, 0, s.ox, s.oy, fr);
      fg.addColorStop(0, `rgba(255,255,240,${0.85 * k})`); fg.addColorStop(0.45, s.color); fg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(s.ox, s.oy, fr, 0, TAU); ctx.fill();
      ctx.restore();
    }
    // trail
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < s.trail.length; i++) {
      const [x, y] = s.trail[i], k = (i + 1) / (s.trail.length + 1);
      ctx.globalAlpha = k * (s.style === 'fireball' ? 0.55 : 0.4);
      ctx.fillStyle = s.style === 'fireball' ? (i % 2 ? '#f97316' : '#fde047') : s.color;
      ctx.beginPath(); ctx.arc(x, y, (s.style === 'fireball' ? 6 : s.style === 'orb' ? 4 : 1.4) * z * k, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    const pk = PROJ_ART[s.style];
    if (pk && host && host.hasArt(pk)) { // the painted missile, spun along its own flight path
      /* The art is a long arrow (4.3:1) and a bolt is 2:1, so a missile is sized by the length it reads on
         screen, not by a height that made the arrow 78px long next to a 100px body. */
      const a = (host.aspect && host.aspect(pk)) || 3, len = (s.style === 'arrow' ? 46 : 34) * z;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      host.sprite(pk, s.x, s.y + 4 * z, len / a, { rot: ang, shadow: false });
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
      return;
    }
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(ang);
    if (s.style === 'arrow') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = '#d6c7a1'; ctx.lineWidth = 2.2 * z; ctx.beginPath(); ctx.moveTo(-16 * z, 0); ctx.lineTo(6 * z, 0); ctx.stroke();
      ctx.fillStyle = '#e5e7eb'; ctx.beginPath(); ctx.moveTo(11 * z, 0); ctx.lineTo(4 * z, -3.5 * z); ctx.lineTo(4 * z, 3.5 * z); ctx.fill();
      ctx.fillStyle = s.color; ctx.fillRect(-17 * z, -3 * z, 5 * z, 2 * z); ctx.fillRect(-17 * z, 1 * z, 5 * z, 2 * z);
    } else if (s.style === 'bolt') {
      const g = ctx.createLinearGradient(-18 * z, 0, 8 * z, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, s.color);
      ctx.fillStyle = g; ctx.fillRect(-18 * z, -2.2 * z, 26 * z, 4.4 * z);
      ctx.fillStyle = '#fff'; ctx.fillRect(2 * z, -1.2 * z, 7 * z, 2.4 * z);
    } else if (s.style === 'shard') {
      ctx.fillStyle = '#e0f2fe'; ctx.beginPath(); ctx.moveTo(12 * z, 0); ctx.lineTo(-6 * z, -4 * z); ctx.lineTo(-2 * z, 0); ctx.lineTo(-6 * z, 4 * z); ctx.fill();
      ctx.fillStyle = s.color; ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.arc(0, 0, 6 * z, 0, TAU); ctx.fill();
    } else {
      const r = (s.style === 'fireball' ? 10 : 7) * z, g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, '#fff'); g.addColorStop(0.35, s.style === 'fireball' ? '#fde047' : s.color); g.addColorStop(0.7, s.style === 'fireball' ? '#f97316' : s.color); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
  }

  Anim.styleFor = styleFor;
  window.RunAnim = Anim;
})();
