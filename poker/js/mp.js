/* Multiplayer poker: this page only draws what the database tells it. The deal,
   the turn order and the showdown all happen inside Postgres (see
   supabase/schema.sql); nothing here decides a card. */
const CFG = window.POKER_SUPABASE || {};
const $ = (s) => document.querySelector(s);
const RANKS = { '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9', 'T': '10', 'J': 'J', 'Q': 'Q', 'K': 'K', 'A': 'A' };
const SUITS = { s: '\u2660', h: '\u2665', d: '\u2666', c: '\u2663' };
const STREETS = { preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River', done: 'خلصت' };
const ACTIONS = { fold: 'فولد', check: 'تشيك', call: 'كول', raise: 'رايز', bet: 'بيت', allin: 'أول إن', sb: 'small blind', bb: 'big blind' };
const PLACES = {
  6: [{ x: 50, y: 88 }, { x: 17, y: 72 }, { x: 14, y: 30 }, { x: 50, y: 11 }, { x: 86, y: 30 }, { x: 83, y: 72 }],
  9: [{ x: 50, y: 90 }, { x: 21, y: 16 }, { x: 43, y: 14 }, { x: 57, y: 14 }, { x: 79, y: 16 },
      { x: 10, y: 38 }, { x: 90, y: 38 }, { x: 10, y: 68 }, { x: 90, y: 68 }]
};

let sb = null, me = null, tableId = null, S = null, channel = null, pollTimer = null, refreshTimer = null, raiseTo = 0;
let lastChatId = 0, unread = 0, chatInit = false;
let createClient = null;
let lastTimeoutCall = 0;
let lastHandId = null, lastBoardLen = 0, lastShowHand = null, lastFlyHand = null;

/* Arabic names for a hand, decoded from the very score the database produced -
   the same numbers the single-player coach reads, so name and cards cannot disagree. */
const RANK_AR_NAME = ['اثنين', 'تلاتة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'تمانية', 'تسعة', 'عشرة', 'جاك', 'كوين', 'كينج', 'آس'];
const SCORE_P = [50625, 3375, 225, 15, 1];
function decodeScore(score) {
  const cat = Math.floor(score / 759375);
  let rest = score - cat * 759375;
  const tie = [];
  for (let i = 0; i < 5; i++) { const v = Math.floor(rest / SCORE_P[i]); tie.push(v); rest -= v * SCORE_P[i]; }
  return { cat, tie };
}
function nameHand(score) {
  const { cat, tie } = decodeScore(score);
  const R = (r) => RANK_AR_NAME[r] || '';
  if (cat === 8) return 'ستريت فلاش أعلى كارت ' + R(tie[0]);
  if (cat === 7) return 'كوادر ' + R(tie[0]);
  if (cat === 6) return 'فول هاوس، ' + R(tie[0]) + ' على ' + R(tie[1]);
  if (cat === 5) return 'فلاش أعلى كارت ' + R(tie[0]);
  if (cat === 4) return 'ستريت أعلى كارت ' + R(tie[0]);
  if (cat === 3) return 'تلاتة ' + R(tie[0]);
  if (cat === 2) return 'زوجين، ' + R(tie[0]) + ' و' + R(tie[1]);
  if (cat === 1) return 'زوج ' + R(tie[0]);
  return 'كارت عالي ' + R(tie[0]);
}
function shortHand(score) {
  const { cat, tie } = decodeScore(score);
  const R = (r) => RANK_AR_NAME[r] || '';
  if (cat === 8) return 'ستريت فلاش ' + R(tie[0]);
  if (cat === 7) return 'كوادر ' + R(tie[0]);
  if (cat === 6) return 'فول هاوس ' + R(tie[0]);
  if (cat === 5) return 'فلاش ' + R(tie[0]);
  if (cat === 4) return 'ستريت ' + R(tie[0]);
  if (cat === 3) return 'تلاتة ' + R(tie[0]);
  if (cat === 2) return 'زوجين ' + R(tie[0]) + ' و' + R(tie[1]);
  if (cat === 1) return 'زوج ' + R(tie[0]);
  return 'كارت عالي ' + R(tie[0]);
}
function setNum(el, value, animate) {
  if (!el) return;
  const from = Number(el.dataset.v == null ? value : el.dataset.v);
  el.dataset.v = value;
  if (!animate || from === value) { el.textContent = num(value); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 450);
    el.textContent = num(Math.round(from + (value - from) * k));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function flyPot(winnerSeat) {
  const pot = $('#pot');
  const seatEl = document.querySelector('#seats .seat[data-seat="' + winnerSeat + '"]');
  if (!pot || !seatEl) return;
  const a = pot.getBoundingClientRect(), b = seatEl.getBoundingClientRect();
  const chip = document.createElement('div');
  chip.className = 'flychip';
  chip.style.left = (a.left + a.width / 2 - 8) + 'px';
  chip.style.top = (a.top + a.height / 2 - 8) + 'px';
  document.body.appendChild(chip);
  requestAnimationFrame(() => {
    chip.style.transform = 'translate(' + (b.left + b.width / 2 - (a.left + a.width / 2)) + 'px,' +
                           (b.top + b.height / 2 - (a.top + a.height / 2)) + 'px)';
    chip.style.opacity = '0.25';
  });
  setTimeout(() => chip.remove(), 700);
  pot.classList.add('won');
  setTimeout(() => pot.classList.remove('won'), 500);
}

/* A bet or a call sends chips from the seat to the pot. It reads the action list
   rather than guessing, so it fires once per action and never on a repaint. */
function flyBet(seat, amount) {
  const pot = $('#pot');
  const seatEl = seat === (S && S.you ? S.you.seat : -1)
    ? $('#hero-hand')
    : document.querySelector('#seats .seat[data-seat="' + seat + '"]');
  if (!pot || !seatEl) return;
  const a = seatEl.getBoundingClientRect(), b = pot.getBoundingClientRect();
  const n = amount >= 100 ? 3 : 2;
  for (let i = 0; i < n; i++) {
    const chip = document.createElement('div');
    chip.className = 'flychip';
    chip.style.left = (a.left + a.width / 2 - 8 + (i - 1) * 7) + 'px';
    chip.style.top = (a.top + a.height / 2 - 8) + 'px';
    chip.style.transitionDelay = (i * 45) + 'ms';
    document.body.appendChild(chip);
    requestAnimationFrame(() => {
      chip.style.transform = 'translate(' + (b.left + b.width / 2 - (a.left + a.width / 2)) + 'px,' +
                             (b.top + b.height / 2 - (a.top + a.height / 2)) + 'px)';
      chip.style.opacity = '0.2';
    });
    setTimeout(() => chip.remove(), 760 + i * 45);
  }
}

function cardEl(card, cls) {
  const d = document.createElement('div');
  d.className = 'card' + (cls ? ' ' + cls : '');
  if (!card) { d.classList.add('slot'); return d; }
  const suit = card[1];
  if (suit === 'h' || suit === 'd') d.classList.add('red');
  const a = document.createElement('span');
  a.textContent = RANKS[card[0]] || card[0];
  const b = document.createElement('span');
  b.className = 's';
  b.textContent = SUITS[suit] || '';
  d.appendChild(a); d.appendChild(b);
  return d;
}
const num = (n) => (n || 0).toLocaleString('en-US');
/* A bot seat has no user_id by design, so "is anyone in this seat" is not a
   question about user_id. Every occupancy test goes through here. */
const taken = (s) => !!(s && (s.user_id || s.is_bot));
function showSheet(id) {
  /* one sheet at a time: a second one used to open over the first and cover it */
  document.querySelectorAll('.sheet').forEach((el) => { if (el.id !== id) el.hidden = true; });
  const panel = $('#raise-panel');      /* the raise slider is an overlay too, and would be left floating */
  if (panel) panel.hidden = true;
  const el = $('#' + id);
  if (el) el.hidden = false;
  if (id === 'sheet-chat') { unread = 0; renderChatBadge(); const inp = $('#chat-in'); if (inp && window.matchMedia('(pointer: fine)').matches) inp.focus(); }
  liftHero();
}
function hideSheet(id) { const el = $('#' + id); if (el) el.hidden = true; liftHero(); }
function coach(title, line) { $('#coach-title').textContent = title; $('#coach-line').textContent = line; }
/* A message that must not be wiped by the next state refresh: the status line is
   redrawn every poll, so anything the player has to read (a refused mic, a rejected
   move) also goes up as a toast and holds the coach line for a few seconds. */
let coachHold = 0, toastTimer = null;
function toast(msg, ms) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms || 6000);
}
function say(title, line, ms) {
  coach(title, line);
  coachHold = Date.now() + (ms || 6000);
  toast(line, ms || 6000);
}
function statusCoach(title, line) {
  if (Date.now() < coachHold) return;
  coach(title, line);
}
const ERR_AR = {
  'raise below the minimum': 'الرايز ده أقل من الحد الأدنى. افتح الرايز تاني وخد الحد الأدنى الجديد.',
  'raise must beat the current bet': 'الرايز لازم يكون أعلى من البيت اللي عليك.',
  'not your turn': 'مش دورك لسه.',
  'cannot check facing a bet': 'قدامك بيت، مينفعش تشيك.',
  'raising is closed to you this round': 'الرايز مقفول عليك في الدور ده.',
  'a raise needs an amount': 'اكتب مبلغ الرايز.',
  'not seated at this table': 'انت مش على الطاولة دي.',
  'no hand is running': 'مفيش إيد شغالة دلوقتي.',
  'a hand is already running': 'في إيد شغالة، خلصها الأول.',
  'only the table owner starts a hand': 'صاحب الطاولة بس اللي يبدأ الإيد.',
  'need at least two players with chips': 'محتاج اتنين على الأقل عندهم شيبس.',
  'table is full': 'الطاولة مليانة.',
  'not signed in': 'سجّل دخولك الأول.',
  'you cannot act': 'مش هتقدر تلعب في الإيد دي.',
  'that seat cannot act': 'الكرسي ده مش بيلعب دلوقتي.',
  'you are not in this hand': 'انت مش في الإيد دي.',
  'no such table': 'الطاولة دي مش موجودة.'
};
function arErr(msg) { return ERR_AR[msg] || msg; }
function err(id, msg) { const el = $('#' + id); if (!el) return; el.textContent = msg || ''; el.hidden = !msg; }
function placeOf(ringIndex, maxSeats) {
  const table = PLACES[maxSeats];
  if (table) return table[ringIndex];
  const theta = (Math.PI / 2) + ringIndex * (2 * Math.PI / maxSeats);
  return { x: 50 + 42 * Math.cos(theta), y: 50 + 40 * Math.sin(theta) };
}

init();
async function init() {
  const sdk = CFG.sdk || 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
  try {
    const mod = await import(sdk);
    createClient = mod.createClient;
  } catch (e) {
    coach('مفيش نت', 'الصفحة محتاجة نت عشان توصل للسيرفر.');
    return;
  }
  if (!CFG.url || !CFG.key) {
    coach('مش متوصل بالسيرفر لسه', 'اللعب مع أصحاب محتاج مشروع Supabase. اللعب العادي شغال عادي.');
    showSheet('sheet-auth');
    $('#b-send-link').disabled = true;
    err('auth-err', 'مفيش إعداد للسيرفر في الصفحة.');
    return;
  }
  sb = createClient(CFG.url, CFG.key);
  const { data } = await sb.auth.getSession();
  if (data && data.session) start(data.session.user);
  else showSheet('sheet-auth');
  sb.auth.onAuthStateChange((evt, session) => { if (session && session.user) start(session.user); });
}

async function start(user) {
  if (me && me.id === user.id && tableId) return;   /* init() and onAuthStateChange both fire on load */
  me = user;
  hideSheet('sheet-auth');
  await loadProfile();
  showSheet('sheet-lobby');
  subscribeLobby();
  await loadLobby();
  const code = new URLSearchParams(location.search).get('code');
  if (code && !tableId) { joinByCode(code); return; }
  /* a reload in the middle of a hand should land back on the table, not in the lobby */
  if (!tableId) {
    let last = null;
    try { last = localStorage.getItem('mp.lastTable'); } catch (e) { /* private mode */ }
    if (last) openTable(last);
  }
}

async function loadProfile() {
  const { data } = await sb.from('poker_profiles').select('display_name').eq('user_id', me.id).maybeSingle();
  if (data && data.display_name) { $('#lobby-name').value = data.display_name; return; }
  const meta = (me.user_metadata && me.user_metadata.display_name) || '';
  const wanted = meta || (me.email || '').split('@')[0] || 'ضيف';
  /* the name the database keeps is the one to show - for a guest it hands out its own */
  const r = await sb.rpc('poker_set_name', { p_name: wanted });
  $('#lobby-name').value = (r.data && typeof r.data === 'string') ? r.data : wanted;
}

let lobbyChannel = null, lobbyTimer = null;
function scheduleLobby() {
  if (lobbyTimer) return;
  lobbyTimer = setTimeout(() => { lobbyTimer = null; loadLobby(); }, 120);
}
/* The lobby list was a one-shot select, so a table made or deleted by someone else
   never showed up until a reload. It now follows the tables table itself. */
function subscribeLobby() {
  if (lobbyChannel) return;
  lobbyChannel = sb.channel('poker-lobby')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'poker_tables' }, scheduleLobby)
    .subscribe();
}
function unsubscribeLobby() {
  if (!lobbyChannel) return;
  sb.removeChannel(lobbyChannel);
  lobbyChannel = null;
}

