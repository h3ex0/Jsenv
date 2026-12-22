/* Engine: Dungeon Crawl — turn-based roguelike floors with fog, sleeping enemies, loot and perk choices. */
(function () {
  'use strict';
  const { W, H, rand, esc } = window.RunHost;
  const TS = 48, COLS = 20, ROWS = 10, OY = 54, FLOORS = 5;
  const ri = (a, b) => Math.floor(rand(a, b + 1));
  const PERKS = [
    { id: 'atk', icon: '🗡️', name: 'Sharpened Blade', desc: '+3 attack', apply: (p) => { p.atk += 3; } },
    { id: 'hp', icon: '❤️', name: 'Iron Constitution', desc: '+12 max HP and heal 12', apply: (p) => { p.max += 12; p.hp += 12; } },
    { id: 'shadow', icon: '🌑', name: 'Shadowstep', desc: '+1 vision, enemies wake less often', apply: (p) => { p.vision++; p.stealth += 0.25; } },
    { id: 'leech', icon: '🩸', name: 'Bloodthirst', desc: 'Heal 20% of damage dealt', apply: (p) => { p.leech += 0.2; } },
    { id: 'potion', icon: '🧪', name: 'Alchemist Kit', desc: '+2 potions', apply: (p) => { p.potions += 2; } },
    { id: 'dodge', icon: '💨', name: 'Evasion', desc: '+15% chance to dodge attacks', apply: (p) => { p.dodge += 0.15; } },
    { id: 'gold', icon: '💰', name: 'Treasure Sense', desc: '+50% gold found', apply: (p) => { p.goldMul += 0.5; } },
    { id: 'armor', icon: '🛡️', name: 'Padded Armor', desc: '+2 defense', apply: (p) => { p.def += 2; } },
    { id: 'crit', icon: '🎯', name: 'Vital Strikes', desc: '+15% critical hit chance', apply: (p) => { p.crit += 0.15; } }
  ];

  /* Party: every other unit unlocked follows the hero in single file and fights on its own. */
  const PARTY = [
    { t: 1, role: 'Shoots 4 tiles', hp: 16, atk: 2.5, range: 4, kind: 'shot' },
    { t: 2, role: 'Tank: enemies hit it first', hp: 34, atk: 1.5, range: 1, kind: 'melee', def: 2, taunt: true },
    { t: 3, role: 'Splash, 3 tiles', hp: 16, atk: 2, range: 3, kind: 'lob' },
    { t: 4, role: 'Heals the party', hp: 18, atk: 0, range: 4, kind: 'heal', heal: 3, every: 3 },
    { t: 5, role: 'Heavy blows', hp: 30, atk: 5, range: 1, kind: 'melee', cleave: true }
  ];
  const ALLY_H = 46;
  /* Loot the party wears: found on the floor and in vaults, taken by whoever it helps most. */
  const GEAR = [
    { n: 'Rune Blade', i: '🗡', atk: 1, hp: 0 }, { n: 'Iron Buckler', i: '🛡', atk: 0, hp: 4 },
    { n: 'Swift Boots', i: '🥾', atk: 0, hp: 2 }, { n: 'Ember Charm', i: '🔥', atk: 1, hp: 2 },
    { n: 'Warded Cloak', i: '🧥', atk: 0, hp: 6 }
  ];

  function Dungeon(host, o) {
    this.h = host; this.d = host.d; this.G = host.G; this.lvl = o.level; this.diff = o.diff;
    const m = (k) => host.metaLv(k), pb = host.prestigeBonus();
    this.p = { x: 0, y: 0, dx: 0, dy: 0, hp: 0, max: Math.round((30 + 5 * m('hp')) * pb), atk: (5 + m('atk')) * pb, def: 0, vision: 4, stealth: 0.1 * m('stealth'),
      leech: 0, dodge: 0, crit: 0.1, goldMul: 1, potions: 2 + Math.floor(m('potion') / 2), flash: 0, perks: [] };
    this.p.hp = this.p.max;
    this.party = PARTY.filter((a) => host.owned(a.t) > 0).map((a) => {
      const mult = host.recruitBonus(a.t) * pb, hp = Math.round(a.hp * mult);
      return Object.assign({}, a, { key: 'u' + a.t, hp, max: hp, mult, x: 0, y: 0, dx: 0, dy: 0, down: false, flash: 0, cd: 0, lv: 0 });
    });
    this.zaps = []; this.falling = [];
    this.floor = 0; this.gold = 0; this.kills = 0; this.turns = 0; this.route = []; this.routeT = 0; this.choosing = false; this.over = false; this.t = 0;
    this.log = [];
    this.next();
  }

  /* ---------- generation ---------- */
  Dungeon.prototype.next = function () {
    this.floor++;
    // catching your breath on the stairs restores a quarter of max HP
    if (this.floor > 1) { const hp = this.p; hp.hp = Math.min(hp.max, hp.hp + Math.round(hp.max * 0.25)); }
    const map = Array.from({ length: ROWS }, () => Array(COLS).fill(1));
    const rooms = [];
    for (let tries = 0; tries < 200 && rooms.length < 8; tries++) {
      const w = ri(3, 6), h = ri(2, 4), x = ri(1, COLS - w - 1), y = ri(1, ROWS - h - 1);
      if (rooms.some((r) => x < r.x + r.w + 1 && x + w + 1 > r.x && y < r.y + r.h + 1 && y + h + 1 > r.y)) continue;
      rooms.push({ x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1) });
    }
    rooms.sort((a, b) => a.cx - b.cx);
    for (const r of rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) map[y][x] = 0;
    for (let i = 1; i < rooms.length; i++) {
      let { cx: x, cy: y } = rooms[i - 1]; const { cx: x2, cy: y2 } = rooms[i];
      const horizFirst = Math.random() < 0.5;
      while (horizFirst ? x !== x2 : y !== y2) { map[y][x] = 0; if (horizFirst) x += Math.sign(x2 - x); else y += Math.sign(y2 - y); }
      while (x !== x2 || y !== y2) { map[y][x] = 0; if (x !== x2) x += Math.sign(x2 - x); else y += Math.sign(y2 - y); }
    }
    this.map = map; this.rooms = rooms;
    this.seen = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
    const start = rooms[0], end = rooms[rooms.length - 1];
    this.p.x = this.p.dx = start.cx; this.p.y = this.p.dy = start.cy;
    this.stairs = this.floor < FLOORS ? { x: end.cx, y: end.cy } : null;
    this.foes = []; this.items = []; this.falling = [];
    this.placeParty(start);
    /* A turn-based party has no reflexes to answer a 35% jump with, so depth climbs at less than half the common
       rate and the extra bodies come every third level instead of on the very first step up. */
    const f = this.floor, k = Math.pow(this.diff, 0.45);
    const free = () => {
      for (let t = 0; t < 100; t++) {
        const r = rooms[ri(1, rooms.length - 1)], x = ri(r.x, r.x + r.w - 1), y = ri(r.y, r.y + r.h - 1);
        if (!this.occupied(x, y) && !(this.stairs && x === this.stairs.x && y === this.stairs.y)) return [x, y];
      }
      return null;
    };
    const nFoes = 3 + f + Math.floor(this.lvl / 3);
    for (let i = 0; i < nFoes; i++) {
      const pos = free(); if (!pos) break;
      const elite = Math.random() < 0.15 + f * 0.06;
      const roll = Math.random();
      // the roster widens with the floor: a shooter, something that closes twice a turn, a wall, a healer
      let kind = elite ? 'f1' : 'f0', name = elite ? this.G[10] : this.G[9], art = kind, mult = 1, extra = {};
      if (f >= 2 && roll < 0.16) { kind = 'archer'; name = 'Sharpshooter'; art = 'f1'; mult = 0.8; extra = { ranged: 3, tag: '🏹' }; }
      else if (f >= 2 && roll < 0.30) { kind = 'brute'; name = 'Brute'; art = 'f1'; mult = 1.5; extra = { tag: '🗿' }; }
      else if (f >= 3 && roll < 0.42) { kind = 'shade'; name = 'Shade'; art = 'f0'; mult = 0.6; extra = { dash: 2, tag: '💨' }; }
      else if (f >= 3 && roll < 0.50) { kind = 'priest'; name = 'Cultist'; art = 'f1'; mult = 0.7; extra = { mend: 0.12, tag: '✚' }; }
      const hp = (elite ? 18 + 6 * f : 8 + 3 * f) * k * mult;
      this.foes.push(Object.assign({ kind, art, name, x: pos[0], y: pos[1], dx: pos[0], dy: pos[1],
        hp, max: hp, atk: (elite ? 3 + 1.6 * f : 2 + f) * Math.pow(k, 0.8) * (kind === 'brute' ? 1.3 : kind === 'archer' ? 0.9 : 1),
        asleep: Math.random() < 0.7, flash: 0, xp: elite ? 3 : 1 }, extra));
    }
    if (f === FLOORS) {
      this.foes.push({ kind: 'boss', name: this.d.boss, x: end.cx, y: end.cy, dx: end.cx, dy: end.cy, hp: 110 * k, max: 110 * k, atk: 8 * Math.pow(k, 0.8), asleep: false, flash: 0, boss: true });
    }
    for (let i = 0; i < ri(3, 5); i++) { const pos = free(); if (pos) this.items.push({ t: 'gold', x: pos[0], y: pos[1], v: ri(8, 20) * f }); }
    for (let i = 0; i < ri(1, 2); i++) { const pos = free(); if (pos) this.items.push({ t: 'potion', x: pos[0], y: pos[1] }); }
    if (f < FLOORS) { const pos = free(); if (pos) this.items.push({ t: 'chest', x: pos[0], y: pos[1] }); }
    for (let i = 0; i < (f > 2 ? 2 : 1); i++) { const pos = free(); if (pos) this.items.push({ t: 'gear', x: pos[0], y: pos[1], k: ri(0, GEAR.length - 1) }); }
    // traps: cheap for the floor, expensive for the careless
    for (let i = 0; i < ri(2, 4) + (f > 3 ? 1 : 0); i++) { const pos = free(); if (pos) this.items.push({ t: 'trap', x: pos[0], y: pos[1], v: 0.16 + f * 0.02 }); }
    // one room is a treasure room: richer, and guarded
    const vault = rooms[ri(1, Math.max(1, rooms.length - 2))];
    if (vault && vault !== start && vault !== end) {
      for (let i = 0; i < 3; i++) this.items.push({ t: 'gold', x: ri(vault.x, vault.x + vault.w - 1), y: ri(vault.y, vault.y + vault.h - 1), v: ri(25, 45) * f });
      if (f < FLOORS) this.items.push({ t: 'chest', x: vault.cx, y: vault.cy });
      for (let i = 0; i < 2; i++) {
        const x = ri(vault.x, vault.x + vault.w - 1), y = ri(vault.y, vault.y + vault.h - 1);
        if (this.occupied(x, y)) continue;
        // wardens doze on their post: robbing the vault is the player's choice, not something that hunts them from turn one
        const whp = (14 + f * 6) * k;
        this.foes.push({ kind: 'f1', name: 'Vault warden', x, y, dx: x, dy: y, hp: whp, max: whp, atk: (2.5 + f) * Math.pow(k, 0.8), asleep: true, warden: true, flash: 0, xp: 2 });
      }
      this.vault = vault;
    }
    this.computeFov();
    if (f > 1) this.h.banner('FLOOR ' + f, f === FLOORS ? `${this.d.boss} waits below…` : 'Deeper into the dark', f === FLOORS ? '#ff6b6b' : '#c4b5fd');
  };
  Dungeon.prototype.occupied = function (x, y) { return this.foes.some((e) => e.x === x && e.y === y) || (this.p.x === x && this.p.y === y) || !!this.allyAt(x, y); };
  Dungeon.prototype.allyAt = function (x, y) { return this.party.find((a) => !a.down && a.x === x && a.y === y); };
  Dungeon.prototype.placeParty = function (room) {
    // fallen members rejoin at half HP on each new floor; the rest catch their breath like the hero
    const tiles = [];
    for (let r = 1; r < 6 && tiles.length < this.party.length; r++)
      for (let y = room.cy - r; y <= room.cy + r; y++) for (let x = room.cx - r; x <= room.cx + r; x++)
        if (Math.abs(x - room.cx) + Math.abs(y - room.cy) === r && !this.wall(x, y) && !tiles.some((t) => t[0] === x && t[1] === y)) tiles.push([x, y]);
    this.party.forEach((a, i) => {
      if (a.down) { a.down = false; a.hp = Math.round(a.max / 2); } else if (this.floor > 1) a.hp = Math.min(a.max, a.hp + Math.round(a.max * 0.25));
      const t = tiles[i] || [room.cx, room.cy]; a.x = a.dx = t[0]; a.y = a.dy = t[1];
    });
  };
  Dungeon.prototype.wall = function (x, y) { return x < 0 || y < 0 || x >= COLS || y >= ROWS || this.map[y][x] === 1; };

  Dungeon.prototype.los = function (x0, y0, x1, y1) {
    let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
    while (true) {
      if (x0 === x1 && y0 === y1) return true;
      if (this.wall(x0, y0) && !(x0 === this.p.x && y0 === this.p.y)) return false;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  };
  Dungeon.prototype.computeFov = function () {
    const p = this.p, v = p.vision;
    this.vis = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
    for (let y = Math.max(0, p.y - v); y <= Math.min(ROWS - 1, p.y + v); y++)
      for (let x = Math.max(0, p.x - v); x <= Math.min(COLS - 1, p.x + v); x++)
        if ((x - p.x) ** 2 + (y - p.y) ** 2 <= v * v + 1 && this.los(p.x, p.y, x, y)) { this.vis[y][x] = true; this.seen[y][x] = true; }
  };

  /* ---------- turns ---------- */
  Dungeon.prototype.act = function (dx, dy) {
    if (this.over || this.choosing) return;
    const p = this.p, nx = p.x + dx, ny = p.y + dy;
    if (dx || dy) {
      const foe = this.foes.find((e) => e.x === nx && e.y === ny), mate = this.allyAt(nx, ny);
      if (foe) this.attack(foe);
      else if (mate) { mate.x = p.x; mate.y = p.y; p.x = nx; p.y = ny; this.pickup(); }
      else if (!this.wall(nx, ny)) { const ox = p.x, oy = p.y; p.x = nx; p.y = ny; this.follow(ox, oy); this.pickup(); }
      else return;
    }
    this.turns++;
    this.partyTurn();
    if (this.over) return;
    this.enemyTurn();
    this.computeFov();
    if (this.stairs && p.x === this.stairs.x && p.y === this.stairs.y && !this.over) this.choosePerk('You found the way down. Choose a boon before descending.', () => this.next());
  };
  Dungeon.prototype.attack = function (foe) {
    const p = this.p;
    let dmg = p.atk * rand(0.85, 1.2), label = '';
    if (foe.asleep) { dmg *= 3; label = 'SNEAK ATTACK '; foe.asleep = false; }
    else if (Math.random() < p.crit) { dmg *= 2; label = 'CRIT '; }
    dmg = Math.round(dmg);
    if (p.leech) p.hp = Math.min(p.max, p.hp + dmg * p.leech);
    this.damage(foe, dmg, label);
  };
  /* by is whoever struck (the hero when left out). The rules resolve at once, as a turn must; with defer set (a list)
     only what you SEE waits: the blow and the fall go on the list and play when the missile lands. */
  Dungeon.prototype.damage = function (foe, dmg, label, color, by, defer) {
    const p = this.p;
    dmg = Math.max(1, Math.round(dmg));
    foe.hp -= dmg;
    const tgt = this.pix(foe), me = this.pix(by || p);
    const show = (fn) => { if (defer) defer.push(fn); else fn(); };
    if (!defer) this.h.anim.lunge(me, tgt.x, tgt.y, 14);
    show(() => {
      foe.flash = 0.15;
      this.h.anim.hit(tgt, me.x, me.y, (label || '') + dmg, { crit: !!label, color: label ? '#fde68a' : color || '#fff', size: label ? 18 : 16 });
      this.h.burst(tgt.x, tgt.y - 18, 6, '#fca5a5', 140);
    });
    this.alert(foe.x, foe.y, 3);
    if (foe.hp <= 0 && this.foes.includes(foe)) {
      this.kills++;
      this.foes.splice(this.foes.indexOf(foe), 1);
      const g = Math.round((foe.boss ? 300 : foe.kind === 'f1' ? 25 : 8) * this.floor * p.goldMul);
      this.gold += g;
      if (defer) this.falling.push(foe); // still standing until the missile reaches it
      show(() => {
        this.falling = this.falling.filter((e) => e !== foe);
        this.h.text(tgt.x, tgt.y - 52, '+' + g + ' gold', '#fde68a', 14);
        this.h.anim.die({ x: tgt.x, y: tgt.y + TS / 2 }, foe.art || foe.kind, foe.boss ? 78 : foe.kind === 'f1' || foe.kind === 'brute' ? 56 : 48, { fromX: me.x, boss: foe.boss, color: '#c4b5fd' });
      });
      if (foe.boss) this.end(true);
    }
  };
  // single file: each member steps into the tile the one ahead of it just left
  Dungeon.prototype.follow = function (ox, oy) {
    let px = ox, py = oy;
    for (const a of this.party) {
      if (a.down) continue;
      if (Math.abs(a.x - this.p.x) + Math.abs(a.y - this.p.y) === 1 && this.foes.some((e) => !e.asleep && Math.abs(e.x - a.x) + Math.abs(e.y - a.y) === 1)) continue; // holding the line
      if (this.foes.some((e) => e.x === px && e.y === py) || (a.x === px && a.y === py)) continue;
      const nx = a.x, ny = a.y; a.x = px; a.y = py; px = nx; py = ny;
    }
  };
  Dungeon.prototype.partyTurn = function () {
    const p = this.p, awake = this.foes.filter((e) => !e.asleep && this.vis[e.y][e.x]);
    for (const a of this.party) {
      if (a.down || this.over) continue;
      if (a.kind === 'heal') {
        if (--a.cd > 0) continue;
        const pool = [{ u: p, x: p.x, y: p.y }].concat(this.party.filter((m) => !m.down).map((m) => ({ u: m, x: m.x, y: m.y })))
          .filter((m) => m.u.hp < m.u.max && Math.abs(m.x - a.x) + Math.abs(m.y - a.y) <= a.range).sort((m, n) => m.u.hp / m.u.max - n.u.hp / n.u.max);
        if (!pool.length) continue;
        const m = pool[0], v = Math.round(a.heal * a.mult); m.u.hp = Math.min(m.u.max, m.u.hp + v); a.cd = a.every;
        this.h.text(this.sx(m.x), this.sy(m.y) - 46, '+' + v, '#86efac', 15); this.zaps.push({ x0: a.x, y0: a.y, x1: m.x, y1: m.y, c: '#86efac', life: 0.3 });
        continue;
      }
      const near = awake.filter((e) => this.foes.includes(e) && Math.abs(e.x - a.x) + Math.abs(e.y - a.y) <= a.range && (a.range === 1 || this.los(a.x, a.y, e.x, e.y)))
        .sort((e, f) => (Math.abs(e.x - a.x) + Math.abs(e.y - a.y)) - (Math.abs(f.x - a.x) + Math.abs(f.y - a.y)) || e.hp - f.hp);
      const tgt = near[0]; if (!tgt) continue;
      const dmg = a.atk * a.mult * rand(0.85, 1.15);
      const far = Math.abs(a.x - tgt.x) + Math.abs(a.y - tgt.y) > 1 || a.kind === 'lob', land = far ? [] : null;
      const hit = a.kind === 'lob' || a.cleave ? this.foes.filter((e) => e === tgt || (!e.asleep && Math.abs(e.x - tgt.x) + Math.abs(e.y - tgt.y) === 1 && (a.kind === 'lob' || Math.abs(e.x - a.x) + Math.abs(e.y - a.y) === 1))) : [tgt];
      for (const e of hit) this.damage(e, e === tgt ? dmg : dmg * 0.6, '', '#bfdbfe', a, land);
      if (far) this.loose(a, tgt, a.kind === 'lob' ? 'fireball' : window.RunAnim.styleFor(this.d.gens[a.t].name), a.kind === 'lob' ? '#fb923c' : '#93c5fd', () => land.forEach((fn) => fn()));
    }
  };
  Dungeon.prototype.alert = function (x, y, r) { for (const e of this.foes) if (Math.abs(e.x - x) + Math.abs(e.y - y) <= r) e.asleep = false; };
  Dungeon.prototype.enemyTurn = function () {
    const p = this.p;
    for (const e of this.foes) {
      const dist = Math.abs(e.x - p.x) + Math.abs(e.y - p.y);
      if (e.asleep) {
        if (dist <= 3 && this.vis[e.y][e.x] && Math.random() < Math.max(0.05, 0.35 - p.stealth)) { e.asleep = false; this.h.text(this.sx(e.x), this.sy(e.y) - 50, '!', '#fde047', 24); }
        continue;
      }
      const adj = this.party.filter((a) => !a.down && Math.abs(a.x - e.x) + Math.abs(a.y - e.y) === 1);
      const tank = adj.find((a) => a.taunt);
      if (tank && !e.boss) { this.foeHitAlly(e, tank); continue; }
      if (e.priest || e.mend) { // a cultist mends its own rather than closing
        const hurt = this.foes.filter((o) => o !== e && o.hp > 0 && o.hp < o.max && Math.abs(o.x - e.x) + Math.abs(o.y - e.y) <= 5);
        if (hurt.length) {
          const o = hurt[0]; const heal = Math.max(1, Math.round(o.max * e.mend));
          o.hp = Math.min(o.max, o.hp + heal);
          this.h.text(this.sx(o.x), this.sy(o.y) - 50, '+' + heal, '#86efac', 14);
          this.h.burst(this.sx(o.x), this.sy(o.y) - 16, 8, '#86efac', 120);
          continue;
        }
      }
      if (e.ranged && dist >= 2 && dist <= e.ranged && this.los(e.x, e.y, p.x, p.y)) { this.foeAttack(e); continue; }
      if (dist === 1) { this.foeAttack(e); continue; }
      if (adj.length) { this.foeHitAlly(e, adj[0]); continue; }
      if (dist > 9) continue;
      for (let stepN = 0; stepN < (e.dash || 1); stepN++) {
        const d2 = Math.abs(e.x - p.x) + Math.abs(e.y - p.y);
        if (d2 <= 1) break;
        const step = this.stepToward(e.x, e.y, p.x, p.y);
        if (!step) break;
        e.x = step[0]; e.y = step[1];
      }
    }
  };
  /** from looses a missile at to; land() plays the hit when it arrives. */
  Dungeon.prototype.loose = function (from, to, style, color, land) {
    const a = this.pix(from), b = this.pix(to);
    this.h.anim.lunge(a, b.x, b.y, 8);
    this.h.anim.shoot({ x: a.x, y: a.y - 14, tgt: b, aimAt: 0.25, speed: 620, style, color, size: 0.75, onHit: land });
  };
  Dungeon.prototype.foeAttack = function (e) {
    const p = this.p, far = Math.abs(e.x - p.x) + Math.abs(e.y - p.y) > 1;
    if (Math.random() < p.dodge) {
      const miss = () => this.h.text(this.sx(p.x), this.sy(p.y) - 40, 'DODGE', '#86efac', 14);
      if (far) this.loose(e, p, 'orb', '#f43f5e', miss); else { const a = this.pix(e), b = this.pix(p); this.h.anim.lunge(a, b.x, b.y, 14); miss(); }
      return;
    }
    const dmg = Math.max(1, Math.round(e.atk * rand(0.8, 1.2) - p.def));
    p.hp -= dmg; this.route = [];
    if (!e.boss && (e.rank || 1) < 3) { // a mob that draws blood gets promoted
      e.rank = (e.rank || 1) + 1; e.max *= 1.12; e.hp = Math.min(e.max, e.hp * 1.12 + 1); e.atk *= 1.1;
      this.h.text(this.sx(e.x), this.sy(e.y) - 52, 'RANK ' + ['', 'I', 'II', 'III'][e.rank], '#f0abfc', 13);
    }
    const me = this.pix(p), fo = this.pix(e);
    const land = () => {
      p.flash = 0.2;
      this.h.anim.hit(me, fo.x, fo.y, '-' + dmg, { color: '#f87171', size: 17 });
      this.h.shake(e.boss ? 10 : 5);
    };
    if (far) this.loose(e, p, 'orb', '#f43f5e', land); else { this.h.anim.lunge(fo, me.x, me.y, 14); land(); }
    if (p.hp <= 0) this.end(false, e);
  };
  Dungeon.prototype.foeHitAlly = function (e, a) {
    const dmg = Math.max(1, Math.round(e.atk * rand(0.8, 1.2) - (a.def || 0)));
    a.hp -= dmg; a.flash = 0.2;
    const al = this.pix(a), fo = this.pix(e);
    this.h.anim.lunge(fo, al.x, al.y, 14);
    this.h.anim.hit(al, fo.x, fo.y, '-' + dmg, { color: '#f87171', size: 15 });
    if (a.hp <= 0) { a.down = true; a.hp = 0; this.h.text(this.sx(a.x), this.sy(a.y) - 58, this.d.gens[a.t].name + ' falls', '#fca5a5', 14); this.h.anim.die({ x: al.x, y: al.y + TS / 2 }, a.key, ALLY_H, { fromX: fo.x, color: '#9ca3af', flip: a.x < e.x }); }
  };
  Dungeon.prototype.stepToward = function (sx, sy, tx, ty) {
    // BFS from target so each enemy finds the next tile on a shortest route
    const prev = new Map(), q = [[tx, ty]], key = (x, y) => x + ',' + y;
    prev.set(key(tx, ty), null);
    while (q.length) {
      const [x, y] = q.shift();
      for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + ax, ny = y + ay, k = key(nx, ny);
        if (prev.has(k) || this.wall(nx, ny)) continue;
        prev.set(k, [x, y]);
        if (nx === sx && ny === sy) { const [bx, by] = [x, y]; return this.occupied(bx, by) ? null : [bx, by]; }
        q.push([nx, ny]);
      }
      if (prev.size > 400) break;
    }
    return null;
  };
  Dungeon.prototype.pickup = function () {
    const p = this.p, it = this.items.find((i) => i.x === p.x && i.y === p.y);
    if (!it) return;
    this.items.splice(this.items.indexOf(it), 1);
    if (it.t === 'gold') { const g = Math.round(it.v * p.goldMul); this.gold += g; this.h.text(this.sx(p.x), this.sy(p.y) - 44, '+' + g + ' gold', '#fde68a', 15); }
    if (it.t === 'potion') { p.potions++; this.h.text(this.sx(p.x), this.sy(p.y) - 44, '+1 potion', '#86efac', 15); }
    if (it.t === 'gear') {
      const g = GEAR[it.k] || GEAR[0];
      const alive = this.party.filter((a) => !a.down);
      const who = alive.slice().sort((a, b) => (b.atk * b.mult) - (a.atk * a.mult))[0] || this.party[0];
      if (who) {
        who.gear = who.gear || []; who.gear.push(g.i);
        who.atk += g.atk; who.max += g.hp; who.hp = Math.min(who.max, who.hp + g.hp);
        this.h.text(this.sx(who.x), this.sy(who.y) - 56, `${this.d.gens[who.t].name}: ${g.n}`, '#93c5fd', 14);
        this.h.banner('LOOT', `${this.d.gens[who.t].name} takes the ${g.n}`, '#93c5fd');
        this.log.unshift({ t: `${this.d.gens[who.t].name} took a ${g.n} (${g.atk ? '+' + g.atk + ' atk' : ''}${g.atk && g.hp ? ', ' : ''}${g.hp ? '+' + g.hp + ' hp' : ''})` });
        this.log = this.log.slice(0, 6);
      }
    }
    if (it.t === 'chest') { this.route = []; this.choosePerk('A locked chest! Choose your treasure.', null); }
    if (it.t === 'trap') { // spikes: they hurt, they are spent, and they are visible before you step
      const dmg = Math.max(2, Math.round(p.max * it.v));
      p.hp -= dmg; p.flash = 0.3;
      this.h.text(this.sx(p.x), this.sy(p.y) - 44, '-' + dmg + ' spikes!', '#f87171', 16);
      this.h.burst(this.sx(p.x), this.sy(p.y) - 16, 14, '#f87171', 200);
      this.h.shake(8);
      if (p.hp <= 0) { p.hp = 0; this.end(false); }
    }
  };
  Dungeon.prototype.drink = function () {
    const p = this.p;
    if (!p.potions || p.hp >= p.max || this.over || this.choosing) return;
    p.potions--; const heal = Math.round(p.max * 0.5); p.hp = Math.min(p.max, p.hp + heal);
    this.h.text(this.sx(p.x), this.sy(p.y) - 44, '+' + heal + ' HP', '#86efac', 17);
    this.h.burst(this.sx(p.x), this.sy(p.y) - 20, 20, '#86efac', 160);
    this.turns++; this.partyTurn(); this.enemyTurn(); this.computeFov();
  };

  Dungeon.prototype.choosePerk = function (msg, after) {
    this.choosing = true;
    const th = window.runTheme(this.d.id, 'dungeon');
    const pool = PERKS.slice().sort(() => Math.random() - 0.5).slice(0, 3).map((k) => Object.assign({}, k, k.id === 'gold' && th.goldPerk ? { name: th.goldPerk } : {}));
    const ov = this.h.overlay;
    ov.className = 'run-overlay show dim';
    ov.innerHTML = `<div class="run-card"><div class="run-kicker">Choose one</div><h2>${esc(msg)}</h2>
      <div class="perk-row">${pool.map((k, i) => `<button class="perk" data-i="${i}"><span>${k.icon}</span><b>${esc(k.name)}</b><small>${esc(k.desc)}</small></button>`).join('')}</div></div>`;
    ov.querySelectorAll('.perk').forEach((b) => b.onclick = () => {
      const k = pool[+b.dataset.i]; k.apply(this.p); this.p.perks.push(k.icon);
      ov.className = 'run-overlay'; ov.innerHTML = ''; this.choosing = false;
      this.h.text(this.sx(this.p.x), this.sy(this.p.y) - 50, k.name, '#fde68a', 16);
      if (after) after(); this.computeFov();
    });
  };

  /* ---------- input ---------- */
  Dungeon.prototype.key = function (e) {
    const m = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] }[e.code];
    if (m) { this.route = []; this.act(m[0], m[1]); }
    else if (e.code === 'Space' || e.code === 'Period') { this.route = []; this.act(0, 0); }
    else if (e.code === 'KeyQ' || e.code === 'KeyE') this.drink();
    else return false;
  };
  Dungeon.prototype.pointer = function (type, x, y) {
    if (type !== 'down' || this.choosing) return;
    const tx = Math.floor(x / TS), ty = Math.floor((y - OY) / TS);
    if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS || !this.seen[ty][tx] || this.wall(tx, ty)) return;
    // walk along a BFS route (re-planned every step)
    this.route = [[tx, ty]]; this.routeT = 0;
  };
  Dungeon.prototype.toolbarHTML = function () {
    return `<div class="tb-group">
      <button class="tb-card wide" data-tool="wait"><span class="tb-key">␣</span><b>⏳ Wait a turn</b><small>Let enemies come to you</small></button>
      <button class="tb-card wide" data-tool="potion"><span class="tb-key">Q</span><b>🧪 Drink potion</b><small data-pot></small></button>
      </div>
      <div class="tb-group">${PARTY.map((a) => { const on = this.party.some((x) => x.t === a.t); return `
        <div class="tb-card ally${on ? '' : ' off'}" data-ally="${a.t}" data-tool="up${a.t}" title="${esc(this.d.gens[a.t].name)}: ${a.role}${on ? ' - click to level it up with gold you found' : ''}">
          <img src="assets/sprites/${this.d.id}/u${a.t}.webp" alt="" onerror="this.replaceWith('${this.d.gens[a.t].icon}')">
          <b>${esc(this.d.gens[a.t].name)}</b><small data-st>${a.role}</small>${on ? `<span class="tb-lvl" data-ulv="${a.t}"></span>` : ''}
        </div>`; }).join('')}</div>
      <div class="tb-group"><div class="tb-sel" data-perks></div></div>`;
  };
  /* Each hero carries its own level, bought with the gold the party loots: +25% attack, +20% health a level. */
  Dungeon.prototype.upCost = function (a) { return Math.round(45 * Math.pow(1.55, a.lv)); };
  Dungeon.prototype.levelUp = function (t) {
    const a = this.party.find((x) => x.t === t);
    if (!a || this.over) return;
    const c = this.upCost(a);
    if (this.gold < c) { this.h.text(this.sx(a.x), this.sy(a.y) - 50, 'Not enough gold', '#fca5a5', 13); return; }
    this.gold -= c; a.lv++;
    a.mult *= 1.25; a.max = Math.round(a.max * 1.2); a.hp = Math.min(a.max, a.hp + Math.round(a.max * 0.2));
    this.h.text(this.sx(a.x), this.sy(a.y) - 54, `${this.d.gens[a.t].name} Lv ${a.lv}`, '#6ee7b7', 15);
    this.h.burst(this.sx(a.x), this.sy(a.y) - 20, 12, '#34d399', 180);
  };
  Dungeon.prototype.tool = function (t) {
    if (t === 'wait') this.act(0, 0);
    if (t === 'potion') this.drink();
    if (t.slice(0, 2) === 'up') this.levelUp(+t.slice(2));
  };
  Dungeon.prototype.toolbarUpdate = function (tb) {
    const p = this.p;
    for (const a of this.party) {
      const el = tb.querySelector(`[data-ally="${a.t}"] [data-st]`);
      const worn = (a.gear && a.gear.length) ? ' ' + a.gear.join('') : '';
      const txt = a.down ? 'Fallen: rejoins next floor' : `${Math.ceil(a.hp)} / ${a.max} HP · ${(a.atk * a.mult).toFixed(1)} atk${worn}`;
      if (el && el.textContent !== txt) el.textContent = txt;
      const chip = tb.querySelector(`[data-ulv="${a.t}"]`);
      if (chip) {
        const c = this.upCost(a), chipTxt = `Lv ${a.lv + 1} ⬆ ${c}`;
        if (chip.textContent !== chipTxt) chip.textContent = chipTxt;
        chip.classList.toggle('poor', this.gold < c);
      }
      const card = tb.querySelector(`[data-ally="${a.t}"]`);
      if (card) card.classList.toggle('poor', !a.down && this.gold < this.upCost(a));
    }
    tb.querySelector('[data-pot]').textContent = `${p.potions} left · heals 50%`;
    tb.querySelector('[data-tool="potion"]').disabled = !p.potions || p.hp >= p.max;
    const pk = tb.querySelector('[data-perks]'), sig = p.perks.join('');
    if (pk.dataset.sig !== sig) { pk.dataset.sig = sig; pk.innerHTML = p.perks.length ? `<b>Boons</b> <span class="perk-icons">${p.perks.join(' ')}</span>` : '<small class="muted">Boons from chests and stairs appear here.</small>'; }
  };

  Dungeon.prototype.update = function (dt) {
    this.t += dt;
    const p = this.p;
    p.dx += (p.x - p.dx) * Math.min(1, dt * 18); p.dy += (p.y - p.dy) * Math.min(1, dt * 18);
    p.flash = Math.max(0, p.flash - dt);
    for (const a of this.party) { a.dx += (a.x - a.dx) * Math.min(1, dt * 16); a.dy += (a.y - a.dy) * Math.min(1, dt * 16); a.flash = Math.max(0, a.flash - dt); }
    for (const z of this.zaps) z.life -= dt; this.zaps = this.zaps.filter((z) => z.life > 0);
    for (const e of this.falling) e.flash = Math.max(0, e.flash - dt);
    for (const e of this.foes) { e.dx += (e.x - e.dx) * Math.min(1, dt * 14); e.dy += (e.y - e.dy) * Math.min(1, dt * 14); e.flash = Math.max(0, e.flash - dt); }
    if (this.route.length && !this.over && !this.choosing) {
      this.routeT -= dt;
      if (this.routeT <= 0) {
        this.routeT = 0.11;
        const [tx, ty] = this.route[0];
        if (p.x === tx && p.y === ty) { this.route = []; return; }
        const danger = this.foes.some((e) => !e.asleep && this.vis[e.y][e.x] && Math.abs(e.x - p.x) + Math.abs(e.y - p.y) <= 4);
        const step = this.pathStep(p.x, p.y, tx, ty);
        if (!step) { this.route = []; return; }
        if (danger && !(Math.abs(tx - p.x) + Math.abs(ty - p.y) === 1)) this.route = [];
        this.act(step[0] - p.x, step[1] - p.y);
      }
    }
  };
  /** Next tile of the walk to (tx, ty): around any trap you have seen, over one only when there is no other way. */
  Dungeon.prototype.pathStep = function (sx, sy, tx, ty) { return this.route1(sx, sy, tx, ty, true) || this.route1(sx, sy, tx, ty, false); };
  Dungeon.prototype.route1 = function (sx, sy, tx, ty, careful) {
    const spikes = new Set(careful ? this.items.filter((i) => i.t === 'trap').map((i) => i.x + ',' + i.y) : []);
    const prev = new Map(), q = [[tx, ty]], key = (x, y) => x + ',' + y;
    prev.set(key(tx, ty), null);
    while (q.length) {
      const [x, y] = q.shift();
      for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + ax, ny = y + ay, k = key(nx, ny);
        if (prev.has(k) || this.wall(nx, ny) || !this.seen[ny][nx] || (spikes.has(k) && !(nx === sx && ny === sy))) continue;
        prev.set(k, [x, y]);
        if (nx === sx && ny === sy) return [x, y];
        q.push([nx, ny]);
      }
    }
    return null;
  };

  Dungeon.prototype.end = function (win, killer) {
    if (this.over) return;
    this.over = true;
    const score = this.gold + this.floor * 150 + this.kills * 20 + (win ? 1500 * this.lvl : 0);
    this.h.banner(win ? 'THE VAULT IS YOURS' : 'YOU HAVE FALLEN', '', win ? '#fde68a' : '#f87171');
    setTimeout(() => this.h.finish({ win, score, sub: win ? `${this.d.boss} is defeated.` : `Slain by a ${killer ? killer.name : 'foe'} on floor ${this.floor}.`,
      lines: [['Floor reached', this.floor + ' / ' + FLOORS], ['Gold looted', this.gold], ['Enemies slain', this.kills], ['Turns', this.turns], ['Boons', this.p.perks.join(' ') || 'none']] }), 1300);
  };
  Dungeon.prototype.giveUp = function () { this.end(false); };

  /* ---------- drawing ---------- */
  /* the shared animation layer works in pixels; give each grid actor a stable pixel anchor to pose */
  Dungeon.prototype.pix = function (o) {
    const q = o.pa || (o.pa = { x: 0, y: 0 });
    q.x = this.sx(o.dx == null ? o.x : o.dx); q.y = this.sy(o.dy == null ? o.y : o.dy) - 2;
    return q;
  };
  Dungeon.prototype.sx = function (x) { return x * TS + TS / 2; };
  Dungeon.prototype.sy = function (y) { return OY + y * TS + TS / 2; };
  Dungeon.prototype.draw = function (ctx) {
    const h = this.h, hue = this.d.hue;
    const th = window.runTheme(this.d.id, 'dungeon') || {}, st = th.stone || {};
    const wH = st.h != null ? st.h : hue, wS = st.s != null ? st.s : 14, lt = st.lt || 0;
    h.drawBg(0.72, false, 5);
    // on a painted backdrop, tiles are see-through so the art carries the scene
    const painted = /\/stage\//.test(h.bgSrc());
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const px = x * TS, py = OY + y * TS, n = ((x * 73856093) ^ (y * 19349663)) & 7;
      if (!this.seen[y][x]) { if (painted) { ctx.fillStyle = 'rgba(3,4,10,.42)'; ctx.fillRect(px, py, TS, TS); } continue; }
      if (painted && this.map[y][x] === 0) {
        // open ground: the painting itself, with a faint flagstone grid
        ctx.fillStyle = `hsla(${wH},${wS + 12}%,68%,.07)`; ctx.fillRect(px, py, TS, TS);
        ctx.strokeStyle = `hsla(${wH},${wS + 14}%,76%,.16)`; ctx.lineWidth = 1; ctx.strokeRect(px + 0.5, py + 0.5, TS - 1, TS - 1);
      } else if (painted) {
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = `hsl(${wH} ${wS}% ${8 + lt}%)`; ctx.fillRect(px, py, TS, TS);
        ctx.fillStyle = `hsl(${wH} ${wS}% ${13 + lt}%)`;
        for (let r = 0; r < 4; r++) { const off = r % 2 ? TS / 4 : 0; for (let c = -1; c < 2; c++) ctx.fillRect(px + off + c * TS / 2 + 1, py + r * 12 + 1, TS / 2 - 2, 10); }
        ctx.globalAlpha = 1;
        if (y + 1 < ROWS && this.map[y + 1][x] === 0) { ctx.fillStyle = `hsl(${wH} ${wS + 12}% ${40 + lt}%)`; ctx.fillRect(px, py + TS - 6, TS, 6); ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fillRect(px, py + TS, TS, 6); }
      } else if (this.map[y][x] === 0) {
        // flagstones: two slabs per tile with a little per-tile variation
        ctx.fillStyle = `hsl(${wH} ${wS + 2}% ${24 + (n % 3) * 2 + lt}%)`; ctx.fillRect(px, py, TS, TS);
        ctx.fillStyle = `hsl(${wH} ${wS}% ${20 + (n % 2) * 2 + lt}%)`; ctx.fillRect(px + 2, py + 2, TS / 2 - 3, TS - 4);
        ctx.fillStyle = `hsl(${wH} ${wS + 4}% ${27 - (n % 2) * 2 + lt}%)`; ctx.fillRect(px + TS / 2 + 1, py + 2, TS / 2 - 3, TS / 2 - 3);
        if (n === 3) { ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(px + 10, py + 30, 14, 2); }
      } else {
        // brick wall with a lit top edge where it faces a floor
        ctx.fillStyle = `hsl(${wH} ${wS}% ${12 + lt}%)`; ctx.fillRect(px, py, TS, TS);
        ctx.fillStyle = `hsl(${wH} ${wS + 2}% ${17 + lt}%)`;
        for (let r = 0; r < 4; r++) { const off = r % 2 ? TS / 4 : 0; for (let c = -1; c < 2; c++) ctx.fillRect(px + off + c * TS / 2 + 1, py + r * 12 + 1, TS / 2 - 2, 10); }
        if (y + 1 < ROWS && this.map[y + 1][x] === 0) { ctx.fillStyle = `hsl(${wH} ${wS + 8}% ${34 + lt}%)`; ctx.fillRect(px, py + TS - 8, TS, 8); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(px, py + TS, TS, 6); }
      }
      if (!this.vis[y][x]) { ctx.fillStyle = painted ? 'rgba(2,3,8,.4)' : 'rgba(2,3,8,.55)'; ctx.fillRect(px, py, TS, TS); }
    }
    // torches on lit walls that face a floor, in this world's own flame colour
    const thx = String(th.torch || '#ffaa46').replace('#', '');
    const tc = [parseInt(thx.slice(0, 2), 16) || 255, parseInt(thx.slice(2, 4), 16) || 170, parseInt(thx.slice(4, 6), 16) || 70];
    for (let y = 0; y < ROWS - 1; y++) for (let x = 0; x < COLS; x++) {
      if (this.map[y][x] !== 0 && this.map[y + 1][x] === 0 && this.vis[y][x] && ((x * 7 + y * 3) % 5 === 0)) {
        const tx = x * TS + TS / 2, ty = OY + y * TS + TS - 18, f = 0.8 + 0.2 * Math.sin(this.t * 9 + x);
        const g = ctx.createRadialGradient(tx, ty, 2, tx, ty, 70 * f);
        g.addColorStop(0, `rgba(${tc[0]},${tc[1]},${tc[2]},.35)`); g.addColorStop(1, `rgba(${tc[0]},${tc[1]},${tc[2]},0)`);
        ctx.fillStyle = g; ctx.fillRect(tx - 70, ty - 70, 140, 140);
        ctx.fillStyle = '#5b3a1e'; ctx.fillRect(tx - 2, ty, 4, 10);
        ctx.fillStyle = `rgba(${tc[0]},${Math.min(255, tc[1] + 30 + (40 * f | 0))},${tc[2]},1)`;
        ctx.beginPath(); ctx.ellipse(tx, ty - 3, 4, 7 * f, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    // the air of this place: dust, coins glinting, motes, ash or rising bubbles
    const deco = th.deco, span = ROWS * TS;
    if (deco) {
      for (let i = 0; i < 46; i++) {
        const sp = deco === 'bubbles' ? -9 : deco === 'coins' ? 4 : 11;
        const x = (((i * 97 + this.t * sp * (0.4 + (i % 5) * 0.15)) % (W + 40)) + W + 40) % (W + 40) - 20;
        const y = OY + (((i * 61 + Math.sin(this.t * 0.6 + i) * 26) % span) + span) % span;
        const tw = 0.5 + 0.5 * Math.sin(this.t * 2.2 + i * 1.7);
        if (deco === 'coins') { ctx.fillStyle = `rgba(255,214,130,${0.06 + 0.12 * tw})`; ctx.fillRect(x, y, 2, 2); }
        else if (deco === 'dust') { ctx.fillStyle = `rgba(214,196,168,${0.05 + 0.07 * tw})`; ctx.beginPath(); ctx.arc(x, y, 1.3, 0, Math.PI * 2); ctx.fill(); }
        else if (deco === 'motes') { ctx.fillStyle = `rgba(202,172,255,${0.06 + 0.09 * tw})`; ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill(); }
        else if (deco === 'ash') { ctx.fillStyle = `rgba(150,222,180,${0.05 + 0.08 * tw})`; ctx.fillRect(x, y, 3, 2); }
        else if (deco === 'bubbles') { ctx.strokeStyle = `rgba(140,232,240,${0.10 + 0.12 * tw})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, 2 + (i % 3), 0, Math.PI * 2); ctx.stroke(); }
      }
    }
    if (this.stairs && this.seen[this.stairs.y][this.stairs.x]) {
      const sx = this.stairs.x * TS, sy = OY + this.stairs.y * TS;
      for (let i = 0; i < 4; i++) { ctx.fillStyle = `hsl(${hue} 30% ${30 - i * 6}%)`; ctx.fillRect(sx + 6 + i * 4, sy + 8 + i * 9, TS - 12 - i * 8, 8); }
      ctx.strokeStyle = `hsla(${hue},90%,70%,${0.4 + 0.3 * Math.sin(this.t * 4)})`; ctx.lineWidth = 2; ctx.strokeRect(sx + 3, sy + 3, TS - 6, TS - 6);
    }
    ctx.font = '26px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const it of this.items) {
      if (!this.vis[it.y][it.x]) continue;
      const bob = Math.sin(this.t * 3 + it.x) * 2;
      ctx.fillText(it.t === 'gold' ? '💰' : it.t === 'potion' ? '🧪' : it.t === 'trap' ? '⚙️' : it.t === 'gear' ? '🗡' : '📦', this.sx(it.x), this.sy(it.y) + bob);
    }
    for (const e of this.foes.concat(this.falling)) {
      if (!this.vis[e.y][e.x]) continue;
      const bx = e.dx * TS + TS / 2, by = OY + e.dy * TS + TS - 2;
      if (e.tag) h.label(e.tag, this.sx(e.x), this.sy(e.y) - 34, 12, '#e2e8f0', 'center');
      if (e.rank > 1) h.label(['', 'I', 'II', 'III'][e.rank], this.sx(e.x), this.sy(e.y) - 48, 13, '#f0abfc', 'center');
      h.anim.sprite(e.art || e.kind, this.pix(e), bx, by, e.boss ? 78 : e.kind === 'f1' || e.kind === 'brute' ? 56 : 48, { flash: e.flash, alpha: e.asleep ? 0.75 : 1, glow: e.boss ? 'rgba(255,60,60,.8)' : null });
      if (e.asleep) h.label('z', bx + 16, by - 50 - Math.sin(this.t * 2 + e.x) * 4, 14, '#c7d2fe');
      if (e.hp < e.max) h.anim.bar(e, bx - 18, by - (e.boss ? 84 : 56), 36, 4, e.hp / e.max, '#ef4444');
    }
    for (const a of this.party) {
      if (a.down) continue;
      const bx = a.dx * TS + TS / 2, by = OY + a.dy * TS + TS - 2;
      h.anim.sprite(a.key, this.pix(a), bx, by, ALLY_H, { flash: a.flash > 0.1 ? 0.1 : 0, glow: 'rgba(0,0,0,.85)', glowSize: 8 });
      if (a.hp < a.max) h.anim.bar(a, bx - 16, by - ALLY_H - 6, 32, 4, a.hp / a.max, '#16a34a', '#4ade80');
      if (a.lv > 0) h.label('Lv ' + a.lv, bx, by - ALLY_H - (a.hp < a.max ? 20 : 10), 12, '#6ee7b7', 'center');
    }
    for (const z of this.zaps) {
      ctx.globalAlpha = Math.min(1, z.life * 4); ctx.strokeStyle = z.c; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(this.sx(z.x0), this.sy(z.y0) - 18); ctx.lineTo(this.sx(z.x1), this.sy(z.y1) - 18); ctx.stroke(); ctx.globalAlpha = 1;
    }
    const p = this.p;
    h.anim.sprite('u0', this.pix(p), p.dx * TS + TS / 2, OY + p.dy * TS + TS - 2, 56, { flash: p.flash > 0.1 ? 0.1 : 0, glow: `hsla(${hue},90%,60%,.7)`, glowSize: 14 });
    // light around the player
    const lg = ctx.createRadialGradient(this.sx(p.dx), this.sy(p.dy), 20, this.sx(p.dx), this.sy(p.dy), p.vision * TS * 1.1);
    lg.addColorStop(0, 'rgba(255,200,120,.16)'); lg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = lg; ctx.fillRect(0, OY, W, ROWS * TS);
    // HUD
    ctx.fillStyle = 'rgba(5,7,14,.92)'; ctx.fillRect(0, 0, W, OY - 4);
    h.anim.bar(p, 12, 14, 220, 22, p.hp / p.max, '#16a34a', '#4ade80', `HP ${Math.max(0, Math.ceil(p.hp))} / ${p.max}`);
    let x = 246;
    x += h.pill(`🏰 Floor ${this.floor}/${FLOORS}`, x, 13, '#c4b5fd') + 6;
    x += h.pill(`💰 ${this.gold}`, x, 13, '#fde68a') + 6;
    x += h.pill(`🧪 ${p.potions}`, x, 13, '#86efac') + 6;
    x += h.pill(`🗡️ ${Math.round(p.atk)} ATK · 🛡️ ${p.def}`, x, 13) + 6;
    h.pill(`☠ ${this.kills} · Turn ${this.turns}`, x, 13);
    if (this.turns === 0 && this.floor === 1) h.label('Move with WASD / arrows or click a tile. Sleeping enemies take triple sneak-attack damage.', W / 2, OY + ROWS * TS - 16, 14, '#e5e7eb', 'center');
  };

  window.RunEngines.dungeon = {
    label: 'Dungeon Crawl', icon: '🗝️',
    goal: (d) => `Lead your party as the ${d.gens[0].name}: every unit you have unlocked follows and fights beside you. Descend ${FLOORS} floors of ${window.runTheme(d.id, 'dungeon').place || 'the depths'}. Sneak past or ambush ${window.runTheme(d.id, 'dungeon').foes || 'enemies'}, grab loot and boons, and defeat ${d.boss} on the last floor.`,
    controls: ['<kbd>WASD</kbd>/arrows or click to move', 'Bump an enemy to attack', '<kbd>Space</kbd> wait · <kbd>Q</kbd> potion', '<kbd>P</kbd> pause'],
    meta: (G) => [
      { k: 'hp', name: 'Thick Skin', icon: '❤️', desc: '+5 starting HP', base: 120, max: Infinity },
      { k: 'atk', name: 'Hone ' + G[1], icon: G[2], desc: '+1 attack', base: 180, max: Infinity },
      { k: 'stealth', name: G[5] + ' of Silence', icon: G[6], desc: 'Enemies wake less often', base: 200, max: Infinity },
      { k: 'potion', name: 'Potion Satchel', icon: '🧪', desc: '+1 potion every 2 levels', base: 160, max: Infinity }
    ],
    create: (host, o) => new Dungeon(host, o)
  };
})();
