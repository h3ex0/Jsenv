/* Batch balance harness: drives the live engines through a player model, many seeds in one page.

   usage: node bal2.mjs <base> <world> <lane|td> <policy> <level> <count> [maxT]
   prints one JSON object per line                                              */
import { launch, evalJs, sleep } from './cdp.mjs';

const base = process.argv[2] || 'https://h3ex0.github.io/Jsenv/';
const world = process.argv[3] || 'eldoria';
const mode = process.argv[4] || 'lane';
const policy = process.argv[5] || 'average';
const level = +(process.argv[6] || 1);
const count = +(process.argv[7] || 4);
const maxT = +(process.argv[8] || (mode === 'td' ? 4000 : 400));

const c = await launch();
await c.send('Runtime.enable'); await c.send('Page.enable');
await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await c.send('Page.navigate', { url: base + '?grid=1#/g/' + world });
await sleep(1600);
await evalJs(c, 'localStorage.clear(); 1');
await c.send('Page.navigate', { url: base + '?grid=1#/g/' + world });
await sleep(1800);

const out = await evalJs(c, `(() => {
  const E = window.Engine, H = window.__H, W = '${world}';
  const dt = 1 / 60;
  const P = { policy: '${policy}', maxT: ${maxT} };
  const rows = [];

  const LANE = {
    slow:    { react: 2.2, income: false, up: false, ab: false, pick: (q) => { for (const t of [5,4,3,2,1,0]) if (q.unlocked(t) && q.gold >= q.costOf(t)) return t; return -1; } },
    average: { react: 1.1, income: true, up: false, ab: true,  pick: (q) => { for (const t of [5,4,3,2,1,0]) if (q.unlocked(t) && q.gold >= q.costOf(t)) return t; return -1; } },
    fast:    { react: 0.55, income: true, up: true, ab: true, pick: (q) => { for (const t of [5,4,3,2,1,0]) if (q.unlocked(t) && q.gold >= q.costOf(t)) return t; return -1; } },
    cheap:   { react: 0.9, income: false, up: false, ab: false, pick: (q) => (q.unlocked(0) && q.gold >= q.costOf(0)) ? 0 : -1 },
    saver:   { react: 1.1, income: true, up: false, ab: true, save: 3, pick: (q) => { for (const t of [5,4,3,2,1,0]) if (q.unlocked(t) && q.gold >= q.costOf(t)) return t; return -1; } },
    noup:    { react: 0.55, income: false, up: false, ab: false, pick: (q) => { for (const t of [5,4,3,2,1,0]) if (q.unlocked(t) && q.gold >= q.costOf(t)) return t; return -1; } }
  };
  const TDM = {
    competent: { plan: [0, 0, 1, 2, 0, 1, 3, 3, 4, 5], upCap: 20, early: true, oc: true, repair: true, combine: true },
    noUpgrade: { plan: [0, 0, 1, 2, 0, 1, 3, 3, 4, 5], upCap: 1, early: false, oc: false, repair: true, combine: false },
    mono:      { plan: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], upCap: 20, early: true, oc: true, repair: true, combine: true }
  };

  for (let i = 0; i < ${count}; i++) {
    const seed = 1 + i;
    let S = (seed * 2654435761) >>> 0 || 7;
    Math.random = () => { S = (S * 1664525 + 1013904223) >>> 0; return S / 4294967296; };
    const st = E.st(W); st.pts = 0;
    st.runs = { best: 0, plays: 0, wins: 0, level: ${level}, maxLevel: 9, meta: {}, last: null };
    E.save();
    H.start();
    const g = H.inst;
    const S2 = { upBuys: 0, abCasts: 0, deploys: {}, firstLoss: null, samples: [], waves: [] };
    let guard = 0;

    if ('${mode}' === 'lane') {
      const L = LANE[P.policy];
      /* an average player is not a metronome: each run is a little quicker or slower on the button, and most runs
         have one stretch where they are distracted. This is what makes a win rate a rate instead of a yes/no. */
      const jitter = 0.75 + 0.5 * Math.random();
      const slipAt = Math.random() < 0.35 ? 25 + Math.random() * 95 : 1e9;
      let nextAct = 0, nextSample = 0;
      while (!g.over && g.t < P.maxT && guard++ < 400000) {
        if (g.t >= nextAct) {
          nextAct = g.t + L.react * jitter;
          const wantInc = L.save ? (g.incLv < L.save && g.t < 130) : (g.gold >= g.incCost() + 180 && g.t < 150);
          if (L.income && wantInc && g.gold >= g.incCost() + (L.save ? 0 : 180)) { g.raiseIncome(); S2.upBuys++; }
          if (L.up) for (const t of [1, 4, 2, 0]) {
            if (g.unlocked(t) && (g.ulvl[t] || 0) < 6 && g.gold >= g.upCost(t) + 260) { g.upgradeUnit(t); S2.upBuys++; break; }
          }
          const holding = (L.save && g.incLv < L.save && g.t < 45) || (g.t > slipAt && g.t < slipAt + 7);
          const pick = holding ? -1 : L.pick(g);
          if (pick >= 0) { g.deploy(pick); S2.deploys[pick] = (S2.deploys[pick] || 0) + 1; }
        }
        if (L.ab) {
          const foes = g.foes.length, mine = g.units.length;
          if (g.ready(0) && foes >= 5) { g.castAbility(0, g.foes[Math.floor(g.foes.length / 2)].x); S2.abCasts++; }
          else if (g.ready(1) && mine >= 4 && foes >= 3) { g.castAbility(1); S2.abCasts++; }
          else if (g.ready(2) && foes >= 4) { g.castAbility(2); S2.abCasts++; }
          else if (g.ready(3) && (g.keep.hp < g.keep.max * 0.75 || mine < 3)) { g.castAbility(3); S2.abCasts++; }
        }
        g.update(dt);
        if (H.updateFx) H.updateFx(dt); // missiles land in the anim system, not the engine
        if (S2.firstLoss == null && g.keep.hp < g.keep.max) S2.firstLoss = +g.t.toFixed(1);
        if (g.t >= nextSample) {
          nextSample = g.t + 15;
          S2.samples.push([Math.round(g.t), Math.round(g.keep.hp / g.keep.max * 100), Math.round(g.fort.hp / g.fort.max * 100), g.units.length, g.foes.length, g.waveN]);
        }
      }
      rows.push({ mode: 'lane', policy: P.policy, seed: seed, level: ${level}, win: g.fort.hp <= 0, t: +g.t.toFixed(1),
        keep: Math.round(g.keep.hp / g.keep.max * 100), fort: Math.round(g.fort.hp / g.fort.max * 100),
        kills: g.kills, wave: g.waveN, gold: Math.round(g.gold), incLv: g.incLv, upBuys: S2.upBuys, abCasts: S2.abCasts,
        deploys: S2.deploys, firstLoss: S2.firstLoss, samples: S2.samples,
        end: { units: g.units.length, foes: g.foes.length, front: Math.round(Math.max(0, ...g.units.map((u) => u.x))), fortX: Math.round(g.fort.x) } });
    } else {
      const T = TDM[P.policy];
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
      let nextAct = 0, built = 0, lastWave = 0;
      while (!g.over && g.t < P.maxT && guard++ < 900000) {
        if (g.wave !== lastWave) { S2.waves.push([g.wave, +g.t.toFixed(1), g.livesNow(), g.towers.length, g.kills]); lastWave = g.wave; }
        if (g.t >= nextAct) {
          nextAct = g.t + 0.5;
          if (built < T.plan.length) { if (build(T.plan[built], built)) built++; }
          else {
            const cand = g.towers.filter((t) => t.lv < T.upCap).sort((a, b) => g.upCost(a) - g.upCost(b))[0];
            if (cand && g.gold >= g.upCost(cand) + 40) { g.sel = cand; g.upgrade(); g.sel = null; S2.upBuys++; }
          }
          if (T.combine) { const p = g.towers.find((t) => g.partner(t)); if (p && g.gold > 200) { g.sel = p; g.combine(); g.sel = null; } }
          if ((T.early || g.wave === 0) && g.breakT > 0 && g.foes.length <= 2 && g.queue.length === 0) g.startWave();
          if (T.oc && g.ocCd === 0 && g.foes.length >= 7) { g.overcharge(); S2.abCasts++; }
          if (T.repair && g.castle.hp < g.castle.max * 0.5 && g.gold >= g.repairCost() + 60) g.repair();
        }
        g.update(dt);
      }
      rows.push({ mode: 'td', policy: P.policy, seed: seed, level: ${level}, win: g.wave >= 30 && g.castle.hp > 0, over: g.over,
        wave: g.wave, t: +g.t.toFixed(1), lives: g.livesNow(), maxLives: g.maxLives, kills: g.kills, gold: Math.round(g.gold),
        towers: g.towers.map((t) => [t.type, t.lv]), upBuys: S2.upBuys, abCasts: S2.abCasts, waves: S2.waves });
    }
  }
  return JSON.stringify(rows);
})()`);

const rows = typeof out === 'string' ? JSON.parse(out) : out;
for (const r of rows) console.log(JSON.stringify(r));
c.close();