async function loadLobby() {
  const { data, error } = await sb.from('poker_seats')
    .select('table_id, seat, poker_tables(id, code, name, status, max_seats, small_blind, big_blind)')
    .eq('user_id', me.id);
  const box = $('#my-tables');
  box.innerHTML = '';
  if (error) { err('lobby-err', error.message); return; }
  if (!data || !data.length) { box.innerHTML = '<p class="fine" dir="rtl">مفيش طاولات لسه.</p>'; return; }
  for (const row of data) {
    const t = row.poker_tables;
    if (!t) continue;
    const el = document.createElement('div');
    el.className = 'trow';
    const b = document.createElement('b'); b.textContent = t.name; b.dir = 'rtl';
    const c = document.createElement('span'); c.className = 'c'; c.textContent = t.code;
    const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'افتح';
    btn.addEventListener('click', () => openTable(t.id));
    el.appendChild(b); el.appendChild(c); el.appendChild(btn);
    box.appendChild(el);
  }
}

$('#b-signin').addEventListener('click', async () => {
  const email = ($('#auth-email').value || '').trim();
  const pass = $('#auth-pass').value || '';
  if (!email || !pass) return err('auth-err', 'اكتب الإيميل والباسوورد.');
  err('auth-err', ''); err('auth-ok', '');
  const { error } = await sb.auth.signInWithPassword({ email, password: pass });
  if (error) return err('auth-err', error.message);
});

$('#b-signup').addEventListener('click', async () => {
  const name = ($('#auth-name').value || '').trim();
  const email = ($('#auth-email').value || '').trim();
  const pass = $('#auth-pass').value || '';
  if (!name) return err('auth-err', 'اكتب اسمك على الطاولة.');
  if (!email) return err('auth-err', 'اكتب الإيميل.');
  if (pass.length < 6) return err('auth-err', 'الباسوورد 6 حروف على الأقل.');
  err('auth-err', ''); err('auth-ok', '');
  const { data, error } = await sb.auth.signUp({
    email, password: pass, options: { data: { display_name: name } }
  });
  if (error) return err('auth-err', error.message);
  if (!data.session) return err('auth-ok', 'الحساب اتعمل. محتاج تأكيد الإيميل قبل ما تدخل.');
  err('auth-ok', 'الحساب اتعمل وداخل.');
});

$('#b-send-link').addEventListener('click', async () => {
  const email = ($('#auth-email').value || '').trim();
  if (!email) return err('auth-err', 'اكتب الإيميل الأول.');
  err('auth-err', ''); err('auth-ok', '');
  const { error } = await sb.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: location.origin + location.pathname }
  });
  if (error) return err('auth-err', error.message);
  err('auth-ok', 'بعتنالك لينك على الإيميل. افتحه من نفس المتصفح وهتدخل لوحدك.');
});

$('#b-guest').addEventListener('click', async () => {
  const typed = ($('#auth-name').value || '').trim();
  err('auth-err', ''); err('auth-ok', '');
  $('#b-guest').disabled = true;
  const { error } = await sb.auth.signInAnonymously({ options: { data: { display_name: typed || 'ضيف' } } });
  if (error) {
    $('#b-guest').disabled = false;
    const m = /rate limit/i.test(error.message)
      ? 'السيرفر مش قابل ضيوف جداد دلوقتي (حد أقصى للدخول في الساعة). استنى شوية وجرب تاني، أو اعمل حساب بإيميل.'
      : error.message;
    return err('auth-err', m);
  }
  /* the database hands out the guest name, so two guests never share one */
  const r = await sb.rpc('poker_set_name', { p_name: typed || 'ضيف' });
  if (r.error) { $('#b-guest').disabled = false; return err('auth-err', r.error.message); }
  const name = typeof r.data === 'string' ? r.data : (typed || 'ضيف');
  $('#lobby-name').value = name;
  err('auth-ok', 'داخل كضيف باسم ' + name + '. الجلسة محفوظة في المتصفح ده؛ من جهاز تاني هتكون ضيف جديد.');
});

$('#b-save-name').addEventListener('click', async () => {
  const name = ($('#lobby-name').value || '').trim();
  if (!name) return err('lobby-err', 'اكتب اسم.');
  const { error } = await sb.rpc('poker_set_name', { p_name: name });
  err('lobby-err', error ? error.message : '');
  if (!error) coach('الطاولة', 'اسمك اتسجل: ' + name);
});

$('#b-refresh-tables').addEventListener('click', async () => { await loadLobby(); coach('الطاولات', 'اتحدثت.'); });
$('#b-create').addEventListener('click', () => { hideSheet('sheet-lobby'); showSheet('sheet-create'); });
$('#b-create-go').addEventListener('click', async () => {
  const name = ($('#c-name').value || '').trim() || 'طاولة';
  const seats = +$('#c-seats').value;
  const parts = $('#c-blinds').value.split(',').map(Number);
  const stack = +$('#c-stack').value;
  const { data, error } = await sb.rpc('poker_create_table', {
    p_name: name, p_max_seats: seats, p_small_blind: parts[0], p_big_blind: parts[1], p_starting_stack: stack
  });
  if (error) return err('create-err', error.message);
  hideSheet('sheet-create');
  openTable(data.table_id);
});
$('#b-join').addEventListener('click', () => {
  const code = ($('#join-code').value || '').trim().toUpperCase();
  if (!code) return err('lobby-err', 'اكتب الكود.');
  joinByCode(code);
});
async function joinByCode(code) {
  const { data, error } = await sb.rpc('poker_join', { p_code: code });
  if (error) { showSheet('sheet-lobby'); return err('lobby-err', error.message); }
  hideSheet('sheet-lobby');
  openTable(data.table_id);
}

async function openTable(id) {
  tableId = id;
  try { localStorage.setItem('mp.lastTable', id); } catch (e) { /* private mode */ }
  hideSheet('sheet-lobby'); hideSheet('sheet-create'); hideSheet('sheet-auth');
  await refresh();
  sb.rpc('poker_sit_in', { p_table_id: tableId });
  subscribe();
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(refresh, 5000);   /* replaced by subscribe() once the socket reports in */
}

function subscribe() {
  if (channel) sb.removeChannel(channel);
  /* Every move writes the hand row, so this one filtered listener carries the action,
     the street, the pot, the turn and the finished hand. The two unfiltered ones
     used to wake this client for every table in the project. */
  channel = sb.channel('poker-' + tableId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'poker_hands', filter: 'table_id=eq.' + tableId }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'poker_seats', filter: 'table_id=eq.' + tableId }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'poker_tables', filter: 'id=eq.' + tableId }, scheduleRefresh)
    .on('postgres_changes', { event: 'insert', schema: 'public', table: 'poker_chat', filter: 'table_id=eq.' + tableId }, scheduleRefresh)
    .subscribe((st) => {
      /* the socket is the fast path; the timer is only the safety net, and it drops
         back to 2s the moment the socket is unhealthy, so a dropped connection can
         never leave the table waiting on the 5s safety net */
      const healthy = st === 'SUBSCRIBED';
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      pollTimer = setInterval(refresh, healthy ? 5000 : 2000);
      if (healthy) refresh();
    });
}
function scheduleRefresh() {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => { refreshTimer = null; refresh(); }, 60);
}

