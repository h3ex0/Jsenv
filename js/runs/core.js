/* Realm Hub run host: shared shell for the real-time/turn-based game engines.
 * An engine provides { label, goal, controls, meta[], create(host, opts) } and the
 * instance provides update(dt), draw(ctx), and optional pointer/key/toolbar hooks.
 * The host owns the canvas, the start / pause / result screens, effects, saves and rewards.
 */
(function () {
  'use strict';
  const E = window.Engine;
  /* The field keeps its 960 wide logic and grows taller on a narrow screen, so a phone gets a tall
     playfield instead of a letterbox strip. The lane engines size their actors from H, so the same
     change makes units and mobs larger there without touching their numbers. */
  const NARROW = (window.innerWidth || 960) < 620;
  let W = 960, H = NARROW ? 720 : 540;
  /* The clickers lay out to the screen instead of to a fixed 960-wide scene: on a phone the field is the
     viewport's own width, so the press target is a real size in the hand and the type is readable. Every
     other engine keeps the fixed field it was tuned for. */
  const FLUID = { tap: 1, biz: 1, kiln: 1, mycel: 1 };
  /* These engines lay their board out as a fixed 9-row, 540-tall grid. Stretched into the tall
     phone field the bottom quarter of the canvas had no rows at all: it looked like board but no
     tap on it could ever land, so keep the field at the height the board is drawn for. */
  const FIXED_540 = { td: 1, siege: 1, dungeon: 1 };
  /** Backing-store scale: the canvas is drawn at screen resolution so sprites and art stay sharp. */
  const DPR = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const rand = (a, b) => a + Math.random() * (b - a);
  const TAU = Math.PI * 2;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- images ---------- */
  const cache = {};
  function img(src) {
    if (!src) return null;                       // nothing to load: the art does not exist
    let c = cache[src];
    if (!c) { c = cache[src] = { im: new Image(), ok: false, bad: false }; c.im.onload = () => { c.ok = true; }; c.im.onerror = () => { c.bad = true; }; c.im.src = src; }
    return c.ok ? c.im : null;
  }
  function failed(src) { return cache[src] && cache[src].bad; }

  /* ---------- run save ---------- */
  function rs(id) {
    const s = E.st(id);
    if (!s.runs || typeof s.runs !== 'object') s.runs = { best: 0, plays: 0, wins: 0, level: 1, maxLevel: 1, meta: {}, last: null };
    return s.runs;
  }
  /* Upgrades never stop. The curve keeps each level meaningful without making the tenth cost a week:
   every level costs 1.75x the last, so early levels come fast and later ones are a real decision. */
  function metaCost(m, lvl) { return Math.ceil(m.base * Math.pow(1.75, lvl)); }

  /** Game speed: the simulation runs this many fixed steps per frame. */
  const SPEEDS = [1, 2, 5], SPEED_KEY = 'realmhub.speed';
  function Host(root, def, hooks) {
    this.d = def; this.id = def.id; this.hooks = hooks || {};
    this.eng = window.RunEngines[def.engine];
    this.G = window.GAME_GEAR[def.id];
    const fluid = !!FLUID[def.engine];
    if (FIXED_540[def.engine]) H = 540;
    root.innerHTML = `
      <div class="run-stage${fluid ? ' fluid' : ''}${FIXED_540[def.engine] ? ' fixed540' : ''}">
        <canvas width="${W * DPR}" height="${H * DPR}"></canvas>
        <div class="run-overlay"></div>
        <div class="run-hud-btns"><button class="btn tiny speed" data-act="speed" title="Game speed (F)"></button><button class="btn tiny" data-act="pause" title="Pause (P)">⏸ Pause</button></div>
      </div>
      <div class="run-toolbar"></div>`;
    this.root = root;
    this.canvas = root.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.fluid = fluid;
    window.RunHost.field = () => ({ w: W, h: H });
    this.overlay = root.querySelector('.run-overlay');
    this.toolbar = root.querySelector('.run-toolbar');
    /* The field's coordinate system. Every engine sizes its actors, keeps and lane from this one
       object, so a size is either a grid fraction or a number that does not belong. */
    this.grid = window.RunGrid ? window.RunGrid.make(W, H, NARROW) : null;
    /* Dev only, behind the same flag as the grid overlay: the balance harness plays real runs through this
       handle. No flag, no handle, and a player never has one. */
    if (this.grid && this.grid.debug) window.__H = this;
    this.state = 'menu'; this.inst = null; this.t = 0;
    this.speed = SPEEDS.includes(+localStorage.getItem(SPEED_KEY)) ? +localStorage.getItem(SPEED_KEY) : 1;
    this.showSpeed();
    this.fx = { parts: [], texts: [], shake: 0, flash: 0, banner: null }; this.anim = new window.RunAnim(this);
    this.preload();
    this.bindInput();
    this.menu();
    this.last = performance.now(); this.running = true;
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
      this.frame(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /* Only the art this world actually has: the list below is what the engines can use, and most
   * worlds never had hero, weapon, armor or trinket art. Asking for files that were never there
   * bought a 404 for every one of them on every run. */
  const haveSprite = (id, keys) => {
    const all = window.SPRITE_MANIFEST;
    if (!all) return keys;                       // no manifest: behave as before
    const m = all[id];
    if (!m) return [];                           // a world with no sprite folder has none of them
    return keys.filter((k) => !!m[k]);
  };
  Host.prototype.preload = function () {
    img(this.bgSrc()); img(`assets/art/${this.id}.webp`);
    haveSprite(this.id, ['u0', 'u1', 'u2', 'u3', 'u4', 'u5', 'f0', 'f1', 'boss', 'hero', 'weapon', 'armor', 'trinket'])
      .forEach((k) => img(`assets/sprites/${this.id}/${k}.webp`));
  };
  Host.prototype.destroy = function () {
    this.running = false; cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this._key); window.removeEventListener('keyup', this._keyup);
  };
  Host.prototype.save = () => rs;
  Host.prototype.cycleSpeed = function () {
    this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length];
    try { localStorage.setItem(SPEED_KEY, this.speed); } catch (e) { /* private mode */ }
    this.showSpeed();
  };
  Host.prototype.showSpeed = function () {
    const b = this.root.querySelector('[data-act="speed"]');
    b.textContent = '⏩ ' + this.speed + '×'; b.classList.toggle('on', this.speed > 1);
  };
  Host.prototype.run = function () { return rs(this.id); };
  Host.prototype.metaLv = function (k) { return this.run().meta[k] || 0; };
  Host.prototype.owned = function (tier) { return 1; };
  Host.prototype.recruitBonus = function (tier) { return 1; };
  Host.prototype.prestigeBonus = function () { return 1 + 0.1 * E.st(this.id).pts; };

  /* ---------- input ---------- */
  Host.prototype.toLogical = function (e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
  };
  Host.prototype.bindInput = function () {
    const c = this.canvas;
    this.keys = {};
    this.pointer = { x: W / 2, y: H / 2, down: false };
    c.addEventListener('pointerdown', (e) => {
      const p = this.toLogical(e); this.pointer = { x: p.x, y: p.y, down: true };
      if (this.state === 'play' && this.inst.pointer) this.inst.pointer('down', p.x, p.y, e);
      e.preventDefault();
    });
    c.addEventListener('pointermove', (e) => {
      const p = this.toLogical(e); this.pointer.x = p.x; this.pointer.y = p.y;
      if (this.state === 'play' && this.inst.pointer) this.inst.pointer('move', p.x, p.y, e);
    });
    window.addEventListener('pointerup', () => { this.pointer.down = false; });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    this._key = (e) => {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
      if (!this.root.isConnected) return;
      this.keys[e.code] = true;
      if (e.code === 'KeyF' && (this.state === 'play' || this.state === 'paused' || this.state === 'menu')) { this.cycleSpeed(); e.preventDefault(); return; }
      if (this.state === 'play') {
        if (e.code === 'KeyP' || e.code === 'Escape') { this.pause(); e.preventDefault(); return; }
        if (this.inst.key && this.inst.key(e) !== false && /Arrow|Space/.test(e.code)) e.preventDefault();
      } else if (this.state === 'paused' && (e.code === 'KeyP' || e.code === 'Escape')) { this.resume(); }
    };
    this._keyup = (e) => { this.keys[e.code] = false; };
    window.addEventListener('keydown', this._key);
    window.addEventListener('keyup', this._keyup);
    this.root.querySelector('[data-act="speed"]').onclick = () => this.cycleSpeed();
    this.root.querySelector('[data-act="pause"]').onclick = () => (this.state === 'play' ? this.pause() : this.state === 'paused' && this.resume());
    this.toolbar.addEventListener('click', (e) => {
      const up = e.target.closest('[data-uup]');
      if (up && this.state === 'play' && this.inst.upgradeUnit) { this.inst.upgradeUnit(+up.dataset.uup); return; }
      const b = e.target.closest('[data-tool]');
      if (b && this.state === 'play' && this.inst.tool) this.inst.tool(b.dataset.tool, b);
    });
  };

  /* ---------- screens ---------- */
  Host.prototype.menu = function () {
    this.state = 'menu'; this.inst = null;
    this.toolbar.innerHTML = ''; this.toolbar.classList.add('hidden');
    const r = this.run(), d = this.d, eng = this.eng;
    const lvls = Array.from({ length: r.maxLevel }, (_, i) => i + 1);
    this.overlay.className = 'run-overlay show';
    this.overlay.innerHTML = `
      <div class="run-card">
        <div class="run-kicker">${d.iconImg ? `<img class="w-ic kicker" src="${d.iconImg}" alt="" onerror="this.replaceWith('${d.icon}')">` : d.icon} ${esc(eng.label)}</div>
        <h2>${esc(d.name)}</h2>
        <p class="run-goal">${esc(eng.goal(d, this.G))}</p>
        <div class="run-controls">${eng.controls.map((c) => `<span>${c}</span>`).join('')}<span><kbd>F</kbd> game speed 1× / 2× / 5×</span></div>
        <div class="run-meta">
          <span>🏆 Best <b>${E.fmt(r.best)}</b></span><span>⚔️ Runs <b>${r.plays}</b></span><span>👑 Wins <b>${r.wins}</b></span>
        </div>
        ${eng.endless ? '' : `<div class="run-lvl">Difficulty ${lvls.map((l) => `<button class="chip ${l === r.level ? 'on' : ''}" data-lvl="${l}">${l}</button>`).join('')}</div>`}
        ${eng.menuExtra ? eng.menuExtra(this) : ''}
        <button class="btn primary big run-go" data-act="start">▶ Start run</button>
      </div>`;
    this.overlay.querySelectorAll('[data-lvl]').forEach((b) => b.onclick = () => { r.level = +b.dataset.lvl; this.menu(); });
    this.overlay.querySelector('[data-act="start"]').onclick = () => this.start();
    if (eng.menuBind) eng.menuBind(this, this.overlay);
  };

  Host.prototype.start = function () {
    const r = this.run();
    this.fx = { parts: [], texts: [], shake: 0, flash: 0, banner: null }; this.anim = new window.RunAnim(this);
    if (this.eng.endless) r.level = 1;
    this.level = r.level;
    this.diff = Math.pow(1.35, r.level - 1);
    this.inst = this.eng.create(this, { level: r.level, diff: this.diff });
    this.state = 'play'; this.t = 0;
    this.overlay.className = 'run-overlay'; this.overlay.innerHTML = '';
    if (this.inst.toolbarHTML) { this.toolbar.innerHTML = this.inst.toolbarHTML(); this.toolbar.classList.remove('hidden'); }
    if (!this.eng.endless) this.banner('LEVEL ' + r.level, '', '#fff');
    r.plays++;
    if (this.hooks.onStart) this.hooks.onStart();
  };
  Host.prototype.pause = function () {
    if (this.state !== 'play') return;
    this.state = 'paused';
    this.overlay.className = 'run-overlay show dim';
    this.overlay.innerHTML = `<div class="run-card small"><h2>Paused</h2>
      <div class="row center"><button class="btn primary" data-act="resume">▶ Resume</button><button class="btn danger" data-act="quit">Give up</button></div></div>`;
    this.overlay.querySelector('[data-act="resume"]').onclick = () => this.resume();
    this.overlay.querySelector('[data-act="quit"]').onclick = () => { this.state = 'play'; this.inst.giveUp ? this.inst.giveUp() : this.finish({ win: false, score: 0, lines: [] }); };
  };
  Host.prototype.resume = function () { this.state = 'play'; this.overlay.className = 'run-overlay'; this.overlay.innerHTML = ''; };

  /** Engine reports the end of a run. res = { win, score, lines: [[label, value]] } */
  Host.prototype.finish = function (res) {
    if (this.state === 'end') return;
    const r = this.run(), d = this.d, s = E.st(this.id);
    this.state = 'end';
    const score = Math.max(0, Math.floor(res.score));
    const newBest = score > r.best;
    if (newBest) r.best = score;
    if (res.win) { r.wins++; if (r.level === r.maxLevel && !this.eng.endless) r.maxLevel++; }
    const reward = Math.floor(score * (res.win ? 1.5 : 0.6) * this.prestigeBonus() * (0.8 + r.level * 0.2));
    E.earn(this.id, reward);
    r.last = { win: res.win, score, at: Date.now() };
    E.save();
    if (this.hooks.onFinish) this.hooks.onFinish(res, score, reward);
    this.toolbar.classList.add('hidden');
    this.overlay.className = 'run-overlay show ' + (res.win ? 'win' : 'lose');
    this.overlay.innerHTML = `
      <div class="run-card result">
        <div class="result-title">${esc(res.title || (res.win ? 'VICTORY' : 'DEFEAT'))}</div>
        <div class="result-sub">${esc(res.sub || (res.win ? 'Level ' + r.level + ' cleared!' : 'Your run has ended.'))}</div>
        <div class="result-score">${E.fmt(score)}<small>score</small>${newBest ? '<span class="newbest">NEW BEST</span>' : ''}</div>
        <div class="result-lines">${(res.lines || []).map(([a, b]) => `<span>${esc(a)}</span><b>${esc(b)}</b>`).join('')}</div>
        <div class="result-reward">+${E.fmt(reward)} ${d.curIcon} ${esc(d.cur)} earned this run${res.win && r.maxLevel > r.level ? ` · Level ${r.maxLevel} unlocked` : ''}</div>
        ${res.win ? `<div class="result-reward unlock">⚡ This world's troops now open ${Math.min(9, r.wins) * 15}s earlier (${r.wins} ${r.wins === 1 ? 'win' : 'wins'} here)</div>` : ''}
        ${res.extra ? `<div class="result-reward asc">${esc(res.extra)}</div>` : ''}
        <div class="row center">
          ${res.win && r.maxLevel > r.level ? `<button class="btn primary" data-act="next">Next level ▶</button>` : ''}
          <button class="btn ${res.win && r.maxLevel > r.level ? '' : 'primary'}" data-act="again">↻ Play again</button>
          <button class="btn" data-act="menu">${this.eng.menuExtra ? '✨ Ascension tree' : 'Menu'}</button>
        </div>
      </div>`;
    const q = (a) => this.overlay.querySelector(`[data-act="${a}"]`);
    if (q('next')) q('next').onclick = () => { r.level = r.maxLevel; this.start(); };
    q('again').onclick = () => this.start();
    q('menu').onclick = () => this.menu();
  };

  /* ---------- frame ---------- */
  Host.prototype.frame = function (dt) {
    const ctx = this.ctx;
    /* a fluid engine draws in the viewport's own units, so a phone gets a real-sized target and readable
       type instead of a 960-wide scene shrunk into a strip */
    if (this.fluid) {
      const cw = Math.round(this.canvas.clientWidth), ch = Math.round(this.canvas.clientHeight);
      if (cw > 0 && ch > 0 && (cw !== W || ch !== H)) {
        W = cw; H = ch;
        this.canvas.width = Math.round(W * DPR);
        this.canvas.height = Math.round(H * DPR);
      }
    }
    if (this.state === 'play') {
      // hit-stop: the world nearly stops for a few frames, so the blow reads
      if (this.stop > 0) this.stop = Math.max(0, this.stop - dt);
      const sdt = this.stop > 0 ? dt * 0.16 : dt;
      for (let i = 0; i < this.speed && this.state === 'play'; i++) { this.t += sdt; this.inst.update(sdt); this.updateFx(sdt); }
      if (this.state === 'play' && this.inst.toolbarUpdate) this.inst.toolbarUpdate(this.toolbar);
    }
    else if (this.state === 'end' || this.state === 'paused') this.updateFx(dt * (this.state === 'paused' ? 0 : 1));
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.save();
    if (this.fx.shake > 0) ctx.translate(rand(-1, 1) * this.fx.shake * 0.5, rand(-1, 1) * this.fx.shake * 0.5);
    if (this.inst) this.inst.draw(ctx); else this.drawBg(0.6);
    if (this.grid && this.grid.debug) { // dev only: ?grid=1
      // the field is scaled to fit its box, so the overlay needs the field-to-screen ratio to stay legible
      const rect = this.canvas ? this.canvas.getBoundingClientRect() : null;
      this.grid.tscale = rect && rect.width ? Math.max(1, W / rect.width) : 1;
      window.RunGrid.draw(ctx, this.grid);
    }
    this.anim.draw(ctx);
    this.drawFx(ctx);
    ctx.restore();
    if (this.fx.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${this.fx.flash})`; ctx.fillRect(0, 0, W, H); }
    this.drawBanner(ctx);
  };

  /* ---------- drawing helpers ---------- */
  /** Worlds with a dedicated run-stage backdrop (assets/stage/<id>.webp); others use their key art. */
  const STAGES = new Set(['eldoria', 'voidwalkers', 'celestial', 'feralwilds', 'clockwork', 'abyssal', 'frostbite', 'emberfall', 'shadowguild', 'dragonspire', 'tidebound']);
  Host.prototype.bgSrc = function () { return STAGES.has(this.id) ? `assets/stage/${this.id}.webp` : `assets/art/${this.id}.webp`; };
  /* The painted arch behind a lane is optional: five worlds have one and the rest have never had one. */
  Host.prototype.archSrc = function () { return spriteSrc(this.id, 'arch'); };
  Host.prototype.drawBg = function (dark, pan, blur) {
    const ctx = this.ctx, stage = STAGES.has(this.id), bg = img(this.bgSrc()) || (stage ? img(`assets/art/${this.id}.webp`) : null);
    // a dedicated backdrop is painted for the stage, so keep it sharper than blurred key art
    if (stage && blur) blur = Math.min(blur, 1.2);
    if (stage && dark) dark *= 0.45;
    if (bg) {
      const sc = Math.max(W / bg.width, H / bg.height) * 1.08, bw = bg.width * sc, bh = bg.height * sc;
      // painted stage backdrops are composed for a fixed frame, so they do not pan
      const t = pan === false || stage ? 0 : this.t;
      if (blur) ctx.filter = `blur(${blur}px) saturate(0.85)`;
      ctx.drawImage(bg, (W - bw) / 2 + Math.sin(t * 0.05) * (bw - W) * 0.4, (H - bh) / 2, bw, bh);
      ctx.filter = 'none';
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, `hsl(${this.d.hue} 45% 22%)`); g.addColorStop(1, `hsl(${this.d.hue} 40% 8%)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (dark) { ctx.fillStyle = `rgba(5,7,14,${dark})`; ctx.fillRect(0, 0, W, H); }
  };
  /* One place that knows where a sprite lives and in which format. The manifest is generated from the files
     on disk, so a world that never had a piece of art is never asked for it: before this, every world that
     lacks hero, weapon, armor, trinket or the shared keeps bought a 404 on every single run. A world's own
     art wins over the shared pack, exactly as the old lookup order did. */
  function spriteSrc(id, key) {
    const m = window.SPRITE_MANIFEST;
    if (!m) return `assets/sprites/${id}/${key}.webp`;      // no manifest: behave as before
    const own = m[id] && m[id][key], shared = m._pack && m._pack[key];
    if (own) return `assets/sprites/${id}/${key}.${own}`;
    if (shared) return `assets/sprites/_pack/${key}.${shared}`;
    return null;
  }
  function keepImg(id, key) { return img(spriteSrc(id, key)); }
  const FALLBACK = { f0: '👺', f1: '👹', f2: '🐜', f3: '🧬', f4: '🦍', boss: '💀', castle: '🏰', castle2: '🏰', castle3: '🏚️' };
  /** Draw a sprite bottom-centred at (x, y) with height h. */
  /** Width-to-height ratio of a sprite once loaded (an estimate until then). */
  Host.prototype.aspect = function (key) {
    /* The same fallback chain sprite() draws with: a world's own art, then the shared pack. Without the pack
       lookup a shared missile reported 0.8 for a 4.3:1 arrow and every shot was drawn five times too long. */
    const im = img(spriteSrc(this.id, key));
    return im ? im.width / im.height : 0.8;
  };
  // which unit the player steers in arena and dungeon runs (default: the first)
  const HERO_TIER = { emberfall: 3 };
  Host.prototype.heroTier = function () { return HERO_TIER[this.id] || 0; };
  /** Is this sprite's art on disk and loaded? (used to fall back to drawn geometry while art loads) */
  Host.prototype.hasArt = function (key) { return !!img(spriteSrc(this.id, key)); };
  Host.prototype.sprite = function (key, x, y, h, o) {
    o = o || {};
    const ctx = this.ctx;
    const src = spriteSrc(this.id, key);
    if (!src) return false;
    let im = img(src);
    // a world that has no art for this key borrows the shared pack, then the base key (a tower's tier art falls back to its base)
    if (!im && failed(src)) im = img(spriteSrc('_pack', key));
    if (!im && failed(src) && key.indexOf('_') > 0) {
      const base = key.replace(/_[^_]+$/, '');
      im = img(spriteSrc(this.id, base)) || img(spriteSrc('_pack', base));
    }
    if (!im && key === 'hero' && failed(src)) im = img(spriteSrc(this.id, 'u2'));
    ctx.save();
    ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
    if (o.shadow === 'soft') {
      // a wide soft pool of shade so a unit stands out from a busy painting
      ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.3);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, h * 0.46); g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(0.6, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, h * 0.46, 0, TAU); ctx.fill(); ctx.restore();
    } else if (o.shadow !== false) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, y, h * 0.24, h * 0.06, 0, 0, TAU); ctx.fill(); }
    if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = o.glowSize || 18; }
    if (o.flash > 0) ctx.filter = 'brightness(2.6) saturate(0.3)';
    else if (o.tint) ctx.filter = o.tint;
    ctx.translate(x, y);
    if (o.flip) ctx.scale(-1, 1);
    if (o.rot) ctx.rotate(o.rot);
    if (im) { const w = h * im.width / im.height; ctx.drawImage(im, -w / 2, -h, w, h); }
    else {
      let fb = FALLBACK[key] || '❔';
      if (/^u\d$/.test(key)) fb = this.d.gens[+key[1]].icon;
      if (key === 'hero' || key === 'weapon') fb = this.G[2];
      ctx.font = `${Math.round(h * 0.7)}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(fb, 0, 0);
    }
    ctx.restore();
  };
  Host.prototype.bar = function (x, y, w, h, k, c1, c2, label) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    const g = ctx.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, c1); g.addColorStop(1, c2 || c1);
    ctx.fillStyle = g; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, k)), h);
    if (label) { ctx.font = `800 ${Math.max(9, h - 3)}px system-ui`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x + w / 2, y + h / 2 + 0.5); }
  };
  Host.prototype.label = function (s, x, y, size, color, align) {
    const ctx = this.ctx;
    ctx.font = `800 ${size || 14}px system-ui`; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(s, x, y);
    ctx.fillStyle = color || '#fff'; ctx.fillText(s, x, y);
  };
  /* A hint drawn inside the field. On a full-width stage it draws at the size it is given, one line.
     On a phone-sized stage the whole 960-wide field is squeezed into a third of the screen, so a hint
     sized in logic pixels lands at six screen pixels; there it sizes itself from the screen instead
     and wraps, so it stays readable and never runs to the field edge. */
  Host.prototype.hint = function (s, x, y, size, color, align) {
    const ctx = this.ctx;
    const rect = this.canvas.getBoundingClientRect ? this.canvas.getBoundingClientRect() : null;
    const sc = Math.max(0.2, ((rect && rect.width) || W) / W); // logic px -> screen px
    let sz = sc < 0.62 ? Math.min(Math.round((size || 14) * 1.9), Math.round(13 / sc)) : (size || 14);
    /* The speed and pause buttons own the top-right corner of the stage in screen pixels, so a hint
       that sat at the same logic height ran underneath them. On a small stage it drops below them. */
    if (sz !== (size || 14)) y = Math.max(y, 126);
    const maxW = align === 'center' ? W - 48 : W - x - 24;
    ctx.font = `800 ${sz}px system-ui`;
    const lines = []; let cur = '';
    for (const word of String(s).split(' ')) {
      const next = cur ? cur + ' ' + word : word;
      if (cur && ctx.measureText(next).width > maxW) { lines.push(cur); cur = word; } else cur = next;
    }
    if (cur) lines.push(cur);
    /* A wrap that strands one short token - an arrow, a word - reads as a mistake. It joins the line
       above and that line steps down a point or two to hold it. */
    while (lines.length > 1 && lines[lines.length - 1].length <= 6) {
      const tail = lines.pop(), joined = lines[lines.length - 1] + ' ' + tail;
      let k = sz;
      ctx.font = `800 ${k}px system-ui`;
      while (k > 9 && ctx.measureText(joined).width > maxW) { k -= 1; ctx.font = `800 ${k}px system-ui`; }
      if (k < Math.round(sz * 0.85)) { lines.push(tail); break; } // it would shrink the whole hint: leave the wrap
      lines[lines.length - 1] = joined; sz = k;
    }
    const lh = Math.round(sz * 1.26), top = y - ((lines.length - 1) * lh) / 2;
    for (let i = 0; i < lines.length; i++) this.label(lines[i], x, top + i * lh, sz, color, align);
  };
  Host.prototype.pill = function (s, x, y, color) {
    const ctx = this.ctx;
    ctx.font = '800 13px system-ui'; const w = ctx.measureText(s).width + 20;
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, 24, 12); else ctx.rect(x, y, w, 24);
    ctx.fill();
    ctx.fillStyle = color || '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(s, x + 10, y + 12.5);
    return w;
  };

  /* ---------- effects ---------- */
  Host.prototype.burst = function (x, y, n, color, speed, grav) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = rand(0.2, 1) * (speed || 200);
      this.fx.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (speed || 200) * 0.25, life: rand(0.35, 0.8), max: 0.8, color, size: rand(1.5, 4), g: grav == null ? 500 : grav });
    }
    if (this.fx.parts.length > 800) this.fx.parts.splice(0, this.fx.parts.length - 800);
  };
  Host.prototype.text = function (x, y, s, color, size, life) {
    this.fx.texts.push({ x, y, s, color: color || '#fff', size: size || 16, life: life || 0.9, max: life || 0.9, vy: -45 });
    if (this.fx.texts.length > 70) this.fx.texts.shift();
  };
  Host.prototype.shake = function (n) { this.fx.shake = Math.max(this.fx.shake, n); };
  /** Freeze the simulation for a beat so a heavy hit lands. Seconds of game time. */
  Host.prototype.hitStop = function (s) { this.stop = Math.max(this.stop || 0, s); };
  Host.prototype.flash = function (n) { this.fx.flash = Math.max(this.fx.flash, n); };
  /* Banners have a priority: a big moment keeps the band for its two seconds instead of being replaced
     by the next thing that happens in the same frame. Everything defaults to 1. */
  Host.prototype.banner = function (title, sub, color, pri) {
    const cur = this.fx.banner;
    if (cur && (cur.pri || 1) > (pri || 1)) return;
    this.fx.banner = { title, sub, color, life: 1.5, pri: pri || 1 };
  };
  Host.prototype.updateFx = function (dt) {
    const f = this.fx;
    this.anim.update(dt);
    for (const p of f.parts) { p.life -= dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    f.parts = f.parts.filter((p) => p.life > 0);
    for (const t of f.texts) { t.life -= dt; t.y += t.vy * dt; t.vy *= 0.96; }
    f.texts = f.texts.filter((t) => t.life > 0);
    f.shake = Math.max(0, f.shake - dt * 40); f.flash = Math.max(0, f.flash - dt * 1.5);
    if (f.banner) { f.banner.life -= dt; if (f.banner.life <= 0) f.banner = null; }
  };
  Host.prototype.drawFx = function (ctx) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const p of this.fx.parts) { ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill(); }
    ctx.restore();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const t of this.fx.texts) {
      ctx.globalAlpha = Math.min(1, (t.life / t.max) * 2);
      const pop = 1 + 0.7 * Math.max(0, 1 - (t.max - t.life) / 0.12);
      ctx.font = `900 ${Math.round(t.size * pop)}px system-ui`; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.85)';
      ctx.strokeText(t.s, t.x, t.y); ctx.fillStyle = t.color; ctx.fillText(t.s, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  };
  Host.prototype.drawBanner = function (ctx) {
    const b = this.fx.banner; if (!b) return;
    /* A banner with no second line is the level splash. It sits in the strip above the first row -
       no placeable cell lives there - and it never draws the dark stripe, so nothing covers the route
       while he can already be building. */
    const LIFE = 1.5, splash = !b.sub;
    const a = Math.min(1, b.life * 2, (LIFE - b.life) * 6), y = splash ? 34 : H * 0.34;
    const rect = this.canvas.getBoundingClientRect ? this.canvas.getBoundingClientRect() : null;
    const sc = Math.max(0.2, ((rect && rect.width) || W) / W);
    const small = sc < 0.62;                 // the field squeezed into a phone-sized stage
    /* A phone squeezes the 960-wide field into about 380 screen pixels, so a 36px title lands at 14
       and its 14px line at six. On that stage both are sized from the screen instead, and the second
       line wraps and steps up in size rather than shrinking to a smudge to fit one line. */
    const tSz = splash ? (small ? 26 : 24) : (small ? Math.min(46, Math.round(19 / sc)) : 36);
    const sSz = small ? Math.min(28, Math.round(12 / sc)) : 14;
    const lh = Math.round(sSz * 1.24);
    const subLines = [b.sub || ''];
    if (small) {
      subLines.length = 0;
      ctx.font = `700 ${sSz}px system-ui`;
      let cur = '';
      for (const word of String(b.sub || '').split(' ')) {
        const next = cur ? cur + ' ' + word : word;
        if (cur && ctx.measureText(next).width > W - 60) { subLines.push(cur); cur = word; } else cur = next;
      }
      if (cur) subLines.push(cur);
      if (subLines.length > 3) subLines.length = 3;
    }
    const tY = small ? y - Math.round((sSz * 0.55) + ((subLines.length - 1) * lh) / 2) : y - 6;
    const sY = small ? tY + Math.round(tSz * 0.5) + Math.round(sSz * 0.6) : y + 23;
    const bTop = small ? tY - Math.round(tSz * 0.72) - 10 : y - 40;
    const bBot = small ? sY + (subLines.length - 1) * lh + Math.round(sSz * 0.7) + 10 : y + 44;
    const bH = bBot - bTop;
    // the band sweeps across the field instead of appearing all at once
    const sweep = Math.min(1, (LIFE - b.life) / 0.34);
    /* The sweep clips the band only. The words are drawn afterwards, unclipped, or a banner that is still
       sweeping has its own title cut at the sweep edge. */
    ctx.save();
    ctx.globalAlpha = splash ? 0 : a;
    ctx.beginPath(); ctx.rect(0, bTop, W * sweep, bH); ctx.clip();
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,.7)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, bTop + 4, W, bH - 8);
    if (sweep < 1) { // a bright edge rides the front of the sweep
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(W * sweep - 3, bTop, 3, bH);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    /* A banner never runs off the field: the title steps down in size until it fits. Before this,
       a long title was simply cut at the right edge. */
    const fit = (text, size, weight, max) => {
      let sz = size;
      ctx.font = `${weight} ${sz}px system-ui`;
      while (sz > 9 && ctx.measureText(text).width > max) { sz -= 1; ctx.font = `${weight} ${sz}px system-ui`; }
      return sz;
    };
    fit(b.title, tSz, '900', W - 80);
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,.8)';
    ctx.strokeText(b.title, W / 2, tY); ctx.fillStyle = b.color || '#fff'; ctx.fillText(b.title, W / 2, tY);
    if (small) {
      subLines.forEach((ln, i) => {
        const sz = fit(ln, sSz, '700', W - 48);
        ctx.fillStyle = '#e5e7eb'; ctx.fillText(ln, W / 2, sY + i * lh);
      });
    } else {
      fit(b.sub || '', sSz, '700', W - 48); ctx.fillStyle = '#e5e7eb'; ctx.fillText(b.sub || '', W / 2, sY);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  };

  window.RunEngines = window.RunEngines || {};
  /* Per-unit upgrade levels live in the run save, not in the run: a level you bought is yours to keep
     across the next level and the next attempt, the way a generator's level already was. */
  Host.prototype.unitsLv = function () { const r = rs(this.id); return Array.isArray(r.units) && r.units.length === 6 ? r.units : null; };
  Host.prototype.saveUnitsLv = function (lv) { const r = rs(this.id); r.units = lv.slice(0, 6); E.save(); };
  /* A clicker's progress belongs to the world, not to the session: closing the tab and coming back should
     not lose the business you bought. Engines store whatever they need as one object. */
  Host.prototype.engLoad = function () { const r = rs(this.id); return r.eng || null; };
  Host.prototype.engSave = function (v) { const r = rs(this.id); r.eng = v; E.save(); };

  window.RunHost = { Host, W, H, img, rs, metaCost, rand, TAU, esc, heroTier: (id) => HERO_TIER[id] || 0 };
})();
