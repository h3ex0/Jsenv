/* Realm Hub engine — shared economy for all 30 games. */
(function () {
  'use strict';
  const SAVE_KEY = 'realmhub.save.v1';
  const OFFLINE_RATE = 0.5;
  const OFFLINE_CAP = 8 * 3600;
  const PRESTIGE_DIV = 2e6;
  const SUFFIX = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

  function fmt(n) {
    if (!isFinite(n)) return '∞';
    if (n < 0) return '-' + fmt(-n);
    if (n < 100) return (Math.floor(n * 10) / 10).toFixed(n < 10 && n % 1 ? 1 : 0);
    if (n < 1e3) return Math.floor(n).toString();
    const e = Math.floor(Math.log10(n) / 3);
    if (e >= SUFFIX.length) return n.toExponential(2).replace('+', '');
    const v = n / Math.pow(1000, e);
    return (v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.floor(v)) + SUFFIX[e];
  }

  function fmtTime(s) {
    s = Math.floor(s);
    if (s < 60) return s + 's';
    if (s < 3600) return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
    return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';
  }

  /* ---------- build game definitions ---------- */
  const DEFS = window.GAMES.map((d, idx) => {
    const growth = 1.14 + (idx % 5) * 0.005;
    const gens = d.gens.map((s, i) => {
      const sp = s.indexOf(' ');
      return {
        icon: s.slice(0, sp), name: s.slice(sp + 1),
        cost: 15 * Math.pow(11, i), prod: 0.3 * Math.pow(7.5, i), growth
      };
    });
    const ups = [];
    gens.forEach((g, i) => {
      ups.push({ id: 'g' + i, icon: g.icon, name: d.adj + ' ' + g.name, desc: g.name + ' output ×3', cost: g.cost * 75, type: 'gen', i, mult: 3 });
    });
    [[300, 2], [3e4, 3], [3e6, 5]].forEach(([c, m], k) => {
      ups.push({ id: 'c' + k, icon: d.clickIcon, name: d.click + ' Mastery ' + 'I'.repeat(k + 1), desc: 'Click power ×' + m, cost: c, type: 'click', mult: m });
    });
    [[5e3, 1.5], [5e6, 2], [5e9, 3]].forEach(([c, m], k) => {
      ups.push({ id: 'p' + k, icon: '📜', name: d.perks[k], desc: 'All production ×' + m, cost: c, type: 'global', mult: m });
    });
    ups.sort((a, b) => a.cost - b.cost);
    return Object.assign({}, d, { idx, gens, ups });
  });
  const BY_ID = Object.fromEntries(DEFS.map((d) => [d.id, d]));

  /* ---------- state ---------- */
  function freshState() {
    return { cur: 0, run: 0, total: 0, gens: [0, 0, 0, 0, 0, 0], ups: {}, pts: 0, resets: 0,
      clicks: 0, bosses: 0, boostMult: 1, boostUntil: 0, started: Date.now(), played: 0 };
  }
  let S = { games: {}, last: Date.now(), favs: {} };

  function st(id) {
    if (!S.games[id]) S.games[id] = freshState();
    return S.games[id];
  }

  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) S = Object.assign(S, JSON.parse(raw));
    } catch (e) { console.warn('save load failed', e); }
    DEFS.forEach((d) => {
      const s = st(d.id);
      const base = freshState();
      for (const k in base) if (s[k] === undefined) s[k] = base[k];
    });
    // offline progress
    const away = Math.min(OFFLINE_CAP, (Date.now() - (S.last || Date.now())) / 1000);
    const earned = {};
    if (away > 10) {
      DEFS.forEach((d) => {
        const r = rate(d.id, true) * away * OFFLINE_RATE;
        if (r > 0) { earn(d.id, r); earned[d.id] = r; }
      });
    }
    S.last = Date.now();
    return { away, earned };
  }

  function save() {
    S.last = Date.now();
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* quota */ }
  }

  function exportSave() { save(); return btoa(unescape(encodeURIComponent(JSON.stringify(S)))); }
  function importSave(str) {
    const obj = JSON.parse(decodeURIComponent(escape(atob(str.trim()))));
    if (!obj || typeof obj.games !== 'object') throw new Error('Invalid save');
    localStorage.setItem(SAVE_KEY, JSON.stringify(obj));
  }
  function wipe() { localStorage.removeItem(SAVE_KEY); S = { games: {}, last: Date.now(), favs: {} }; }

  /* ---------- season (time-based, shared) ---------- */
  const SEASONS = [
    { name: 'Dawn', icon: '🌅', desc: 'Tiers 1, 3, 5 produce ×2' },
    { name: 'Dusk', icon: '🌆', desc: 'Tiers 2, 4, 6 produce ×2' },
    { name: 'Eclipse', icon: '🌑', desc: 'Clicks ×3, all production ×1.25' }
  ];
  const SEASON_LEN = 45000;
  function season(now) {
    now = now || Date.now();
    const i = Math.floor(now / SEASON_LEN) % 3;
    return Object.assign({ i, left: (SEASON_LEN - (now % SEASON_LEN)) / 1000 }, SEASONS[i]);
  }

  /* ---------- math ---------- */
  function genMult(d, s, i, noBoost) {
    let m = s.ups['g' + i] ? 3 : 1;
    m *= Math.pow(2, Math.floor(s.gens[i] / 25)); // milestones
    if (d.twist === 'season' && !noBoost) {
      const se = season();
      if ((se.i === 0 && i % 2 === 0) || (se.i === 1 && i % 2 === 1)) m *= 2;
    }
    return m;
  }

  function globalMult(d, s, noBoost) {
    let m = 1 + 0.1 * s.pts;
    if (window.Combat) m *= window.Combat.prodMult(d.id);
    for (let k = 0; k < 3; k++) if (s.ups['p' + k]) m *= d.ups.find((u) => u.id === 'p' + k).mult;
    if (!noBoost) {
      if (s.boostUntil > Date.now()) m *= s.boostMult;
      if (d.twist === 'season' && season().i === 2) m *= 1.25;
    }
    return m;
  }

  function genRate(id, i, noBoost) {
    const d = BY_ID[id], s = st(id);
    return s.gens[i] * d.gens[i].prod * genMult(d, s, i, noBoost) * globalMult(d, s, noBoost);
  }

  function rate(id, noBoost) {
    let r = 0;
    for (let i = 0; i < 6; i++) r += genRate(id, i, noBoost);
    return r;
  }

  function clickValue(id) {
    const d = BY_ID[id], s = st(id);
    let m = 1;
    for (let k = 0; k < 3; k++) if (s.ups['c' + k]) m *= d.ups.find((u) => u.id === 'c' + k).mult;
    let v = m * (1 + 0.03 * rate(id, true)) * (1 + 0.1 * s.pts);
    if (d.twist === 'season' && season().i === 2) v *= 3;
    if (s.boostUntil > Date.now()) v *= s.boostMult;
    return v;
  }

  function costOf(id, i, n) {
    const g = BY_ID[id].gens[i], owned = st(id).gens[i];
    const r = g.growth;
    return g.cost * Math.pow(r, owned) * (Math.pow(r, n) - 1) / (r - 1);
  }

  function maxBuy(id, i) {
    const g = BY_ID[id].gens[i], s = st(id);
    const r = g.growth;
    const base = g.cost * Math.pow(r, s.gens[i]);
    return Math.max(0, Math.floor(Math.log(s.cur * (r - 1) / base + 1) / Math.log(r)));
  }

  function earn(id, amt) {
    const s = st(id);
    s.cur += amt; s.run += amt; s.total += amt;
  }

  function buyGen(id, i, n) {
    const s = st(id);
    if (n === 'max') n = maxBuy(id, i);
    if (n <= 0) return false;
    const c = costOf(id, i, n);
    if (c > s.cur) return false;
    s.cur -= c; s.gens[i] += n;
    return true;
  }

  function buyUp(id, uid) {
    const d = BY_ID[id], s = st(id);
    const u = d.ups.find((x) => x.id === uid);
    if (!u || s.ups[uid] || s.cur < u.cost) return false;
    s.cur -= u.cost; s.ups[uid] = true;
    return true;
  }

  function prestigeGain(id) { return Math.floor(Math.sqrt(st(id).run / PRESTIGE_DIV)); }

  function prestige(id) {
    const s = st(id), g = prestigeGain(id);
    if (g < 1) return false;
    const keep = { cb: s.cb, runs: s.runs, pts: s.pts + g, resets: s.resets + 1, total: s.total, clicks: s.clicks, bosses: s.bosses, started: s.started, played: s.played };
    S.games[id] = Object.assign(freshState(), keep);
    return true;
  }

  function click(id) {
    const s = st(id);
    s.clicks++;
    return clickValue(id);
  }

  function tick(dt) {
    for (const d of DEFS) {
      const r = rate(d.id);
      if (r > 0) earn(d.id, r * dt);
    }
    S.last = Date.now();
  }

  function level(id) {
    // a "character level" derived from lifetime earnings + prestige
    const s = st(id);
    return Math.max(1, Math.floor(Math.log10(s.total + 1) * 4) + s.pts);
  }

  window.Engine = {
    DEFS, BY_ID, SEASONS, fmt, fmtTime, st, load, save, exportSave, importSave, wipe, season,
    rate, genRate, genMult, globalMult, clickValue, costOf, maxBuy, earn, buyGen, buyUp,
    prestigeGain, prestige, click, tick, level, PRESTIGE_DIV,
    get state() { return S; }
  };
})();