let refreshSeq = 0, refreshApplied = 0;
async function refresh() {
  if (!tableId || !sb) return;
  const mySeq = ++refreshSeq;
  const { data, error } = await sb.rpc('poker_state', { p_table_id: tableId });
  /* two refreshes can be in flight (the socket and the fallback poll); an older
     answer must not paint over a newer one */
  if (mySeq < refreshApplied) return;
  if (error) {
    if (/no such table/i.test(error.message)) {
      const e = $('#lobby-err');
      if (e) { e.hidden = false; e.textContent = 'الطاولة دي اتقفلت. ممكن تعمل طاولة جديدة أو تدخل بكود تاني.'; }
      voiceLeave();
      backToLobby();
      return;
    }
    if (/not seated/i.test(error.message)) {
      const e = $('#lobby-err');
      if (e) { e.hidden = false; e.textContent = 'مبقيتش على الطاولة دي. ممكن تدخل بكود تاني.'; }
      backToLobby();
      return;
    }
    say('مشكلة', arErr(error.message));
    return;
  }
  refreshApplied = mySeq;
  S = data;
  render();
  maybeTimeout();
  maybeBot();
}

/* If it is someone else's turn and the server has seen 75 seconds of silence,
   ask the server to fold them. The server holds the clock, not this page. */
function maybeTimeout() {
  const h = S && S.hand;
  if (!h || h.finished || !h.turn_since) return;
  const wait = (Date.now() - new Date(h.turn_since).getTime()) / 1000;
  if (wait < 75) return;
  if (Date.now() - lastTimeoutCall < 8000) return;
  lastTimeoutCall = Date.now();
  /* Any seated player may ring the bell, including the one whose clock it is: the
     server decides what the bell means (check with nothing to call, fold facing a
     bet) and hands the answer back, so the toast always says what really happened. */
  sb.rpc('poker_timeout', { p_table_id: tableId }).then(() => refresh());
}

function backToLobby() {
  try { localStorage.removeItem('mp.lastTable'); } catch (e) { /* private mode */ }
  if (voice.on || voice.ch) voiceLeave();
  if (channel) { sb.removeChannel(channel); channel = null; }
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  tableId = null; S = null;
  /* wipe the felt so a player who was taken off the table does not stare at a ghost of it */
  ['#cards', '#seats', '#hero-hand', '#log'].forEach((sel) => { const el = $(sel); if (el) el.innerHTML = ''; });
  const wb = $('#waitbox');
  if (wb) wb.hidden = true;
  const cl = $('#chat-list');
  if (cl) cl.innerHTML = '';
  lastChatId = 0; unread = 0; chatInit = false;
  renderChatBadge();
  $('#pot-n').textContent = '0';
  $('#t-code').textContent = '';
  const bar = $('#actions');
  if (bar) bar.hidden = true;
  const panel = $('#raise-panel');
  if (panel) panel.hidden = true;
  stopTimer();
  coach('الطاولة', 'سجّل دخولك وابدأ طاولة.');
  showSheet('sheet-lobby');
  loadLobby();
}

window.addEventListener('resize', () => { liftHero(); });

function renderShowdown(h) {
  const res = h.results || {};
  const names = {};
  (S.seats || []).forEach((s) => { names[s.seat] = s.name; });
  const hands = (res.hands || []).slice().sort((a, b) => b.score - a.score);
  const winSeats = {};
  (res.winners || []).forEach((w) => { winSeats[w.seat] = true; });
  const why = $('#show-why');
  const mySeat = S && S.you ? S.you.seat : -1;
  const mine = hands.find((x) => x.seat === mySeat) || null;
  if (hands.length >= 2) {
    const best = hands[0];
    /* When he was in the showdown the line is about him: what won, and what he held
       against it. Comparing two other players teaches him nothing about his own hand. */
    if (winSeats[mySeat]) {
      why.textContent = 'كسبت بـ ' + shortHand(best.score) + '.';
    } else if (mine) {
      why.textContent = (names[best.seat] || 'لاعب') + ' كسب بـ ' + shortHand(best.score)
        + '، وإنت كان معاك ' + shortHand(mine.score) + '.';
    } else {
      const second = hands.filter((x) => !winSeats[x.seat])[0] || hands[1];
      why.textContent = (names[best.seat] || 'لاعب') + ' كسب بـ ' + shortHand(best.score)
        + ' على ' + (names[second.seat] || 'لاعب') + ' (' + shortHand(second.score) + ').';
    }
  } else if (hands.length === 1) {
    why.textContent = (names[hands[0].seat] || 'لاعب') + ' لوحده في الشو داون: ' + nameHand(hands[0].score) + '.';
  } else {
    why.textContent = '';
  }
  const body = $('#show-body');
  body.innerHTML = '';
  hands.forEach((row) => {
    const r = document.createElement('div');
    r.className = 'show-row' + (winSeats[row.seat] ? ' win' : '');
    const who = document.createElement('div');
    who.className = 'who';
    who.textContent = (names[row.seat] || 'لاعب') + (winSeats[row.seat] ? ' ✓' : '');
    const nm = document.createElement('div');
    nm.className = 'nm';
    nm.textContent = nameHand(row.score);
    const five = document.createElement('div');
    five.className = 'five';
    (row.best_five || []).forEach((c) => five.appendChild(cardEl(c, 'mini')));
    r.appendChild(who); r.appendChild(nm); r.appendChild(five);
    body.appendChild(r);
  });
}

/* A face for every seat, drawn in the table's own palette rather than a letter.
   The pick is seeded by the hand, so a seat keeps its face for the length of a hand
   and a new hand reshuffles the table. Bots draw from a second set, so a bot is
   recognisable without reading its name. */
const FACES = [
  '<path d="M12 3c3 4 6 6 6 9a6 6 0 1 1-12 0c0-3 3-5 6-9z" fill="currentColor"/>',
  '<path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.6-7 9-7 9z" fill="currentColor"/>',
  '<circle cx="12" cy="7" r="3.2" fill="currentColor"/><circle cx="7" cy="15" r="3.2" fill="currentColor"/><circle cx="17" cy="15" r="3.2" fill="currentColor"/>',
  '<path d="M12 3l6 9-6 9-6-9z" fill="currentColor"/>',
  '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M12 5v3M12 16v3M5 12h3M16 12h3" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  '<path d="M4 17h16l-2-8-4 4-2-6-2 6-4-4z" fill="currentColor"/>',
  '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.3l6.1-.7z" fill="currentColor"/>',
  '<path d="M11 3h2v6h4v2h-4v8h4v2H7v-2h4V11H7V9h4z" fill="currentColor"/>'
];
const BOT_FACES = [
  '<rect x="5" y="7" width="14" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="9.5" cy="12.5" r="1.6" fill="currentColor"/><circle cx="14.5" cy="12.5" r="1.6" fill="currentColor"/><path d="M12 3v4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  '<circle cx="12" cy="12" r="3.4" fill="currentColor"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  '<path d="M8 8h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M9 12h6M9 15h4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'
];
function hash32(str) {
  let x = 2166136261;
  for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); }
  return (x >>> 0);
}
function avatarSeed(h, t, seat) {
  return (h && h.id ? h.id : (t && t.id ? t.id : 'x')) + ':' + seat;
}
function avatarSvg(isBot, seed) {
  const set = isBot ? BOT_FACES : FACES;
  return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">' + set[hash32(seed) % set.length] + '</svg>';
}

/* The pot counts up instead of jumping, so the eye can follow the money. */
let shownPot = 0, potAnim = null;
function paintPot(h) {
  const target = h ? h.pot : 0;
  const el = $('#pot-n');
  if (!el) return;
  if (!h || h.id !== shownPotHand) { shownPot = target; shownPotHand = h ? h.id : null; el.textContent = num(target); return; }
  if (potAnim) { clearInterval(potAnim); potAnim = null; }
  if (target === shownPot) { el.textContent = num(target); return; }
  const from = shownPot, steps = 12;
  let i = 0;
  potAnim = setInterval(() => {
    i += 1;
    const v = Math.round(from + (target - from) * (i / steps));
    el.textContent = num(v);
    if (i >= steps) { clearInterval(potAnim); potAnim = null; shownPot = target; el.textContent = num(target); }
  }, 30);
  shownPot = target;
}
let shownPotHand = null;
let lastBetSeq = null, lastStreet = null, lastAutoSeq = null;

