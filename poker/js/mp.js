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
let createClient = null;
let lastTimeoutCall = 0;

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
function showSheet(id) { const el = $('#' + id); if (el) el.hidden = false; }
function hideSheet(id) { const el = $('#' + id); if (el) el.hidden = true; }
function coach(title, line) { $('#coach-title').textContent = title; $('#coach-line').textContent = line; }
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
  me = user;
  hideSheet('sheet-auth');
  await loadProfile();
  showSheet('sheet-lobby');
  await loadLobby();
  const code = new URLSearchParams(location.search).get('code');
  if (code && !tableId) joinByCode(code);
}

async function loadProfile() {
  const { data } = await sb.from('poker_profiles').select('display_name').eq('user_id', me.id).maybeSingle();
  const meta = (me.user_metadata && me.user_metadata.display_name) || '';
  if (data && data.display_name) {
    $('#lobby-name').value = data.display_name;
  } else {
    $('#lobby-name').value = meta || (me.email || '').split('@')[0] || 'لاعب';
    if (meta) await sb.rpc('poker_set_name', { p_name: meta });
  }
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

$('#b-save-name').addEventListener('click', async () => {
  const name = ($('#lobby-name').value || '').trim();
  if (!name) return err('lobby-err', 'اكتب اسم.');
  const { error } = await sb.rpc('poker_set_name', { p_name: name });
  err('lobby-err', error ? error.message : '');
  if (!error) coach('الطاولة', 'اسمك اتسجل: ' + name);
});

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
  hideSheet('sheet-lobby'); hideSheet('sheet-create'); hideSheet('sheet-auth');
  await refresh();
  sb.rpc('poker_sit_in', { p_table_id: tableId });
  subscribe();
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(refresh, 3000);
}

function subscribe() {
  if (channel) sb.removeChannel(channel);
  channel = sb.channel('poker-' + tableId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'poker_hands', filter: 'table_id=eq.' + tableId }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'poker_seats', filter: 'table_id=eq.' + tableId }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'poker_hand_seats' }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'poker_actions' }, scheduleRefresh)
    .subscribe();
}
function scheduleRefresh() {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => { refreshTimer = null; refresh(); }, 150);
}

async function refresh() {
  if (!tableId || !sb) return;
  const { data, error } = await sb.rpc('poker_state', { p_table_id: tableId });
  if (error) {
    if (/not seated/i.test(error.message)) { backToLobby(); return; }
    coach('مشكلة', error.message);
    return;
  }
  S = data;
  render();
  maybeTimeout();
}

/* If it is someone else's turn and the server has seen 75 seconds of silence,
   ask the server to fold them. The server holds the clock, not this page. */
function maybeTimeout() {
  const h = S && S.hand;
  if (!h || h.finished || !h.turn_since) return;
  if (h.turn_seat === S.you.seat) return;
  const wait = (Date.now() - new Date(h.turn_since).getTime()) / 1000;
  if (wait < 76) return;
  if (Date.now() - lastTimeoutCall < 8000) return;
  lastTimeoutCall = Date.now();
  sb.rpc('poker_timeout', { p_table_id: tableId }).then(() => refresh());
}

function backToLobby() {
  if (channel) { sb.removeChannel(channel); channel = null; }
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  tableId = null; S = null;
  showSheet('sheet-lobby');
  loadLobby();
}

