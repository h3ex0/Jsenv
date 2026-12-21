/* Instrumented balance probe for the tower-defense engine: same player models as tools/bal2.mjs, plus the
   breaches by kind and the lives lost per wave, and a window.__tdTune override so knobs can be swept without
   editing the engine.

   usage: node probe.mjs <base> <world> <policy> <level> <count> [maxT] ['{"LATE_RAMP":1.12}']        */
import { launch, evalJs, sleep } from './cdp.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8000/';
const world = process.argv[3] || 'elvencanopy';
const policy = process.argv[4] || 'competent';
const level = +(process.argv[5] || 1);
const count = +(process.argv[6] || 2);
const maxT = +(process.argv[7] || 4000);
const tune = JSON.parse(process.argv[8] || '{}');

const c = await launch();
await c.send('Runtime.enable'); await c.send('Page.enable');
await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
if (Object.keys(tune).length) await c.send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__tdTune=' + JSON.stringify(tune) + ';' });
await c.send('Page.navigate', { url: base + '?grid=1#/g/' + world });
await sleep(1600);
await evalJs(c, 'localStorage.clear(); 1');
await c.send('Page.navigate', { url: base + '?grid=1#/g/' + world });
await sleep(1800);

const out = await evalJs(c, `(() => {
  const E = window.Engine, H = window.__H, W = '${world}';
  const dt = 1 / 60;
  const TDM = {
    competent: { plan: [0, 0, 1, 2, 0, 1, 3, 3, 4, 5], upCap: 20, early: true, oc: true, repair: true, combine: true },
    noUpgrade: { plan: [0, 0, 1, 2, 0, 1, 3, 3, 4, 5], upCap: 1, early: false, oc: false, repair: true, combine: false },
    mono:      { plan: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], upCap: 20, early: true, oc: true, repair: true, combine: true },
    mixed:     { plan: [0, 1, 2, 3, 4, 5, 0, 1, 3, 2], upCap: 20, early: true, oc: true, repair: true, combine: true }
  };
  const rows = [];
  for (let i = 0; i < ${count}; i++) {
    const seed = 1 + i;
    let S = (seed * 2654435761) >>> 0 || 7;
    Math.random = () => { S = (S * 1664525 + 1013904223) >>> 0; return S / 4294967296; };
    const st = E.st(W); st.pts = 0;
    st.runs = { best: 0, plays: 0, wins: 0, level: ${level}, maxLevel: 9, meta: {}, last: null };
    E.save();
    H.start();
    const g = H.inst;
    const T = TDM['${policy}'];
    const spots = [];
    for (let r = 1; r < 9; r++) for (let cc = 0; cc < 16; cc++) {
      if (!g.buildable(cc, r)) continue;
      let cover = 0;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        const c2 = cc + dc, r2 = r + dr;
        if (c2 < 0 || c2 > 15 || r2 < 1 || r2 > 8) continue;
        if (!g.buildable(c2, r2)) cover++;
      }
      spots.push({ c: cc, r: r, cover: cover });
    }
    spots.sort((a, b) => b.cover - a.cover);
    const build = (typeIdx, spotIdx) => {
      const sp = spots[spotIdx % spots.length];
      if (!sp || !g.unlocked(typeIdx) || g.gold < 50) return false;
      g.place = typeIdx;
      const before = g.towers.length;
      g.pointer('down', sp.c * 60 + 30, sp.r * 60 + 30, {});
      g.place = null;
      return g.towers.length > before;
    };
    let nextAct = 0, built = 0, lastWave = 0, guard = 0, abCasts = 0, upBuys = 0, repairs = 0;
    const waves = [];
    const leakDelta = (a, b) => { const o = {}; for (const k in b) { const d = b[k] - (a[k] || 0); if (d) o[k] = d; } return o; };
    let leakAtWave = {};
    while (!g.over && g.t < ${maxT} && guard++ < 900000) {
      if (g.wave !== lastWave) {
        waves.push([g.wave, +g.t.toFixed(1), g.livesNow(), g.towers.length, g.kills, leakDelta(leakAtWave, g.leaks)]);
        leakAtWave = Object.assign({}, g.leaks);
        lastWave = g.wave;
      }
      if (g.t >= nextAct) {
        nextAct = g.t + 0.5;
        if (built < T.plan.length) { if (build(T.plan[built], built)) built++; }
        else {
          const cand = g.towers.filter((t) => t.lv < T.upCap).sort((a, b) => g.upCost(a) - g.upCost(b))[0];
          if (cand && g.gold >= g.upCost(cand) + 40) { g.sel = cand; g.upgrade(); g.sel = null; upBuys++; }
        }
        if (T.combine) { const p = g.towers.find((t) => g.partner(t)); if (p && g.gold > 200) { g.sel = p; g.combine(); g.sel = null; } }
        if ((T.early || g.wave === 0) && g.breakT > 0 && g.foes.length <= 2 && g.queue.length === 0) g.startWave();
        if (T.oc && g.ocCd === 0 && g.foes.length >= 7) { g.overcharge(); abCasts++; }
        if (T.repair && g.castle.hp < g.castle.max * 0.5 && g.gold >= g.repairCost() + 60) { const b4 = g.castle.hp; g.repair(); if (g.castle.hp > b4) repairs++; }
      }
      g.update(dt);
    }
    rows.push({ policy: '${policy}', seed: seed, level: ${level}, win: g.wave >= 30 && g.castle.hp > 0 && g.over,
      wave: g.wave, t: +g.t.toFixed(1), lives: g.livesNow(), maxLives: g.maxLives, patches: g.castle.patches,
      kills: g.kills, gold: Math.round(g.gold), towers: g.towers.map((t) => [t.type, t.lv]), upBuys: upBuys,
      abCasts: abCasts, repairs: repairs, leaks: g.leaks, waves: waves });
  }
  return JSON.stringify(rows);
})()`);

const rows = typeof out === 'string' ? JSON.parse(out) : out;
for (const r of rows) console.log(JSON.stringify(r));
c.close();