function render() {
  if (!S) return;
  const t = S.table, h = S.hand;
  $('#t-blinds').textContent = t.small_blind + ' / ' + t.big_blind;
  $('#t-name').textContent = t.name;
  $('#t-code').textContent = t.code;
  $('#board').hidden = !h;
  paintPot(h);
  $('#street').textContent = h ? (STREETS[h.street] || h.street) : 'مستنية';

  const cards = $('#cards');
  cards.innerHTML = '';
  const sameHand = !!(h && h.id === lastHandId);
  const prevBoard = sameHand ? lastBoardLen : 0;
  let winCards = null;
  if (h && h.finished && h.results && h.results.hands && !h.results.by_fold) {
    const best = h.results.hands.slice().sort((a, b) => b.score - a.score)[0];
    if (best && best.best_five) winCards = new Set(best.best_five);
  }
  if (h) {
    (h.board || []).forEach((c, idx) => {
      const el = cardEl(c);
      if (idx >= prevBoard) { el.classList.add('flipin'); el.style.animationDelay = ((idx - prevBoard) * 90) + 'ms'; }
      if (winCards && winCards.has(c)) el.classList.add('win');
      cards.appendChild(el);
    });
    for (let i = (h.board || []).length; i < 5; i++) cards.appendChild(cardEl(null));
  }

  const seatsBox = $('#seats');
  seatsBox.innerHTML = '';
  const maxSeats = t.max_seats;
  const mySeat = S.you ? S.you.seat : 0;
  const players = (h && h.players && h.players.length) ? h.players : null;
  for (let i = 0; i < maxSeats; i++) {
    if (i === mySeat) continue;              // you are drawn under the felt, not in the ring
    const ring = (i - mySeat + maxSeats) % maxSeats;
    const p = placeOf(ring, maxSeats);
    const seatRow = (S.seats || []).find((s) => s.seat === i);
    const hp = players ? players.find((x) => x.seat === i) : null;
    const el = document.createElement('div');
    const isTurn = h && !h.finished && h.turn_seat === i;
    const folded = hp ? hp.folded : false;
    const shown = !!(h && h.finished && h.results && h.results.hands && !h.results.by_fold);
    const wonSeat = shown && (h.results.winners || []).some((w) => w.seat === i);
    el.className = 'seat' + (maxSeats === 9 ? ' tight' : '') + (folded ? ' folded' : '')
      + (isTurn ? ' turn' : '') + (i === mySeat ? ' hero' : '')
      + (shown && !wonSeat ? ' lose' : '') + (wonSeat ? ' won' : '')
      + ((seatRow && (seatRow.user_id || seatRow.is_bot)) ? '' : ' empty');
    el.style.left = p.x + '%';
    el.style.top = p.y + '%';
    el.dataset.seat = i;

    const av = document.createElement('div');
    av.className = 'av' + (seatRow && seatRow.is_bot ? ' bot' : '');
    const nm = (seatRow && seatRow.name) || '';
    av.innerHTML = taken(seatRow) ? avatarSvg(seatRow.is_bot, avatarSeed(h, t, i)) : '+';
    if (h && h.button_seat === i) { const d = document.createElement('i'); d.className = 'dbtn'; d.textContent = 'D'; av.appendChild(d); }
    if (isTurn) av.classList.add('acting');
    el.appendChild(av);
    /* the owner can rename any seat straight from the table */
    if (taken(seatRow) && S.you && S.you.is_owner && i !== mySeat) {
      const rn = document.createElement('button');
      rn.type = 'button';
      rn.className = 'rn';
      rn.textContent = '✎';
      rn.setAttribute('aria-label', 'غيّر اسم ' + (nm || 'اللاعب'));
      rn.addEventListener('click', (ev) => { ev.stopPropagation(); askRename(i, nm); });
      el.appendChild(rn);
    }

    const nameEl = document.createElement('div');
    nameEl.className = 'nm' + (i === mySeat ? ' me' : '');
    nameEl.textContent = (nm || 'فاضي') + ((seatRow && seatRow.away) ? ' · غايب' : '')
      + ((taken(seatRow) && seatRow.stack === 0) ? ' · خلص شيبسه' : '');
    el.appendChild(nameEl);

    const st = document.createElement('div');
    st.className = 'st';
    setNum(st, hp ? hp.stack : (seatRow ? seatRow.stack : 0), true);
    el.appendChild(st);

    if (hp && !hp.folded && i !== mySeat) {
      const mc = document.createElement('div');
      mc.className = 'mini-cards';
      mc.appendChild(cardEl(null, 'mini back'));
      mc.appendChild(cardEl(null, 'mini back'));
      el.appendChild(mc);
    }
    if (hp && hp.bet > 0) {
      const bet = document.createElement('div');
      bet.className = 'bet';
      bet.textContent = num(hp.bet);
      el.appendChild(bet);
    }
    if (S.you.is_owner && taken(seatRow) && i !== mySeat) {
      const kick = document.createElement('button');
      kick.type = 'button';
      kick.className = 'kick';
      kick.textContent = '×';
      kick.setAttribute('aria-label', 'اطلع ' + (nm || 'اللاعب'));
      kick.addEventListener('click', (ev) => { ev.stopPropagation(); askKick(i, nm || 'اللاعب'); });
      el.appendChild(kick);
    }
    if (hp && hp.last_action && h && !h.finished) {
      const badge = document.createElement('div');
      badge.className = 'pact' + (hp.last_action === 'fold' ? ' fold' : '');
      badge.textContent = ACTIONS[hp.last_action] || hp.last_action;
      el.appendChild(badge);
    }
    seatsBox.appendChild(el);
  }

  const hero = $('#hero-hand');
  hero.innerHTML = '';
  hero.classList.toggle('myturn', !!(h && !h.finished && h.turn_seat === mySeat));
  const mine = (S.you && S.you.cards) ? S.you.cards : [];
  const heroCards = document.createElement('div');
  heroCards.className = 'hero-cards';
  /* your own two cards turn over one after the other when a new hand is dealt */
  const freshHand = !!(h && h.id !== lastHandId);
  mine.forEach((c, i) => {
    const el = cardEl(c, 'hero');
    if (freshHand) { el.classList.add('flipin'); el.style.animationDelay = (i * 120) + 'ms'; }
    heroCards.appendChild(el);
  });
  hero.appendChild(heroCards);

  const heroTag = document.createElement('div');
  heroTag.className = 'hero-tag';
  const meSeat = (S.seats || []).find((s) => s.seat === mySeat);
  const mePlayer = players ? players.find((x) => x.seat === mySeat) : null;
  if (h && h.button_seat === mySeat) { const d = document.createElement('i'); d.className = 'dbtn'; d.textContent = 'D'; heroTag.appendChild(d); }
  const nb = document.createElement('b');
  nb.textContent = meSeat ? meSeat.name : 'أنت';
  heroTag.appendChild(nb);
  const stx = document.createElement('span');
  stx.textContent = num(mePlayer ? mePlayer.stack : (meSeat ? meSeat.stack : 0));
  heroTag.appendChild(stx);
  if (mePlayer && mePlayer.last_action && h && !h.finished) {
    const bd = document.createElement('span');
    bd.className = 'pact';
    bd.textContent = ACTIONS[mePlayer.last_action] || mePlayer.last_action;
    heroTag.appendChild(bd);
  }
  hero.appendChild(heroTag);

  const readCards = $('#hand-readout-cards');
  readCards.innerHTML = '';
  mine.forEach((c) => readCards.appendChild(cardEl(c, 'sm')));
  const myPlayer = players ? players.find((x) => x.seat === mySeat) : null;
  $('#hand-readout-name').textContent = myPlayer
    ? (myPlayer.folded ? 'فولدت' : (myPlayer.all_in ? 'أول إن' : 'في الإيد'))
    : (mine.length ? 'مستني الإيد' : '—');
  $('#hand-readout-stack').textContent = myPlayer ? num(myPlayer.stack) + ' شيب' : '';

  renderStatus();
  renderActions();
  renderLog();
  renderChat();
  paintTimer();
  startTimer();
  afterRender(h);
}

function findMe(h) { return (h.players || []).find((p) => p.seat === S.you.seat) || { bet: 0, stack: 0, folded: true }; }

/* ---------- table chat ----------
   The messages come from the database inside poker_state, so a refresh keeps them and
   only a seated player can read them. A new row nudges the state refresh through
   Realtime, which checks the same policy before it delivers the row. */
function renderChat() {
  const list = $('#chat-list');
  if (!list) return;
  const msgs = (S && S.chat) || [];
  const mySeat = S && S.you ? S.you.seat : -1;
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
  list.innerHTML = '';
  msgs.forEach((m) => {
    const d = document.createElement('div');
    d.className = 'cm' + (m.seat === mySeat ? ' mine' : '');
    const who = document.createElement('div');
    who.className = 'who';
    who.textContent = (m.name || 'لاعب') + (m.seat === mySeat ? ' (أنت)' : '');
    const tx = document.createElement('div');
    tx.className = 'tx';
    tx.textContent = m.body;
    d.appendChild(who); d.appendChild(tx);
    list.appendChild(d);
  });
  const empty = $('#chat-empty');
  if (empty) empty.hidden = msgs.length > 0;
  const newest = msgs.length ? msgs[msgs.length - 1].id : 0;
  const sheet = $('#sheet-chat');
  const closed = !sheet || sheet.hidden;
  if (chatInit) {
    const fresh = msgs.filter((m) => m.id > lastChatId && m.seat !== mySeat).length;
    if (closed && fresh) { unread += fresh; renderChatBadge(); }
  }
  lastChatId = Math.max(lastChatId, newest);
  chatInit = true;
  if (!closed && atBottom) list.scrollTop = list.scrollHeight;
}
function renderChatBadge() {
  const b = $('#chat-badge');
  if (!b) return;
  b.hidden = unread <= 0;
  b.textContent = unread > 9 ? '9+' : String(unread);
}
async function sendChat() {
  const inp = $('#chat-in');
  const body = (inp && inp.value || '').trim();
  if (!body || !tableId) return;
  inp.value = '';
  const { error } = await sb.rpc('poker_say', { p_table_id: tableId, p_body: body });
  if (error) { err('chat-err', error.message); inp.value = body; return; }
  err('chat-err', '');
  refresh();
}

/* The showdown and chat sheets are taller than the strip they cover, and the hero's
   own cards live in that strip: lift the row above whichever of them is open, but
   never so far that it climbs into the board. */
function liftHero() {
  const el = $('#hero-hand');
  if (!el) return;
  el.style.bottom = '';
  const open = ['#sheet-show', '#sheet-chat'].map((s) => $(s)).filter((x) => x && !x.hidden);
  if (!open.length) return;
  const sIn = open[0].querySelector('.sheet-in');
  if (!sIn) return;
  const hb = el.getBoundingClientRect(), sb = sIn.getBoundingClientRect();
  const need = Math.round(hb.bottom - sb.top + 10);
  if (need <= 0) return;
  const cards = $('#cards');
  const cb = cards ? cards.getBoundingClientRect() : null;
  const maxLift = cb ? Math.max(0, Math.round(hb.top - cb.bottom - 6)) : need;
  const lift = Math.min(need, maxLift);
  if (lift > 0) el.style.bottom = ((parseFloat(getComputedStyle(el).bottom) || 0) + lift) + 'px';
}

let lastSitIn = 0;
/* If the server still has me marked away while this page is open and polling, clear it:
   a timeout or a closed tab must never leave me unable to be dealt in. */
function selfSitIn() {
  if (!S || !S.you || !tableId) return;
  const mine = (S.seats || []).find((x) => x.seat === S.you.seat);
  if (!mine || !mine.away) return;
  if (Date.now() - lastSitIn < 8000) return;
  lastSitIn = Date.now();
  sb.rpc('poker_sit_in', { p_table_id: tableId });
}

