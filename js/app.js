/* Realm Hub app — dashboard, game view, twists, simulated MMO world. */
(function () {
  'use strict';
  const E = window.Engine, C = window.Combat;
  const { fmt, fmtTime } = E;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const app = $('#app');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  /* ---------- seeded helpers for the fake MMO world ---------- */
  function hash(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function seeded(seed) { let s = seed || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
  const NA = ['Shadow', 'Frost', 'Iron', 'Dark', 'Storm', 'Moon', 'Blood', 'Night', 'Star', 'Fire', 'Grim', 'Silver', 'Wolf', 'Raven', 'Thunder', 'Mystic', 'Void', 'Ember', 'Crystal', 'Doom'];
  const NB = ['blade', 'heart', 'fang', 'walker', 'slayer', 'mage', 'hunter', 'born', 'claw', 'whisper', 'bane', 'strider', 'caller', 'forge', 'song', 'reaper', 'shield', 'lord', 'dancer', 'eye'];
  const NC = ['', '', '', 'X', 'xX', '99', '_', '42', 'TV', '7'];
  function playerName(r) {
    const n = NA[Math.floor(r() * NA.length)] + NB[Math.floor(r() * NB.length)];
    const c = NC[Math.floor(r() * NC.length)];
    return c === 'xX' ? 'xX' + n + 'Xx' : n + c;
  }
  const GENERIC_CHAT = ['gz!', 'lol', 'anyone online?', 'brb', 'this server is the best', 'how do I ascend?', 'just hit a new milestone',
    'idle gang rise up', 'gg', 'guild recruiting, PM me', 'what tier are you on?', 'afk farming', 'ty for the tip', 'nice', 'servers lagging?'];
  const REPLIES = ['gz', 'nice one', 'welcome!', 'lol same', 'gl hf', 'o7', 'true', 'haha', '+1'];

  function population(d) {
    const base = 600 + (hash(d.id) % 4200);
    const t = Date.now() / 60000;
    return Math.floor(base * (1 + 0.15 * Math.sin(t / 7 + d.idx)) + 30 * Math.sin(t * 3 + d.idx * 2));
  }

  function leaderboard(d) {
    const s = E.st(d.id);
    const r = seeded(hash(d.id + 'lb'));
    const factors = [3.4, 2.3, 1.6, 1.15, 0.8, 0.5, 0.25];
    const div = 1 + 0.45 * s.resets;
    const you = d.engine ? (s.runs ? s.runs.best : 0) : s.total;
    const rows = factors.map((f, j) => {
      const wob = 1 + 0.05 * Math.sin(Date.now() / 15000 + j * 1.7);
      return { name: playerName(r), score: Math.max(200 * (7 - j), Math.max(you, 1000) * f / (j < 4 ? div : 1) * wob), lvl: 0 };
    });
    rows.push({ name: 'You', score: you, me: true });
    rows.sort((a, b) => b.score - a.score);
    return rows;
  }

  /* ---------- UI helpers ---------- */
  function toast(html, ms) {
    const el = document.createElement('div');
    el.className = 'toast'; el.innerHTML = html;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), ms || 3500);
  }
  function modal(html) { $('#modal-body').innerHTML = html; $('#modal').classList.remove('hidden'); }
  function closeModal() { $('#modal').classList.add('hidden'); }
  $('#modal-x').onclick = closeModal;
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  const TWIST = {
    crit: { icon: '💥', label: 'Critical Hits', desc: '15% of clicks critically hit for ×10.' },
    golden: { icon: '🌟', label: 'Treasure Orbs', desc: 'Orbs appear in the world. Catch them for huge rewards or a ×7 frenzy.' },
    combo: { icon: '🔥', label: 'Combo Chain', desc: 'Click quickly to build a combo, up to ×2 click power.' },
    boss: { icon: '👹', label: 'World Bosses', desc: 'A world boss appears regularly. Defeat it in 30 seconds for a big reward.' },
    season: { icon: '🌗', label: 'Day Cycle', desc: 'Dawn, Dusk and Eclipse rotate every 45 seconds, boosting different tiers.' }
  };

  function setBgArt(id) {
    const el = $('#bgart');
    el.style.backgroundImage = id ? `url(assets/art/${id}.webp)` : '';
    el.classList.toggle('on', !!id);
  }

  function fixImg(im) {
    im.onerror = () => {
      if (im.dataset.alt) { const a = im.dataset.alt; delete im.dataset.alt; im.src = a; } else im.replaceWith(im.dataset.fb || '');
    };
    if (im.complete && !im.naturalWidth && im.src) im.onerror();
  }

  /* ---------- top bar ---------- */
  function renderTop() {
    let lv = 0, started = 0, asc = 0, clicks = 0;
    E.DEFS.forEach((d) => {
      const s = E.st(d.id);
      if (s.total > 0) { started++; lv += E.level(d.id); }
      asc += s.resets; clicks += s.clicks;
    });
    $('#topstats').innerHTML =
      `<span>Realm Power <b>${fmt(lv)}</b></span><span>Worlds joined <b>${started}/30</b></span>` +
      `<span>Ascensions <b>${asc}</b></span><span>Clicks <b>${fmt(clicks)}</b></span>`;
  }

  /* ---------- dashboard ---------- */
  const CATS = ['All', '★ Favorites', 'Fantasy', 'Sci-Fi', 'Dark', 'Nature', 'Historical', 'Mythic', 'Action'];
  const dash = { cat: 'All', q: '', sort: 'default' };

  function stopScene() { if (current) { C.cs(current.d.id).paused = false; if (current.scene) current.scene.stop(); if (current.run) current.run.destroy(); } }
  function renderDashboard() {
    stopScene();
    current = null;
    setBgArt(null);
    document.body.style.setProperty('--h', 220);
    document.title = 'Realm Hub — 30 Idle MMORPGs';
    app.innerHTML = `
      <section class="hero" id="hero">
        <div class="hero-art" id="hero-art"></div>
        <div class="hero-body">
          <div class="hero-kicker">30 worlds · one realm</div>
          <h1>Realm Hub</h1>
          <p>Thirty idle MMORPGs running at once. Raise armies, slay world bosses and ascend. Every world keeps growing, even while you're away.</p>
          <div class="row"><a class="btn primary big" id="hero-play" href="#/">▶ Play</a><span class="hero-name" id="hero-name"></span></div>
        </div>
      </section>
      <div class="filters">
        ${CATS.map((c) => `<button class="chip ${c === dash.cat ? 'on' : ''}" data-cat="${c}">${c}</button>`).join('')}
        <input class="search" id="search" placeholder="Search worlds…" value="${esc(dash.q)}">
        <select class="sort" id="sort">
          <option value="default">Default order</option><option value="level">Highest level</option>
          <option value="rate">Highest income</option><option value="name">Name</option>
        </select>
      </div>
      <div class="grid" id="grid"></div>
      <footer>Progress saves in this browser. Offline worlds earn 50% for up to 8 hours.</footer>`;
    $('#sort').value = dash.sort;
    heroRotate(true);
    app.querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => { dash.cat = b.dataset.cat; renderDashboard(); });
    $('#search').oninput = (e) => { dash.q = e.target.value; drawGrid(); };
    $('#sort').onchange = (e) => { dash.sort = e.target.value; drawGrid(); };
    drawGrid();
  }

  let heroIdx = 0, heroTimer = 0;
  function heroRotate(first) {
    const el = $('#hero-art'); if (!el) return;
    const recent = E.DEFS.slice().sort((a, b) => (E.st(b.id).played || 0) - (E.st(a.id).played || 0));
    const d = first ? (E.st(recent[0].id).played ? recent[0] : E.DEFS[Math.floor(Math.random() * 30)]) : E.DEFS[(heroIdx + 1) % 30];
    heroIdx = d.idx;
    const layer = document.createElement('div');
    layer.className = 'hero-layer'; layer.style.backgroundImage = `url(assets/art/${d.id}.webp)`;
    el.appendChild(layer);
    requestAnimationFrame(() => layer.classList.add('in'));
    while (el.children.length > 2) el.firstChild.remove();
    $('#hero-play').href = '#/g/' + d.id;
    $('#hero-play').textContent = (E.st(d.id).total > 0 ? '▶ Continue ' : '▶ Play ') + d.name;
    $('#hero-name').textContent = d.icon + ' ' + d.genre;
    document.body.style.setProperty('--h', d.hue);
    clearTimeout(heroTimer); heroTimer = setTimeout(() => { if (!current) heroRotate(false); }, 7000);
  }

  function drawGrid() {
    const q = dash.q.toLowerCase();
    const favs = E.state.favs;
    let list = E.DEFS.filter((d) => {
      if (dash.cat === '★ Favorites' && !favs[d.id]) return false;
      if (dash.cat !== 'All' && dash.cat !== '★ Favorites' && d.cat !== dash.cat) return false;
      return !q || (d.name + d.genre + d.cur).toLowerCase().includes(q);
    });
    if (dash.sort === 'level') list.sort((a, b) => E.st(b.id).total - E.st(a.id).total);
    if (dash.sort === 'rate') list.sort((a, b) => E.rate(b.id) - E.rate(a.id));
    if (dash.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    const grid = $('#grid');
    grid.innerHTML = list.length ? list.map((d) => `
      <a class="card" href="#/g/${d.id}" style="--h:${d.hue}" data-id="${d.id}">
        ${d.engine ? `<span class="badge eng">${window.RunEngines[d.engine].icon} ${window.RunEngines[d.engine].label}</span>` : `<span class="badge" title="${TWIST[d.twist].desc}">${TWIST[d.twist].icon} ${TWIST[d.twist].label}</span>`}
        <button class="fav ${favs[d.id] ? 'on' : ''}" data-fav="${d.id}" title="Favorite">★</button>
        <div class="card-art" style="background-image:url(assets/art/${d.id}-sm.webp)"></div>
        <div class="card-top">
          <div class="card-icon">${d.icon}</div>
          <div><h3>${esc(d.name)}</h3><div class="genre">${esc(d.genre)}</div><div class="online" data-pop></div></div>
        </div>
        <p class="lore">${esc(d.lore)}</p>
        <div class="card-stats">
          <span>${d.engine ? 'Best' : 'Stage'}<b data-lv></b></span>
          <span>${d.curIcon} ${esc(d.cur)}<b data-cur></b></span>
          <span>Per sec<b data-rate></b></span>
        </div>
      </a>`).join('') : '<p class="muted">No worlds match.</p>';
    grid.querySelectorAll('[data-fav]').forEach((b) => b.onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      const id = b.dataset.fav; favs[id] = !favs[id]; if (!favs[id]) delete favs[id];
      b.classList.toggle('on', !!favs[id]); E.save();
    });
    updateDashboard();
  }

  function updateDashboard() {
    app.querySelectorAll('.card').forEach((c) => {
      const id = c.dataset.id, s = E.st(id), d = E.BY_ID[id];
      $('[data-lv]', c).textContent = d.engine ? (s.runs && s.runs.plays ? fmt(s.runs.best) : 'New') : s.total > 0 ? C.cs(id).stage + (s.pts ? ' ✦' + s.pts : '') : 'New';
      $('[data-cur]', c).textContent = fmt(s.cur);
      $('[data-rate]', c).textContent = fmt(E.rate(id));
      $('[data-pop]', c).textContent = '● ' + population(d).toLocaleString() + ' online';
    });
  }

  /* ---------- game view ---------- */
  let current = null; // { d, tw, chat, buyN, upSig }
  const chats = {};

  function renderGame(id) {
    const d = E.BY_ID[id];
    if (!d) { location.hash = '#/'; return; }
    if (d.engine) return renderRunGame(id);
    const s = E.st(id), G = C.gear(id);
    if (!s.played) s.played = Date.now();
    stopScene();
    setBgArt(id);
    current = { d, buyN: current && current.buyN || 1, upSig: '', tw: { combo: 0, comboAt: 0, goldenAt: Date.now() + rand(15000, 35000), bossAt: Date.now() + rand(20000, 40000), boss: null, golden: null } };
    document.body.style.setProperty('--h', d.hue);
    document.title = d.name + ' — Realm Hub';
    app.innerHTML = `
      <div class="game-head">
        <a class="btn back" href="#/">← Worlds</a>
        <span class="icon">${d.icon}</span>
        <div><h1>${esc(d.name)}</h1><div class="sub">${esc(d.genre)} · ${TWIST[d.twist].icon} ${TWIST[d.twist].label} · <span id="g-level"></span></div></div>
        <div class="server">Server: <b>● Online</b><br><span id="g-pop"></span> players</div>
      </div>
      <div class="scene" id="stage">
        <canvas id="scene-canvas"></canvas>
        <div class="hud-wallet"><div class="hud-cur">${d.curIcon} ${esc(d.cur)}</div><div class="amt" id="g-cur">0</div><div class="rate" id="g-rate"></div></div>
        <div class="hud-hint">${d.clickIcon} Click the battlefield to <b>${esc(d.click)}</b> · <span id="g-cv"></span> per strike · <kbd>Space</kbd></div>
      </div>
      <div class="layout">
        <div class="col">
          <div class="panel">
            <h2>Recruit army <span class="buyamt" id="buyamt">${[1, 10, 100, 'max'].map((n) => `<button data-n="${n}">${n === 'max' ? 'Max' : '×' + n}</button>`).join('')}</span></h2>
            <div id="gens">${d.gens.map((g, i) => `
              <button class="gen" data-i="${i}">
                <span class="gi"><img src="assets/sprites/${d.id}/u${i}.webp" alt="" data-fb="${g.icon}"></span>
                <span><span class="gn">${esc(g.name)}</span><div class="gd" data-gd></div><div class="mile"><i data-mile></i></div></span>
                <span class="gc"><span class="own" data-own>0</span><span data-cost></span></span>
              </button>`).join('')}</div>
          </div>
          <div class="panel"><h2>Upgrades <span class="muted" id="g-upcount"></span></h2><div class="ups" id="ups"></div></div>
        </div>
        <div class="col">
          <div class="panel">
            <h2>⚔️ Hero <span class="muted" id="h-power"></span></h2>
            <div class="hero-row">
              <div class="hero-portrait"><img src="assets/sprites/${d.id}/hero.webp" alt="" data-alt="assets/sprites/${d.id}/u2.webp" data-fb="${G[2]}"></div>
              <div class="hero-stats" id="h-stats"></div>
            </div>
            <div class="skills" id="skills">${C.SKILLS.map((k, i) => `
              <button class="skill" data-k="${i}" title="${esc(k.desc)}">
                <span class="si">${k.icon}</span><b>${esc(i === 2 ? G[11] : k.name)}</b><small>[${i + 1}] ${k.cd}s${k.lv ? ' · Lv ' + k.lv : ''}</small><i class="cdo"></i>
              </button>`).join('')}</div>
            <div class="toggles">
              <label class="tog"><input type="checkbox" id="auto-adv"> Auto-advance stages</label>
              <label class="tog"><input type="checkbox" id="auto-skill"> Auto-cast skills</label>
            </div>
          </div>
          <div class="panel">
            <h2>🔨 Forge <span id="f-mats"></span></h2>
            <div class="slots" id="slots"></div>
            <div id="f-pending"></div>
            <div class="row"><button class="btn primary forge-btn" id="forge-btn"></button></div>
            <div class="muted small">Forged gear uses your highest stage as its item level. Rarity: ${C.RARITY.map((r) => `<span style="color:${r.color}">${r.name}</span>`).join(' · ')}</div>
          </div>
          <div class="panel twist" id="g-twist"></div>
          <div class="panel">
            <h2>Ascension</h2>
            <div class="twist">
              <div>${esc(d.prestige)}: <b id="g-pts"></b> <span class="muted">(+10% production each)</span></div>
              <div class="muted" id="g-pnext"></div>
              <div class="row"><button class="btn primary" id="g-asc">Ascend</button></div>
            </div>
          </div>
        </div>
        <div class="col col-side">
          <div class="panel"><h2>World chat</h2><div class="chat" id="chat"></div>
            <form class="chat-in" id="chat-form"><input id="chat-input" maxlength="80" placeholder="Say something…" autocomplete="off"><button class="btn">Send</button></form></div>
          <div class="panel"><h2>Leaderboard</h2><table class="lb" id="lb"></table></div>
          <div class="panel"><h2>Stats</h2><div class="stats-list" id="g-stats"></div></div>
        </div>
      </div>`;

    app.querySelectorAll('img[data-fb]').forEach((im) => { fixImg(im); });
    const canvas = $('#scene-canvas');
    current.scene = new window.Scene(canvas, d, { onBossHit: (amt) => {
      const tw = current && current.tw;
      if (tw && tw.boss) { tw.boss.hp -= amt; if (tw.boss.hp <= 0) bossWin(); }
    } });
    current.scene.syncRoster();
    current.scene.start();
    canvas.addEventListener('pointerdown', onClick);
    $('#skills').querySelectorAll('.skill').forEach((b) => b.onclick = () => C.cast(id, +b.dataset.k));
    $('#auto-adv').onchange = (e) => C.setAuto(id, e.target.checked);
    $('#auto-skill').onchange = (e) => { C.cs(id).autoSkill = e.target.checked; };
    $('#forge-btn').onclick = () => { const it = C.forge(id); if (it) { showForged(it); current.forgeSig = ''; updateGame(); } };
    $('#buyamt').querySelectorAll('button').forEach((b) => b.onclick = () => {
      current.buyN = b.dataset.n === 'max' ? 'max' : +b.dataset.n; updateGame();
    });
    $('#gens').querySelectorAll('.gen').forEach((b) => b.onclick = () => {
      if (E.buyGen(id, +b.dataset.i, current.buyN)) { checkMilestone(+b.dataset.i); updateGame(); }
    });
    $('#g-asc').onclick = askAscend;
    $('#chat-form').onsubmit = (e) => {
      e.preventDefault();
      const v = $('#chat-input').value.trim();
      if (!v) return;
      $('#chat-input').value = '';
      pushChat(id, { name: 'You', text: v, me: true });
      setTimeout(() => current && current.d.id === id && pushChat(id, { name: playerName(Math.random), text: pick(REPLIES) }), rand(800, 3000));
    };
    if (!chats[id]) {
      chats[id] = [];
      pushChat(id, { sys: true, text: `Welcome to ${d.name}! ${d.lore}` });
      for (let k = 0; k < 4; k++) botChat(id);
    }
    drawChat();
    updateGame();
  }

  function pushChat(id, m) {
    const c = chats[id] || (chats[id] = []);
    c.push(m); if (c.length > 60) c.shift();
    if (current && current.d.id === id) drawChat();
  }
  function botChat(id) {
    const d = E.BY_ID[id];
    pushChat(id, { name: playerName(Math.random), text: Math.random() < 0.5 ? pick(d.chat) : pick(GENERIC_CHAT) });
  }
  function drawChat() {
    const el = $('#chat'); if (!el) return;
    el.innerHTML = chats[current.d.id].map((m) => m.sys
      ? `<div class="msg sys">⚑ ${esc(m.text)}</div>`
      : `<div class="msg ${m.me ? 'me' : ''}"><b>${esc(m.name)}:</b> ${esc(m.text)}</div>`).join('');
    el.scrollTop = el.scrollHeight;
  }

  function onClick(e) {
    const { d, tw } = current, id = d.id;
    if (e && e.preventDefault) e.preventDefault();
    let v = E.click(id), label = '+' + fmt(v), cls = '';
    if (d.twist === 'crit' && Math.random() < 0.15) { v *= 10; label = 'CRIT +' + fmt(v); cls = 'crit'; }
    if (d.twist === 'combo') {
      const now = Date.now();
      tw.combo = now - tw.comboAt < 1500 ? tw.combo + 1 : 1; tw.comboAt = now;
      v *= 1 + Math.min(tw.combo, 100) / 100; label = '+' + fmt(v);
      if (tw.combo >= 100) cls = 'crit';
    }
    E.earn(id, v);
    const hit = tw.boss ? null : C.strike(id, cls === 'crit' ? 3 : 1);
    if (hit && hit.crit) cls = 'crit';
    if (tw.boss) {
      tw.boss.hp -= v;
      if (tw.boss.hp <= 0) bossWin();
    }
    const st = $('#stage').getBoundingClientRect();
    const x = e && e.clientX ? e.clientX - st.left : st.width * 0.7, y = e && e.clientY ? e.clientY - st.top : st.height * 0.6;
    current.scene.strike(x, y, v, cls === 'crit', hit ? hit.dmg : 0);
    if (d.twist === 'combo' && tw.combo > 1 && tw.combo % 10 === 0) current.scene.text(x, y - 60, tw.combo + ' COMBO!', '#fb923c', 24, 1);
    updateGame();
  }

  function checkMilestone(i) {
    const { d } = current, n = E.st(d.id).gens[i];
    if (n > 0 && n % 25 === 0) toast(`${d.gens[i].icon} <b>${esc(d.gens[i].name)}</b> milestone ${n}! Output ×2`);
  }

  function askAscend() {
    const { d } = current, g = E.prestigeGain(d.id);
    if (g < 1) return;
    modal(`<h2>Ascend in ${esc(d.name)}?</h2>
      <p>You will gain <b>${g} ${esc(d.prestige)}</b> (+${g * 10}% production forever) and climb the leaderboard.</p>
      <p class="muted">Your ${esc(d.cur)}, recruits and upgrades in this world reset. Other worlds are not affected.</p>
      <div class="row"><button class="btn primary" id="asc-yes">Ascend</button><button class="btn" id="asc-no">Not yet</button></div>`);
    $('#asc-yes').onclick = () => {
      E.prestige(d.id); closeModal(); E.save();
      pushChat(d.id, { sys: true, text: `You ascended and gained ${g} ${d.prestige}!` });
      toast(`✦ Ascended! +${g} ${esc(d.prestige)}`); current.upSig = ''; updateGame();
    };
    $('#asc-no').onclick = closeModal;
  }

  /* ----- twists ----- */
  function spawnGolden() {
    const { tw, d } = current;
    const st = $('#stage'); if (!st) return;
    const b = document.createElement('button');
    b.className = 'golden'; b.textContent = d.curIcon === '🌟' ? '💫' : '🌟';
    b.style.left = rand(5, 80) + '%'; b.style.top = rand(5, 70) + '%';
    b.title = 'Treasure orb!';
    b.onclick = (e) => {
      e.stopPropagation();
      const s = E.st(d.id);
      if (Math.random() < 0.5) {
        const amt = Math.max(E.rate(d.id, true) * 90, E.clickValue(d.id) * 40);
        E.earn(d.id, amt); toast(`🌟 Treasure! +${fmt(amt)} ${esc(d.cur)}`);
      } else {
        s.boostMult = 7; s.boostUntil = Date.now() + 20000; toast('🌟 Frenzy! ×7 everything for 20s');
      }
      b.remove(); tw.golden = null; tw.goldenAt = Date.now() + rand(30000, 70000);
    };
    st.appendChild(b);
    tw.golden = { el: b, until: Date.now() + 10000 };
  }

  function spawnBoss() {
    const { tw, d } = current;
    const hp = Math.max(30, E.clickValue(d.id) * 30 + E.rate(d.id, true) * 12);
    tw.boss = { hp, max: hp, until: Date.now() + 30000 };
    current.scene.setBoss(tw.boss);
    C.cs(d.id).paused = true;
    pushChat(d.id, { sys: true, text: `World boss ${d.boss} has appeared! Everyone attack!` });
    toast(`👹 <b>${esc(d.boss)}</b> appeared! Click to attack!`);
  }
  function bossWin() {
    const { tw, d } = current, s = E.st(d.id);
    const reward = Math.max(E.rate(d.id, true) * 180, E.clickValue(d.id) * 60);
    E.earn(d.id, reward); s.bosses++;
    current.scene.bossDefeated();
    C.cs(d.id).paused = false;
    tw.boss = null; tw.bossAt = Date.now() + rand(45000, 90000);
    pushChat(d.id, { sys: true, text: `${d.boss} was defeated! You looted ${fmt(reward)} ${d.cur}.` });
    toast(`🏆 ${esc(d.boss)} defeated! +${fmt(reward)} ${esc(d.cur)}`);
  }

  function twistTick() {
    const { tw, d } = current, now = Date.now();
    if (d.twist === 'golden') {
      if (!tw.golden && now > tw.goldenAt) spawnGolden();
      if (tw.golden && now > tw.golden.until) { tw.golden.el.remove(); tw.golden = null; tw.goldenAt = now + rand(25000, 60000); }
    }
    if (d.twist === 'boss') {
      if (!tw.boss && now > tw.bossAt) spawnBoss();
      if (tw.boss && now > tw.boss.until) {
        pushChat(d.id, { sys: true, text: `${d.boss} escaped...` });
        tw.boss = null; current.scene.setBoss(null); C.cs(d.id).paused = false; tw.bossAt = now + rand(40000, 80000);
      }
    }
    if (d.twist === 'combo' && tw.combo && now - tw.comboAt > 1500) tw.combo = 0;
  }

  function twistHTML() {
    const { tw, d } = current, s = E.st(d.id), now = Date.now(), T = TWIST[d.twist];
    let h = `<h2>${T.icon} ${T.label}</h2><div class="muted">${T.desc}</div>`;
    if (d.twist === 'combo') h += `<div class="bar"><i style="width:${Math.min(tw.combo, 100)}%"></i></div>Combo <b>${tw.combo}</b> · ×${(1 + Math.min(tw.combo, 100) / 100).toFixed(2)}`;
    if (d.twist === 'boss') h += tw.boss
      ? `<div style="margin-top:6px">👹 <b>${esc(d.boss)}</b> · ${fmtTime((tw.boss.until - now) / 1000)} left</div><div class="bar hp"><i style="width:${Math.max(0, tw.boss.hp / tw.boss.max * 100)}%"></i></div>HP ${fmt(Math.max(0, tw.boss.hp))} / ${fmt(tw.boss.max)}`
      : `<div style="margin-top:6px">Next boss in ~${fmtTime(Math.max(0, tw.bossAt - now) / 1000)} · Defeated: ${s.bosses}</div>`;
    if (d.twist === 'season') { const se = E.season(); h += `<div style="margin-top:6px">${se.icon} <b>${se.name}</b>: ${se.desc} · ${fmtTime(se.left)} left</div>`; }
    if (d.twist === 'golden' && tw.golden) h += `<div style="margin-top:6px" class="good">A treasure orb is in the world. Catch it!</div>`;
    if (s.boostUntil > now) h += `<div style="margin-top:6px" class="good">⚡ Frenzy ×${s.boostMult} · ${fmtTime((s.boostUntil - now) / 1000)}</div>`;
    return h;
  }

  function updateGame() {
    if (!current) return;
    const { d } = current, id = d.id, s = E.st(id);
    $('#g-cur').textContent = fmt(s.cur);
    $('#g-rate').textContent = fmt(E.rate(id)) + ' / sec';
    if (current.run) {
      const r = window.RunHost.rs(id);
      $('#g-level').textContent = r.asc ? `Best wave ${r.asc.bestWave} · ${r.asc.count} ascensions · ✨ ${fmt(r.asc.shards)} shards`
        : `Best ${fmt(r.best)} · ${r.wins} wins · difficulty ${r.maxLevel} unlocked`;
      updateArmory();
    } else {
      $('#g-cv').textContent = fmt(E.clickValue(id));
      $('#g-level').textContent = 'Hero Lv ' + C.cs(id).heroLv + ' · Stage ' + C.cs(id).stage + ' (best ' + C.cs(id).maxStage + ')';
      updateHero();
    }
    $('#g-pop').textContent = population(d).toLocaleString();
    $('#buyamt').querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(current.buyN) === b.dataset.n));
    // generators
    $('#gens').querySelectorAll('.gen').forEach((b) => {
      const i = +b.dataset.i;
      const visible = i === 0 || s.gens[i] > 0 || s.gens[i - 1] > 0;
      let n = current.buyN === 'max' ? Math.max(1, E.maxBuy(id, i)) : current.buyN;
      const cost = E.costOf(id, i, n);
      b.classList.toggle('locked', !visible);
      b.disabled = !visible || cost > s.cur;
      $('[data-own]', b).textContent = s.gens[i];
      $('[data-cost]', b).textContent = (n > 1 ? '×' + n + ' ' : '') + d.curIcon + ' ' + fmt(cost);
      const each = d.gens[i].prod * E.genMult(d, s, i) * E.globalMult(d, s);
      $('[data-gd]', b).textContent = visible ? `${fmt(each)}/s each · ${fmt(E.genRate(id, i))}/s total` : 'Recruit the previous tier to reveal';
      $('[data-mile]', b).style.width = (s.gens[i] % 25) * 4 + '%';
    });
    // upgrades
    const avail = d.ups.filter((u) => !s.ups[u.id] && (u.type !== 'gen' || s.gens[u.i] > 0)).slice(0, 8);
    const sig = avail.map((u) => u.id + (u.cost <= s.cur ? 1 : 0)).join();
    if (sig !== current.upSig) {
      current.upSig = sig;
      $('#ups').innerHTML = avail.length ? avail.map((u) => `
        <button class="up" data-u="${u.id}" ${u.cost > s.cur ? 'disabled' : ''}>
          <b>${u.icon} ${esc(u.name)}</b>${esc(u.desc)}<div class="cost">${d.curIcon} ${fmt(u.cost)}</div></button>`).join('')
        : '<span class="muted">Recruit more to unlock upgrades.</span>';
      $('#ups').querySelectorAll('.up').forEach((b) => b.onclick = () => {
        const u = d.ups.find((x) => x.id === b.dataset.u);
        if (E.buyUp(id, u.id)) { toast(`📜 ${esc(u.name)}: ${esc(u.desc)}`); current.upSig = ''; updateGame(); }
      });
    }
    $('#g-upcount').textContent = Object.keys(s.ups).length + '/' + d.ups.length;
    // prestige
    const g = E.prestigeGain(id);
    $('#g-pts').textContent = s.pts;
    $('#g-asc').disabled = g < 1;
    $('#g-asc').textContent = g >= 1 ? `Ascend (+${g})` : 'Ascend';
    const need = Math.pow(g + 1, 2) * E.PRESTIGE_DIV;
    $('#g-pnext').textContent = g < 1 ? `Earn ${fmt(E.PRESTIGE_DIV)} ${d.cur} this run to ascend (${fmt(s.run)} so far)` : `Next +1 at ${fmt(need)} earned this run`;
    if (!current.run) $('#g-twist').innerHTML = twistHTML();
  }

  function updateSidebar() {
    if (!current) return;
    const { d } = current, s = E.st(d.id);
    $('#lb').innerHTML = leaderboard(d).map((r, k) => `<tr class="${r.me ? 'me' : ''}"><td>#${k + 1}</td><td>${esc(r.name)}</td><td>${fmt(r.score)}</td></tr>`).join('');
    const owned = s.gens.reduce((a, b) => a + b, 0);
    if (current.run) {
      const r = window.RunHost.rs(d.id);
      $('#g-stats').innerHTML = [['Best score', fmt(r.best)], ['Runs', r.plays], ['Wins', r.wins], ['Highest difficulty', r.maxLevel],
        ['Recruits in camp', owned], ['Lifetime ' + d.cur, fmt(s.total)], ['Ascensions', s.resets]].map(([a, b]) => `<span>${esc(a)}</span><span>${b}</span>`).join('');
      return;
    }
    $('#g-stats').innerHTML = [
      ['Lifetime ' + d.cur, fmt(s.total)], ['This run', fmt(s.run)], ['Recruits', owned], ['Clicks', fmt(s.clicks)],
      ['Ascensions', s.resets], ['World bosses', s.bosses], ['Enemies slain', fmt(C.cs(d.id).kTotal)], ['Stage bosses', C.cs(d.id).bossKills],
      ['Best stage', C.cs(d.id).maxStage], ['Items forged', C.cs(d.id).forged], ['Playing since', new Date(s.played || s.started).toLocaleDateString()]
    ].map(([a, b]) => `<span>${esc(a)}</span><span>${b}</span>`).join('');
  }

  /* ---------- run games (real playable engines) ---------- */
  function renderRunGame(id) {
    const d = E.BY_ID[id], s = E.st(id), eng = window.RunEngines[d.engine];
    if (!s.played) s.played = Date.now();
    stopScene();
    setBgArt(id);
    current = { d, buyN: current && current.buyN || 1, upSig: '', armSig: '', tw: {} };
    document.body.style.setProperty('--h', d.hue);
    document.title = d.name + ' — Realm Hub';
    app.innerHTML = `
      <div class="game-head">
        <a class="btn back" href="#/">← Worlds</a>
        <span class="icon">${d.icon}</span>
        <div><h1>${esc(d.name)}</h1><div class="sub">${esc(d.genre)} · ${eng.icon} ${eng.label} · <span id="g-level"></span></div></div>
        <div class="server">Server: <b>● Online</b><br><span id="g-pop"></span> players</div>
      </div>
      <div class="run-wrap" id="run-root"></div>
      <div class="layout">
        <div class="col">
          <div class="panel"><h2>🛡️ Armory <span class="muted">permanent run upgrades</span></h2><div class="armory" id="armory"></div></div>
          <div class="panel">
            <h2>Ascension</h2>
            <div class="twist">
              <div>${esc(d.prestige)}: <b id="g-pts"></b> <span class="muted">(+10% to runs and production each)</span></div>
              <div class="muted" id="g-pnext"></div>
              <div class="row"><button class="btn primary" id="g-asc">Ascend</button></div>
            </div>
          </div>
        </div>
        <div class="col">
          <div class="panel camp-wallet"><div><div class="muted">${d.curIcon} ${esc(d.cur)}</div><div class="amt" id="g-cur">0</div></div><div class="rate" id="g-rate"></div></div>
          <div class="panel">
            <h2>🏕️ Camp recruits <span class="buyamt" id="buyamt">${[1, 10, 100, 'max'].map((n) => `<button data-n="${n}">${n === 'max' ? 'Max' : '×' + n}</button>`).join('')}</span></h2>
            <p class="muted small" style="margin:0 0 8px">Recruits earn ${esc(d.cur)} while you're away, unlock locked units in runs, and give that unit +1% power each.</p>
            <div id="gens">${d.gens.map((g, i) => `
              <button class="gen" data-i="${i}">
                <span class="gi"><img src="assets/sprites/${d.id}/u${i}.webp" alt="" data-fb="${g.icon}"></span>
                <span><span class="gn">${esc(g.name)}</span><div class="gd" data-gd></div><div class="mile"><i data-mile></i></div></span>
                <span class="gc"><span class="own" data-own>0</span><span data-cost></span></span>
              </button>`).join('')}</div>
          </div>
          <div class="panel"><h2>Camp upgrades <span class="muted" id="g-upcount"></span></h2><div class="ups" id="ups"></div></div>
        </div>
        <div class="col col-side">
          <div class="panel"><h2>World chat</h2><div class="chat" id="chat"></div>
            <form class="chat-in" id="chat-form"><input id="chat-input" maxlength="80" placeholder="Say something…" autocomplete="off"><button class="btn">Send</button></form></div>
          <div class="panel"><h2>Leaderboard <span class="muted">best score</span></h2><table class="lb" id="lb"></table></div>
          <div class="panel"><h2>Stats</h2><div class="stats-list" id="g-stats"></div></div>
        </div>
      </div>`;
    app.querySelectorAll('img[data-fb]').forEach((im) => fixImg(im));
    current.run = new window.RunHost.Host($('#run-root'), d, {
      onFinish: (res, score, reward) => {
        pushChat(id, { sys: true, text: `${res.win ? 'Victory' : 'Defeat'}! Score ${fmt(score)}, +${fmt(reward)} ${d.cur}.` });
        setTimeout(() => current && current.d.id === id && pushChat(id, { name: playerName(Math.random), text: res.win ? pick(['gz!!', 'nice run', 'GG', 'insane']) : pick(['unlucky', 'gl next time', 'rip']) }), 1500);
        current.armSig = ''; updateSidebar();
      }
    });
    $('#buyamt').querySelectorAll('button').forEach((b) => b.onclick = () => { current.buyN = b.dataset.n === 'max' ? 'max' : +b.dataset.n; updateGame(); });
    $('#gens').querySelectorAll('.gen').forEach((b) => b.onclick = () => { if (E.buyGen(id, +b.dataset.i, current.buyN)) updateGame(); });
    $('#g-asc').onclick = askAscend;
    $('#chat-form').onsubmit = (e) => {
      e.preventDefault();
      const v = $('#chat-input').value.trim(); if (!v) return;
      $('#chat-input').value = '';
      pushChat(id, { name: 'You', text: v, me: true });
      setTimeout(() => current && current.d.id === id && pushChat(id, { name: playerName(Math.random), text: pick(REPLIES) }), rand(800, 3000));
    };
    if (!chats[id]) { chats[id] = []; pushChat(id, { sys: true, text: `Welcome to ${d.name}! ${d.lore}` }); for (let k = 0; k < 4; k++) botChat(id); }
    drawChat();
    updateGame();
  }

  function updateArmory() {
    const { d } = current, id = d.id, s = E.st(id), r = window.RunHost.rs(id), eng = window.RunEngines[d.engine];
    const metas = eng.meta(C.gear(id));
    if (eng.metaNames) { const nm = eng.metaNames(id); metas.forEach((m) => { if (nm[m.k]) m.name = nm[m.k]; }); }
    const sig = metas.map((m) => (r.meta[m.k] || 0) + ':' + (s.cur >= window.RunHost.metaCost(m, r.meta[m.k] || 0))).join();
    if (sig === current.armSig) return;
    current.armSig = sig;
    $('#armory').innerHTML = metas.map((m) => {
      const lv = r.meta[m.k] || 0, cost = window.RunHost.metaCost(m, lv), max = lv >= m.max, inf = !isFinite(m.max);
      return `<button class="up arm" data-m="${m.k}" ${max || s.cur < cost ? 'disabled' : ''}>
        <b>${m.icon} ${esc(m.name)} <span class="lvl">${inf ? 'Lv ' + lv + ' · no cap' : lv + '/' + m.max}</span></b>${esc(m.desc)}
        ${inf ? '' : `<div class="pips">${Array.from({ length: m.max }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('')}</div>`}
        <div class="cost">${max ? 'MAX' : d.curIcon + ' ' + fmt(cost)}</div></button>`;
    }).join('');
    $('#armory').querySelectorAll('[data-m]').forEach((b) => b.onclick = () => {
      const m = metas.find((x) => x.k === b.dataset.m), lv = r.meta[m.k] || 0, cost = window.RunHost.metaCost(m, lv);
      if (lv >= m.max || s.cur < cost) return;
      s.cur -= cost; r.meta[m.k] = lv + 1; E.save();
      toast(`${m.icon} ${esc(m.name)} → level ${lv + 1}`); current.armSig = ''; updateGame();
    });
  }

  /* ---------- hero + forge UI ---------- */
  const SLOT_LABEL = { weapon: 'Weapon', armor: 'Armor', trinket: 'Trinket' };
  function itemCard(id, it, slot, opts) {
    const G = C.gear(id), R = it ? C.RARITY[it.rarity] : null;
    const fb = slot === 'weapon' ? G[2] : slot === 'armor' ? G[4] : G[6];
    const art = `<div class="item-art" style="--rc:${R ? R.color : '#475569'}"><img src="assets/sprites/${id}/${slot}.webp" alt="" data-fb="${fb}" ${it ? '' : 'class="empty"'}></div>`;
    if (!it) return `<div class="slot">${art}<div><b class="muted">${SLOT_LABEL[slot]}</b><div class="muted small">Empty. Forge to equip.</div></div></div>`;
    const lines = C.itemLines(it).map((l) => `<span>${l}</span>`).join('');
    const enh = opts && opts.enhance ? (it.enh >= C.MAX_ENH ? '<span class="muted small">MAX</span>' : `<button class="btn tiny" data-enh="${slot}" ${C.cs(id).mats < C.enhanceCost(it) ? 'disabled' : ''}>Enhance ${C.gear(id)[8]} ${C.enhanceCost(it)}</button>`) : '';
    return `<div class="slot">${art}<div class="slot-body"><b style="color:${R.color}">${esc(it.name)}${it.enh ? ' +' + it.enh : ''}</b>
      <div class="small muted">${R.name} ${SLOT_LABEL[slot]} · iLvl ${it.ilvl}</div><div class="item-lines">${lines}</div>${enh}</div></div>`;
  }

  function updateHero() {
    const { d } = current, id = d.id, c = C.cs(id), h = C.hero(id), G = C.gear(id);
    $('#h-power').textContent = 'Power ' + fmt(C.power(id));
    $('#h-stats').innerHTML = `
      <div class="hbar"><i style="width:${Math.max(0, c.heroHp / h.maxHp * 100)}%;background:linear-gradient(90deg,#16a34a,#4ade80)"></i><span>HP ${fmt(Math.max(0, c.heroHp))} / ${fmt(h.maxHp)}</span></div>
      <div class="hbar"><i style="width:${c.xp / C.xpNeed(c.heroLv) * 100}%;background:linear-gradient(90deg,#2563eb,#60a5fa)"></i><span>Lv ${c.heroLv} · XP ${fmt(c.xp)} / ${fmt(C.xpNeed(c.heroLv))}</span></div>
      <div class="stat-grid"><span>⚔️ ATK <b>${fmt(h.atk)}</b></span><span>🛡️ DEF <b>${fmt(h.def)}</b></span>
      <span>🎯 Crit <b>${(h.crit * 100).toFixed(0)}% ×${h.critDmg.toFixed(1)}</b></span><span>🏹 Army <b>${fmt(h.army)}/s</b></span>
      <span>📈 Conquest <b>×${C.prodMult(id).toFixed(2)}</b></span><span>${G[8]} ${esc(G[7])} <b>${fmt(c.mats)}</b></span></div>`;
    $('#skills').querySelectorAll('.skill').forEach((b) => {
      const k = +b.dataset.k, sk = C.SKILLS[k], cd = c.cds[k];
      b.disabled = !C.canCast(id, k);
      b.querySelector('.cdo').style.height = (cd > 0 ? cd / sk.cd * 100 : 0) + '%';
      b.classList.toggle('locked', !!sk.lv && c.heroLv < sk.lv);
    });
    $('#auto-adv').checked = c.auto; $('#auto-skill').checked = c.autoSkill;
    // forge (rebuild only when something changed)
    const k = C.forgeCost(id), can = C.canForge(id);
    const sig = [c.mats, can, JSON.stringify(c.gear), !!c.pending].join('|');
    if (sig !== current.forgeSig) {
      current.forgeSig = sig;
      $('#f-mats').innerHTML = `${G[8]} ${fmt(c.mats)} ${esc(G[7])}`;
      $('#slots').innerHTML = C.SLOTS.map((sl) => itemCard(id, c.gear[sl], sl, { enhance: true })).join('');
      $('#slots').querySelectorAll('[data-enh]').forEach((b) => b.onclick = () => { if (C.enhance(id, b.dataset.enh)) { toast('✨ Enhanced!'); current.forgeSig = ''; updateHero(); } });
      $('#f-pending').innerHTML = c.pending ? `<div class="pending">New item waiting: <b style="color:${C.RARITY[c.pending.rarity].color}">${esc(c.pending.name)}</b> <button class="btn tiny" id="f-see">View</button></div>` : '';
      if (c.pending) $('#f-see').onclick = () => showForged(c.pending);
      const fb = $('#forge-btn');
      fb.disabled = !can;
      fb.innerHTML = `🔨 Forge gear · ${G[8]} ${fmt(k.mats)} + ${d.curIcon} ${fmt(k.cur)}`;
      app.querySelectorAll('#slots img[data-fb]').forEach((im) => { fixImg(im); });
    }
  }

  function showForged(it) {
    const { d } = current, id = d.id, c = C.cs(id), R = C.RARITY[it.rarity], old = c.gear[it.slot];
    modal(`<div class="forge-reveal" style="--rc:${R.color}">
      <div class="reveal-rarity">${R.name}</div>
      ${itemCard(id, it, it.slot)}
      <div class="compare"><div class="muted small">Currently equipped</div>${itemCard(id, old, it.slot)}</div>
      <div class="row"><button class="btn primary" id="fr-eq">Equip${old ? ' (old one salvaged)' : ''}</button>
      <button class="btn" id="fr-salv">Salvage for ${C.gear(id)[8]} ${C.salvageValue(it)}</button></div></div>`);
    $('#modal-body').querySelectorAll('img[data-fb]').forEach((im) => { fixImg(im); });
    if (it.rarity >= 3) toast(`<span style="color:${R.color}">★ ${R.name}!</span> ${esc(it.name)}`, 5000);
    $('#fr-eq').onclick = () => { C.equipPending(id); closeModal(); current.forgeSig = ''; updateHero(); pushChat(id, { sys: true, text: `You equipped ${it.name}.` }); };
    $('#fr-salv').onclick = () => { C.salvagePending(id); closeModal(); current.forgeSig = ''; updateHero(); };
  }

  /* ---------- settings ---------- */
  $('#btn-settings').onclick = () => {
    modal(`<h2>Settings</h2>
      <p class="muted">All 30 worlds save together in this browser. Export to back up or move to another device.</p>
      <div class="row"><button class="btn" id="s-export">Export save</button><button class="btn" id="s-import">Import save</button></div>
      <textarea id="s-text" placeholder="Save code appears here, or paste one to import."></textarea>
      <div class="row"><button class="btn danger" id="s-wipe">Wipe all progress</button></div>
      <p class="muted" style="margin-top:14px">Realm Hub: 30 idle MMORPGs in one page. Other players, chat and leaderboards are simulated.</p>`);
    $('#s-export').onclick = () => { $('#s-text').value = E.exportSave(); $('#s-text').select(); };
    $('#s-import').onclick = () => {
      try { E.importSave($('#s-text').value); location.reload(); } catch (e) { toast('❌ Invalid save code'); }
    };
    $('#s-wipe').onclick = () => {
      if (confirm('Wipe ALL progress in all 30 worlds? This cannot be undone.')) { E.wipe(); location.hash = '#/'; location.reload(); }
    };
  };

  window.RealmDebug = { get current() { return current; } };

  /* ---------- routing + loops ---------- */
  function route() {
    const m = location.hash.match(/^#\/g\/([\w-]+)/);
    closeModal();
    if (m) renderGame(m[1]); else renderDashboard();
    renderTop(); updateSidebar();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  const off = E.load();
  const offKills = {};
  if (off.away > 60) E.DEFS.forEach((d) => { offKills[d.id] = C.offline(d.id, off.away); });
  route();
  if (off.away > 60) {
    const top = Object.entries(off.earned).sort((a, b) => E.st(b[0]).total - E.st(a[0]).total).slice(0, 8);
    if (top.length) modal(`<h2>Welcome back!</h2><p>You were away for <b>${fmtTime(off.away)}</b>. Your worlds kept working:</p>
      ${top.map(([id, v]) => { const d = E.BY_ID[id]; return `<div>${d.icon} ${esc(d.name)}: <b class="good">+${fmt(v)}</b> ${d.curIcon}${offKills[id] ? ` · ⚔️ ${fmt(offKills[id])} enemies slain` : ''}</div>`; }).join('')}
      <div class="row"><button class="btn primary" onclick="document.getElementById('modal').classList.add('hidden')">Collect</button></div>`);
  }

  let uiT = 0, slowT = 0, saveT = 0, chatT = 0, nextChat = rand(3000, 7000);
  setInterval(() => {
    // wall-clock delta, so throttled background tabs still earn the full time
    const dt = Math.max(0, Math.min(8 * 3600, (Date.now() - E.state.last) / 1000));
    E.tick(dt);
    const ms = Math.min(dt, 1) * 1000;
    uiT += ms; slowT += ms; saveT += ms; chatT += ms;
    if (current && !current.run) twistTick();
    if (uiT >= 200) { uiT = 0; if (current) updateGame(); }
    if (slowT >= 1000) { slowT = 0; renderTop(); if (current) updateSidebar(); else updateDashboard(); }
    if (chatT >= nextChat) { chatT = 0; nextChat = rand(3000, 9000); if (current) botChat(current.d.id); }
    if (saveT >= 10000) { saveT = 0; E.save(); }
  }, 100);
  document.addEventListener('visibilitychange', () => { if (document.hidden) E.save(); });
  window.addEventListener('beforeunload', E.save);
  document.addEventListener('keydown', (e) => {
    if (!current || document.activeElement.tagName === 'INPUT') return;
    if (current.run) return;
    if (e.code === 'Space') { e.preventDefault(); onClick(null); }
    if (['Digit1', 'Digit2', 'Digit3'].includes(e.code)) C.cast(current.d.id, +e.code.slice(-1) - 1);
  });
})();
