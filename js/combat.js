/* Realm Hub combat + forge engine.
 * Every world has a hero who fights stage by stage. Combat runs for all 30 worlds
 * in the background; the scene in the open world turns its events into visuals.
 */
(function () {
  'use strict';
  const E = window.Engine;
  const GEAR = window.GAME_GEAR;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  const KILLS_PER_STAGE = 10;
  const BOSS_TIME = 30;
  const RESPAWN = 4;
  const RARITY = [
    { name: 'Common', color: '#cbd5e1', mult: 1, w: 58 },
    { name: 'Rare', color: '#60a5fa', mult: 1.6, w: 26 },
    { name: 'Epic', color: '#c084fc', mult: 2.5, w: 11 },
    { name: 'Legendary', color: '#fbbf24', mult: 4, w: 4 },
    { name: 'Mythic', color: '#f87171', mult: 7, w: 1 }
  ];
  const PREFIX = [['Worn', 'Sturdy', 'Plain', 'Iron-bound'], ['Fine', 'Keen', 'Tempered', 'Polished'], ['Runed', 'Gleaming', 'Vicious', 'Stormforged'],
    ['Ancient', 'Heroic', 'Dread', 'Sunforged'], ['Godforged', 'Eternal', 'Celestial', 'Worldbreaker']];
  const SLOTS = ['weapon', 'armor', 'trinket'];
  const AFFIX = { weapon: 'Lifesteal', armor: 'Thorns', trinket: 'Fortune' };
  const SKILLS = [
    { id: 0, name: 'Power Strike', icon: '💥', cd: 6, desc: 'Deal 6× ATK instantly' },
    { id: 1, name: 'Second Wind', icon: '💚', cd: 18, desc: 'Heal 45% HP and block damage for 3s' },
    { id: 2, name: 'Ultimate', icon: '🌟', cd: 45, desc: 'Deal 25× ATK plus a full army volley', lv: 5 }
  ];

  const events = {};
  function emit(id, ev) { const q = events[id] || (events[id] = []); q.push(ev); if (q.length > 60) q.shift(); }
  function drain(id) { const q = events[id] || []; events[id] = []; return q; }

  /* ---------- state ---------- */
  function cs(id) {
    const s = E.st(id);
    if (!s.cb) {
      s.cb = { stage: 1, maxStage: 1, kills: 0, foe: null, heroLv: 1, xp: 0, heroHp: -1, mats: 0, auto: true, autoSkill: false,
        dead: 0, cds: [0, 0, 0], shield: 0, swing: 0, foeSwing: 1.2, bossLeft: 0, gear: { weapon: null, armor: null, trinket: null },
        forged: 0, kTotal: 0, bossKills: 0, pending: null };
    }
    return s.cb;
  }
  const gear = (id) => GEAR[id];

  /* ---------- stats ---------- */
  function itemStat(it, k) { return it && it[k] ? it[k] * (1 + 0.12 * it.enh) : 0; }
  function hero(id) {
    const c = cs(id), s = E.st(id), lv = c.heroLv, g = c.gear;
    const pm = 1 + 0.1 * s.pts;
    const atk = ((4 + lv * 2) * Math.pow(1.035, lv) + itemStat(g.weapon, 'atk')) * pm;
    const maxHp = ((60 + lv * 14) * Math.pow(1.035, lv) + itemStat(g.armor, 'hp')) * pm;
    const def = (lv * 0.8 + itemStat(g.armor, 'def')) * pm;
    const crit = Math.min(0.5, 0.05 + itemStat(g.trinket, 'crit'));
    const critDmg = 2 + Math.min(3, itemStat(g.trinket, 'critDmg'));
    const lifesteal = Math.min(0.3, itemStat(g.weapon, 'affix'));
    const thorns = Math.min(0.5, itemStat(g.armor, 'affix'));
    const fortune = itemStat(g.trinket, 'affix');
    const army = 0.3 * Math.pow(E.rate(id, true), 0.55);
    return { atk, maxHp, def, crit, critDmg, lifesteal, thorns, fortune, army, dps: atk * (1 + crit * (critDmg - 1)) + army };
  }
  function power(id) { const h = hero(id); return Math.round(h.dps * 4 + h.maxHp * 0.5 + h.def * 3); }
  function xpNeed(lv) { return Math.floor(25 * Math.pow(1.3, lv - 1)); }

  /** Production multiplier from conquest progress and Fortune gear. */
  function prodMult(id) {
    const c = E.st(id).cb; if (!c) return 1;
    return (1 + 0.02 * (c.maxStage - 1)) * (1 + itemStat(c.gear.trinket, 'affix'));
  }

  /* ---------- foes ---------- */
  function makeFoe(id, stage) {
    const G = gear(id), d = E.BY_ID[id];
    const boss = stage % 10 === 0;
    const elite = !boss && Math.random() < 0.22;
    const b = Math.pow(1.2, stage - 1);
    const kind = boss ? 'boss' : elite ? 'f1' : 'f0';
    const k = boss ? { hp: 14, atk: 2.2, cur: 30, mat: 15, xp: 20 } : elite ? { hp: 2.4, atk: 1.6, cur: 2.5, mat: 3, xp: 2.5 } : { hp: 1, atk: 1, cur: 1, mat: 1, xp: 1 };
    const hp = 34 * b * k.hp;
    return { kind, name: boss ? d.boss : elite ? G[10] : G[9], hp, max: hp, atk: 3.2 * Math.pow(1.18, stage - 1) * k.atk,
      cur: 10 * Math.pow(1.2, stage - 1) * k.cur, mat: Math.ceil(k.mat * (1 + Math.floor(stage / 10))), xp: 4 * Math.pow(1.13, stage - 1) * k.xp, stage };
  }

  /* ---------- combat tick ---------- */
  function hitFoe(id, dmg, src, crit) {
    const c = cs(id); const f = c.foe; if (!f || c.dead) return;
    f.hp -= dmg;
    emit(id, { t: 'hit', src, dmg, crit });
    const h = hero(id);
    if (h.lifesteal && src !== 'army') c.heroHp = Math.min(h.maxHp, c.heroHp + dmg * h.lifesteal);
    if (f.hp <= 0) kill(id);
  }

  function kill(id) {
    const c = cs(id), f = c.foe, h = hero(id);
    const fort = 1 + h.fortune;
    const cur = Math.max(f.cur, E.rate(id, true) * (f.kind === 'boss' ? 60 : 3)) * fort;
    E.earn(id, cur);
    c.mats += Math.ceil(f.mat * fort);
    c.kTotal++;
    gainXp(id, f.xp);
    emit(id, { t: 'kill', kind: f.kind, cur, mat: Math.ceil(f.mat * fort), name: f.name });
    c.heroHp = Math.min(h.maxHp, c.heroHp + h.maxHp * 0.12);
    if (f.kind === 'boss') {
      c.bossKills++; c.kills = 0; c.stage++; c.maxStage = Math.max(c.maxStage, c.stage);
      emit(id, { t: 'stage', stage: c.stage, boss: true });
    } else {
      c.kills++;
      if (c.kills >= KILLS_PER_STAGE && c.auto) {
        c.kills = 0; c.stage++; c.maxStage = Math.max(c.maxStage, c.stage);
        emit(id, { t: 'stage', stage: c.stage });
      }
    }
    c.foe = null;
  }

  function gainXp(id, xp) {
    const c = cs(id);
    c.xp += xp;
    while (c.xp >= xpNeed(c.heroLv)) {
      c.xp -= xpNeed(c.heroLv); c.heroLv++;
      c.heroHp = hero(id).maxHp;
      emit(id, { t: 'level', lv: c.heroLv });
    }
  }

  function heroDown(id) {
    const c = cs(id);
    c.dead = RESPAWN; c.heroHp = 0;
    const wasBoss = c.foe && c.foe.kind === 'boss';
    c.foe = null; c.kills = 0;
    if (c.stage > 1) c.stage--;
    c.auto = false;
    emit(id, { t: 'down', boss: wasBoss });
  }

  function tick(id, dt) {
    const c = cs(id), h = hero(id);
    if (c.heroHp < 0) c.heroHp = h.maxHp;
    c.cds = c.cds.map((x) => Math.max(0, x - dt));
    c.shield = Math.max(0, c.shield - dt);
    if (c.paused) return;
    if (c.dead > 0) { c.dead -= dt; if (c.dead <= 0) { c.dead = 0; c.heroHp = h.maxHp; emit(id, { t: 'respawn' }); } return; }
    if (!c.foe) { c.foe = makeFoe(id, c.stage); c.bossLeft = c.foe.kind === 'boss' ? BOSS_TIME : 0; c.swing = 0.6; c.foeSwing = 1.4; emit(id, { t: 'spawn', kind: c.foe.kind, name: c.foe.name }); return; }
    const f = c.foe;
    // hero swings once a second, army fires continuously
    c.swing -= dt;
    if (c.swing <= 0) {
      c.swing += 1;
      const crit = Math.random() < h.crit;
      hitFoe(id, h.atk * (crit ? h.critDmg : 1) * rand(0.9, 1.1), 'hero', crit);
      if (!c.foe) return;
    }
    if (h.army > 0) { f.hp -= h.army * dt; if (Math.random() < dt * 3) emit(id, { t: 'hit', src: 'army', dmg: h.army / 3 }); if (f.hp <= 0) { kill(id); return; } }
    // foe attacks back
    c.foeSwing -= dt;
    if (c.foeSwing <= 0) {
      c.foeSwing += f.kind === 'boss' ? 1.6 : 1.2;
      const dmg = c.shield > 0 ? 0 : Math.max(f.atk * 0.15, f.atk - h.def) * rand(0.85, 1.15);
      c.heroHp -= dmg;
      if (h.thorns && dmg > 0) f.hp -= dmg * h.thorns * 5;
      emit(id, { t: 'hurt', dmg, blocked: c.shield > 0 });
      if (c.heroHp <= 0) { heroDown(id); return; }
    }
    c.heroHp = Math.min(h.maxHp, c.heroHp + h.maxHp * 0.01 * dt);
    if (f.kind === 'boss') { c.bossLeft -= dt; if (c.bossLeft <= 0) { emit(id, { t: 'bossfail' }); c.foe = null; c.kills = 0; if (c.stage > 1) c.stage--; c.auto = false; } }
    if (c.autoSkill) for (let k = 0; k < 3; k++) if (canCast(id, k) && (k !== 1 || c.heroHp < h.maxHp * 0.5)) cast(id, k);
  }

  /* ---------- player actions ---------- */
  function strike(id, mult) {
    const c = cs(id), h = hero(id);
    if (!c.foe || c.dead || c.paused) return null;
    const crit = Math.random() < h.crit;
    const dmg = h.atk * 0.6 * (mult || 1) * (crit ? h.critDmg : 1);
    hitFoe(id, dmg, 'click', crit);
    return { dmg, crit };
  }
  function canCast(id, k) {
    const c = cs(id);
    return c.cds[k] <= 0 && !c.dead && (k === 1 || c.foe) && (!SKILLS[k].lv || c.heroLv >= SKILLS[k].lv);
  }
  function cast(id, k) {
    if (!canCast(id, k)) return false;
    const c = cs(id), h = hero(id);
    c.cds[k] = SKILLS[k].cd;
    emit(id, { t: 'skill', k });
    if (k === 0) hitFoe(id, h.atk * 6, 'skill', true);
    if (k === 1) { c.heroHp = Math.min(h.maxHp, c.heroHp + h.maxHp * 0.45); c.shield = 3; }
    if (k === 2) hitFoe(id, h.atk * 25 + h.army * 20, 'ult', true);
    return true;
  }
  function setAuto(id, v) { const c = cs(id); c.auto = v; if (v && c.kills >= KILLS_PER_STAGE && c.foe && c.foe.kind !== 'boss') { c.kills = 0; c.stage++; c.maxStage = Math.max(c.maxStage, c.stage); c.foe = null; } }

  /* ---------- forge ---------- */
  function forgeCost(id) {
    const c = cs(id);
    return { mats: Math.ceil(8 + c.maxStage * 2.5), cur: 40 * Math.pow(1.2, c.maxStage - 1) };
  }
  function canForge(id) { const c = cs(id), k = forgeCost(id); return c.mats >= k.mats && E.st(id).cur >= k.cur && !c.pending; }

  function rollRarity(bonus) {
    let tot = 0; const w = RARITY.map((r, i) => r.w * (i ? 1 + bonus : 1));
    w.forEach((x) => (tot += x));
    let r = Math.random() * tot;
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; }
    return 0;
  }

  function makeItem(id, slot, ilvl, rarity) {
    const G = gear(id), R = RARITY[rarity], m = R.mult * rand(0.9, 1.12), sc = Math.pow(1.12, ilvl);
    const base = slot === 'weapon' ? G[1] : slot === 'armor' ? G[3] : G[5];
    const icon = slot === 'weapon' ? G[2] : slot === 'armor' ? G[4] : G[6];
    const it = { slot, rarity, ilvl, enh: 0, icon, name: pick(PREFIX[rarity]) + ' ' + base };
    if (slot === 'weapon') { it.atk = (6 + ilvl * 1.6) * sc * m; it.affix = rarity >= 1 ? 0.02 * R.mult : 0; }
    if (slot === 'armor') { it.hp = (40 + ilvl * 9) * sc * m; it.def = (1 + ilvl * 0.7) * Math.pow(1.11, ilvl) * m; it.affix = rarity >= 1 ? 0.03 * R.mult : 0; }
    if (slot === 'trinket') { it.crit = 0.02 * m; it.critDmg = 0.15 * m; it.affix = 0.03 * m * (1 + ilvl * 0.05); }
    if (rarity >= 3) it.name += ' of ' + E.BY_ID[id].boss.split(' ').pop();
    return it;
  }

  function forge(id, slot) {
    if (!canForge(id)) return null;
    const c = cs(id), k = forgeCost(id), s = E.st(id);
    c.mats -= k.mats; s.cur -= k.cur; c.forged++;
    slot = slot && SLOTS.includes(slot) ? slot : pick(SLOTS);
    const it = makeItem(id, slot, c.maxStage, rollRarity(Math.min(0.6, c.forged * 0.005)));
    c.pending = it;
    return it;
  }
  function salvageValue(it) { return Math.ceil(4 * (it.rarity + 1) * (1 + it.enh) * (1 + it.ilvl * 0.1)); }
  function equipPending(id) {
    const c = cs(id), it = c.pending; if (!it) return;
    const old = c.gear[it.slot];
    if (old) c.mats += salvageValue(old);
    c.gear[it.slot] = it; c.pending = null;
  }
  function salvagePending(id) { const c = cs(id); if (!c.pending) return; c.mats += salvageValue(c.pending); c.pending = null; }
  const MAX_ENH = 15;
  function enhanceCost(it) { return Math.ceil(5 * Math.pow(1.5, it.enh) * (1 + it.rarity * 0.5)); }
  function enhance(id, slot) {
    const c = cs(id), it = c.gear[slot]; if (!it) return false;
    const k = enhanceCost(it);
    if (c.mats < k || it.enh >= MAX_ENH) return false;
    c.mats -= k; it.enh++;
    return true;
  }

  function itemLines(it) {
    const L = [];
    if (it.atk) L.push('ATK ' + E.fmt(itemStat(it, 'atk')));
    if (it.hp) L.push('HP ' + E.fmt(itemStat(it, 'hp')));
    if (it.def) L.push('DEF ' + E.fmt(itemStat(it, 'def')));
    if (it.crit) L.push('Crit ' + (itemStat(it, 'crit') * 100).toFixed(1) + '%');
    if (it.critDmg) L.push('Crit DMG +' + (itemStat(it, 'critDmg') * 100).toFixed(0) + '%');
    if (it.affix) L.push(AFFIX[it.slot] + ' ' + (itemStat(it, 'affix') * 100).toFixed(1) + '%');
    return L;
  }

  /* ---------- offline ---------- */
  function offline(id, secs) {
    if (E.BY_ID[id].engine) return 0;
    const c = cs(id); if (c.dead) c.dead = 0;
    const h = hero(id), f = makeFoe(id, Math.max(1, c.stage - (c.stage % 10 === 0 ? 1 : 0)));
    const kills = Math.min(3000, Math.floor(secs * h.dps / f.hp * 0.5));
    if (kills <= 0) return 0;
    E.earn(id, f.cur * kills);
    c.mats += f.mat * kills;
    gainXp(id, f.xp * kills);
    c.kTotal += kills;
    drain(id);
    return kills;
  }

  // hook into the main engine tick
  const baseTick = E.tick;
  E.tick = function (dt) {
    baseTick(dt);
    const steps = Math.min(600, Math.ceil(dt / 0.1));
    const live = E.DEFS.filter((d) => !d.engine);
    if (dt > 60) { live.forEach((d) => offline(d.id, dt)); return; }
    for (const d of live) { for (let i = 0; i < steps; i++) tick(d.id, dt / steps); }
  };

  window.Combat = { cs, hero, power, xpNeed, prodMult, tick, strike, cast, canCast, setAuto, forge, forgeCost, canForge, equipPending,
    salvagePending, salvageValue, enhance, enhanceCost, MAX_ENH, itemLines, offline, drain, RARITY, SKILLS, SLOTS, KILLS_PER_STAGE, gear };
})();