function afterRender(h) {
  renderVoiceMarks();     /* the seat ring is rebuilt on every refresh */
  selfSitIn();
  /* chips fly for a new action that put money in, once per action */
  const acts = (h && h.actions) || [];
  const lastAct = acts.length ? acts[acts.length - 1] : null;
  if (lastAct && lastAct.seq !== lastBetSeq && lastAct.amount > 0
      && ['call', 'raise', 'bet', 'allin'].includes(lastAct.action)) {
    lastBetSeq = lastAct.seq;
    flyBet(lastAct.seat, lastAct.amount);
  } else if (lastAct) { lastBetSeq = lastAct.seq; }
  /* the street changes with a transition rather than a swap */
  if (h && h.street !== lastStreet) {
    lastStreet = h.street;
    const b = $('#board');
    if (b) { b.classList.remove('streetin'); void b.offsetWidth; b.classList.add('streetin'); }
  }
  /* the winner's cards lift, everyone else's dim */
  const heroEl = $('#hero-hand');
  if (heroEl) {
    const winners = new Set(((h && h.results && h.results.winners) || []).map((w) => w.seat));
    const mineSeat = S && S.you ? S.you.seat : -1;
    heroEl.classList.toggle('win', !!(h && h.finished && winners.has(mineSeat)));
    heroEl.classList.toggle('lose', !!(h && h.finished && h.results && h.results.hands && !winners.has(mineSeat)));
  }
  /* the clock's own move is flagged in the database, so every screen can say what it
     was, once, including the player who was timed out */
  if (lastAct && lastAct.auto && lastAct.seq !== lastAutoSeq) {
    lastAutoSeq = lastAct.seq;
    const who = (S.seats || []).find((x) => x.seat === lastAct.seat);
    const mine = lastAct.seat === (S.you ? S.you.seat : -1);
    const verb = lastAct.action === 'check' ? 'تشيك' : 'فولد';
    say('الوقت خلص', mine ? 'وقتك خلص، اتحسبلك ' + verb + '.'
      : (who ? who.name : 'اللاعب') + ' وقته خلص واتحسبله ' + verb + '.', 7000);
  }
  const wb = $('#waitbox');
  if (wb) wb.classList.toggle('done', !!(h && h.finished));
  /* A new hand starts behind the sheet the last hand's showdown opened: close it, so
     nothing drawn for the old hand can stand between him and a turn the server has
     already given him. */
  if (h && !h.finished) { const sh = $('#sheet-show'); if (sh && !sh.hidden) hideSheet('sheet-show'); }
  if (h && h.finished && !(h.results && h.results.by_fold) && h.id !== lastFlyHand) {
    const w = (h.results && h.results.winners || [])[0];
    if (w) { lastFlyHand = h.id; flyPot(w.seat); }
  }
  if (h && h.finished && h.results && h.results.hands && !h.results.by_fold && h.id !== lastShowHand) {
    lastShowHand = h.id;
    renderShowdown(h);
    showSheet('sheet-show');
  }
  lastHandId = h ? h.id : null;
  lastBoardLen = h ? (h.board || []).length : 0;
}

/* ---------- turn countdown ----------
   The clock lives on the server: poker_timeout folds whoever's turn it is 75 seconds
   after poker_hands.turn_since. The page only reads that timestamp, so the number it
   shows is the number the server will act on, and a refresh cannot restart it. */
const TURN_LIMIT = 75;
let timerTick = null, lastTimeoutHand = null;
function secondsLeft() {
  const h = S && S.hand;
  if (!h || h.finished || h.turn_seat === null || h.turn_seat === undefined || !h.turn_since) return null;
  const elapsed = (Date.now() - new Date(h.turn_since).getTime()) / 1000;
  return Math.max(0, Math.ceil(TURN_LIMIT - elapsed));
}
function paintTimer() {
  const pill = $('#turn-timer'), n = $('#tt-n');
  const left = secondsLeft();
  const mineTurn = !!(S && S.hand && S.you && S.hand.turn_seat === S.you.seat);
  if (pill && n) {
    if (left === null) { pill.hidden = true; }
    else {
      pill.hidden = false;
      n.textContent = String(left);
      pill.classList.toggle('low', left <= 10);
      pill.title = mineTurn ? 'وقتك' : 'وقت اللاعب';
    }
  }
  document.querySelectorAll('#seats .seat .tt').forEach((e) => e.remove());
  const h = S && S.hand;
  if (h && !h.finished && h.turn_seat !== null && left !== null) {
    const seatEl = document.querySelector('#seats .seat[data-seat="' + h.turn_seat + '"]');
    if (seatEl) {
      const d = document.createElement('span');
      d.className = 'tt';
      d.textContent = String(left);
      seatEl.appendChild(d);
    }
  }
}
function startTimer() { if (!timerTick) timerTick = setInterval(paintTimer, 500); }
function stopTimer() {
  if (timerTick) { clearInterval(timerTick); timerTick = null; }
  const pill = $('#turn-timer');
  if (pill) pill.hidden = true;
}

function renderStatus() {
  const h = S.hand, mySeat = S.you.seat;
  const box = $('#waitbox');
  const ownerName = S.table.owner_name || 'لاعب';
  const iOwn = !!S.you.is_owner;
  const funded = (S.seats || []).filter((s) => taken(s) && s.stack > 0 && !s.away).length;
  const broke = (S.seats || []).filter((s) => taken(s) && s.stack === 0).map((s) => s.name);
  /* an away seat and a broke seat both stop the deal, and they are not the same thing:
     saying "his chips ran out" about a player who is merely away is a lie on screen */
  const awayNames = (S.seats || []).filter((s) => taken(s) && s.away).map((s) => s.name);
  const ng = $('#b-newgame');
  if (ng) ng.hidden = !iOwn || !!(h && !h.finished);
  const rb = $('#b-rebuy');
  if (rb) {
    rb.hidden = !S.you.can_rebuy;
    if (S.you.can_rebuy) rb.textContent = 'اشتري من جديد بـ ' + num(S.table.starting_stack);
  }
  if (!h) {
    const seated = (S.seats || []).filter((s) => taken(s)).length;
    box.hidden = false;
    let line = seated < 2 ? 'مستنيين لاعب تاني. ابعت الدعوة لصاحبك.' : 'الطاولة جاهزة.';
    if (seated >= 2 && funded < 2) {
      line = awayNames.length
        ? (awayNames.join(' و') + ' غايب عن الطاولة، مش هيتوزعله لحد ما يرجع.')
        : (broke.join(' و') || 'لاعب') + ' خلص شيبسه. لازم يشتري عشان نكمل.';
    }
    if (!iOwn) line = 'صاحب الطاولة ' + ownerName + ' هو اللي بيبدأ الإيد.';
    $('#wait-text').textContent = line;
    const startBtn = $('#b-start');
    startBtn.hidden = seated < 2 || !iOwn;
    startBtn.textContent = 'ابدأ إيد';
    statusCoach('الطاولة', seated < 2 ? 'مستنيين لاعب تاني عشان نبدأ.'
      : (funded < 2 ? (awayNames.length ? awayNames.join(' و') + ' غايب، مستنيينه يرجع.'
                                        : (broke.join(' و') || 'لاعب') + ' خلص شيبسه، مستنيينه يشتري.')
      : (iOwn ? 'اضغط ابدأ إيد.' : 'صاحب الطاولة ' + ownerName + ' بيبدأ الإيد.')));
    return;
  }
  if (h.finished) {
    const res = h.results || {};
    box.hidden = false;
    $('#wait-text').textContent = iOwn ? 'الإيد اللي فاتت خلصت.' : 'مستنيين ' + ownerName + ' يبدأ إيد جديدة.';
    const startBtn = $('#b-start');
    startBtn.hidden = !iOwn;
    startBtn.textContent = 'إيد جديدة';
    /* The end of a hand is what he learns from, so the line names the hand that won,
       the hand he held, and what beat it - not just who took the chips. */
    const names = {};
    (S.seats || []).forEach((x) => { names[x.seat] = x.name; });
    const winners = res.winners || [];
    const hands = (res.hands || []).slice().sort((a, b) => b.score - a.score);
    const scoreOf = (seat) => { const row = hands.find((x) => x.seat === seat); return row ? row.score : null; };
    const mineRow = hands.find((x) => x.seat === mySeat) || null;
    if (res.by_fold) {
      const w = winners[0];
      const who = (S.seats || []).find((x) => x.seat === (w ? w.seat : -1));
      statusCoach('الإيد خلصت', 'كسبها ' + (who ? who.name : 'لاعب') + ' بـ ' + num(w ? w.amount : 0)
        + ' من غير شو داون، الباقي فولد.');
      return;
    }
    const won = winners.map((w) => {
      const sc = scoreOf(w.seat);
      const who = w.seat === mySeat ? '' : (names[w.seat] || 'لاعب') + ' ';
      return who + num(w.amount) + (sc != null ? ' بـ ' + shortHand(sc) : '');
    }).join(' · ');
    if (winners.some((w) => w.seat === mySeat)) {
      statusCoach(winners.length > 1 ? 'قسمتوها' : 'كسبت', won + '.');
    } else {
      const best = hands[0];
      const bestName = best ? (names[best.seat] || 'لاعب') : 'لاعب';
      const bestHand = best ? shortHand(best.score) : '';
      statusCoach('خسرت', mineRow
        ? bestName + ' كسب بـ ' + bestHand + '، وإنت كان معاك ' + shortHand(mineRow.score) + '.'
        : bestName + ' كسب بـ ' + bestHand + '، وإنت كنت فولدت قبل الشو داون.');
    }
    return;
  }
  box.hidden = true;
  const turnSeat = h.turn_seat;
  const turnPlayer = (S.seats || []).find((s) => s.seat === turnSeat);
  const mine = findMe(h);
  if (turnSeat === mySeat) {
    statusCoach('دورك', 'فولد، ' + (h.current_bet > mine.bet ? 'كول ' + num(Math.min(h.current_bet - mine.bet, mine.stack)) : 'تشيك') + '، أو رايز.');
    return;
  }
  const who = turnPlayer ? turnPlayer.name : 'لاعب';
  const waited = h.turn_since ? (Date.now() - new Date(h.turn_since).getTime()) / 1000 : 0;
  if (waited >= 75) {
    statusCoach('مستني', who + ' مش بيرد، بيتفولد لوحده دلوقتي.');
  } else if (waited >= 15) {
    statusCoach('مستني', who + ' مش بيرد · بيتفولد لوحده بعد ' + Math.max(0, Math.round(75 - waited)) + ' ثانية.');
  } else {
    statusCoach('مستني', 'الدور على ' + who + '.');
  }
}

