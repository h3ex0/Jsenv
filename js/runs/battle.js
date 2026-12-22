/* Engine: Lane Battle — deploy units, manage gold, destroy the enemy fortress. */
(function () {
  'use strict';
  const { W, H, rand, esc } = window.RunHost;
  /* The camera: the ground line sits low in the field (80% on a wide frame, 86% on a tall phone one), so the
     lane and the actors own most of the frame and the floor ends where the fight ends instead of leaving an
     empty band under it. NARROW is the tall phone field, which needs the extra room for its two HUD rows. */
  const NARROW = H > 600;
  /* Where the armies walk. The ground band under the line used to be a fifth of the field on a desktop
     and a seventh on a phone, all of it empty; the line now sits low so the ground reads as a thin
     foreground strip and the sky, the plate and the castles get the height instead. */
  /* The field grid owns the camera and the yardstick (js/runs/grid.js): the ground line is twelve units
     down, and every size below is a fraction of that unit rather than a percentage of the height. */
  const G = window.RunGrid.make(W, H, NARROW);
  const GROUND = G.ground, LANE_ZOOM = 1.45;
  /* Unit size is worked out per game from its sprites: six units, one of each type, standing
     on the ground line with one average body width between them (and between the first and
     the keep) must fit between the keep and the middle of the field. That is
     2 * height * (sum of the six width/height ratios) <= space, so height = space / (2 * sum). */
  const GATE = 2, GROW = 1.15, MIN_LEAD = 2, WAVE_SIZE = 8, LULL = 8, WAVE_CAP = 6; // the camp is spent after six waves: a line that survives them always converts into a push // eight enemies, then an eight second gap // MIN_LEAD: px a unit must keep from its own castle // enemy reinforcements that may wait at their gate; a full gate hardens the next one out
  /* Every actor's size comes from the field height, so the whole lane zooms with the frame: 100px tall
     units on a 540 field, 133px on the 720 field a phone gets. */
  const UNIT_H = G.unitH, CASTLE_ART_H = G.castleH, BOSS_SCALE = 1.6, CASTLE_SCALE = 1.45;
  /* Every actor-relative piece of furniture - the health bar over a head, its tag, the level numeral - is
     measured from the actor height, not from fixed pixels, so shrinking the yardstick does not leave a
     big bar floating over a small body. ACT is that factor: 1 at the old 100 px unit, 0.62 at today's. */
  const ACT = UNIT_H / 100;
  /* Missiles are the third size in the same family: they are drawn from the unit yardstick, not in fixed pixels,
     so an arrow reads as an arrow next to a body instead of a spear laid across the castle. */
  const PROJ = Math.max(0.35, Math.min(1.15, UNIT_H / 120));
  /* The castle's collision half-width and the art's half-width are separate: the art must sit inside the
     frame (keep.x = art half + margin) while the gate units walk out of stays a little narrower. */
  const CASTLE_HALF = G.castleHalf, CASTLE_ART_HALF = G.castleArtHalf;
  const ROLES = ['Melee', 'Ranged', 'Tank', 'Splash caster', 'Healer', 'Siege'];
  /* Damage per gold is flat across the roster (about 0.30 a second for every unit), so a dearer unit is never a
     worse buy: what the extra gold buys is a body that survives, a longer reach, or an effect the cheap one has
     not got. Before this the Squire was 2.4 times the damage per gold of the Dragon Rider, and spamming the
     cheapest unit beat building a line in every measured run. */
  const UNITS = [
    { cost: 25, hp: 70, dmg: 7, rate: 0.9, range: 52, speed: 62, h: 70 },
    { cost: 40, hp: 45, dmg: 13, rate: 1.1, range: 200, speed: 52, h: 72, ranged: true },
    { cost: 75, hp: 270, dmg: 25, rate: 1.1, range: 54, speed: 44, h: 86 },
    { cost: 120, hp: 90, dmg: 58, rate: 1.6, range: 220, speed: 40, h: 84, ranged: true, splash: 55 },
    { cost: 190, hp: 420, dmg: 57, rate: 1.0, range: 56, speed: 42, h: 96, heal: 12 },
    { cost: 320, hp: 950, dmg: 125, rate: 1.3, range: 80, speed: 46, h: 118, splash: 70 }
  ];
  const FREE_TIERS = 3;
  /* Four abilities, each on its own cooldown, so a fight is something you play, not something you watch.
     Every one of them is a decision: spend the meteor now on this wave or hold it for the champion. */
  const ABILITIES = [
    { id: 'meteor', key: 'Q', icon: '☄️', name: 'Meteor', aim: true, cd: 32, tint: '#f0abfc', desc: 'click the lane: a blast that guts a push' },
    { id: 'rally', key: 'W', icon: '🔥', name: 'Rally', cd: 45, tint: '#fbbf24', desc: 'your line hits 60% harder for 8s' },
    { id: 'frost', key: 'E', icon: '❄️', name: 'Frost', cd: 40, tint: '#7dd3fc', desc: 'enemies crawl at a third speed for 5s' },
    { id: 'mend', key: 'R', icon: '💚', name: 'Mend', cd: 55, tint: '#4ade80', desc: 'heal your units 35%, your keep 8%' }
  ];
  /* Enemy kinds that ask a different question. None of them is just a stat bump:
     armour punishes a melee-only line, a shield eats most of each hit until splash breaks through, a flyer walks past
     your front rank, a healer undoes your chip damage, a swift one outruns your archers. */
  const FOES = {
    f0: { hp: 50, dmg: 7, rate: 0.9, range: 50, speed: 52, h: 72, gold: 10, art: 'f0' },
    f1: { hp: 200, dmg: 19, rate: 1.1, range: 56, speed: 40, h: 96, gold: 30, art: 'f1' },
    swift: { hp: 38, dmg: 9, rate: 0.7, range: 46, speed: 98, h: 64, gold: 14, art: 'f6', tag: '💨' },
    armor: { hp: 170, dmg: 12, rate: 1.3, range: 54, speed: 30, h: 88, gold: 26, art: 'f4', armor: 0.45, tag: '🛡' },
    shield: { hp: 120, dmg: 10, rate: 1.0, range: 52, speed: 44, h: 80, gold: 24, art: 'f7', shield: 80, tag: '🔷' },
    healer: { hp: 95, dmg: 6, rate: 1.4, range: 48, speed: 38, h: 78, gold: 22, art: 'f8', heal: 10, tag: '✚' },
    flyer: { hp: 72, dmg: 11, rate: 1.0, range: 52, speed: 80, h: 66, gold: 20, art: 'f6', fly: true, tag: '🪶' },
    juggernaut: { hp: 420, dmg: 26, rate: 1.5, range: 58, speed: 22, h: 110, gold: 40, art: 'f4', armor: 0.35, tag: '🗿' },
    warlock: { hp: 110, dmg: 22, rate: 1.4, range: 235, speed: 34, h: 80, gold: 34, art: 'f10', ranged: true, splash: 60, tag: '🔮' },
    bomber: { hp: 85, dmg: 8, rate: 1.0, range: 44, speed: 92, h: 74, gold: 26, art: 'f2', bomb: 74, tag: '💣' },
    splitter: { hp: 165, dmg: 12, rate: 1.1, range: 52, speed: 46, h: 84, gold: 28, art: 'f3', split: 2, tag: '🧬' },
    banner: { hp: 140, dmg: 8, rate: 1.2, range: 50, speed: 34, h: 86, gold: 32, art: 'f9', tag: 'BANNER' },
    /* The sapper is the one enemy your front line does not stop: it runs past the fight and blows a hole
       in your wall. The shaman is the opposite - it keeps the line in front of you alive. */
    sapper: { hp: 165, dmg: 0, rate: 1, range: 0, speed: 165, h: 62, gold: 22, art: 'f2', tag: '💣', sapper: true, bombDmg: 215, shield: 150 },
    shaman: { hp: 115, dmg: 9, rate: 1.2, range: 50, speed: 40, h: 78, gold: 26, art: 'f8', heal: 15, tag: '🪬' }
  };
  /* Per world enemy strength. The five lane worlds share this engine, and the same player line walks Gladiator
     in 105 seconds while it cannot finish Olympus at all, so the foes are what differs, not only the wall.
     hp: how much more they take, dmg: how much harder they hit, spawn: spawn-interval multiplier (below 1 is faster). */
  /* Measured and left at 1 for now: +18% hp on Necropolis gave a 137s clear on one run and a stall with 575 of the
     wall left on the next, so enemy strength is not a usable dial until a held line always converts into a push. */
  const FOE_WORLD = {
    gladiator: { hp: 1, dmg: 1, spawn: 1 },
    necropolis: { hp: 1, dmg: 1, spawn: 1 }
  };
  /* How many sappers a world's last stand sends. The five worlds are not the same fight: a world whose
     line already holds the lane without losing a body gets one more, so the end costs something there too. */
  const LAST_STAND = { samurai: 5, gladiator: 4 };
  const BANNER_R = 130, BANNER_K = 0.15; // a living banner: enemies near it take 15% less and deal 15% more
  /* Keep emergency actions: one-off spends at the wall, open below 60% keep, each with two uses at a rising price. */
  const EMERGENCY = { holdgate: [140, 220], repair: [120, 200] }, BREACH = 0.6;
  /* Mid-run events. They do not add a stat: they change what the next thirty seconds is for,
     so a plan made at t=0 has to be remade on the way. */
  const EVENTS = [
    { at: 45, id: 'surge', name: 'ENEMY SURGE', sub: 'twice the bodies for 12s: spend now or lose the line', tint: '#f87171' },
    { at: 78, id: 'rush', name: 'GOLD RUSH', sub: 'income tripled for 10s: hold and grow', tint: '#fde68a' },
    { at: 112, id: 'surge', name: 'ENEMY SURGE', sub: 'twice the bodies for 12s', tint: '#f87171' },
    { at: 140, id: 'rush', name: 'GOLD RUSH', sub: 'income tripled for 10s', tint: '#fde68a' },
    { at: 172, id: 'surge', name: 'LAST PUSH', sub: 'the whole enemy camp comes at once for 14s', tint: '#f87171' }
  ];
  const FOE_INTRO = {
    swift: ['SWIFT', 'fast, light, and past your archers before you blink'],
    juggernaut: ['JUGGERNAUT', 'armoured wall: it walks through your line'],
    warlock: ['WARLOCK', 'shells your line from range, so close the gap'],
    armor: ['ARMOURED', 'melee barely scratches it: bring ranged or the meteor'],
    shield: ['SHIELDED', 'its shield eats 60% of every hit - splash and the meteor go straight through'],
    healer: ['HEALER', 'it mends the line behind it: kill it first'],
    flyer: ['FLYER', 'your melee cannot reach it, only ranged and towers'],
    bomber: ['BOMBER', 'it sprints at your front rank and bursts: spread out or shoot it early'],
    splitter: ['SPLITTER', 'kill it and it becomes two: splash beats single hits'],
    banner: ['BANNER', 'it hardens every enemy near it - kill the banner first'],
    sapper: ['SAPPER', 'it runs past your line for the wall - shoot it before it arrives'],
    shaman: ['SHAMAN', 'it mends the line in front of it, so kill it first']
  };

  function Battle(host, o) {
    this.h = host; this.lvl = o.level; this.diff = o.diff; this.d = host.d; this.G = host.G;
    this.fw = FOE_WORLD[host.id] || { hp: 1, dmg: 1, spawn: 1 };
    const m = (k) => host.metaLv(k);
    this.arms = (1 + 0.08 * m('arms')) * host.prestigeBonus();
    this.gold = 120 + 40 * m('gold');
    /* The wall and the enemy damage both scale with the difficulty (1.35 per level), but the economy did not,
       so a level that needed a 2.4x bigger wall broken in the same time was paid the same 14 gold a second.
       Measured on real runs: difficulty 1-3 clear with the keep above half, difficulty 4 loses with both a
       conservative and an aggressive line, the second one leaving a third of the wall standing. Income now
       follows the difficulty at its square root - half the wall's growth - so each level stays harder than the
       last instead of flattening, but the ladder can still be climbed. */
    this.income = 14 * (1 + 0.1 * m('tactics')) * Math.pow(this.diff, INCOME_K);
    this.incLv = 0; this.drillLv = 0; this.fortLv = 0; this.sent = [0, 0, 0, 0, 0, 0];
    this.keep = { hp: 1500 * (1 + 0.15 * m('fort')), max: 1500 * (1 + 0.15 * m('fort')), x: G.lane.keepX, cd: 0, dmg: 14 * (1 + 0.15 * m('fort')) };
    /* One wall per world, because the five worlds are not the same fight: an identical wall gave a 209s clear in
       Eldoria, 105s in Gladiator and no clear at all in Olympus, against idle-keep death times of 129-184s.
       Each value is set so a competent line clears at about 1.5x the time an untouched keep survives there. */
    const FORT = { eldoria: 4200, samurai: 3200, necropolis: 2500, gladiator: 3200, olympus: 2300 };
    const kd = DIFF_BASE * Math.pow(this.diff, DIFF_K);
    const fortHP = (FORT[host.id] || 3200) * Math.pow(kd, FORT_K);
    this.fort = { hp: fortHP, max: fortHP, x: G.lane.fortX, cd: 0, dmg: 13 * this.diff };
    this.units = []; this.foes = []; this.pending = []; this.foeWait = []; this.surge = 0;
    /* Each unit line carries its own level. It used to live only in this instance, so every new level -
       and every retry of the same level - put all six lines back to zero and the gold spent on them was
       gone. It now lives in the run save, so a level bought is kept. */
    this.ulvl = (host.unitsLv() || UNITS.map(() => 0)).slice();
    this.spawnT = 3; this.t = 0; this.kills = 0; this.bossOut = false; this.dealt = 0;
    this.abCd = ABILITIES.map(() => 0); this.abMax = ABILITIES.map((a) => a.cd / (1 + 0.08 * m('tactics')));
    this.aiming = -1; this.rallyT = 0; this.frostT = 0; this.castT = [0, 0, 0, 0];
    this.evIdx = 0; this.surgeEvT = 0; this.rushEvT = 0; this.waveN = 1; this.waveLeft = WAVE_SIZE; this.lullT = 0;
    this.emUses = { holdgate: 0, repair: 0 }; this.holdT = 0; this.breachSeen = false;
    this.unlockSeen = UNITS.map((u, t) => this.unlockAt(t) <= 0);
    this.over = false;
    this.field = Object.assign({ skyA: null, skyB: null, groundA: null, groundB: null, motif: null, castleHue: null },
      (window.RUN_THEMES[host.id] || {}).lane || {});
    for (const k of ['u0', 'u1', 'u2', 'u3', 'u4', 'u5', 'f0', 'f1', 'boss']) host.aspect(k); // start loading, so sizes use real widths
  }

  /** Largest unit height at which six units on one side do not touch (see top of file). */
  /* One yardstick for the whole lane: every actor - unit, mob, boss - is drawn at UNIT_H, and the line
     spaces itself from that height. Before this, unit height came from a fit formula that shrank every
     unit to whatever six of them could squeeze between the keep and mid-field, which is why a mob that
     says 72 px drew at about 50 and read as a speck. Units that do not fit simply stand closer. */
  Battle.prototype.sizes = function () {
    return { uh: UNIT_H, gap: Math.round(UNIT_H * 0.26), lead: Math.round(UNIT_H * 0.5) };
  };
  /* Troops arrive during the run, not all at once: the basic line is there from the first second and the stronger
     kinds open as the fight goes on, so a new player starts with enough and still has something to unlock.
     Winning in a world is what keeps it: every win there brings its troops in 15 s earlier, down to nothing. */
  const UNLOCK_AT = [0, 0, 0, 25, 50, 80];
  /* How a level's difficulty lands on the enemy. The level's own multiplier is 1.35 a step; these exponents
     decide how much of it the enemies take and how much the wall takes, so the ladder can be tuned to a win
     rate without touching the player's economy. */
  const DIFF_HP = 0.75, DIFF_DMG = 1.2;
  /* The top of the ladder needs its own knob. Above level 4 the enemy's damage (kd^1.2) grows half again as fast
     as the player's income (diff^0.37), and a measured L6 run loses at 125-175s with the enemy fortress still at
     83-90%: the line collapses at wave 3, long before the wall or the pool matters, which is why every knob on
     those moved L4 out of its band and left L6 at zero. Only the top level gets this: every level at or below
     TOP_LV multiplies by zero and is bit-for-bit the fight it was. */
  const TOP_LV = 5, TOP_DMG = 0.26;
  /* How much of the level's 1.35 multiplier the enemy gets at all: below 1 the ladder climbs in smaller steps,
     so a level can be a real step up without the whole ladder being three playable steps and three walls. */
  const DIFF_K = 0.75, DIFF_BASE = 0.85;
  /* How much of the level's multiplier the enemy fortress takes. Below the HP exponent the enemy wall gets
     relatively cheaper every level, so a high level wins by grinding it down instead of being harder. */
  const FORT_K = 0.8;
  /* How fast the player's income follows the level. It used to be the square root of the level multiplier,
     which is almost exactly the rate the enemy's health grows at, so the player's economy kept pace with the
     enemy everywhere and the ladder had no slope - a level was won or lost on a detail, not on the step.
     At 0.37 the enemy's health and the player's income actually cross: every level the line falls a little
     further behind, which is what makes a band of win rates possible. */
  const INCOME_K = 0.37;
  Battle.prototype.unlockAt = function (t) { return Math.max(0, (UNLOCK_AT[t] || 0) - 15 * (this.h.run().wins || 0)); };
  Battle.prototype.unlocked = function (t) { return this.t >= this.unlockAt(t); };
  Battle.prototype.lockText = function (t) { return Math.ceil(Math.max(0, this.unlockAt(t) - this.t)) + 's'; };
  /* A bought level changes how the unit looks, not only its numbers: 1 base, 2 at level 3, 3 at level 6. */
  Battle.prototype.unitTier = function (t) { const lv = this.ulvl[t] || 0; return lv >= 6 ? 3 : lv >= 3 ? 2 : 1; };
  /* Every unit of the same kind that takes the field makes the next one dearer, so a single-button
     spam starves itself while a mixed line keeps its price. */
  /* Per-unit levels: every line of yours levels on its own, paid from gold earned in this run. */
  Battle.prototype.lvlMult = function (lv) { return { hp: Math.pow(1.35, lv), dmg: Math.pow(1.35, lv), speed: 1 + 0.06 * lv }; }; // geometric, matched to the price: a level stays worth its gold at every level instead of the fourth
  /* The numbers on the card, at the line's current level, so a level you buy is visible before you send it. */
  Battle.prototype.statsLine = function (t) {
    const u = UNITS[t], m = this.lvlMult(this.ulvl[t] || 0);
    const tier = this.unitTier(t);
    return `${Math.round(u.hp * m.hp)} HP · ${Math.round(u.dmg * m.dmg)} dmg${tier > 1 ? ' · T' + tier : ''}`;
  };
  Battle.prototype.upCost = function (t) { return Math.round(UNITS[t].cost * 0.6 * Math.pow(1.35, this.ulvl[t] || 0)); };
  Battle.prototype.upgradeUnit = function (t) {
    if (this.over || !UNITS[t]) return;
    const c = this.upCost(t);
    if (this.gold < c) { this.h.text(this.keep.x + 60, GROUND - 150, `Need ${c} gold`, '#fca5a5', 14); return; }
    this.gold -= c; this.ulvl[t] = (this.ulvl[t] || 0) + 1;
    this.h.saveUnitsLv(this.ulvl); // a bought level is kept past this run, not spent and lost
    const lv = this.ulvl[t], m = this.lvlMult(lv), prev = this.lvlMult(lv - 1);
    // units of that line already on the field take the same step up
    for (const u of this.units.concat(this.pending)) if (u.tier === t) {
      u.lv = lv; u.max = u.max / prev.hp * m.hp; u.hp = Math.min(u.max, u.hp / prev.hp * m.hp);
      u.dmg = u.dmg / prev.dmg * m.dmg; u.speed = u.speed / prev.speed * m.speed;
    }
    this.h.text(this.keep.x + 60, GROUND - 150, `${this.d.gens[t].name} Lv ${lv}`, '#a7f3d0', 16);
  };
  Battle.prototype.costOf = function (t) { return UNITS[t].cost; }; // flat: you are limited by income and by the lane, not by a tax on pressing the button
  Battle.prototype.deploy = function (t) {
    if (this.over) return;
    if (!this.unlocked(t)) { this.h.text(160, GROUND - 120, `Locked: ${this.lockText(t).toLowerCase()}`, '#fca5a5', 14); return; }
    const u = UNITS[t], c = this.costOf(t);
    if (this.gold < c) { this.h.text(160, GROUND - 120, 'Not enough gold', '#fca5a5', 14); return; }
    this.gold -= c; this.sent[t]++;
    const mult = this.arms * this.h.recruitBonus(t) * Math.pow(1.12, this.drillLv);
    const lv = this.ulvl[t] || 0, lm = this.lvlMult(lv);
    const unit = { side: 1, tier: t, lv, key: 'u' + t, style: window.RunAnim.styleFor(this.d.gens[t].name), hp: u.hp * mult * lm.hp, max: u.hp * mult * lm.hp,
      dmg: u.dmg * mult * lm.dmg, rate: u.rate, range: u.range, speed: u.speed * lm.speed, ranged: u.ranged, splash: u.splash, heal: u.heal ? u.heal * mult * lm.dmg : 0, cd: 0.3 };
    // no gate: an order takes the field at once, stepping in behind whoever is still near the keep
    const { uh, gap, lead } = this.sizes();
    unit.h = uh; unit.w = uh * this.h.aspect(unit.key); unit.y = GROUND;
    const edge = this.keep.x + CASTLE_HALF;
    let x = edge + lead + unit.w / 2;
    for (const o of this.units) if (o.x - o.w / 2 - gap < x + unit.w / 2) x = Math.min(x, o.x - o.w / 2 - gap - unit.w / 2);
    unit.x = Math.max(edge, x);
    this.units.push(unit);
    this.h.burst(unit.x, GROUND - unit.h / 2, 10, `hsl(${this.d.hue} 90% 70%)`, 160);
  };
  /** Units march out of the gate one at a time, only when there is a body width of room. */
  Battle.prototype.release = function () {
    const { uh, gap, lead } = this.sizes();
    for (const [list, wait, side] of [[this.units, this.pending, 1], [this.foes, this.foeWait, -1]]) {
      while (wait.length) {
        const u = wait[0];
        u.h = uh * (u.boss ? BOSS_SCALE : 1); u.w = u.h * this.h.aspect(u.key); u.y = GROUND;
        const gate = side === 1 ? this.keep.x + CASTLE_HALF : this.fort.x - CASTLE_HALF;
        u.x = gate + side * (lead + u.w / 2);
        if (list.some((o) => (o.x - o.w / 2 * side - u.x - u.w / 2 * side) * side < gap)) break;
        list.push(wait.shift());
        this.h.burst(u.x, GROUND - u.h / 2, 10, side === 1 ? `hsl(${this.d.hue} 90% 70%)` : '#fca5a5', 160);
      }
    }
  };
  /* At most one heavy kind per wave. Without this the run was decided by the dice: the same policy
     killed 22 to 57 enemies at the same timestamp depending on how many banners and juggernauts fell
     into one wave. One heavy per wave makes a wave a shape the player can answer. */
  const HEAVY = { juggernaut: 1, banner: 1, warlock: 1 };
  Battle.prototype.pickFoe = function () {
    const k = this.pickFoeKind();
    if (!HEAVY[k]) return k;
    const seen = this.waveKinds || (this.waveKinds = {});
    if ((seen[k] || 0) >= 1) return this.pickFoeKind(true); // one of each heavy kind per wave, at most
    seen[k] = (seen[k] || 0) + 1;
    return k;
  };
  Battle.prototype.pickFoeKind = function (lightOnly) {
    const t = this.t, pool = ['f0', 'f0', 'f0'];
    if (t > 10) pool.push('f1');
    if (t > 24) pool.push('swift', 'swift');
    if (t > 38) pool.push('armor');
    if (t > 52) pool.push('shield');
    if (t > 66) pool.push('healer');
    if (t > 80) pool.push('flyer');
    if (t > 95) pool.push('juggernaut');
    if (t > 110) pool.push('warlock');
    if (t > 58) pool.push('splitter');
    if (t > 88) pool.push('bomber');
    if (t > 50) pool.push('f1');
    if (t > 70 && Math.random() < 0.5) pool.push('banner'); // low weight: half a slot in a pool of a dozen
    if (t > 22) pool.push('sapper');
    if (t > 55) pool.push('sapper');
    if (t > 95) pool.push('sapper');
    if (t > 84) pool.push('shaman');
    if (lightOnly) { const light = pool.filter((k) => !HEAVY[k]); return light[Math.floor(Math.random() * light.length)]; }
    return pool[Math.floor(Math.random() * pool.length)];
  };
  Battle.prototype.spawnFoe = function (kind) {
    const k = DIFF_BASE * Math.pow(this.diff, DIFF_K), T = this.t;
    const base = kind === 'boss' ? { hp: 1300, dmg: 30, rate: 1.6, range: 95, speed: 24, h: 160, splash: 70, gold: 250, art: 'boss' }
      : (FOES[kind] || FOES.f0);
    // reinforcements that cannot get through a full gate are not lost: they harden the next ones out
    if (kind !== 'boss' && this.foeWait.length >= GATE) { this.surge += 0.05; return; }
    const sg = 1 + this.surge; this.surge = 0;
    const rank = kind === 'boss' ? 3 : Math.min(3, 1 + Math.floor(this.waveN / 3));
    /* The champion arrives late, so the clock and its rank used to triple its health before anyone had met it, and
       a first-level keep that held for two minutes fell to one body. It now grows into those multipliers over the
       first four levels: at level 1 it is a hard fight, from level 4 it is what it was. */
    const grown = kind === 'boss' ? championGrown(this.lvl) : 1;
    const ramp = 1 + T * 0.009 * (0.3 + 0.7 * grown);
    const rk = Math.pow(1.22, (rank - 1) * grown);
    const f = Object.assign({}, base, { kind, side: -1, key: base.art, rank: rank, kills: 0, style: kind === 'boss' ? 'fireball' : 'orb',
      hp: base.hp * Math.pow(k, DIFF_HP) * ramp * sg * rk * this.fw.hp, max: base.hp * Math.pow(k, DIFF_HP) * ramp * sg * rk * this.fw.hp, shield: base.shield ? base.shield * Math.pow(k, DIFF_HP) * this.fw.hp : 0, maxShield: base.shield ? base.shield * Math.pow(k, DIFF_HP) * this.fw.hp : 0,
      dmg: base.dmg * Math.pow(k, DIFF_DMG - TOP_DMG * Math.max(0, this.lvl - TOP_LV)) * Math.sqrt(ramp) * Math.sqrt(sg) * Math.pow(1.15, (rank - 1) * grown) * this.fw.dmg, cd: 0.5, boss: kind === 'boss' });
    this.seen = this.seen || {};
    if (kind !== 'boss' && FOE_INTRO[kind] && !this.seen[kind]) {
      this.seen[kind] = true;
      this.h.banner(FOE_INTRO[kind][0], FOE_INTRO[kind][1], '#fca5a5');
    }
    // the champion cuts in at the head of the queue
    if (f.boss) { this.foeWait.unshift(f); this.bossRef = f; f.slamT = 8; } else this.foeWait.push(f);
    this.release();
    if (kind === 'boss') { this.h.banner(this.d.boss.toUpperCase(), 'The enemy champion takes the field!', '#ff6b6b'); this.h.shake(14); }
  };

  /* The champion is not a bigger body. It telegraphs a ground slam you can walk out of (or eat),
     and at half health it enrages and calls two swift guards. */
  const championGrown = (lvl) => Math.min(1, (lvl - 1) / 3);
  Battle.prototype.bossAct = function (dt) {
    const b = this.bossRef;
    if (!b || b.hp <= 0) return;
    if (!b.enraged && b.hp < b.max * 0.5) {
      b.enraged = true; b.speed *= 1.4; b.dmg *= 1.3; b.slamT = 6;
      this.h.banner('ENRAGED', 'The champion calls its guard', '#f87171');
      this.h.shake(12);
      this.spawnFoe('swift'); this.spawnFoe('swift');
    }
    b.slamT -= dt;
    if (b.slamT <= 1.6 && b.slamT > 0) b.windup = (1.6 - b.slamT) / 1.6; else if (b.slamT > 0) b.windup = 0;
    if (b.slamT <= 0) {
      b.slamT = b.enraged ? 9 : 13; b.windup = 0;
      this.h.shake(18); this.h.flash(0.22);
      this.h.banner('SLAM', 'get out of the ring', '#f87171');
      for (const u of this.units) if (Math.abs(u.x - b.x) < 155) this.hurt(u, u.max * (0.2 + 0.15 * championGrown(this.lvl)), true, b);
      for (let i = 0; i < 5; i++) this.h.burst(b.x + rand(-145, 145), GROUND - 8, 14, '#f87171', 280);
    }
  };

  Battle.prototype.events = function (dt) {
    this.surgeEvT = Math.max(0, this.surgeEvT - dt); this.rushEvT = Math.max(0, this.rushEvT - dt);
    if (this.rushEvT > 0) this.gold += this.income * 2 * dt;
    const e = EVENTS[this.evIdx];
    if (!e || this.t < e.at) return;
    this.evIdx++;
    this.h.banner(e.name, e.sub, e.tint);
    this.h.shake(10);
    if (e.id === 'surge') { this.surgeEvT = e.name === 'LAST PUSH' ? 14 : 12; this.spawnFoe('f0'); this.spawnFoe('f0'); }
    if (e.id === 'rush') { this.rushEvT = 10; }
  };

  /* Enemy ranks. A mob that kills one of yours is promoted: more health, more damage, a bigger
     body and a numeral over its head, so the same grunt you ignored can become the problem. */
  /* A rank used to be earned by killing one of yours, which meant every exchange that went the enemy's way made
     the next one worse and the match was decided by the first fight. Ranks are still on the field, but they come
     from the wave the enemy arrived in, so they are a difficulty-side stat instead of a feedback loop. */
  Battle.prototype.promote = function (f) {
    return;
    if (f.boss || (f.rank || 1) >= 3) return; // rank 3 is the ceiling: endless promotion made late lines unbreakable
    f.rank = (f.rank || 1) + 1; f.kills = (f.kills || 0) + 1;
    f.max *= 1.28; f.hp = Math.min(f.max, f.hp * 1.28 + f.max * 0.12);
    f.dmg *= 1.2; f.h *= 1.06; f.w = f.h * this.h.aspect(f.key);
    this.h.text(f.x, f.y - f.h - 26, 'RANK ' + ['', 'I', 'II', 'III', 'IV', 'V'][f.rank], '#f0abfc', 14);
    this.h.burst(f.x, f.y - f.h * 0.5, 12, '#f0abfc', 220);
  };

  Battle.prototype.ready = function (i) { return this.abCd[i] <= 0 && !this.over; };
  Battle.prototype.castAbility = function (i, x) {
    const a = ABILITIES[i];
    if (!a || !this.ready(i)) return;
    if (a.aim && x == null) { this.aiming = this.aiming === i ? -1 : i; return; }
    this.abCd[i] = this.abMax[i]; this.castT[i] = 1.2;
    if (this.aiming === i) this.aiming = -1;
    this.h.shake(a.id === 'meteor' ? 18 : 8);
    if (a.id === 'meteor') {
      this.h.flash(0.35);
      this.h.banner(this.G[11].toUpperCase(), 'The sky answers', '#f0abfc');
      for (const f of this.foes) {
        if (Math.abs(f.x - x) < 150) this.hurt(f, f.boss ? f.max * 0.12 : f.max * 0.45 + 60, true, null, false, true); // the meteor goes through shields
      }
      for (let k = 0; k < 6; k++) this.h.burst(x + rand(-120, 120), GROUND - rand(10, 60), 25, '#f0abfc', 380);
    } else if (a.id === 'rally') {
      this.rallyT = 8;
      this.h.banner('RALLY!', '+60% damage for 8s', '#fbbf24');
      for (const u of this.units) this.h.burst(u.x, GROUND - u.h * 0.5, 8, '#fbbf24', 180);
    } else if (a.id === 'frost') {
      this.frostT = 5;
      this.h.banner('FROST', 'The enemy line slows to a crawl', '#7dd3fc');
      for (const f of this.foes) this.h.burst(f.x, GROUND - f.h * 0.5, 8, '#7dd3fc', 160);
    } else if (a.id === 'mend') {
      for (const u of this.units.concat(this.pending)) { u.hp = Math.min(u.max, u.hp + u.max * 0.35); this.h.burst(u.x, GROUND - u.h * 0.5, 6, '#4ade80', 150); }
      this.keep.hp = Math.min(this.keep.max, this.keep.hp + this.keep.max * 0.08);
      this.h.banner('MEND', 'Wounds close along the line', '#4ade80');
    }
  };

  /** from: the attacker (for recoil direction); crit and big hits read larger and shake the screen. */
  /** True for an enemy (not a banner itself) standing within reach of a living banner. */
  Battle.prototype.bannered = function (u) {
    if (u.side !== -1 || u.kind === 'banner') return false;
    return this.foes.some((o) => o.kind === 'banner' && o.hp > 0 && Math.abs(o.x - u.x) < BANNER_R);
  };
  /** pierce: splash and the meteor pass a shield untouched (full damage to HP, the shield keeps its value). */
  Battle.prototype.hurt = function (u, dmg, big, from, crit, pierce) {
    if (this.bannered(u)) dmg *= 1 - BANNER_K;
    if (u.armor) dmg *= 1 - u.armor;
    if (u.shield > 0 && !pierce) { // a shield soaks 60% of a hit, 40% always reaches HP, and it breaks when spent
      const soak = Math.min(u.shield, dmg * 0.6); u.shield -= soak; dmg -= soak;
      if (u.shield <= 0) { this.h.burst(u.x, u.y - u.h * 0.6, 12, '#93c5fd', 220); this.h.text(u.x, u.y - u.h - 26, 'SHIELD DOWN', '#93c5fd', 13); }
    }
    u.hp -= dmg;
    this.h.anim.hit(u, from ? from.x : u.x - u.side * 10, u.y, dmg, { crit, big: big || (from && from.boss), color: u.side === 1 ? '#fca5a5' : '#fff', size: 13 });
  };
  Battle.prototype.roll = function (u) {
    const crit = Math.random() < 0.08, rally = u.side === 1 && this.rallyT > 0 ? 1.6 : 1, flag = this.bannered(u) ? 1 + BANNER_K : 1;
    return { dmg: u.dmg * rand(0.9, 1.1) * (crit ? 1.5 : 1) * rally * flag, crit };
  };
  /* ---------- keep emergency actions ---------- */
  Battle.prototype.breaching = function () { return this.keep.hp < this.keep.max * BREACH; };
  Battle.prototype.emCost = function (id) { return EMERGENCY[id][this.emUses[id]]; }; // undefined once both uses are spent
  Battle.prototype.emLeft = function (id) { return EMERGENCY[id].length - this.emUses[id]; };
  Battle.prototype.emergency = function (id) {
    const c = this.emCost(id);
    if (this.over || !this.breaching() || c == null) return;
    if (this.gold < c) { this.h.text(160, GROUND - 120, 'Not enough gold', '#fca5a5', 14); return; }
    this.gold -= c; this.emUses[id]++;
    const k = this.keep;
    if (id === 'holdgate') {
      this.holdT = 8;
      const wall = k.x + CASTLE_HALF; // measured from the wall face, where attackers stand
      for (const f of this.foes) if (f.x - f.w / 2 - wall < 60) { f.x += 50; this.h.burst(f.x, GROUND - f.h * 0.5, 6, '#93c5fd', 160); }
      this.h.banner('HOLD THE GATE', 'the keep takes no damage for 8s', '#93c5fd');
      this.h.shake(8);
    } else {
      k.hp = Math.min(k.max, k.hp + k.max * 0.2);
      this.h.text(k.x + 60, GROUND - 200, 'Walls repaired +20%', '#4ade80', 16);
      for (let i = 0; i < 4; i++) this.h.burst(k.x + rand(-40, 40), GROUND - rand(30, 160), 8, '#4ade80', 160);
    }
  };

  /* ---------- toolbar ---------- */
  Battle.prototype.toolbarHTML = function () {
    const d = this.d;
    return `<div class="tb-group">${UNITS.map((u, t) => `
      <div class="tb-card" role="button" tabindex="0" data-tool="u${t}" title="${esc(d.gens[t].name)}: ${ROLES[t]}">
        <span class="tb-key">${t + 1}</span>
        <img src="assets/sprites/${d.id}/u${t}.webp" alt="" onerror="this.replaceWith('${d.gens[t].icon}')">
        <b>${esc(d.gens[t].name)}</b><small>${ROLES[t]}</small><span class="tb-stats" data-stats="${t}">${this.statsLine(t)}</span><span class="tb-cost" data-cost="${t}">${this.unlocked(t) ? this.costOf(t) : '🔒 ' + this.lockText(t)}</span>
        <button type="button" class="tb-lvl" data-uup="${t}" title="Level up ${esc(d.gens[t].name)} (Shift+${t + 1}): +30% HP, +28% damage, +6% speed, applies to units already out">${this.upLabel(t)}</button>
      </div>`).join('')}</div>
      <div class="tb-group">
        <button class="tb-card wide" data-tool="drill"><span class="tb-key">D</span><b>Drill troops</b><small data-drill></small><span class="tb-cost" data-drillcost></span></button>
        <button class="tb-card wide" data-tool="income"><span class="tb-key">I</span><b>Raise income</b><small data-inc></small><span class="tb-cost" data-inccost></span></button>
        <button class="tb-card wide" data-tool="fort" title="+15% keep max HP, healed by the same amount"><span class="tb-key">K</span><b>Fortify keep</b><small data-fort></small><span class="tb-cost" data-fortcost></span></button>
      </div>
      <div class="tb-group">
        <button class="tb-card wide" data-tool="holdgate" title="Keep below 60%: no keep damage for 8s, enemies at the wall pushed back"><span class="tb-key">G</span><b>Hold the gate</b><small data-emlabel="holdgate"></small><span class="tb-cost" data-emcost="holdgate"></span></button>
        <button class="tb-card wide" data-tool="repair" title="Keep below 60%: the keep regains 20% of its max HP"><span class="tb-key">Y</span><b>Repair walls</b><small data-emlabel="repair"></small><span class="tb-cost" data-emcost="repair"></span></button>
      </div>
      <div class="tb-group ab-row">${ABILITIES.map((a, i) => `
        <button class="tb-card ab" data-tool="ab${i}" data-ab="${i}" title="${esc(a.name)}: ${esc(a.desc)}">
          <span class="tb-key">${a.key}</span><b>${a.icon} ${esc(a.id === 'meteor' ? this.G[11] : a.name)}</b>
          <small>${esc(a.id === 'meteor' ? 'click the lane' : a.name === 'Rally' ? '+60% dmg 8s' : a.name === 'Frost' ? 'slow 5s' : 'heal 35%')}</small>
          <i class="tb-cd" data-abcd="${i}"></i>
        </button>`).join('')}</div>`;
  };
  /* Drill: the lane only holds so many bodies, so spare gold makes every unit tougher instead. */
  Battle.prototype.drillCost = function () { return Math.round(150 * Math.pow(1.12, this.drillLv)); };
  Battle.prototype.drill = function () {
    const c = this.drillCost();
    if (this.over) return;
    if (this.gold < c) { this.h.text(160, GROUND - 120, 'Need ' + c + ' gold', '#fca5a5', 14); return; }
    this.gold -= c; this.drillLv++;
    for (const u of this.units.concat(this.pending)) { u.dmg *= 1.12; u.hp *= 1.12; u.max *= 1.12; }
    this.h.text(160, GROUND - 150, 'Troops drilled: +12%', '#93c5fd', 16);
  };
  /* Fortify: the keep grows 15% sturdier per level and is healed by what it gained. Uncapped, priced to bite. */
  Battle.prototype.fortCost = function () { return Math.round(180 * Math.pow(1.15, this.fortLv)); };
  Battle.prototype.fortify = function () {
    const c = this.fortCost(), k = this.keep;
    if (this.over) return;
    if (this.gold < c) { this.h.text(k.x + 60, GROUND - 150, `Need ${c} gold`, '#fca5a5', 14); return; }
    this.gold -= c; this.fortLv++;
    const add = k.max * 0.15; k.max += add; k.hp = Math.min(k.max, k.hp + add);
    this.h.text(k.x + 60, GROUND - 200, 'Keep fortified +15%', '#4ade80', 16);
    for (let i = 0; i < 4; i++) this.h.burst(k.x + rand(-40, 40), GROUND - rand(30, 160), 8, '#4ade80', 160);
  };
  Battle.prototype.upLabel = function (t) { return `Upgrade Lv ${(this.ulvl[t] || 0) + 1} - ${this.upCost(t)} gold`; };
  Battle.prototype.incCost = function () { return Math.round(90 * Math.pow(1.45, this.incLv)); };
  Battle.prototype.tool = function (t) {
    if (t.slice(0, 2) === 'ab') this.castAbility(+t.slice(2));
    else if (t[0] === 'u') this.deploy(+t[1]);
    if (t === 'income') this.raiseIncome();
    else if (t === 'drill') this.drill();
    else if (t === 'fort') this.fortify();
    else if (EMERGENCY[t]) this.emergency(t);
  };
  Battle.prototype.raiseIncome = function () {
    const c = this.incCost();
    if (this.gold < c) { this.h.text(160, GROUND - 120, 'Need ' + c + ' gold', '#fca5a5', 14); return; }
    this.gold -= c; this.incLv++; this.income *= 1.45;
    this.h.text(160, GROUND - 150, 'Income +45%', '#fde68a', 16);
  };
  Battle.prototype.toolbarUpdate = function (tb) {
    tb.querySelectorAll('[data-stats]').forEach((e2) => {
      const txt = this.statsLine(+e2.dataset.stats); if (e2.textContent !== txt) e2.textContent = txt;
    });
    tb.querySelectorAll('[data-uup]').forEach((e2) => {
      const t = +e2.dataset.uup, txt = this.upLabel(t), poor = this.gold < this.upCost(t);
      if (e2.textContent !== txt) e2.textContent = txt;
      e2.classList.toggle('poor', poor); e2.setAttribute('aria-disabled', poor); // stays clickable so a short purse says so
    });
    tb.querySelectorAll('[data-tool^="u"]').forEach((b) => { const t = +b.dataset.tool[1], off = !this.unlocked(t) || this.gold < this.costOf(t);
      if (b._off !== off) { // a div card cannot be :disabled, so dim it by hand and leave the upgrade button readable
        b._off = off; b.setAttribute('aria-disabled', off);
        b.style.cursor = off ? 'not-allowed' : 'pointer'; b.style.transform = off ? 'none' : ''; b.style.boxShadow = off ? 'none' : '';
        for (const ch of b.children) if (!ch.matches('[data-uup]')) ch.style.opacity = off ? '.5' : '';
      }
      const c = b.querySelector('[data-cost]'); if (c) { const txt = this.unlocked(t) ? '' + this.costOf(t) : '🔒 ' + this.lockText(t); if (c.textContent !== txt) c.textContent = txt; } });
    const dr = tb.querySelector('[data-tool="drill"]');
    dr.disabled = this.gold < this.drillCost();
    dr.querySelector('[data-drill]').textContent = `+12% all units (level ${this.drillLv})`;
    dr.querySelector('[data-drillcost]').textContent = '' + this.drillCost();
    const inc = tb.querySelector('[data-tool="income"]');
    inc.disabled = this.gold < this.incCost();
    inc.querySelector('[data-inc]').textContent = `+45% (now ${Math.round(this.income)}/s)`;
    inc.querySelector('[data-inccost]').textContent = '' + this.incCost();
    const ft = tb.querySelector('[data-tool="fort"]');
    ft.disabled = this.gold < this.fortCost();
    ft.querySelector('[data-fort]').textContent = `+15% keep HP (level ${this.fortLv})`;
    ft.querySelector('[data-fortcost]').textContent = '' + this.fortCost();
    for (const id in EMERGENCY) {
      const b = tb.querySelector(`[data-tool="${id}"]`), c = this.emCost(id), left = this.emLeft(id);
      b.disabled = this.over || !this.breaching() || c == null || this.gold < c;
      const txt = c == null ? 'no uses left' : `${c} gold, ${left} of 2 left${this.breaching() ? '' : ' (keep under 60%)'}`;
      const lab = b.querySelector('[data-emlabel]'); if (lab.textContent !== txt) lab.textContent = txt;
      const cost = c == null ? '' : '' + c, ce = b.querySelector('[data-emcost]'); if (ce.textContent !== cost) ce.textContent = cost;
    }
    tb.querySelectorAll('[data-ab]').forEach((b) => {
      const i = +b.dataset.ab;
      b.disabled = this.abCd[i] > 0;
      b.classList.toggle('aiming', this.aiming === i);
      const cd = b.querySelector('[data-abcd]');
      cd.style.height = (this.abCd[i] / this.abMax[i] * 100) + '%';
      const secs = Math.ceil(this.abCd[i]);
      b.classList.toggle('cooling', this.abCd[i] > 0);
      if (secs !== b._secs) { b._secs = secs; b.title = secs > 0 ? `${ABILITIES[i].name}: ready in ${secs}s` : `${ABILITIES[i].name}: ${ABILITIES[i].desc}`; }
    });
  };
  Battle.prototype.key = function (e) {
    const n = +e.key, dig = /^(Digit|Numpad)([1-6])$/.exec(e.code);
    if (e.shiftKey && dig) this.upgradeUnit(+dig[2] - 1); // Shift+1..6 levels up that line
    else if (n >= 1 && n <= 6) this.deploy(n - 1);
    else if (e.code === 'KeyI') this.raiseIncome();
    else if (e.code === 'KeyD') this.drill();
    else if (e.code === 'KeyK') this.fortify();
    else if (e.code === 'KeyQ') this.castAbility(0);
    else if (e.code === 'KeyW') this.castAbility(1);
    else if (e.code === 'KeyE') this.castAbility(2);
    else if (e.code === 'KeyR') this.castAbility(3);
    else if (e.code === 'KeyG') this.emergency('holdgate');
    else if (e.code === 'KeyY') this.emergency('repair');
    else return false;
  };
  Battle.prototype.pointer = function (type, x) {
    if (type === 'down' && this.aiming >= 0) this.castAbility(this.aiming, x);
  };

  /* ---------- simulation ---------- */
  Battle.prototype.update = function (dt) {
    if (this.over) return;
    this.t += dt;
    this.gold += this.income * dt;
    for (let i = 0; i < this.abCd.length; i++) { this.abCd[i] = Math.max(0, this.abCd[i] - dt); if (this.castT[i] > 0) this.castT[i] = Math.max(0, this.castT[i] - dt); }
    this.rallyT = Math.max(0, this.rallyT - dt); this.frostT = Math.max(0, this.frostT - dt); this.holdT = Math.max(0, this.holdT - dt);
    this.keep.hitT = Math.max(0, (this.keep.hitT || 0) - dt); this.fort.hitT = Math.max(0, (this.fort.hitT || 0) - dt);
    if (!this.breachSeen && this.breaching()) { this.breachSeen = true; this.h.banner('THE WALL IS BREACHING', 'spend gold to hold the gate or repair', '#fca5a5'); this.h.shake(8); }
    // Enemies arrive in waves of WAVE_SIZE with a lull after each. Without the lull the stream never
    // stopped, so there was always a live enemy ahead and the player's line could never advance: the
    // enemy fortress stayed untouched for 425 seconds of measured play. The gap is the window to push.
    // a troop opening is an event: say so, once, at the moment the card unlocks
    for (let t = 0; t < UNITS.length; t++) {
      if (this.unlockAt(t) > 0 && this.t >= this.unlockAt(t) && !this.unlockSeen[t]) {
        this.unlockSeen[t] = true;
        this.h.banner('NEW TROOP', `${this.d.gens[t].name} unlocked`, '#a7f3d0');
        this.h.burst(this.keep.x + 90, GROUND - 120, 18, `hsl(${this.d.hue} 90% 70%)`, 220);
      }
    }
    this.events(dt);
    if (this.lullT > 0) {
      this.lullT -= dt;
      if (this.lullT <= 0) { this.waveN++; this.waveLeft = WAVE_SIZE; this.waveKinds = {}; }
    } else {
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        this.spawnT = Math.max(2.4, 6.6 - this.t * 0.02) * rand(0.85, 1.15) * (this.surgeEvT > 0 ? 0.6 : 1) * this.fw.spawn;
        this.spawnFoe(this.pickFoe());
        this.waveLeft--;
        if (this.t > 40 && Math.random() < 0.3) this.spawnFoe('f0');
        if (this.waveLeft <= 0) {
          this.lullT = LULL;
          this.h.banner('THE LINE THINS', 'nothing new is coming for a moment - push now', '#a7f3d0');
        }
      }
    }
    /* The camp is spent, so the fortress empties itself: sappers go straight for your wall and a shaman
       keeps them alive. It reads the moment it starts - banner, a burst at the enemy gate, and the gate
       itself flashes - because it is the moment the fight changes shape. */
    /* It waits for a clear screen: the champion's SLAM banner sits on the same band, and a last stand
       announced under someone else's banner is not an announcement. */
    if (!this.lastStand && this.fort.hp > 0 && !(this.h.fx && this.h.fx.banner)
      && (this.waveN > WAVE_CAP || this.fort.hp < this.fort.max * 0.35)) {
      this.lastStand = true;
      this.h.banner('LAST STAND', 'the fortress empties itself: sappers run at your wall', '#fbbf24', 2);
      this.h.shake(14); this.h.flash(0.08);
      this.h.burst(this.fort.x - CASTLE_HALF, GROUND - 40, 34, '#fbbf24', 320);
      const sappers = (LAST_STAND[this.h.id] || 3);
      for (let i = 0; i < sappers; i++) this.spawnFoe('sapper');
      this.spawnFoe('shaman');
      this.spawnFoe('juggernaut');
    }
    if (!this.bossOut && (this.t > 120 || this.fort.hp < this.fort.max * 0.5)) { this.bossOut = true; this.spawnFoe('boss'); }

    this.release();
    this.bossAct(dt);
    const { gap } = this.sizes();
    for (const list of [this.units, this.foes]) list.sort((a, b) => (b.x - a.x) * b.side); // front of each army first
    const all = this.units.concat(this.foes);
    for (const u of all) {
      const chilled = u.side === -1 && this.frostT > 0;
      u.cd -= dt * (chilled ? 0.5 : 1);
      const enemies = u.side === 1 ? this.foes : this.units, friends = u.side === 1 ? this.units : this.foes;
      // nearest enemy ahead, measured edge to edge
      let tgt = null, best = 1e9;
      for (const e of enemies) {
        if (e.fly && !u.ranged) continue; // a flyer is over the front rank's heads
        const dx = (e.x - u.x) * u.side - (e.w + u.w) / 2; if (dx > -u.w && dx < best) { best = dx; tgt = e; }
      }
      const base = u.side === 1 ? this.fort : this.keep;
      const baseDist = (base.x - u.x) * u.side - CASTLE_HALF - u.w / 2;
      if (u.sapper) { // it never stops to fight: straight at the wall, then it blows
        if (baseDist <= 8) this.detonate(u);
        else u.x -= Math.min(u.speed * dt, baseDist);
        continue;
      }
      const reach = u.ranged ? u.range : 6 + (u.splash ? 8 : 0);
      if (tgt && best <= reach) this.attack(u, tgt, dt);
      else if (baseDist <= reach) this.attackBase(u, base);
      else {
        // the nearest friend ahead: keep one body width of space, or swap a melee unit past a ranged one that holds position
        let ahead = null, room = 1e9;
        for (const f of friends) { if (f === u) continue; const r = (f.x - u.x) * u.side - (f.w + u.w) / 2; if (r > -1 && r < room) { room = r; ahead = f; } }
        const step = Math.min(u.speed * (chilled ? 0.35 : 1) * dt, Math.max(0, room - gap));
        if (step > 0) u.x += u.side * step;
        else if (ahead && !u.ranged && ahead.ranged && ahead.cd > -0.5) this.leapfrog(u, ahead, friends, gap);
      }
      // healers mend nearby friends
      if (u.heal) { const rate = u.side === -1 && this.bannered(u) ? 0.5 : 1; for (const f of (u.side === 1 ? this.units : this.foes)) if (f !== u && Math.abs(f.x - u.x) < 90 && f.hp < f.max) f.hp = Math.min(f.max, f.hp + u.heal * rate * dt); } // a banner in reach halves the mend: kill the banner
    }
    // Walls only take damage from a body standing at them and swinging (attackBase). Holding the
    // middle of the field no longer bleeds a castle: a castle that dies with nobody at it reads as a bug.
    if (this.units.length && this.foes.length) {
      const ours = Math.max(...this.units.map((u) => u.x)), theirs = Math.min(...this.foes.map((u) => u.x));
      this.line = (ours + theirs) / 2;
    } else this.line = null;
    // base turrets
    this.turret(this.keep, this.foes, 1, dt);
    this.turret(this.fort, this.units, -1, dt);
    // deaths
    for (const f of this.foes) if (f.hp <= 0) {
      this.kills++; this.gold += Math.round(f.gold * 0.85); // tempo, not a second economy
      this.h.text(f.x, f.y - f.h - 20, '+' + f.gold + ' 🪙', '#fde68a', 14);
      this.h.anim.die(f, f.key, f.h, { fromX: f.x - 10, boss: f.boss, color: '#fca5a5' });
      if (f.boss) { this.h.banner('CHAMPION SLAIN', '+' + f.gold + ' gold', '#fde68a'); this.h.shake(18); }
      if (f.split && !f.splitting) {
        for (let i = 0; i < f.split; i++) {
          const base = FOES.f0, hh = f.h * 0.62;
          const k = Object.assign({}, base, { kind: 'f0', side: -1, key: 'f0', rank: 1, kills: 0, style: 'orb', cd: 0.4, splitting: true });
          k.h = hh; k.w = hh * this.h.aspect('f0'); k.y = GROUND; k.x = f.x + (i ? 16 : -16);
          k.max = Math.max(24, f.max * 0.3); k.hp = k.max; k.dmg = Math.max(5, (f.dmg || 7) * 0.6);
          this.foes.push(k);
        }
        this.h.text(f.x, f.y - f.h - 26, 'SPLIT', '#f0abfc', 15);
      }
    }
    for (const u of this.units) if (u.hp <= 0) {
      this.h.anim.die(u, u.key, u.h, { fromX: u.x + 10, color: `hsl(${this.d.hue} 80% 70%)` });
      // the mob that lands the kill is promoted: enemy units level up during the fight
      let killer = null, kd = 1e9;
      for (const f of this.foes) { const d = Math.abs(f.x - u.x); if (d < kd) { kd = d; killer = f; } }
      if (killer && kd < 140) this.promote(killer);
    }
    this.foes = this.foes.filter((f) => f.hp > 0);
    this.units = this.units.filter((u) => u.hp > 0);

    if (this.fort.hp <= 0) this.end(true);
    else if (this.keep.hp <= 0) this.end(false);
  };
  /* A sapper that reaches your wall: the wall pays, the sapper is gone. It does not duel, so a line that
     only holds the middle of the field cannot stop it - ranged and the keep's own turret can. */
  Battle.prototype.detonate = function (u) {
    const dmg = u.bombDmg || 120;
    this.keep.hp -= dmg; this.keep.hitT = 0.3;
    const wx = this.keep.x + CASTLE_HALF;
    this.h.burst(wx, GROUND - 24, 30, '#fb923c', 300); this.h.burst(wx, GROUND - 24, 14, '#fff7d6', 380);
    this.h.text(wx + 26, GROUND - 96, '-' + Math.round(dmg), '#f87171', 18, 1);
    this.h.shake(9); this.h.flash(0.07);
    u.hp = 0; u.gold = 0;
  };
  /** A melee unit stuck behind a ranged friend trades places with it: the pair keeps its outer edges and gap. */
  Battle.prototype.leapfrog = function (m, r, friends, gap) {
    const s = m.side, mFront = m.x + s * m.w / 2, rBack = r.x - s * r.w / 2;
    const nm = rBack + s * m.w / 2, nr = mFront - s * r.w / 2;
    for (const f of friends) {
      if (f === m || f === r) continue;
      const d1 = Math.abs(f.x - nm) - (f.w + m.w) / 2, d2 = Math.abs(f.x - nr) - (f.w + r.w) / 2;
      if (d1 < gap - 0.5 || d2 < gap - 0.5) return;
    }
    m.x = nm; r.x = nr;
    this.h.burst(m.x, GROUND - m.h / 2, 6, '#fff', 120);
  };
  Battle.prototype.attack = function (u, tgt) {
    if (u.cd > 0) return;
    u.cd = u.rate;
    if (u.bomb) { // a bomber does not duel: it gets one swing, and the swing is a blast
      for (const e of this.units) if (Math.abs(e.x - u.x) < 84) this.hurt(e, u.bomb * (1 + this.t / 240), true, u);
      for (let i = 0; i < 5; i++) this.h.burst(u.x + rand(-46, 46), GROUND - rand(6, 52), 18, '#fb923c', 320);
      this.h.text(u.x, GROUND - u.h - 20, 'BOOM', '#fb923c', 16);
      this.h.shake(9); u.hp = 0; return;
    }
    const { dmg, crit } = this.roll(u);
    if (u.ranged) {
      // a short draw-and-release toward the target, then the missile travels
      this.h.anim.lunge(u, tgt.x, u.y, u.h * 0.07);
      const color = u.side === 1 ? `hsl(${this.d.hue} 95% 70%)` : '#f87171';
      this.h.anim.shoot({ x: u.x + u.side * u.w * 0.35, y: u.y - u.h * 0.62, tgt, style: u.style, color, size: PROJ * (u.splash ? 1.3 : 1), splash: u.splash, speed: u.style === 'arrow' ? 640 : 520,
        onHit: () => { if (tgt.hp > 0) { this.hurt(tgt, dmg, false, u, crit); if (u.splash) this.splash(tgt, dmg * 0.6, u.splash, u.side, u); } } });
    } else {
      this.h.anim.lunge(u, tgt.x, u.y, Math.min(u.h * 0.2, 22));
      this.hurt(tgt, dmg, false, u, crit); if (u.splash) this.splash(tgt, dmg * 0.6, u.splash, u.side, u);
      this.h.burst(tgt.x - u.side * tgt.w * 0.3, tgt.y - tgt.h * 0.5, crit ? 10 : 5, '#fff', crit ? 200 : 120);
    }
  };
  Battle.prototype.attackBase = function (u, base) {
    if (u.cd > 0) return;
    u.cd = u.rate; this.h.anim.lunge(u, base.x, u.y, Math.min(u.h * 0.2, 22));
    // the wall answers: a flash where the blow lands, chips and sparks, and a heave of the whole castle on a big hit
    base.hitT = 0.22; base.chipT = 0.3;
    const dmg = base === this.keep && this.holdT > 0 ? 0 : u.dmg * (u.boss ? 2 : 1) * (u.side === 1 && this.rallyT > 0 ? 1.6 : 1); // a held gate takes nothing
    base.hp -= dmg;
    if (u.side === 1) this.dealt += dmg;
    this.h.text(base.x + rand(-20, 20), GROUND - 170, dmg ? Math.round(dmg).toString() : 'HELD', dmg ? (u.side === 1 ? '#fde68a' : '#f87171') : '#93c5fd', 14, 0.7);
    this.h.burst(base.x - u.side * 30, GROUND - 90, 6, '#fbbf24', 160);
    this.h.burst(base.x - u.side * 34, GROUND - rand(40, 150), u.boss ? 10 : 4, '#d6d3d1', u.boss ? 240 : 150, 420);
    if (dmg > 0) this.h.anim.hit(base, base.x - u.side * 40, GROUND - 100, null, { crit: false });
    if (u.side === -1) this.h.shake(u.boss ? 9 : 4);
  };
  Battle.prototype.splash = function (center, dmg, r, side, from) {
    for (const e of (side === 1 ? this.foes : this.units)) if (e !== center && Math.abs(e.x - center.x) < r) this.hurt(e, dmg, false, from, false, true);
  };
  Battle.prototype.turret = function (base, enemies, side, dt) {
    base.cd -= dt;
    if (base.cd > 0) return;
    const tgt = enemies.find((e) => Math.abs(e.x - base.x) < 230);
    if (!tgt) return;
    base.cd = 1.4;
    this.h.anim.shoot({ x: base.x, y: GROUND - 160, tgt, style: 'arrow', color: side === 1 ? '#93c5fd' : '#fb7185', speed: 620, size: PROJ * 0.9,
      onHit: () => { if (tgt.hp > 0) this.hurt(tgt, base.dmg, false, base); } });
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
  /* ---------- the field: sky, horizon and ground belong to the world, not the engine ---------- */
  function rgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  function seed(i) { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }

  Battle.prototype.drawField = function (ctx) {
    const f = this.field, k = /\/stage\//.test(this.h.bgSrc()) ? 0.45 : 1;
    // sky: the world's own light above the ground line
    if (f.skyA) {
      const sky = ctx.createLinearGradient(0, GROUND - 340, 0, GROUND + 8);
      sky.addColorStop(0, rgba(f.skyA, 0.52)); sky.addColorStop(0.62, rgba(f.skyB, 0.34)); sky.addColorStop(1, rgba(f.skyB, 0.1));
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, GROUND + 8);
    }
    if (!this.drawArch(ctx) && f.motif) this.drawMotif(ctx, f.motif); // a painted backdrop wins over the drawn one
    // ground: a band of the world's own material under the line the armies walk on
    const g = ctx.createLinearGradient(0, GROUND - 60, 0, H);
    if (f.groundA) {
      g.addColorStop(0, rgba(f.groundA, 0)); g.addColorStop(0.34, rgba(f.groundA, 0.85 * k + 0.1)); g.addColorStop(1, rgba(f.groundB, 0.97));
    } else {
      g.addColorStop(0, 'rgba(10,12,20,0)'); g.addColorStop(0.4, `rgba(10,12,20,${0.55 * k})`); g.addColorStop(1, `rgba(10,12,20,${0.9 * k})`);
    }
    ctx.fillStyle = g; ctx.fillRect(0, GROUND - 60, W, H);
    if (f.motif) this.drawGroundTexture(ctx, f.motif, f.groundB || '#0b0d12');
    // the floor drops into shadow in front of the line, so the band reads as ground with depth
    const fg = ctx.createLinearGradient(0, GROUND + 6, 0, H);
    fg.addColorStop(0, 'rgba(4,6,12,0)'); fg.addColorStop(0.45, 'rgba(4,6,12,.34)'); fg.addColorStop(1, 'rgba(4,6,12,.74)');
    ctx.fillStyle = fg; ctx.fillRect(0, GROUND + 6, W, H - GROUND);
    const contact = ctx.createLinearGradient(0, GROUND - 6, 0, GROUND + 26);
    contact.addColorStop(0, 'rgba(4,6,12,.42)'); contact.addColorStop(1, 'rgba(4,6,12,0)');
    ctx.fillStyle = contact; ctx.fillRect(0, GROUND - 6, W, 32);
    ctx.fillStyle = `hsla(${f.castleHue != null ? f.castleHue : this.d.hue}, 30%, 35%, .35)`;
    ctx.fillRect(0, GROUND + 4, W, 3);
  };

  /* A world's backdrop is a painted plate, not geometry: one image of the architecture that belongs behind
     the lane, keyed off its magenta sheet, standing on the ground line behind every unit with a pool of
     shadow under it and its base hazed into the ground band so it never reads as a sticker. A world with no
     plate keeps the drawn motif. */
  Battle.prototype.drawArch = function (ctx) {
    const h = this.h, a = h.aspect('arch');
    if (!a) return false;
    const hh = Math.min(H * 0.58, (W * 0.88) / a), y = GROUND - 6, x = W / 2; // stands on the ground line, base inside the frame
    ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.16); // the shadow the plate casts on the lane
    const sg = ctx.createRadialGradient(0, 0, hh * 0.06, 0, 0, hh * 0.95);
    sg.addColorStop(0, 'rgba(0,0,0,.55)'); sg.addColorStop(0.55, 'rgba(0,0,0,.28)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, 0, hh * 0.95, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    h.sprite('arch', x, y, hh, { shadow: false });
    // knocked back with a soft vignette, never a hard rectangle, so it reads as distance
    const vg = ctx.createRadialGradient(x, y - hh * 0.5, hh * 0.2, x, y - hh * 0.5, hh * 0.95);
    vg.addColorStop(0, 'rgba(10,12,20,.34)'); vg.addColorStop(0.75, 'rgba(10,12,20,.26)'); vg.addColorStop(1, 'rgba(10,12,20,0)');
    ctx.fillStyle = vg; ctx.fillRect(x - hh, y - hh * 1.4, hh * 2, hh * 1.6);
    const fade = ctx.createLinearGradient(0, y - 34, 0, y + 2); // haze at the base
    fade.addColorStop(0, 'rgba(8,10,18,0)'); fade.addColorStop(1, 'rgba(8,10,18,.55)');
    ctx.fillStyle = fade; ctx.fillRect(0, y - 34, W, 36);
    return true;
  };

  Battle.prototype.drawMotif = function (ctx, motif) {
    const y = GROUND + 2;
    ctx.save(); ctx.fillStyle = 'rgba(6,8,12,.55)'; ctx.strokeStyle = 'rgba(6,8,12,.55)';
    if (motif === 'trees') {
      ctx.fillStyle = 'rgba(6,8,12,.42)'; // a distant treeline, behind the fighting line
      for (let i = 0; i < 18; i++) {
        const x = seed(i) * W, hh = 30 + seed(i + 40) * 46, w = hh * 0.32, yy = y - 6;
        ctx.beginPath(); ctx.moveTo(x, yy - hh); ctx.lineTo(x - w, yy); ctx.lineTo(x + w, yy); ctx.fill();
        ctx.fillRect(x - 2, yy - 6, 4, 6);
      }
    } else if (motif === 'graves') {
      for (let i = 0; i < 22; i++) {
        const x = seed(i + 7) * W, hh = 26 + seed(i + 3) * 34, w = 16 + seed(i) * 8;
        if (seed(i + 11) > 0.65) { ctx.fillRect(x - 2, y - hh - 10, 4, hh + 10); ctx.fillRect(x - 10, y - hh + 4, 20, 4); }
        else { ctx.beginPath(); ctx.moveTo(x - w / 2, y); ctx.lineTo(x - w / 2, y - hh + 8); ctx.arc(x, y - hh + 8, w / 2, Math.PI, 0); ctx.lineTo(x + w / 2, y); ctx.fill(); }
      }
    } else if (motif === 'torii') {
      for (let i = 0; i < 3; i++) {
        const x = 140 + seed(i + 5) * (W - 280), hh = 84 + seed(i) * 44, w = hh * 0.6;
        ctx.fillRect(x - w / 2, y - hh, 9, hh); ctx.fillRect(x + w / 2 - 9, y - hh, 9, hh);
        ctx.fillRect(x - w / 2 - 14, y - hh, w + 28, 10); ctx.fillRect(x - w / 2 - 6, y - hh + 34, w + 12, 7);
      }
    } else if (motif === 'columns') {
      /* A temple front standing back from the lane, not blocks standing in it: a colonnade with capitals, an
         entablature and a low pediment over it, in cool stone at low contrast so the units read in front. */
      // It stands back on a terrace a little above the lane floor, so it reads as distance behind the fight.
      const base = y - 46, top = base - 118, n = 6, x0 = W * 0.16, x1 = W * 0.84, gap = (x1 - x0) / (n - 1), w = 16;
      const sg = ctx.createRadialGradient(W * 0.5, base + 14, 20, W * 0.5, base + 14, W * 0.46);
      sg.addColorStop(0, 'rgba(10,14,26,.28)'); sg.addColorStop(1, 'rgba(10,14,26,0)');
      ctx.fillStyle = sg; ctx.fillRect(0, base - 30, W, 80);
      // the steps it stands on
      for (let st = 0; st < 3; st++) { ctx.fillStyle = `rgba(196,206,228,${0.16 - st * 0.035})`; ctx.fillRect(x0 - 46 - st * 8, base - 10 + st * 4, (x1 - x0) + 92 + st * 16, 4); }
      // the colonnade: fluted shafts, a capital above and a base below
      for (let i = 0; i < n; i++) {
        const x = x0 + i * gap;
        const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
        g.addColorStop(0, 'rgba(150,164,192,.30)'); g.addColorStop(0.42, 'rgba(226,234,250,.42)'); g.addColorStop(1, 'rgba(132,146,176,.28)');
        ctx.fillStyle = g; ctx.fillRect(x - w / 2, top, w, base - 10 - top);
        ctx.fillStyle = 'rgba(24,30,46,.22)';
        for (let f = 1; f < 4; f++) ctx.fillRect(x - w / 2 + f * w / 4, top + 5, 1.6, base - 22 - top);
        ctx.fillStyle = 'rgba(232,238,252,.40)';
        ctx.fillRect(x - w / 2 - 6, top - 10, w + 12, 10);   // capital
        ctx.fillRect(x - w / 2 - 5, base - 16, w + 10, 8);   // base
      }
      // entablature and a low pediment, only over the colonnade, with a shadow under the stone
      const ew = (x1 - x0) + 68, ex = x0 - 34;
      const eg = ctx.createLinearGradient(0, top - 34, 0, top - 10);
      eg.addColorStop(0, 'rgba(236,242,254,.26)'); eg.addColorStop(1, 'rgba(150,164,196,.16)');
      ctx.fillStyle = eg; ctx.fillRect(ex, top - 34, ew, 24);
      ctx.fillStyle = 'rgba(12,16,28,.26)'; ctx.fillRect(ex, top - 12, ew, 4);
      const pg = ctx.createLinearGradient(0, top - 76, 0, top - 34);
      pg.addColorStop(0, 'rgba(240,246,255,.30)'); pg.addColorStop(1, 'rgba(160,174,204,.18)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.moveTo(ex + ew * 0.06, top - 34); ctx.lineTo((x0 + x1) / 2, top - 76); ctx.lineTo(ex + ew * 0.94, top - 34); ctx.closePath(); ctx.fill();
    } else if (motif === 'pipes') {
      for (let i = 0; i < 7; i++) { // industrial stacks in clusters, tallest in the middle of each cluster
        const cx = 70 + seed(i + 9) * (W - 140);
        for (let j = 0; j < 3; j++) {
          const x = cx + (j - 1) * (18 + seed(i + j) * 10), hh = (34 + seed(i + j + 3) * 54) * (j === 1 ? 1.7 : 1), w = 9 + seed(i + j + 6) * 6;
          ctx.fillRect(x, y - hh, w, hh);
          ctx.fillRect(x - 4, y - hh - 6, w + 8, 6);
        }
        ctx.fillRect(cx - 34, y - 18, 68, 5);
      }
    }
    ctx.restore();
  };

  Battle.prototype.drawGroundTexture = function (ctx, motif, dark) {
    ctx.save();
    if (motif === 'columns') { // pale marble slabs
      ctx.strokeStyle = 'rgba(220,226,240,.10)'; ctx.lineWidth = 1;
      for (let i = 0; i < 14; i++) { const x = i * W / 13; ctx.beginPath(); ctx.moveTo(x, GROUND + 4); ctx.lineTo(x - 26, H); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(0, GROUND + 46); ctx.lineTo(W, GROUND + 46); ctx.stroke();
    } else if (motif === 'pipes') { // deck plating
      ctx.strokeStyle = 'rgba(150,190,220,.12)'; ctx.lineWidth = 1;
      for (let i = 0; i < 22; i++) { const x = i * W / 21; ctx.beginPath(); ctx.moveTo(x, GROUND + 4); ctx.lineTo(x, H); ctx.stroke(); }
      for (let j = 1; j < 5; j++) { const yy = GROUND + j * 34; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke(); }
    } else if (motif === 'torii') { // raked gravel
      ctx.strokeStyle = 'rgba(240,220,220,.09)'; ctx.lineWidth = 1;
      for (let j = 1; j < 9; j++) { const yy = GROUND + 8 + j * 18; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy + 2); ctx.stroke(); }
    } else if (motif === 'trees') { // grass tufts
      ctx.strokeStyle = 'rgba(120,180,110,.16)'; ctx.lineWidth = 2;
      for (let i = 0; i < 90; i++) { const x = seed(i + 13) * W, yy = GROUND + 10 + seed(i) * 90, hh = 5 + seed(i + 5) * 9;
        ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x - 3, yy - hh); ctx.moveTo(x, yy); ctx.lineTo(x + 3, yy - hh - 2); ctx.stroke(); }
    } else if (motif === 'graves') { // cracked flagstones
      ctx.strokeStyle = 'rgba(180,200,180,.10)'; ctx.lineWidth = 1;
      for (let i = 0; i < 18; i++) { const x = seed(i + 21) * W, yy = GROUND + 12 + seed(i + 8) * 80;
        ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + 14, yy + 10); ctx.lineTo(x + 6, yy + 22); ctx.stroke(); }
    }
    ctx.restore();
  };

  /* The keeps are painted art now, four damage stages each: intact, cracked, badly damaged, ruined.
     Which stage is drawn follows the keep's health, so a wall you are losing looks like a wall you are losing. */
  const STAGE_NAME = ['intact', 'cracked', 'damaged', 'ruined'];
  Battle.prototype.castleArt = function (hp, max, side) {
    const k = Math.max(0, hp / max);
    const stage = k > 0.72 ? 1 : k > 0.46 ? 2 : k > 0.2 ? 3 : 4;
    return 'keep_' + (side === 1 ? 'player_' : 'enemy_') + STAGE_NAME[stage - 1];
  };
  /* The art is a 672x378 canvas whose structure bottom sits on y=369, so drawing its canvas bottom on the
     ground line would float the keep nine canvas pixels up. The offset is carried in art pixels and scaled
     with the art, which keeps the baseline fixed at every size. */
  const KEEP_ART_W = 672, KEEP_ART_H = 378, KEEP_ART_FLOOR = 369;
  /* The painted art is 672x378, so a keep that is 8.5 grid units across stands 4.78u tall: the width is the
     number that was chosen, and the height follows the art rather than a cap that would letterbox it.
     A phone's lane is only about 14.8 units wide, so two 8.5-unit keeps nearly meet and the fight is squeezed
     into the gap. Below the width where the clickers' rail appears (620 of field) the art drops to 6 units,
     which puts the open ground back between the walls. The baseline and the centre do not move either way. */
  const KEEP_ART_WIDE = 8.5, KEEP_ART_WIDE_NARROW = 6, KEEP_RAIL_MIN = 620;
  /* The keeps ship as painted art: four damage stages each, in the world's palette. js/runs/castle.js can
     draw them flat instead, but the drawn version reads as a placeholder next to the painterly backdrop, so
     it stays behind this flag until generated flat art lands and this draw call is pointed at it. */
  const FLAT_KEEP = false;
  Battle.prototype.drawCastle = function (ctx, bs, side, col) {
    if (FLAT_KEEP && window.RunCastle) {
      const x = bs.x, hp = bs.hp, max = bs.max, base = GROUND + 1;
      const k = Math.max(0, hp / max);
      ctx.save();
      const shakeX = bs.hitT > 0 ? Math.sin(this.t * 90) * 3 * bs.hitT : 0;
      ctx.translate(shakeX, 0);
      ctx.translate(x, base); ctx.scale(CASTLE_SCALE, CASTLE_SCALE); ctx.translate(-x, -base);
      window.RunCastle.flat(ctx, { x: x, base: base, w: 110, h: 190, hue: side === 1 ? (col == null ? this.d.hue : col) : 0,
        stage: k > 0.72 ? 1 : k > 0.46 ? 2 : k > 0.2 ? 3 : 4, side: side, enemy: side === -1, t: this.t });
      ctx.restore();
      return;
    }
    /* Both castles stand on the ground line the units stand on. They used to be drawn ten pixels below
       it, which at the smaller 0.42 art height read as the keep sunk and the dark enemy wall sunk further. */
    const x = bs.x, hp = bs.hp, max = bs.max, base = GROUND + 1, gy = GROUND + 1, w = 110, h = 190;
    const art = this.castleArt(hp, max, side);
    /* which keep width this field gets, re-read twice a second rather than every frame */
    if (this.keepWideT == null || this.t - this.keepWideT > 0.5) {
      this.keepWideT = this.t;
      const cw = this.h.canvas ? this.h.canvas.getBoundingClientRect().width : 960;
      this.keepWide = (cw || 960) >= KEEP_RAIL_MIN;
    }
    const keepW = this.keepWide === false ? KEEP_ART_WIDE_NARROW : KEEP_ART_WIDE;
    if (this.h.hasArt(art)) {
      // each world keeps its own palette: the art is neutral stone, so it is rotated toward the world's hue
      const rot = side === 1 ? Math.round(((col == null ? this.d.hue : col) - 36 + 540) % 360 - 180) : 0;
      const tint = (side === 1 ? `hue-rotate(${rot}deg) saturate(${1.05})` : 'saturate(1.1) brightness(0.95)') + (bs.hitT > 0 ? ' brightness(1.45)' : '');
      ctx.save();
      const shakeX = bs.hitT > 0 ? Math.sin(this.t * 90) * 3 * bs.hitT : 0;
      ctx.translate(shakeX, 0);
      // fit the plate to its slot: a ruined wall is painted much wider than an intact one, and the wide
      // stages were the ones being sliced by the frame edge
      /* fitted inside the keep's measured box (art half-width either side, castle height up) rather than to
         the frame width, so a wider or shorter painting never changes the box the lane is laid out on */
      const aArt = this.h.aspect(art) || 1.1;
      const artH = (G.u * keepW) / aArt;
      /* The enemy fortress is the same art as the player keep, so it was also facing right - away from
         the lane, with its gate and its one lit face pointing off the right edge of the frame. Mirroring it
         about its own centre puts its gate toward the fight and gives the two keeps the symmetry the map
         reads as: on a field drawn straight on, the keep on the left shows its right face and the one on
         the right shows its left. Its base does not move: it still stands on the same ground row. */
      this.h.sprite(art, x, gy + artH * (KEEP_ART_H - KEEP_ART_FLOOR) / KEEP_ART_H, artH, { shadow: 'soft' });
      ctx.restore();
      const k = 1 - hp / max;
      // a badly damaged keep smoulders and throws dust off its broken wall
      if (k > 0.3 && Math.random() < 0.5) this.h.burst(x + rand(-artH * 0.28, artH * 0.28), gy - artH * rand(0.15, 0.55), 1, k > 0.6 ? '#f97316' : '#6b7280', 50, -70);
      if (k > 0.65 && Math.random() < 0.35) this.h.burst(x + rand(-artH * 0.22, artH * 0.22), gy - 6, 1, '#a8a29e', 40, -30);
      return;
    }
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

  /* Frame art, where a world has it: f1 standing, f2/f3 the two walking strides, f4 the attack swing.
     A world without frame art asks for the same keys and the sprite loader falls back to its single frame,
     so adding art for one world changes nothing in the others. */
  Battle.prototype.unitFrame = function (u) {
    const s = this.h.anim.st(u), t = this.h.t;
    if (t - s.lungeAt < 0.3) return u.key + '_f4';
    if (s.moving) return u.key + '_f' + ((Math.floor(t * 7 + s.seed) % 2) ? '2' : '3');
    return u.key + '_f1';
  };
  /* Rank marks for a levelled line: bronze at tier 2, gold at tier 3. The main read is the aura, because
     it is the only thing that survives the phone's scale - at 390 the whole field is 382 screen px, so a
     body is about 25px tall and a detail drawn on it disappears. A levelled unit carries a metal halo
     behind the body (the way an upgraded weapon glows in the games this one borrows from) and stands on a
     thin ring in the same metal. Both are drawn before the sprite, so they sit behind and under the body. */
  const RANK = ['#c98b3f', '#c98b3f', '#ffcf4d']; // bronze at tier 2, gold at tier 3
  Battle.prototype.drawRank = function (u, tier) {
    const ctx = this.h.ctx, col = RANK[Math.min(tier, 3) - 1];
    const cy = u.y - u.h * 0.5, r = u.h * 0.6;
    ctx.save();
    /* a tight halo hugging the body rather than a blob behind it: it keeps the metal reading as metal
       instead of washing out to white on a bright wall */
    const pulse = 0.85 + 0.15 * Math.sin(this.t * 4 + u.x * 0.04);
    const g = ctx.createRadialGradient(u.x, cy, r * 0.35, u.x, cy, r);
    g.addColorStop(0, rgba(col, 0.30 * pulse));
    g.addColorStop(0.7, rgba(col, 0.12 * pulse));
    g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(u.x, cy, r * 0.7, r, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col; ctx.globalAlpha = 0.95; ctx.lineWidth = Math.max(1.8, 2.6 * ACT);
    ctx.beginPath(); ctx.ellipse(u.x, u.y - 1, u.w * 0.5, Math.max(2.5, u.w * 0.16), 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  };

  Battle.prototype.draw = function (ctx) {
    const h = this.h;
    h.drawBg(0.5, true, 2.5);
    this.drawField(ctx);
    this.drawCastle(ctx, this.keep, 1, this.field.castleHue != null ? this.field.castleHue : this.d.hue);
    this.drawCastle(ctx, this.fort, -1, 0);
    if (this.line != null) { // where the armies meet, with the half of the field it favours tinted
      ctx.fillStyle = this.line > W / 2 ? 'rgba(250,204,21,.55)' : 'rgba(248,113,113,.55)';
      ctx.beginPath(); ctx.moveTo(this.line, GROUND + 10); ctx.lineTo(this.line - 7, GROUND + 22); ctx.lineTo(this.line + 7, GROUND + 22); ctx.fill();
    }
    if (this.holdT > 0) { // a held gate rings blue, so you can see the keep is protected
      const k = this.keep, p = 0.5 + 0.5 * Math.sin(this.t * 8), cy = GROUND - 100;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(k.x, cy, 20, k.x, cy, 130);
      g.addColorStop(0, `rgba(147,197,253,${0.10 + 0.10 * p})`); g.addColorStop(1, 'rgba(147,197,253,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(k.x, cy, 110, 130, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(147,197,253,${0.45 + 0.35 * p})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(k.x, cy, 100 + 6 * p, 118 + 6 * p, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      h.label('HELD ' + Math.ceil(this.holdT) + 's', k.x, GROUND - 250, 14, '#bfdbfe', 'center');
    }
    for (const f of this.foes) if (f.kind === 'banner' && f.hp > 0) { // the aura it projects is drawn, so you can see who it hardens
      const cy = GROUND - 6;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(f.x, cy, 10, f.x, cy, BANNER_R);
      g.addColorStop(0, 'rgba(251,146,60,.20)'); g.addColorStop(0.7, 'rgba(251,146,60,.08)'); g.addColorStop(1, 'rgba(251,146,60,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(f.x, cy, BANNER_R, 34, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(251,146,60,${0.35 + 0.15 * Math.sin(this.t * 4)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(f.x, cy, BANNER_R, 34, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    const all = this.units.concat(this.foes).sort((a, b) => a.y - b.y);
    for (const u of all) {
      const tier = u.tier == null ? 1 : this.unitTier(u.tier);
      const look = { glow: u.boss ? 'rgba(255,60,60,.8)' : 'rgba(0,0,0,.85)', glowSize: u.boss ? 30 : 10 };
      /* What a bought tier does to the look. A tint alone was invisible: at 390 the whole field is 382
         screen px wide, so a 7% brightness step on a 25px body is nothing. The tier now changes the two
         things that survive that scale - the body's size and its metal - and puts a rank plate under the
         feet, so a levelled line reads as levelled from across the lane. */
      if (tier === 2) { look.tint = 'saturate(1.4) sepia(.45) hue-rotate(-18deg) brightness(1.05)'; look.glow = 'rgba(201,139,63,.9)'; look.glowSize = 20; }
      else if (tier === 3) { look.tint = 'saturate(1.6) sepia(.75) hue-rotate(-22deg) brightness(1.12)'; look.glow = 'rgba(255,207,77,1)'; look.glowSize = 32; }
      if (u.side === 1 && tier > 1) this.drawRank(u, tier);
      h.anim.sprite(this.unitFrame(u), u, u.x, u.y, u.h * (tier === 3 ? 1.18 : tier === 2 ? 1.08 : 1), look);
      // abilities read on the units themselves: a chilled enemy turns blue, a rallied line glows gold
      if (u.side === 1 && this.rallyT > 0) {
        const cy = u.y - u.h * 0.45, r = u.h * 0.8;
        const g = ctx.createRadialGradient(u.x, cy, r * 0.15, u.x, cy, r);
        g.addColorStop(0, `rgba(251,191,36,${0.26 + 0.1 * Math.sin(this.t * 9)})`); g.addColorStop(1, 'rgba(251,191,36,0)');
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(u.x, cy, u.w * 0.72, u.h * 0.66, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      if (u.side === -1 && this.frostT > 0) {
        const cy = u.y - u.h * 0.45, r = u.h * 0.8;
        const g = ctx.createRadialGradient(u.x, cy, r * 0.2, u.x, cy, r);
        g.addColorStop(0, 'rgba(125,211,252,.30)'); g.addColorStop(1, 'rgba(125,211,252,0)');
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(u.x, cy, u.w * 0.72, u.h * 0.66, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      const bw = Math.max(18, Math.round(40 * ACT));
      if (u.hp < u.max) h.anim.bar(u, u.x - bw / 2, u.y - u.h - Math.round(8 * ACT), bw, Math.max(3, Math.round(4 * ACT)), u.hp / u.max, u.side === 1 ? '#22c55e' : '#ef4444');
      if (u.tag) h.label(u.tag, u.x, u.y - u.h - Math.round(20 * ACT), Math.max(10, Math.round(13 * ACT)), '#e2e8f0', 'center');
      if (u.side === 1 && u.lv > 0) { // your line wears its own level
        const cy = u.y - u.h * 0.45, r = u.h * 0.72;
        const g = ctx.createRadialGradient(u.x, cy, r * 0.2, u.x, cy, r);
        g.addColorStop(0, `rgba(52,211,153,${0.20 + 0.05 * Math.min(5, u.lv)})`); g.addColorStop(1, 'rgba(52,211,153,0)');
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(u.x, cy, u.w * 0.72, u.h * 0.66, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        h.label('Lv ' + u.lv, u.x, u.y - u.h - Math.round((u.tag ? 34 : 20) * ACT), Math.max(9, Math.round(12 * ACT)), '#6ee7b7', 'center');
      }
      if (u.rank > 1) { // a promoted mob wears its numeral and a purple aura
        const cy = u.y - u.h * 0.45, r = u.h * 0.78;
        const g = ctx.createRadialGradient(u.x, cy, r * 0.2, u.x, cy, r);
        g.addColorStop(0, 'rgba(240,171,252,.30)'); g.addColorStop(1, 'rgba(240,171,252,0)');
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(u.x, cy, u.w * 0.75, u.h * 0.68, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        h.label(['', 'I', 'II', 'III', 'IV', 'V'][u.rank], u.x, u.y - u.h - Math.round(36 * ACT), Math.max(10, Math.round(15 * ACT)), '#f0abfc', 'center');
      }
      if (u.boss && u.windup > 0) { // the slam is readable before it lands, not after
        const r = 155, p = u.windup;
        ctx.save();
        ctx.fillStyle = `rgba(248,113,113,${0.18 + 0.30 * p})`;
        ctx.beginPath(); ctx.ellipse(u.x, GROUND - 6, r, 30, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(255,240,240,${0.5 + 0.5 * p})`; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.ellipse(u.x, GROUND - 6, r * (0.35 + 0.65 * p), 30 * (0.35 + 0.65 * p), 0, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = `rgba(255,90,90,${0.20 + 0.25 * p})`; ctx.fillRect(u.x - r, GROUND - 70, r * 2, 64);
        ctx.restore();
        h.label('SLAM', u.x, GROUND - 44, 15, '#fecaca', 'center');
      }
      if (u.shield > 0) { // the shield reads as a ring you can see the burst break
        ctx.save(); ctx.strokeStyle = 'rgba(147,197,253,.85)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(u.x, u.y - u.h * 0.5, u.w * 0.72, u.h * 0.62, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      }
      if (u.fly) { // a shadow on the ground so it reads as airborne
        ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath();
        ctx.ellipse(u.x, u.y - 3, u.w * 0.5, Math.max(4, 6 * ACT), 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
    }
    // HUD
    /* On a tall phone field the two wall bars stack on the left instead of sitting at either end, because the
       speed and pause buttons own the top right corner and used to slice the fortress bar in half. */
    const barW = NARROW ? W - 300 : 300, barY = NARROW ? 10 : 16, barH = NARROW ? 24 : 17;
    h.anim.bar(this.keep, NARROW ? 16 : 20, barY, barW, barH, this.keep.hp / this.keep.max, '#16a34a', '#4ade80', `Your keep ${Math.max(0, Math.round(this.keep.hp))} / ${Math.round(this.keep.max)}`);
    h.anim.bar(this.fort, NARROW ? 16 : W - 440, NARROW ? barY + 28 : 16, barW, barH, this.fort.hp / this.fort.max, '#dc2626', '#f97316', `Enemy fortress ${Math.max(0, Math.round(this.fort.hp))}`);
    const pillY = NARROW ? 70 : 44;
    let x = NARROW ? 16 : 20;
    x += h.pill(`${Math.floor(this.gold)}  (+${Math.round(this.income)}/s)`, x, pillY, '#fde68a') + 8;
    x += h.pill(`⚔️ ${this.kills} slain`, x, pillY) + 8;
    x += h.pill(`⏱ ${Math.floor(this.t)}s · Lv ${this.lvl}`, x, pillY) + 8;
    if (this.surgeEvT > 0) h.pill(`⚠️ SURGE ${Math.ceil(this.surgeEvT)}s`, x, pillY, '#f87171');
    else if (this.rushEvT > 0) h.pill(`💰 RUSH ${Math.ceil(this.rushEvT)}s`, x, pillY, '#fde68a');
    if (this.aiming >= 0) {
      const p = h.pointer, a = ABILITIES[this.aiming];
      ctx.strokeStyle = a.tint; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
      ctx.strokeRect(p.x - 150, GROUND - 150, 300, 170); ctx.setLineDash([]);
      h.label('Click to cast ' + a.name, p.x, GROUND - 165, 14, a.tint, 'center');
    }
    if (this.t < 6) h.hint('Deploy units with the cards below (keys 1–6) →', 200, 110, 15, '#e5e7eb');
  };

  window.RunEngines.battle = {
    label: 'Lane Battle', icon: '⚔️',
    goal: (d) => `Deploy your army down the lane and destroy the enemy fortress before ${d.boss}'s forces break your keep.`,
    controls: ['<kbd>1</kbd>–<kbd>6</kbd> deploy units', '<kbd>Shift</kbd>+<kbd>1</kbd>–<kbd>6</kbd> upgrade that unit line', '<kbd>I</kbd> raise income', '<kbd>D</kbd> drill troops', '<kbd>K</kbd> fortify keep', '<kbd>Q</kbd> meteor, then click the lane', '<kbd>W</kbd> rally · <kbd>E</kbd> frost · <kbd>R</kbd> mend', '<kbd>G</kbd> hold the gate · <kbd>Y</kbd> repair walls (keep under 60%)', '<kbd>P</kbd> pause'],
    meta: (G) => [
      { k: 'gold', name: 'War Chest', icon: '💰', desc: '+40 starting gold', base: 120, max: Infinity },
      { k: 'arms', name: 'Forge ' + G[1] + 's', icon: G[2], desc: '+8% unit damage and HP', base: 200, max: Infinity },
      { k: 'fort', name: 'Fortify Keep', icon: '🏰', desc: '+15% keep HP and archer damage', base: 150, max: Infinity },
      { k: 'tactics', name: 'Battle Tactics', icon: '📜', desc: '+10% income, ultimate recharges faster', base: 250, max: Infinity }
    ],
    create: (host, o) => new Battle(host, o)
  };
})();