function render() {
  if (!S) return;
  const t = S.table, h = S.hand;
  $('#t-blinds').textContent = t.small_blind + ' / ' + t.big_blind;
  $('#t-name').textContent = t.name;
  $('#t-code').textContent = t.code;
  $('#board').hidden = !h;
  $('#pot-n').textContent = h ? num(h.pot) : '0';
  $('#street').textContent = h ? (STREETS[h.street] || h.street) : 'مستنية';

  const cards = $('#cards');
  cards.innerHTML = '';
  if (h) {
    (h.board || []).forEach((c) => cards.appendChild(cardEl(c)));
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
    el.className = 'seat' + (maxSeats === 9 ? ' tight' : '') + (folded ? ' folded' : '')
      + (isTurn ? ' turn' : '') + (i === mySeat ? ' hero' : '') + ((seatRow && seatRow.user_id) ? '' : ' empty');
    el.style.left = p.x + '%';
    el.style.top = p.y + '%';

    const av = document.createElement('div');
    av.className = 'av';
    const nm = (seatRow && seatRow.name) || '';
    av.textContent = nm ? nm.charAt(0) : '+';
    if (h && h.button_seat === i) { const d = document.createElement('i'); d.className = 'dbtn'; d.textContent = 'D'; av.appendChild(d); }
    el.appendChild(av);

    const nameEl = document.createElement('div');
    nameEl.className = 'nm' + (i === mySeat ? ' me' : '');
    nameEl.textContent = (nm || 'فاضي') + ((seatRow && seatRow.away) ? ' · غايب' : '');
    el.appendChild(nameEl);

    const st = document.createElement('div');
    st.className = 'st';
    st.textContent = num(hp ? hp.stack : (seatRow ? seatRow.stack : 0));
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
  const mine = (S.you && S.you.cards) ? S.you.cards : [];
  const heroCards = document.createElement('div');
  heroCards.className = 'hero-cards';
  mine.forEach((c) => heroCards.appendChild(cardEl(c, 'hero')));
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
}

function findMe(h) { return (h.players || []).find((p) => p.seat === S.you.seat) || { bet: 0, stack: 0, folded: true }; }

function renderStatus() {
  const h = S.hand, mySeat = S.you.seat;
  const box = $('#waitbox');
  if (!h) {
    const seated = (S.seats || []).filter((s) => s.user_id).length;
    box.hidden = false;
    $('#wait-text').textContent = seated < 2 ? 'مستنيين لاعب تاني. ابعت الدعوة لصاحبك.' : 'الطاولة جاهزة.';
    const startBtn = $('#b-start');
    startBtn.hidden = seated < 2;
    startBtn.textContent = 'ابدأ إيد';
    coach('الطاولة', seated < 2 ? 'مستنيين لاعب تاني عشان نبدأ.' : 'اضغط ابدأ إيد.');
    return;
  }
  if (h.finished) {
    const res = h.results || {};
    box.hidden = false;
    $('#wait-text').textContent = 'الإيد اللي فاتت خلصت.';
    const startBtn = $('#b-start');
    startBtn.hidden = false;
    startBtn.textContent = 'إيد جديدة';
    if (res.by_fold) {
      const w = (res.winners || [])[0];
      const who = (S.seats || []).find((s) => s.seat === (w ? w.seat : -1));
      coach('الإيد خلصت', 'كسبها ' + (who ? who.name : 'لاعب') + ' بـ ' + num(w ? w.amount : 0) + ' (الباقي فولد).');
    } else {
      const parts = (res.winners || []).map((w) => {
        const who = (S.seats || []).find((s) => s.seat === w.seat);
        return (who ? who.name : 'لاعب') + ' ' + num(w.amount);
      });
      coach('الشو داون', parts.join(' · ') || 'خلصت.');
    }
    return;
  }
  box.hidden = true;
  const turnSeat = h.turn_seat;
  const turnPlayer = (S.seats || []).find((s) => s.seat === turnSeat);
  const mine = findMe(h);
  if (turnSeat === mySeat) {
    coach('دورك', 'فولد، ' + (h.current_bet > mine.bet ? 'كول ' + num(Math.min(h.current_bet - mine.bet, mine.stack)) : 'تشيك') + '، أو رايز.');
    return;
  }
  const who = turnPlayer ? turnPlayer.name : 'لاعب';
  const waited = h.turn_since ? (Date.now() - new Date(h.turn_since).getTime()) / 1000 : 0;
  if (waited >= 75) {
    coach('مستني', who + ' مش بيرد، بيتفولد لوحده دلوقتي.');
  } else if (waited >= 15) {
    coach('مستني', who + ' مش بيرد · بيتفولد لوحده بعد ' + Math.max(0, Math.round(75 - waited)) + ' ثانية.');
  } else {
    coach('مستني', 'الدور على ' + who + '.');
  }
}

function renderActions() {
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
  const acts = (S.hand && S.hand.actions) || [];
  const names = {};
  (S.seats || []).forEach((s) => { names[s.seat] = s.name; });
  box.innerHTML = acts.slice(-14).map((a) => {
    const nm = names[a.seat] || ('#' + a.seat);
    return nm + ': ' + (ACTIONS[a.action] || a.action) + (a.amount ? ' ' + num(a.amount) : '') + ' (' + (STREETS[a.street] || a.street) + ')';
  }).join('<br>');
  box.scrollTop = box.scrollHeight;
}

$('#b-fold').addEventListener('click', () => act('fold'));
$('#b-call').addEventListener('click', () => {
  const h = S.hand, mine = findMe(h);
  act(Math.max(0, h.current_bet - mine.bet) > 0 ? 'call' : 'check');
});
$('#b-raise').addEventListener('click', () => openRaise());
$('#b-start').addEventListener('click', async () => {
  const { error } = await sb.rpc('poker_start_hand', { p_table_id: tableId });
  if (error) coach('مش هينفع', error.message);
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
  const { error } = await sb.rpc('poker_act', {
    p_table_id: tableId, p_action: action, p_amount: amount == null ? null : Math.round(amount)
  });
  if (error) coach('مش هينفع', error.message);
  refresh();
}

function openRaise() {
  const h = S.hand, mine = findMe(h);
  const maxTo = mine.bet + mine.stack;
  const minTo = Math.min(maxTo, Math.max(h.current_bet + h.min_raise, mine.bet + 1));
  raiseTo = minTo;
  const slider = $('#rp-slider');
  slider.min = String(minTo);
  slider.max = String(maxTo);
  slider.step = '1';
  slider.value = String(minTo);
  $('#rp-amount').textContent = num(raiseTo);
  $('#rp-hint').textContent = 'من ' + num(minTo) + ' لـ ' + num(maxTo);
  $('#raise-panel').hidden = false;
}
$('#rp-slider').addEventListener('input', (e) => {
  raiseTo = +e.target.value;
  $('#rp-amount').textContent = num(raiseTo);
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
    $('#rp-slider').value = String(raiseTo);
    $('#rp-amount').textContent = num(raiseTo);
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
  const d = $('#coach-detail');
  d.hidden = !d.hidden;
});
document.querySelectorAll('[data-close]').forEach((b) => {
  b.addEventListener('click', () => hideSheet(b.dataset.close));
});
$('#b-menu').addEventListener('click', () => showSheet('sheet-lobby'));