function renderActions() {
  const bar = $('#actions');
  if (bar) bar.hidden = !S || !tableId;
  if (!S || !S.hand) return;
  const h = S.hand, mySeat = S.you.seat;
  const fold = $('#b-fold'), call = $('#b-call'), raise = $('#b-raise');
  const mine = h ? findMe(h) : null;
  const myTurn = !!(h && !h.finished && h.turn_seat === mySeat && mine && !mine.folded && !mine.all_in);
  fold.disabled = !myTurn; call.disabled = !myTurn; raise.disabled = !myTurn;
  if (!myTurn) { call.textContent = 'Check'; raise.textContent = 'Raise'; return; }
  const toCall = Math.max(0, h.current_bet - mine.bet);
  const maxTo = mine.bet + mine.stack;
  call.textContent = toCall > 0 ? 'Call ' + num(Math.min(toCall, mine.stack)) : 'Check';
  raise.textContent = maxTo > h.current_bet ? 'Raise' : 'All in';
}

function renderLog() {
  const box = $('#log');
  const h = S.hand;
  const acts = (h && h.actions) || [];
  const names = {};
  (S.seats || []).forEach((s) => { names[s.seat] = s.name; });
  ((h && h.players) || []).forEach((p) => { if (p.name) names[p.seat] = p.name; });
  box.innerHTML = '';
  const line = (html, cls) => {
    const d = document.createElement('div');
    d.className = 'lg' + (cls ? ' ' + cls : '');
    d.innerHTML = html;
    box.appendChild(d);
  };
  if (!acts.length) line(h && h.finished ? 'الإيد خلصت. مفيش حركات في السجل.' : 'لسه مفيش حركات في الإيد دي.');
  let lastStreet = null;
  const put = {};                      /* chips each seat has put in on the current street */
  acts.slice(-60).forEach((a) => {
    if (a.street !== lastStreet) {
      lastStreet = a.street;
      Object.keys(put).forEach((k) => { delete put[k]; });
      line('<span class="st">' + (STREETS[a.street] || a.street) + '</span>');
    }
    const nm = names[a.seat] || ('كرسي ' + (a.seat + 1));
    const paid = a.amount || 0;
    if (!(a.seat in put)) {
      /* pre-flop a seat may already have a blind in before its first action */
      let seed = 0;
      if (a.street === 'preflop') {
        if (a.seat === h.sb_seat) seed = S.table.small_blind;
        else if (a.seat === h.bb_seat) seed = S.table.big_blind;
      }
      put[a.seat] = seed;
    }
    put[a.seat] = (put[a.seat] || 0) + paid;
    const raising = a.action === 'raise' || a.action === 'bet' || a.action === 'allin';
    /* the log shows chips put in; a raise reads as the level it took the bet to */
    const shown = raising ? put[a.seat] : paid;
    const label = raising && a.action !== 'allin' ? (ACTIONS[a.action] || a.action) + ' لـ' : (ACTIONS[a.action] || a.action);
    line('<b>' + nm + '</b> ' + label + (shown ? ' <b>' + num(shown) + '</b>' : ''));
  });
  if (h && h.finished) {
    const res = h.results || {};
    const parts = (res.winners || []).map((w) => {
      const row = (res.hands || []).find((x) => x.seat === w.seat);
      return (names[w.seat] || 'لاعب') + ' ' + num(w.amount) + (row ? ' بـ ' + shortHand(row.score) : '');
    });
    line('خلصت: ' + (parts.join(' · ') || '-') + (res.by_fold ? ' (فولد)' : ''), 'res');
  }
  const why = $('#b-why');
  if (why) why.hidden = !(h && h.finished && h.results && h.results.hands && !h.results.by_fold);
  box.scrollTop = box.scrollHeight;
}

/* no table loaded means no hand to act on: the bar is hidden, and a tap that still
   lands on it (before the next paint) must do nothing at all */
const canAct = () => !!(S && S.hand && tableId);
$('#b-fold').addEventListener('click', () => { if (canAct()) act('fold'); });
$('#b-call').addEventListener('click', () => {
  if (!canAct()) return;
  const h = S.hand, mine = findMe(h);
  act(Math.max(0, h.current_bet - mine.bet) > 0 ? 'call' : 'check');
});
$('#b-chat').addEventListener('click', () => { if (!S) return; renderChat(); showSheet('sheet-chat'); });
$('#b-chat-send').addEventListener('click', sendChat);
$('#chat-in').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendChat(); } });
$('#b-raise').addEventListener('click', () => { if (canAct()) openRaise(); });
$('#b-start').addEventListener('click', async () => {
  const { error } = await sb.rpc('poker_start_hand', { p_table_id: tableId });
  if (error) say('مش هينفع', arErr(error.message));
  refresh();
});
$('#b-share').addEventListener('click', async () => {
  if (!S) return;
  const link = location.origin + location.pathname + '?code=' + S.table.code;
  try {
    if (navigator.share) await navigator.share({ title: 'بوكر', text: 'كود الطاولة ' + S.table.code, url: link });
    else { await navigator.clipboard.writeText(link); coach('اتنسخ', 'لينك الطاولة اتنسخ. ابعته لصاحبك.'); }
  } catch (e) { /* cancelled */ }
});

async function act(action, amount) {
  if (!tableId || !S || !S.hand) return;      /* no table loaded: the bar is hidden, and a stray tap is inert */
  const { error } = await sb.rpc('poker_act', {
    p_table_id: tableId, p_action: action, p_amount: amount == null ? null : Math.round(amount)
  });
  if (error) say('مش هينفع', arErr(error.message));
  refresh();
}

let raiseMin = 0, raiseMax = 0;
/* The chip number on its own says nothing to a player who is learning. The raise is
   also shown as a share of the pot, which is the number that means something: a raise
   to 60 when the pot is 40 is 40 chips into a 40 pot, so 100% of the pot. */
function raisePct() {
  const h = S && S.hand;
  if (!h || h.pot <= 0) return '';
  const add = raiseTo - h.current_bet;
  /* one unit all the way up: a beginner reads this line to learn what a raise means,
     so it stays a percentage of the pot even when the number gets large */
  return Math.round((add / h.pot) * 100) + '% من البوت';
}
function paintRaise() {
  const amt = $('#rp-amount');
  if (amt && document.activeElement !== amt) amt.value = num(raiseTo);
  const pct = $('#rp-pct');
  if (pct) pct.textContent = raisePct();
  const slider = $('#rp-slider');
  if (slider && String(slider.value) !== String(raiseTo)) slider.value = String(raiseTo);
}
function clampRaise(v) {
  if (!isFinite(v)) return raiseMin;
  return Math.max(raiseMin, Math.min(raiseMax, Math.round(v)));
}
function openRaise() {
  if (!S || !S.hand) return;
  const h = S.hand, mine = findMe(h);
  raiseMax = mine.bet + mine.stack;
  raiseMin = Math.min(raiseMax, Math.max(h.current_bet + h.min_raise, mine.bet + 1));
  raiseTo = raiseMin;
  const slider = $('#rp-slider');
  slider.min = String(raiseMin);
  slider.max = String(raiseMax);
  slider.step = '1';
  slider.value = String(raiseMin);
  $('#rp-hint').textContent = 'من ' + num(raiseMin) + ' لـ ' + num(raiseMax);
  paintRaise();
  $('#raise-panel').hidden = false;
}
$('#rp-slider').addEventListener('input', (e) => {
  raiseTo = +e.target.value;
  paintRaise();
});
/* the same amount, typed. It follows the slider and the slider follows it. */
$('#rp-amount').addEventListener('input', (e) => {
  const digits = (e.target.value || '').replace(/[^0-9]/g, '');
  if (digits !== e.target.value) e.target.value = digits;
  if (!digits) return;                       /* let him clear it while typing */
  raiseTo = clampRaise(+digits);
  const pct = $('#rp-pct');
  if (pct) pct.textContent = raisePct();
  const slider = $('#rp-slider');
  if (slider) slider.value = String(raiseTo);
});
$('#rp-amount').addEventListener('blur', () => {
  raiseTo = clampRaise(+($('#rp-amount').value || 0));
  paintRaise();
});
document.querySelectorAll('#raise-panel [data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const h = S.hand, mine = findMe(h);
    const maxTo = mine.bet + mine.stack;
    const minTo = Math.min(maxTo, Math.max(h.current_bet + h.min_raise, mine.bet + 1));
    const preset = btn.dataset.preset;
    let v = minTo;
    if (preset === 'half') v = h.current_bet + Math.round(h.pot * 0.5);
    if (preset === 'pot') v = h.current_bet + h.pot;
    if (preset === 'allin') v = maxTo;
    raiseTo = Math.max(minTo, Math.min(maxTo, v));
    paintRaise();
  });
});
$('#rp-cancel').addEventListener('click', () => { $('#raise-panel').hidden = true; });
$('#rp-ok').addEventListener('click', () => {
  $('#raise-panel').hidden = true;
  const h = S.hand, mine = findMe(h);
  const maxTo = mine.bet + mine.stack;
  act(raiseTo >= maxTo ? 'allin' : 'raise', raiseTo);
});
$('#coach-main').addEventListener('click', () => {
  renderLog();
  showSheet('sheet-log');
});
$('#b-why').addEventListener('click', () => {
  const h = S && S.hand;
  if (h && h.finished && h.results && h.results.hands) { renderShowdown(h); showSheet('sheet-show'); }
});
document.querySelectorAll('[data-close]').forEach((b) => {
  b.addEventListener('click', () => hideSheet(b.dataset.close));
});
$('#b-rebuy').addEventListener('click', async () => {
  const { error } = await sb.rpc('poker_rebuy', { p_table_id: tableId });
  if (error) { say('مش عارف', arErr(error.message)); return; }
  coach('رجعت', 'خدت شيبس جديدة، هتلاقي نفسك في الإيد الجاية.');
  refresh();
});
/* ---------- voice: peer to peer audio, signalled over a private Realtime channel ---------- */
let voice = { on: false, ch: null, stream: null, peers: new Map(), here: new Set(),
  state: 'off', muted: false, mutedPeers: new Set(), ctx: null, meters: new Map(), level: new Map() };

function voiceSend(payload) {
  if (voice.ch) voice.ch.send({ type: 'broadcast', event: 'sig', payload: payload });
}
function seatOf(uid) {
  return (S && S.seats || []).find((x) => x.user_id === uid) || null;
}
function voicePeer(uid) {
  let pc = voice.peers.get(uid);
  if (pc) return pc;
  pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  if (voice.stream) voice.stream.getTracks().forEach((t) => pc.addTrack(t, voice.stream));
  pc.onicecandidate = (e) => { if (e.candidate) voiceSend({ kind: 'ice', to: uid, from: me.id, candidate: e.candidate }); };
  pc.ontrack = (e) => {
    const a = new Audio();
    a.srcObject = e.streams[0];
    a.autoplay = true;
    a.setAttribute('playsinline', '');
    a.play().catch(() => {});
    voice.here.add(uid);
    voiceMeter(uid, e.streams[0]);
    renderVoiceMarks();
  };
  voice.peers.set(uid, pc);
  return pc;
}
function voiceMaybeOffer(uid) {
  if (!voice.on || !uid || me.id >= uid) return;
  const pc = voice.peers.get(uid);
  if (pc && (pc.connectionState === 'connected' || pc.connectionState === 'connecting' || pc.connectionState === 'new')) return;
  voiceOffer(uid);
}
async function voiceOffer(uid) {
  const pc = voicePeer(uid);
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  voiceSend({ kind: 'offer', to: uid, from: me.id, sdp: pc.localDescription });
}
async function voiceSignal(p) {
  if (!p || !p.from || p.from === me.id) return;
  if (p.to !== me.id && p.to !== '*') return;
  if (p.kind === 'mute') {
    if (p.muted) voice.mutedPeers.add(p.from); else voice.mutedPeers.delete(p.from);
    paintVoice();
    return;
  }
  if (p.kind === 'hello' || p.kind === 'hello-ack') {
    voice.here.add(p.from);
    if (p.muted) voice.mutedPeers.add(p.from); else voice.mutedPeers.delete(p.from);
    paintVoice();
    renderVoiceMarks();
    if (me.id < p.from) voiceMaybeOffer(p.from);
    else if (p.kind === 'hello') voiceSend({ kind: 'hello-ack', to: p.from, from: me.id });
    return;
  }
  if (p.kind === 'bye') {
    voice.here.delete(p.from);
    const pc = voice.peers.get(p.from);
    if (pc) { try { pc.close(); } catch (e) {} voice.peers.delete(p.from); }
    renderVoiceMarks();
    return;
  }
  if (!seatOf(p.from) || (seatOf(p.from) || {}).is_bot) return;   /* only players at this table */
  if (p.kind === 'offer') {
    const pc = voicePeer(p.from);
    await pc.setRemoteDescription(p.sdp);
    const ans = await pc.createAnswer();
    await pc.setLocalDescription(ans);
    voiceSend({ kind: 'answer', to: p.from, from: me.id, sdp: pc.localDescription });
  } else if (p.kind === 'answer') {
    const pc = voice.peers.get(p.from);
    if (pc) await pc.setRemoteDescription(p.sdp);
  } else if (p.kind === 'ice') {
    const pc = voice.peers.get(p.from);
    if (pc) { try { await pc.addIceCandidate(p.candidate); } catch (e) {} }
  }
}
/* ---------- voice: who is actually speaking, and the mute switch ----------
   The waves come from the real signal, not from a guess: an AnalyserNode on every
   stream (each peer's and his own) reports its level, and the bars only move while
   that level is above room noise. Muting disables the outgoing track, so the others
   really stop hearing him, and the state is broadcast so their screens say so. */
const MIC_ON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z" fill="currentColor"/><path d="M6 11a6 6 0 0 0 12 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 17v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const MIC_OFF_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z" fill="currentColor" opacity=".45"/><path d="M6 11a6 6 0 0 0 12 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".45"/><path d="M12 17v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".45"/><path d="M4 4l16 16" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
const MIC_BADGE_SVG = '<svg viewBox="0 0 24 24" width="9" height="9" aria-hidden="true"><path d="M12 4a2 2 0 0 0-2 2v5a2 2 0 0 0 4 0V6a2 2 0 0 0-2-2z" fill="currentColor"/><path d="M4 4l16 16" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';

function voiceCtx() {
  if (!voice.ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    try { voice.ctx = new C(); } catch (e) { voice.ctx = null; }
  }
  if (voice.ctx && voice.ctx.state === 'suspended') voice.ctx.resume().catch(() => {});
  return voice.ctx;
}
function voiceMeter(uid, stream) {
  const ctx = voiceCtx();
  if (!ctx || !stream || !stream.getAudioTracks || !stream.getAudioTracks().length) return;
  try {
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    an.smoothingTimeConstant = 0.55;
    src.connect(an);   /* analyser only: nothing is played twice through the speakers */
    voice.meters.set(uid, { an: an, buf: new Float32Array(an.fftSize) });
  } catch (e) {}
}
function voiceLoop() {
  if (!voice.on) return;
  const now = Date.now();
  voice.meters.forEach((m, uid) => {
    m.an.getFloatTimeDomainData(m.buf);
    let sum = 0;
    for (let i = 0; i < m.buf.length; i++) sum += m.buf[i] * m.buf[i];
    const rms = Math.sqrt(sum / m.buf.length);
    const cur = voice.level.get(uid) || 0;
    /* rise at once, fall slowly, and stay at zero under the noise floor so a quiet
       room does not keep every seat lit */
    const next = rms > 0.05 ? Math.min(1, cur + 0.55) : Math.max(0, cur - 0.09);
    voice.level.set(uid, next < 0.04 ? 0 : next);
  });
  paintVoice(now);
}
let voiceLoopTimer = null;
function startVoiceLoop() {
  if (voiceLoopTimer) return;
  voiceLoopTimer = setInterval(voiceLoop, 90);
}
function barsFor(host, before) {
  let spk = host.querySelector('.spk');
  if (!spk) {
    spk = document.createElement('div');
    spk.className = 'spk';
    spk.innerHTML = '<i></i><i></i><i></i>';
    if (before && before.parentNode === host) host.insertBefore(spk, before); else host.appendChild(spk);
  }
  return spk;
}
function paintBars(spk, lv, now) {
  const live = lv > 0.08;
  spk.classList.toggle('on', live);
  const bars = spk.children;
  for (let i = 0; i < bars.length; i++) {
    const wobble = 0.55 + 0.45 * Math.abs(Math.sin(now / 120 + i * 1.7));
    bars[i].style.height = (live ? Math.round(4 + lv * 16 * wobble) : 3) + 'px';
  }
}
function paintVoice(now) {
  if (!voice.on) return;
  const t = now || Date.now();
  (S && S.seats || []).forEach((x) => {
    if (!x.user_id || x.is_bot) return;
    const el = document.querySelector('#seats .seat[data-seat="' + x.seat + '"]');
    if (!el) return;
    paintBars(barsFor(el), voice.level.get(x.user_id) || 0, t);
    let badge = el.querySelector('.micbadge');
    if (voice.mutedPeers.has(x.user_id)) {
      if (!badge) {
        badge = document.createElement('div');
        badge.className = 'micbadge';
        badge.innerHTML = MIC_BADGE_SVG;
        badge.setAttribute('aria-label', 'مايكه مقفول');
        el.appendChild(badge);
      }
    } else if (badge) { badge.remove(); }
  });
  const tag = document.querySelector('#hero-hand .hero-tag');
  if (tag) {
    paintBars(barsFor(tag, tag.firstChild), voice.level.get(me.id) || 0, t);
    let badge = tag.querySelector('.micbadge');
    if (voice.muted) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'micbadge';
        badge.innerHTML = MIC_BADGE_SVG;
        badge.setAttribute('aria-label', 'مايكك مقفول');
        tag.appendChild(badge);
      }
    } else if (badge) { badge.remove(); }
  }
}
function renderVoiceBtn() {
  const btn = $('#b-voice');
  if (!btn) return;
  const st = voice.state;
  btn.classList.toggle('on', st === 'on');
  btn.classList.toggle('muted', st === 'muted');
  btn.classList.toggle('denied', st === 'denied');
  btn.innerHTML = (st === 'muted' || st === 'denied') ? MIC_OFF_SVG : MIC_ON_SVG;
  const label = st === 'muted' ? 'المايك مقفول'
    : st === 'denied' ? 'المتصفح رافض المايك'
    : st === 'on' ? 'المايك شغال' : 'الفويس مقفول';
  btn.setAttribute('aria-label', label);
  btn.title = label;
  const pill = $('#mic-pill');
  if (pill) {
    if (st === 'muted') {
      pill.hidden = false;
      pill.textContent = 'المايك مقفول · محدش على الطاولة بيسمعك. اضغط المايك عشان تفتحه.';
    } else if (st === 'denied') {
      pill.hidden = false;
      pill.textContent = 'المتصفح رافض المايك. افتح إذن المايك من إعدادات الموقع وجرب تاني.';
    } else pill.hidden = true;
  }
  const row = $('#voice-row');
  if (row) row.hidden = !(st === 'on' || st === 'muted');
  const mb = $('#b-voice-mute');
  if (mb) mb.textContent = st === 'muted' ? 'افتح المايك' : 'اقفل المايك';
}
function setMuted(m) {
  if (!voice.on) return;
  voice.muted = !!m;
  (voice.stream ? voice.stream.getAudioTracks() : []).forEach((tr) => { tr.enabled = !voice.muted; });
  voice.state = voice.muted ? 'muted' : 'on';
  voiceSend({ kind: 'mute', from: me.id, to: '*', muted: voice.muted });
  renderVoiceBtn();
  paintVoice();
  coach(voice.muted ? 'المايك مقفول' : 'المايك شغال',
    voice.muted ? 'محدش على الطاولة بيسمعك لحد ما تفتحه تاني.' : 'اللي على الطاولة بيسمعوك دلوقتي.');
}

function renderVoiceMarks() {
  const btn = $('#b-voice');
  if (btn) btn.classList.toggle('on', voice.on);   /* the icon is an SVG in the page, never text */
  document.querySelectorAll('#seats .talk').forEach((e) => e.remove());
  (S && S.seats || []).forEach((x) => {
    if (!x.user_id || !voice.here.has(x.user_id)) return;
    const el = document.querySelector('#seats .seat[data-seat="' + x.seat + '"]');
    if (el) {
      const d = document.createElement('span');
      d.className = 'talk';
      d.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8a5 5 0 0 1 0 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
      el.appendChild(d);
    }
  });
}
async function voiceJoin() {
  const btn = $('#b-voice');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    say('فويس', 'المتصفح ده مش بيدعم المايك.', 8000);
    return;
  }
  btn.classList.add('busy');
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
  } catch (e) {
    btn.classList.remove('busy');
    const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    voice.state = denied ? 'denied' : 'off';
    renderVoiceBtn();
    say('فويس', denied ? 'المتصفح رفض المايك. افتح إذن المايك من إعدادات الموقع وجرب تاني.' : 'مش لاقي مايك شغال.', 9000);
    return;
  }
  voice.stream = stream;
  voiceMeter(me.id, stream);
  startVoiceLoop();
  const token = (await sb.auth.getSession()).data.session;
  try { sb.realtime.setAuth(token ? token.access_token : null); } catch (e) {}
  const ch = sb.channel('poker-voice:' + tableId, { config: { private: true, broadcast: { self: false } } });
  ch.on('broadcast', { event: 'sig' }, (msg) => voiceSignal(msg.payload));
  ch.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      voice.on = true;
      voice.state = voice.muted ? 'muted' : 'on';
      btn.classList.remove('busy');
      renderVoiceBtn();
      renderVoiceMarks();
      voiceSend({ kind: 'hello', from: me.id, to: '*', muted: voice.muted });
      coach('فويس', 'الفويس شغال. اللي على الطاولة هيسمعوك.');
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      btn.classList.remove('busy');
      coach('فويس', 'قناة الفويس مش عايزة تفتح. جرب تاني بعد شوية.');
    }
  });
  voice.ch = ch;
  if (voice.tick) clearInterval(voice.tick);
  voice.tick = setInterval(() => {
    if (!voice.on || !S) return;
    const humans = (S.seats || []).filter((x) => x.user_id && !x.is_bot && x.user_id !== me.id);
    const missing = humans.some((x) => !voice.peers.has(x.user_id) || voice.peers.get(x.user_id).connectionState === 'failed');
    if (missing) voiceSend({ kind: 'hello', to: '*', from: me.id, muted: voice.muted });
    humans.forEach((x) => voiceMaybeOffer(x.user_id));
  }, 5000);
}
function voiceLeave() {
  if (voice.ch) { voiceSend({ kind: 'bye', from: me.id, to: '*' }); sb.removeChannel(voice.ch); voice.ch = null; }
  voice.peers.forEach((pc) => { try { pc.close(); } catch (e) {} });
  voice.peers.clear();
  if (voice.stream) { voice.stream.getTracks().forEach((t) => t.stop()); voice.stream = null; }
  voice.on = false;
  voice.state = 'off';
  voice.muted = false;
  if (voice.tick) { clearInterval(voice.tick); voice.tick = null; }
  voice.here.clear();
  voice.mutedPeers.clear();
  voice.level.clear();
  voice.meters.clear();
  renderVoiceMarks();
  renderVoiceBtn();
  paintVoice();
}
$('#b-voice').addEventListener('click', () => {
  if (!voice.on) { voiceJoin(); return; }
  setMuted(!voice.muted);
});
$('#b-voice-mute').addEventListener('click', () => { if (voice.on) setMuted(!voice.muted); else voiceJoin(); });
$('#b-voice-leave').addEventListener('click', () => { voiceLeave(); coach('فويس', 'قفلت الفويس.'); });


let botTimer = null;
/* A bot's move is decided in the database, not here. Any seated player's page asks for
   it, and the function only moves the bot whose turn it actually is, so two pages
   asking at once cannot double-move. */
function maybeBot() {
  const h = S && S.hand;
  if (!h || h.finished || h.turn_seat === null || h.turn_seat === undefined) return;
  const seat = (S.seats || []).find((x) => x.seat === h.turn_seat);
  if (!seat || !seat.is_bot) return;
  if (botTimer) return;
  botTimer = setTimeout(async () => {
    botTimer = null;
    const r = await sb.rpc('poker_bot_act', { p_table_id: tableId });
    if (!r.error) refresh();
  }, 250);
}

let kickSeat = null;
function askKick(seat, name) {
  kickSeat = seat;
  $('#kick-who').textContent = 'تطلع ' + name + ' من الطاولة؟ هيتشال من الكراسي، ولو في نص إيد هيتفولد.';
  $('#kick-err').hidden = true;
  showSheet('sheet-kick');
}
$('#b-kick-go').addEventListener('click', async () => {
  if (kickSeat === null) return;
  const { error } = await sb.rpc('poker_kick', { p_table_id: tableId, p_seat: kickSeat });
  if (error) { const e = $('#kick-err'); e.hidden = false; e.textContent = error.message; return; }
  hideSheet('sheet-kick');
  coach('الطاولة', 'اللاعب اتشال من الطاولة.');
  kickSeat = null;
  refresh();
});
$('#b-newgame').addEventListener('click', async () => {
  const { error } = await sb.rpc('poker_new_game', { p_table_id: tableId });
  if (error) { say('مش دلوقتي', error.message === 'a hand is running, finish it first' ? 'استنى الإيد دي تخلص الأول.' : arErr(error.message)); return; }
  coach('جيم جديد', 'كل اللاعبين رجعوا للشيبس الأولى، وإيد جديدة بدأت.');
  refresh();
});
function renderLobbyPlayers() {
  const box = $('#lobby-players');
  const list = $('#lobby-players-list');
  if (!box || !list) return;
  if (!S || !tableId) { box.hidden = true; list.innerHTML = ''; return; }
  box.hidden = false;
  list.innerHTML = '';
  const addRow = $('#bot-add');
  if (addRow) addRow.hidden = !S.you.is_owner;
  const delBtn = $('#b-delete');
  if (delBtn) delBtn.hidden = !S.you.is_owner;
  const nameRow = $('#table-name-row');
  if (nameRow) {
    nameRow.hidden = !S.you.is_owner;
    const inp = $('#table-name-in');
    if (inp && document.activeElement !== inp) inp.value = S.table.name || '';
  }
  (S.seats || []).filter((x) => x.user_id || x.is_bot).forEach((x) => {
    const row = document.createElement('div');
    row.className = 'trow';
    const nm = document.createElement('b');
    nm.textContent = x.name + (x.seat === S.you.seat ? ' (أنت)' : '');
    nm.dir = 'rtl';
    row.appendChild(nm);
    if (x.seat === S.you.seat || S.you.is_owner) {
      const ren = document.createElement('button');
      ren.type = 'button';
      ren.className = 'ren';
      ren.textContent = 'غيّر الاسم';
      ren.addEventListener('click', () => askRename(x.seat, x.name));
      row.appendChild(ren);
    }
    if (x.is_bot && S.you.is_owner) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'شيل';
      btn.addEventListener('click', async () => {
        const { error } = await sb.rpc('poker_remove_bot', { p_table_id: tableId, p_seat: x.seat });
        if (error) { say('البوتات', arErr(error.message)); return; }
        await refresh();
        renderLobbyPlayers();
      });
      row.appendChild(btn);
    } else if (S.you.is_owner && x.seat !== S.you.seat) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'اطلع';
      btn.addEventListener('click', () => { hideSheet('sheet-lobby'); askKick(x.seat, x.name); });
      row.appendChild(btn);
    }
    list.appendChild(row);
  });
}
$('#b-add-bot').addEventListener('click', async () => {
  const level = $('#bot-level').value;
  const { error } = await sb.rpc('poker_add_bot', { p_table_id: tableId, p_level: level });
  if (error) { say('البوتات', arErr(error.message)); return; }
  coach('البوتات', 'البوت قعد على الطاولة.');
  await refresh();
  renderLobbyPlayers();
});
$('#b-delete').addEventListener('click', () => { hideSheet('sheet-lobby'); $('#del-err').hidden = true; showSheet('sheet-del'); });
$('#b-delete-go').addEventListener('click', async () => {
  const { error } = await sb.rpc('poker_delete_table', { p_table_id: tableId });
  if (error) { const e = $('#del-err'); e.hidden = false; e.textContent = error.message; return; }
  hideSheet('sheet-del');
  voiceLeave();
  backToLobby();
  coach('الطاولة', 'الطاولة اتقفلت.');
});
$('#b-menu').addEventListener('click', () => { renderLobbyPlayers(); showSheet('sheet-lobby'); });

/* ---------- renaming ---------- */
let renameSeat = null;
function askRename(seat, name) {
  renameSeat = seat;
  $('#rename-who').textContent = 'الكرسي: ' + (name || 'لاعب');
  $('#rename-in').value = name || '';
  err('rename-err', '');
  hideSheet('sheet-lobby');
  showSheet('sheet-rename');
  setTimeout(() => { const i = $('#rename-in'); if (i) { i.focus(); i.select(); } }, 60);
}
$('#b-rename-go').addEventListener('click', async () => {
  const name = ($('#rename-in').value || '').trim();
  if (!name) return err('rename-err', 'اكتب اسم.');
  const { error } = await sb.rpc('poker_rename_seat', { p_table_id: tableId, p_seat: renameSeat, p_name: name });
  if (error) return err('rename-err', arErr(error.message));
  hideSheet('sheet-rename');
  await refresh();
  renderLobbyPlayers();
  coach('الاسم', 'الاسم اتغير.');
});
$('#b-rename-table').addEventListener('click', async () => {
  const name = ($('#table-name-in').value || '').trim();
  if (!name) return say('الاسم', 'اكتب اسم للطاولة.', 4000);
  const { error } = await sb.rpc('poker_rename_table', { p_table_id: tableId, p_name: name });
  if (error) return say('الاسم', arErr(error.message), 6000);
  await refresh();
  coach('الطاولة', 'اسم الطاولة اتغير.');
});
