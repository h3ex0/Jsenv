/* The screen: seats, cards, buttons, and the coach that never leaves. */
(function () {
  'use strict';
  var E = window.PokerEngine, C = window.PokerCoach, AI = window.PokerAI, G = window.PokerGlossary;
  var $ = function (s) { return document.querySelector(s); };

  var SPEED = /[?&]fast=1/.test(location.search) ? 0.12 : 1;
  var SAVE_KEY = 'poker.coach.save.v1';
  var START_CHIPS = 2000;
  var BB = 20, SB = 10;

  var S = { chips: START_CHIPS, hands: 0, seats: 6, diff: 'medium', history: [], since: 0, profiles: {}, goals: { showdowns: 0, wins: 0, hands: 0 }, mode: 'cash', tour: null };
  try {
    var raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      var p = JSON.parse(raw);
      if (typeof p.chips === 'number') S.chips = p.chips;
      if (typeof p.hands === 'number') S.hands = p.hands;
      if (p.seats === 6 || p.seats === 9) S.seats = p.seats;
      if (p.diff && AI.DIFFS[p.diff]) S.diff = p.diff;
      if (p.read && typeof p.read.acts === 'number') S.read = { acts: p.read.acts, aggr: p.read.aggr,
        showdowns: p.read.showdowns || 0, real: p.read.real || 0 };
      if (Array.isArray(p.history)) S.history = p.history;
      if (typeof p.since === 'number') S.since = p.since;
      // the mode and the tournament travel with the save: a reload in the middle of a
      // tournament must not drop him back onto the cash table
      if (p.mode === 'tour' || p.mode === 'cash') S.mode = p.mode;
      if (p.tour && typeof p.tour.hero === 'number' && Array.isArray(p.tour.stacks)) {
        S.tour = {
          hero: p.tour.hero,
          stacks: p.tour.stacks.slice(),
          level: typeof p.tour.level === 'number' ? p.tour.level : 0,
          hands: typeof p.tour.hands === 'number' ? p.tour.hands : 0,
          every: typeof p.tour.every === 'number' ? p.tour.every : 10,
          mid: p.tour.mid === true,
          preHand: typeof p.tour.preHand === 'number' ? p.tour.preHand : p.tour.hero
        };
        S.mode = 'tour';
      }
    }
  } catch (e) {}

  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {}
  }

  var T = null;
  var timers = [];
  var lastAdvice = null;
  var lastBot = null;
  // a signed or formatted number inside an Arabic sentence has to keep its own
  // left-to-right direction, or the sign jumps to the wrong side of the digits
  function iso(s) { return '\u2066' + s + '\u2069'; }

  var decisions = [];
  var LEAKS_ON = true;    // the leak finder: verified in real play before this was switched on
  var handEq = {};   // his win chance at each street of the hand being played, keyed 0-3
  // the engine names streets in words, the UI numbers them
  var STREET_IDX = { preflop: 0, flop: 1, turn: 2, river: 3 };
  function streetIndex(s) { return typeof s === 'number' ? s : (STREET_IDX[s] !== undefined ? STREET_IDX[s] : 0); }
  var handOverTimer = null;

  function later(fn, ms) { var id = setTimeout(fn, ms); timers.push(id); return id; }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; clearTimeout(handOverTimer); }

  // opponent portraits: the name in engine.js maps to img/avatar-<slug>.png
  var AVATARS = { Sara: 'sara', Karim: 'karim', Nour: 'nour', Hassan: 'hassan', Mariam: 'mariam', Tarek: 'tarek' };

  /* ---------- seat places on the felt ---------- */
  var PLACES = {
    6: [
      { x: 50, y: 88 }, // hero
      { x: 17, y: 72 }, { x: 14, y: 30 }, { x: 50, y: 11 }, { x: 86, y: 30 }, { x: 83, y: 72 }
    ],
    9: [
      { x: 50, y: 90 },
      { x: 21, y: 16 }, { x: 43, y: 14 }, { x: 57, y: 14 }, { x: 79, y: 16 },
      { x: 10, y: 38 }, { x: 90, y: 38 }, { x: 10, y: 68 }, { x: 90, y: 68 }
    ]
  };

  // on a short phone the table is wide and low, so the seats sit across the top
  // and along the sides instead of stacking down the middle
  var PLACES_SHORT = {
    6: [{ x: 50, y: 88 }, { x: 20, y: 76 }, { x: 14, y: 38 }, { x: 28, y: 21 }, { x: 72, y: 21 }, { x: 86, y: 38 }],
    9: [{ x: 50, y: 92 },
        { x: 11, y: 20 }, { x: 37, y: 18 }, { x: 63, y: 18 }, { x: 89, y: 20 },
        { x: 8, y: 43 }, { x: 92, y: 43 },
        { x: 12, y: 70 }, { x: 88, y: 70 }]
  };
  /* Under 380px the side seats sat on the rail, with the stack and the style tag touching it.
     They move in two points each on those phones only; wider phones keep the table they have. */
  var PLACES_NARROW = {
    6: [{ x: 50, y: 88 }, { x: 13, y: 66 }, { x: 13, y: 22 }, { x: 50, y: 12 }, { x: 87, y: 22 }, { x: 87, y: 66 }]
  };
  /* The ring is keyed to the felt's WIDTH, which does not move while he plays, never to
     its height, which swings with the length of a coach sentence. A phone gets the
     short table, a wide screen the tall one, and a seat is clamped to the rail rather
     than walked toward the middle if the felt ever gets shorter than the floor. */
  function placeOf(seat) {
    var phone = window.innerWidth < 520;
    if (phone && window.innerWidth < 380 && PLACES_NARROW[T.seatCount]) return PLACES_NARROW[T.seatCount][seat];
    if (phone && PLACES_SHORT[T.seatCount]) return PLACES_SHORT[T.seatCount][seat];
    return PLACES[T.seatCount][seat];
  }

  /* ---------- money ---------- */
  // numbers in Arabic sentences keep their own direction (see iso below)
  function num(n) { return '\u2066' + (n || 0).toLocaleString('en-US') + '\u2069'; }

  // the biggest chip in a stack, as a picture: gold 1000, purple 500, green 100, red 25, white 5
  function chipArt(n) {
    if (n >= 1000) return 'gold';
    if (n >= 500) return 'purple';
    if (n >= 100) return 'green';
    if (n >= 25) return 'red';
    return 'white';
  }
  function chipImg(n, cls) {
    var img = document.createElement('img');
    img.className = 'chip ' + (cls || '');
    img.src = 'img/chip-' + chipArt(n) + '.png';
    img.alt = '';
    return img;
  }

  /* ---------- table lifecycle ---------- */
  function buildTable() {
    AI.setRead(S.read || null);
    AI.setDiff(S.diff || 'medium');
    var diffEl = $('#t-diff');
    if (diffEl && AI.DIFFS[S.diff || 'medium']) diffEl.textContent = AI.DIFFS[S.diff || 'medium'].label;
    T = new E.Table({ seats: S.seats, sb: SB, bb: BB, startStack: START_CHIPS, rng: Math.random });
    T.players[0].name = 'You';
    for (var i = 1; i < S.seats; i++) T.players[i].style = AI.pick(i, S.seats);
    // in a tournament the table starts from the tournament stack, never from the cash pile
    T.players[0].stack = (S.mode === 'tour' && S.tour) ? S.tour.hero : S.chips;
  }

  function newHand() {
    clearTimers();
    var old = document.querySelector('#sheet-session');
    if (old) old.remove();
    hideBanner();
    $('#coach-detail').hidden = true;
    $('#coach-more').textContent = 'التفاصيل ›';
    if (S.mode === 'tour' && S.tour) {
      var lv = tourLevel();
      T.sb = lv.sb; T.bb = lv.bb;
      // a hero with no chips never gets a hand, even if the stored tournament stack
      // says otherwise: the table is the truth, the saved number is a copy
      var heroChips = Math.min(S.tour.hero, T.players[0].stack);
      if (heroChips <= 0) { S.tour.hero = 0; showTourBust(); return; }
      T.players[0].stack = S.tour.hero;
      for (var ti = 1; ti < T.seatCount; ti++) T.players[ti].stack = S.tour.stacks[ti] || 0;
    } else {
      if (Math.min(S.chips, T.players[0].stack) < BB) { showBust(); return; }
      T.players[0].stack = S.chips;
      // the bots top up when they bust, the same way the player can
      for (var i = 1; i < T.seatCount; i++) if (T.players[i].stack < BB) T.players[i].stack = START_CHIPS;
    }
    if (S.mode === 'tour' && S.tour) {
      // a hand in flight is never saved as progress: if he leaves now he comes back to
      // the stack he had when it was dealt, and the hand is dealt again from the start
      S.tour.mid = true;
      S.tour.preHand = S.tour.hero;
    }
    T.startHand();
    S.hands++;
    if (!S.profiles) S.profiles = {};
    for (var pi = 1; pi < T.seatCount; pi++) {
      var pn = T.players[pi].name;
      if (!S.profiles[pn]) S.profiles[pn] = { hands: 0, raises: 0, folds: 0, seen: null };
      S.profiles[pn].hands++;
    }
    save();
    decisions = [];
    handEq = {};
    lastAdvice = null;
    lastBot = null;
    render();
    step();
  }

  function step() {
    render();
    if (T.over) { onHandOver(); return; }
    if (T.actor === 0) { heroTurn(); return; }
    idleCoach();
    var seat = T.actor;
    later(function () {
      if (!T || T.over || T.actor !== seat) return;
      var d;
      try { d = AI.decide(T, seat); } catch (e) { d = { action: 'fold' }; }
      try { T.act(seat, d.action, d.amount); }
      catch (e) {
        var legal = T.legal(seat);
        T.act(seat, legal.canCheck ? 'check' : 'fold');
      }
      var ev = null;
      for (var k = T.events.length - 1; k >= 0; k--) {
        if (T.events[k].type === 'action') { ev = T.events[k]; break; }
      }
      lastBot = ev ? { seat: ev.seat, action: ev.action, amount: ev.amount || 0, to: ev.to || 0, allIn: !!ev.allIn } : null;
      if (ev && ev.seat > 0 && S.profiles) {
        var pr = S.profiles[T.players[ev.seat].name];
        if (pr) {
          if (ev.action === 'raise' || ev.action === 'bet' || ev.action === 'allin') pr.raises++;
          if (ev.action === 'fold') pr.folds++;
        }
      }
      step();
    }, (480 + Math.random() * 420) * SPEED);
  }

  function heroTurn() {
    render();
    var legal = T.legal(0);
    var hero = T.players[0];
    var cap = hero.contributed + legal.toCall;
    var eligiblePot = T.players.reduce(function (sum, p) { return sum + Math.min(p.contributed, cap); }, 0);
    var raiser = null;
    for (var i = T.events.length - 1; i >= 0; i--) {
      var ev = T.events[i];
      if (ev.type === 'roundEnd') break;
      if (ev.type === 'action' && ev.to) { if (ev.seat !== 0) raiser = T.players[ev.seat].name; break; }
    }
    var ctx = {
      callPot: eligiblePot, raiser: raiser, currentBet: T.currentBet,
      canRaise: legal.canRaise, minRaiseTo: legal.minRaiseTo, maxRaiseTo: legal.maxRaiseTo,
      hole: T.players[0].hole, board: T.board, street: T.street, pot: T.pot,
      toCall: legal.toCall, stack: T.players[0].stack,
      opponents: Math.max(1, T.live().length - 1), position: positionOf(0),
      bigBlind: BB, raisedBefore: T.street === 'preflop' && T.currentBet > BB
    };
    var a = C.advise(ctx);
    lastAdvice = a;
    showCoach(a.lines.join(' '), a.verdict, a);
    renderActions(); // the raise button follows the advice it just gave
  }

  function positionOf(seat) {
    var n = T.seatCount, d = (seat - T.button + n) % n;
    if (d === 0) return 'late';
    if (d === 1 || d === 2) return 'blinds';
    if (d === n - 1 || d === n - 2) return 'early';
    return 'middle';
  }

  // where the hero is sitting, for the leak finder: the same order the bots use
  function heroPos() {
    if (!T) return 'MP';
    var seats = T.seatCount, bb = T.bbSeat;
    if (bb === undefined || bb < 0) return 'MP';
    var d = (0 - bb + seats) % seats;
    return d === 0 ? 'BB' : d === 1 ? 'UTG' : d === 2 ? 'MP' : d === 3 ? 'CO' : d === 4 ? 'BTN' : 'SB';
  }

  function heroAct(action, amount) {
    if (!T || T.over || T.actor !== 0) return;
    var legalNow = T.legal(0);
    var siNow = streetIndex(T.street);
    var eqNow = handEq[siNow] && typeof handEq[siNow].eq === 'number' ? handEq[siNow].eq : null;
    var chNow = null;
    if (T.players[0].hole.length === 2) {
      var r1 = E.rankOf(T.players[0].hole[0]), r2 = E.rankOf(T.players[0].hole[1]);
      chNow = C.chen(Math.max(r1, r2), Math.min(r1, r2), E.suitOf(T.players[0].hole[0]) === E.suitOf(T.players[0].hole[1]));
    }
    var before = { action: action, amount: amount, advice: lastAdvice ? lastAdvice.action : null,
                   street: T.street, pos: heroPos(), toCall: legalNow.toCall, pot: T.pot, eq: eqNow, chen: chNow };
    try { T.act(0, action, amount); }
    catch (e) { return; }
    // what the table sees: how often he puts money in, and (below) what he shows
    if (!S.read) S.read = { acts: 0, aggr: 0, showdowns: 0, real: 0 };
    S.read.acts++;
    if (action === 'raise' || action === 'bet' || action === 'allin') S.read.aggr++;
    AI.setRead(S.read);
    decisions.push(before);
    document.querySelector('#raise-panel').hidden = true;
    render();
    step();
  }

  /* ---------- drawing ---------- */
  function cardEl(c, cls) {
    var d = document.createElement('div');
    d.className = 'card' + (cls ? ' ' + cls : '');
    if (c === null || c === undefined) { d.classList.add('slot'); return d; }
    var r = E.rankOf(c), s = E.suitOf(c);
    if (s === 1 || s === 2) d.classList.add('red');
    var a = document.createElement('span');
    a.textContent = C.RANK_SHORT[r];
    var b = document.createElement('span');
    b.className = 's';
    b.textContent = C.SUIT_SYM[s];
    d.appendChild(a); d.appendChild(b);
    return d;
  }

  function render() {
    if (!T) return;
    renderBoard();
    renderSeats();
    renderHero();
    renderHandReadout();
    // the coach must never describe a different hand from the one on the table
    var cl = $('#coach-line');
    if (cl && T.players[0].hole.length) {
      var now = C.cardsText(T.players[0].hole);
      if (cl.dataset.hole !== now) idleCoach();
    }
    markBest();
    renderRank();
    renderDraw();
    renderFive();
    renderMath();
    renderActions();
  }

  function renderBoard() {
    var box = $('#cards');
    box.innerHTML = '';
    var streetLabel = { preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River' }[T.street] || '';
    for (var i = 0; i < 5; i++) {
      if (T.board[i] !== undefined) box.appendChild(cardEl(T.board[i]));
      else box.appendChild(cardEl(null));
    }
    $('#pot-n').textContent = num(T.pot);
    var potBox = $('#pot');
    if (potBox && !potBox.querySelector('.chip')) potBox.insertBefore(chipImg(T.pot, 'pot-chip'), $('#pot-n'));
    $('#street').textContent = streetLabel;
    $('#t-hand').textContent = 'إيد ' + C.arNum(S.hands);
    $('#t-blinds').textContent = num(T.sb || SB) + ' / ' + num(T.bb || BB) + (S.mode === 'tour' ? ' · مستوى\u00A0' + C.arNum((S.tour ? S.tour.level : 0) + 1) : '');
  }

  function renderSeats() {
    var box = $('#seats');
    box.innerHTML = '';
    for (var i = 1; i < T.seatCount; i++) {
      var p = T.players[i];
      var place = placeOf(i);
      var el = document.createElement('div');
      var isOut = S.mode === 'tour' && p.stack <= 0;
      el.className = 'seat' + (T.seatCount === 9 ? ' tight' : '') + (p.folded ? ' folded' : '') + (T.actor === i && !T.over ? ' turn' : '') + (isOut ? ' out' : '');
      el.style.left = place.x + '%';
      el.style.top = place.y + '%';
      el.dataset.px = place.x;
      el.dataset.py = place.y;
      el.dataset.seat = i;
      el.addEventListener('click', function (evt) { evt.stopPropagation(); openSeatPop(+this.dataset.seat); });

      var av = document.createElement('div');
      av.className = 'av';
      var slug = AVATARS[p.name];
      if (slug) {
        av.className = 'av photo';
        av.style.backgroundImage = 'url(img/avatar-' + slug + '.png)';
      } else {
        av.textContent = p.name.charAt(0);
      }
      if (T.button === i) {
        var db = document.createElement('i');
        db.className = 'dbtn';
        db.textContent = 'D';
        av.appendChild(db);
      }
      el.appendChild(av);

      var nm = document.createElement('div');
      nm.className = 'nm';
      nm.textContent = p.name;
      el.appendChild(nm);

      var st = document.createElement('div');
      st.className = 'st';
      st.appendChild(chipImg(p.stack));
      st.appendChild(document.createTextNode(num(p.stack)));
      el.appendChild(st);

      var style = p.style || AI.pick(i, T.seatCount);
      var tend = document.createElement('div');
      tend.className = 'tend ' + style.id;
      tend.textContent = { tight: 'TIGHT', solid: 'BALANCED', loose: 'LOOSE', aggro: 'AGGRO' }[style.id] || '';
      el.appendChild(tend);

      if (!p.folded && p.hole.length) {
        var mc = document.createElement('div');
        mc.className = 'mini-cards';
        var show = T.over && T.results && T.results.scores && T.results.scores[i] !== undefined;
        p.hole.forEach(function (c) {
          mc.appendChild(show ? cardEl(c, 'mini') : cardEl(null, 'mini back'));
        });
        el.appendChild(mc);
      }

      if (p.lastAction && !T.over) {
        var badge = document.createElement('div');
        badge.className = 'pact' + (p.lastAction === 'fold' ? ' fold' : '');
        badge.textContent = actionLabel(p.lastAction);
        el.appendChild(badge);
      }
      if (isOut) {
        var ob = document.createElement('div');
        ob.className = 'pact out';
        ob.textContent = 'OUT';
        el.appendChild(ob);
      }
      // a fold has to stay visible for the rest of the hand, not just on that street
      if (p.folded && p.lastAction !== 'fold') {
        var fb = document.createElement('div');
        fb.className = 'pact fold';
        fb.textContent = 'FOLD';
        el.appendChild(fb);
      }
      if (p.bet > 0) {
        var bet = document.createElement('div');
        // the badge points away from the board, whichever way that is: the pot pill and
        // a bet badge must never share a band, at any seat count
        var dx = place.x - 50, dy = place.y - 44;
        var dir;
        if (Math.abs(dy) >= Math.abs(dx)) dir = dy < 0 ? 'up' : 'down';
        else dir = dx < 0 ? 'out-l' : 'out-r';
        bet.className = 'bet ' + dir;
        bet.textContent = num(p.bet);
        el.appendChild(bet);
      }
      box.appendChild(el);
    }
    fitSeats();
  }

  /* The felt is a flex item, so a long coach line or the review squeezes it shorter.
     A seat placed by percentage then hangs over the rail. Measure each seat's own box
     and pull it back inside the felt, keeping a real band of felt on every side. */
  // table-felt.png is 864 x 1152 and the oval's painted edge was measured off the art:
  // [y in art px, half width in art px]. Anything placed against the rail is placed
  // against this shape, so a seat sits where the table actually is.
  var FELT_ART_W = 864, FELT_ART_H = 1152, OVAL_CX = 431.5;
  var OVAL = [[0,69.5],[57,220],[114,293],[171,339.5],[228,370],[285,422],[342,417],[399,405],[456,404.5],[513,402],[570,400],[627,397],[684,379.5],[741,379.5],[798,378],[855,368.5],[912,348.5],[969,330.5],[1026,284],[1083,211],[1140,39.5]];

  /* One shape test for everything painted on the felt: the table's painted oval,
     mapped through the same `cover` transform the browser uses on table-felt.png. */
  function artFit(fw, fh) {
    var s = Math.max(fw / FELT_ART_W, fh / FELT_ART_H);
    var artX = (fw - FELT_ART_W * s) / 2, artY = (fh - FELT_ART_H * s) / 2;
    var cxArt = artX + OVAL_CX * s;
    function halfAt(py) {
      var ay = (py - artY) / s;
      if (ay < 0 || ay > FELT_ART_H) return -1;
      var k = 0;
      while (k < OVAL.length - 2 && OVAL[k + 1][0] < ay) k++;
      var a = OVAL[k], b = OVAL[k + 1];
      var t = (ay - a[0]) / (b[0] - a[0] || 1);
      return (a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, t))) * s;
    }
    return {
      cxArt: cxArt,
      halfAt: halfAt,
      rectIn: function (x, y, w, h, pad) {
        var pts = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]];
        for (var i = 0; i < pts.length; i++) {
          var qx = pts[i][0], qy = pts[i][1];
          if (qx < pad || qy < pad || qx > fw - pad || qy > fh - pad) return false;
          var half = halfAt(qy);
          if (half < 0 || Math.abs(qx - cxArt) > half - 3) return false;
        }
        return true;
      }
    };
  }
  function fitSeats() {
    var felt = $('#felt');
    var box = $('#seats');
    if (!felt || !box) return;
    var fw = felt.clientWidth, fh = felt.clientHeight;
    (window.__fitLog = window.__fitLog || []).push({ children: box.children.length, seats: document.querySelectorAll('#seats .seat').length, fw: fw, fh: fh });
    if (!box.children.length) console.warn('fitSeats: called with no seats in #seats yet');
    if (!fw || !fh) return;
    // The ring is a box whose height follows the felt's WIDTH, and the board rides the
    // same box. Both are placed once, here, not inside the per-seat loop: the board is
    // one value for the whole table, and a failure in one seat's measurement must not
    // be able to take the board with it. A NaN would leave the property empty with no
    // exception, so the value is checked before it is written.
    var ringH = fw * 1.16, ringTop = 0;
    var boardEl = $('#board');
    if (boardEl) {
      var boardTop = ringTop + 0.44 * ringH;
      if (isFinite(boardTop)) boardEl.style.top = boardTop + 'px';
      else console.warn('fitSeats: board top not finite', boardTop, fw, fh);
    }
    var pad = 8;
    var placedRects = [];
    Array.prototype.forEach.call(box.children, function (el) {
      // a name or style tag can be wider than the 74px seat box, and the felt clips
      // anything past its rail, so measure the widest visible child too
      var w = el.offsetWidth || 74, h = el.offsetHeight || 60;
      Array.prototype.forEach.call(el.children, function (c) {
        if (window.getComputedStyle(c).position === 'absolute') return;
        if (c.offsetWidth > w) w = c.offsetWidth;
      });
      // The bet badge hangs outside the seat by design and settleBadges places it on
      // clear felt afterwards. Counting it here inflated the seat's footprint by up to
      // 30px a side, and a footprint that wide pushed every seat inward - that is what
      // collapsed the ring toward the middle of the table.
      function isFloating(c) { return c.classList && (c.classList.contains('bet')); }
      // the dealer button and the bet badge hang outside the seat's own box, so the
      // whole group is measured, not just the seat, or the badge ends up on the rail
      var extraTop = 0, extraBottom = 0, extraSide = 0;
      var sr = el.getBoundingClientRect();
      Array.prototype.forEach.call(el.children, function (c) {
        if (window.getComputedStyle(c).position !== 'absolute') return;
        if (isFloating(c)) return;
        var cr = c.getBoundingClientRect();
        if (!cr.width && !cr.height) return;
        extraTop = Math.max(extraTop, sr.top - cr.top);
        extraBottom = Math.max(extraBottom, cr.bottom - sr.bottom);
        extraSide = Math.max(extraSide, sr.left - cr.left, cr.right - sr.right);
      });
      var hw = w / 2 + pad + extraSide;
      var ht = h / 2 + pad + extraTop;
      var hb = h / 2 + pad + extraBottom;
      var x = (parseFloat(el.dataset.px) / 100) * fw;
      var y = ringTop + (parseFloat(el.dataset.py) / 100) * ringH;
      // the rail is an ellipse, not a rectangle: a seat that fits the box can still
      // sit under the curve, so walk it toward the middle until the whole group is
      // inside the shape the player actually sees
      // The table the player sees is a painted oval inside table-felt.png - not the
      // felt box, and not an ellipse either: the art is flatter than an ellipse and
      // `cover` crops it at some sizes. The old rule was an ellipse of .46 x .30 of
      // the box, much shorter than the art, so the top seat was walked toward the
      // middle until it fitted, which is straight onto the board. Measure the painted
      // oval instead and slide the seat along its own ray to the largest scale that
      // still fits, so a seat stays where it was designed to sit.
      var art = artFit(fw, fh);
      var fr = felt.getBoundingClientRect();
      // the review state scales the felt, so a bounding rect is in scaled px while
      // clientWidth/clientHeight are not. Everything here is measured in the felt's own
      // space: divide by the scale or the no-go zones shrink while the seats do not.
      var scale = fw ? (fr.width / fw) : 1;
      if (!isFinite(scale) || scale <= 0) scale = 1;
      function feltRect(sel) {
        var e = $(sel);
        if (!e) return null;
        var r = e.getBoundingClientRect();
        return { l: (r.left - fr.left) / scale, t: (r.top - fr.top) / scale, r: (r.right - fr.left) / scale, b: (r.bottom - fr.top) / scale };
      }
      // the pot pill and the board cards are no-draw zones: a seat that can avoid
      // them has to, and the pot is also protected by paint order as a backstop
      // the hero's two cards are a no-draw zone like the pot: a bet amount printed
      // across the player's own card is the same defect as a number under a badge
      var noGo = [feltRect('#pot'), feltRect('#cards'), feltRect('#hero-hand')].filter(Boolean);
      function hits(px, py) {
        var g = { l: px - hw, t: py - ht, r: px + hw, b: py + hb };
        for (var i = 0; i < noGo.length; i++) {
          var n = noGo[i];
          if (!(g.r <= n.l + 2 || g.l >= n.r - 2 || g.b <= n.t + 2 || g.t >= n.b - 2)) return true;
        }
        return false;
      }
      function fits(px, py) {
        return art.rectIn(px - hw, py - ht, hw * 2, hb + ht, pad);
      }
      // Place the seat at the spot nearest its designed place that is fully legal:
      // inside the painted rail, and clear of the pot pill and the board cards. The
      // search is scored by distance from the design, so a seat keeps its side of the
      // table - what it must not do is land in the middle, or on a number.
      function clampSeat(px, py) {
        py = Math.max(pad + ht, Math.min(fh - pad - hb, py));
        var hTop = art.halfAt(py - ht), hBot = art.halfAt(py + hb);
        if (hTop < 0 || hBot < 0) return [px, py];
        var room = Math.min(hTop, hBot) - 3;
        if (room <= hw) return [art.cxArt, py];
        var lo = art.cxArt - room + hw, hi = art.cxArt + room - hw;
        return [Math.max(lo, Math.min(hi, px)), py];
      }
      var base = clampSeat(x, y);
      // Seats are placed in order and a seat may not overlap one already placed. Two
      // seats that both slide to "the nearest legal spot" can pick the same one - that
      // is how two faces end up in one slot - so this makes it impossible instead of
      // hoping the geometry keeps them apart.
      var best = base, bestCost = Infinity;
      for (var dy = -96; dy <= 96; dy += 6) {
        for (var dx = -96; dx <= 96; dx += 5) {
          var cx2 = base[0] + dx, cy2 = base[1] + dy;
          if (cy2 - ht < pad || cy2 + hb > fh - pad) continue;
          if (!fits(cx2, cy2) || hits(cx2, cy2)) continue;
          var rc = { l: cx2 - hw, r: cx2 + hw, t: cy2 - ht, b: cy2 + hb };
          var clashes = 0, worstOverlap = 0;
          for (var q = 0; q < placedRects.length; q++) {
            var o = placedRects[q];
            if (!(rc.r <= o.l + 3 || rc.l >= o.r - 3 || rc.b <= o.t + 3 || rc.t >= o.b - 3)) {
              clashes++;
              var ow = Math.min(rc.r, o.r) - Math.max(rc.l, o.l);
              var oh = Math.min(rc.b, o.b) - Math.max(rc.t, o.t);
              if (ow * oh > worstOverlap) worstOverlap = ow * oh;
            }
          }
          // a clear spot always wins; if the ring cannot give one, the seat takes the
          // place with the least overlap rather than stacking on top of another
          var cost = clashes * 1e6 + worstOverlap * 50 + dx * dx + dy * dy * 1.6;
          if (cost < bestCost) { bestCost = cost; best = [cx2, cy2]; }
        }
      }
      var cl = best;
      // the debug channel is the DOM, not window: the harness's evaluate runs in a
      // different JS world, so a window property set there is a different variable
      placedRects.push({ l: cl[0] - hw, r: cl[0] + hw, t: cl[1] - ht, b: cl[1] + hb });
      x = cl[0]; y = cl[1];
      el.style.left = x + 'px';
      el.style.top = y + 'px';
    });
    // two seats drawn at the same coordinates is a distribution bug wearing a layout
    // costume: say so out loud instead of letting the CSS take the blame
    var placed = [];
    Array.prototype.forEach.call(box.children, function (el) {
      placed.push({ slot: el.dataset.seat, x: Math.round(parseFloat(el.style.left) || 0), y: Math.round(parseFloat(el.style.top) || 0) });
    });
    for (var a = 0; a < placed.length; a++) {
      for (var b2 = a + 1; b2 < placed.length; b2++) {
        if (Math.abs(placed[a].x - placed[b2].x) < 8 && Math.abs(placed[a].y - placed[b2].y) < 8) {
          console.warn('fitSeats: slots ' + placed[a].slot + ' and ' + placed[b2].slot + ' share a position', placed[a], placed[b2]);
        }
      }
    }
    settleBadges();
  }
  window.__fitSeats = fitSeats;

  /* After the seats are placed: a bet badge goes on clear felt beside its owner, never
     on the board, and a tendency tag never shares a pixel with the pot pill. Both are
     settled here because both depend on where the seats actually landed. */
  function settleBadges() {
    var felt = $('#felt'), board = $('#board'), pot = $('#pot'), cards = $('#cards');
    if (!felt || !board) return;
    var fr = felt.getBoundingClientRect();
    var fw = felt.clientWidth, fh = felt.clientHeight;
    var art = artFit(fw, fh);
    var scale = fw ? (fr.width / fw) : 1;
    if (!isFinite(scale) || scale <= 0) scale = 1;
    function feltRect(el) {
      if (!el) return null;
      var r = el.getBoundingClientRect();
      return { l: (r.left - fr.left) / scale, t: (r.top - fr.top) / scale, r: (r.right - fr.left) / scale, b: (r.bottom - fr.top) / scale };
    }
    var pr = feltRect(pot);
    var noGo = [pr, feltRect(cards), feltRect(document.querySelector('#hero-hand'))].filter(Boolean);
    function hits(a) {
      for (var i = 0; i < noGo.length; i++) {
        var n = noGo[i];
        if (!(a.r <= n.l + 2 || a.l >= n.r - 2 || a.b <= n.t + 2 || a.t >= n.b - 2)) return true;
      }
      return false;
    }
    Array.prototype.forEach.call(document.querySelectorAll('#seats .seat'), function (seat) {
      var tag = seat.querySelector('.tend');
      if (tag && pr && tag.offsetParent !== null) {
        tag.style.visibility = hits(feltRect(tag)) ? 'hidden' : '';
      }
      var bet = seat.querySelector('.bet');
      if (!bet) return;
      var sr = seat.getBoundingClientRect();
      var sLeft = sr.left - fr.left, sTop = sr.top - fr.top;
      var sx = sLeft + sr.width / 2, sy = sTop + sr.height / 2;
      var bw = bet.offsetWidth || 34, bh = bet.offsetHeight || 15;
      var dx = sx - fw / 2, dy = sy - fh / 2;
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = dx / len, ny = dy / len;
      // out along the seat's own line first, then a ring around the seat. A position is
      // only used when its whole rect is inside the rail and clear of the pot and cards.
      var base = Math.abs(nx) * (sr.width / 2) + Math.abs(ny) * (sr.height / 2) + 4;
      var cands = [];
      for (var d = 0; d <= 34; d += 4) cands.push([sx + nx * (base + d), sy + ny * (base + d)]);
      for (var k = 0; k < 16; k++) {
        var ang = k * Math.PI / 8;
        var rad = base + 8;
        cands.push([sx + Math.cos(ang) * (rad + Math.abs(Math.cos(ang)) * bw / 2),
                    sy + Math.sin(ang) * (rad + Math.abs(Math.sin(ang)) * bh / 2)]);
      }
      // other seats are no-go too: a badge on another player's action pill is the
      // same defect as a badge on the pot
      var others = [];
      Array.prototype.forEach.call(document.querySelectorAll('#seats .seat'), function (o) {
        if (o === seat) return;
        var or2 = feltRect(o);
        if (or2) others.push(or2);
      });
      function hitsSeats(r) {
        for (var s2 = 0; s2 < others.length; s2++) {
          var o2 = others[s2];
          if (!(r.r <= o2.l || r.l >= o2.r || r.b <= o2.t || r.t >= o2.b)) return true;
        }
        return false;
      }
      var chosen = null;
      for (var i2 = 0; i2 < cands.length; i2++) {
        var bx = cands[i2][0], by = cands[i2][1];
        if (!art.rectIn(bx - bw / 2, by - bh / 2, bw, bh, 3)) continue;
        var rr = { l: bx - bw / 2, t: by - bh / 2, r: bx + bw / 2, b: by + bh / 2 };
        if (hits(rr) || hitsSeats(rr)) continue;
        chosen = [bx, by];
        break;
      }
      if (!chosen) {
        // nothing fully valid: pull back along the seat's line until the rail holds it,
        // so a badge is never half over the rim
        var bx3 = sx + nx * (base + 34), by3 = sy + ny * (base + 34);
        for (var t3 = 0; t3 < 45; t3++) {
          if (art.rectIn(bx3 - bw / 2, by3 - bh / 2, bw, bh, 3)) break;
          bx3 -= nx * 2; by3 -= ny * 2;
        }
        chosen = [bx3, by3];
      }
      // the badge is positioned inside the seat, so its coordinates are the seat's own,
      // not the felt's - writing felt coordinates here is what threw badges off the table
      bet.style.bottom = 'auto';
      bet.style.right = 'auto';
      bet.style.left = (chosen[0] - sLeft) + 'px';
      bet.style.top = (chosen[1] - sTop) + 'px';
      bet.style.transform = 'translate(-50%, -50%)';
    });
  }
  window.__settleBadges = settleBadges;
  (function watchFelt() {
    if (!window.ResizeObserver) return;
    var felt = $('#felt');
    if (!felt) return;
    new ResizeObserver(function () { fitSeats(); }).observe(felt);
  })();

  function actionLabel(a) {
    return { fold: 'FOLD', check: 'CHECK', call: 'CALL', raise: 'RAISE', bet: 'BET', allin: 'ALL IN', sb: 'SB', bb: 'BB' }[a] || a;
  }

  function renderHero() {
    var box = $('#hero-hand');
    box.innerHTML = '';
    var p = T.players[0];
    if (!p.hole.length) return;
    var row = document.createElement('div');
    row.className = 'hero-cards';
    var best = null;
    if (T.over && T.results && T.results.scores && T.results.scores[0] !== undefined) {
      best = C.best5(p.hole.concat(T.board)) || [];
    }
    p.hole.forEach(function (c) {
      var el = cardEl(c, 'hero' + (p.folded ? ' dim' : ''));
      if (best && best.indexOf(c) >= 0) el.classList.add('win');
      row.appendChild(el);
    });
    box.appendChild(row);

    var tag = document.createElement('div');
    tag.className = 'hero-tag';
    var nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = 'إنت';   // the coach calls him إنت, so the seat says the same
    tag.appendChild(nm);
    var st = document.createElement('b');
    st.appendChild(chipImg(p.stack));
    st.appendChild(document.createTextNode(num(p.stack)));
    tag.appendChild(st);
    if (T.button === 0) {
      var db = document.createElement('i');
      db.className = 'dbtn';
      db.textContent = 'D';
      tag.appendChild(db);
    }
    if (p.lastAction && !T.over) {
      var b = document.createElement('span');
      b.className = 'pact';
      b.textContent = actionLabel(p.lastAction);
      tag.appendChild(b);
    }
    box.appendChild(tag);
  }

  function renderHandReadout() {
    var p = T.players[0], cards = $('#hand-readout-cards');
    cards.replaceChildren();
    p.hole.forEach(function (c) { cards.appendChild(cardEl(c, 'sm')); });
    $('#hand-readout-name').textContent = p.hole.length ? C.describe(p.hole, T.board).name : 'No cards dealt yet.';
    $('#hand-readout-stack').textContent = num(p.stack) + ' شيب في ستاكك';
  }

  // Where his hand sits on the ladder, right now, in plain Arabic.
  function renderRank() {
    var el = $('#coach-rank');
    var p = T.players[0];
    if (!p.hole.length || T.board.length < 3) { el.hidden = true; el.textContent = ''; return; }
    var made = C.describe(p.hole, T.board);
    // one line, not two: the hand he has, and the five cards that make it. The old
    // second line repeated the same conclusion in card form and cost a whole row.
    var txt = C.rankLine(made.cat, p.hole, T.board) + pairSource(p.hole, T.board, made.cat);
    var b = bestFiveNow();
    if (b) {
      var set = b.set.slice().sort(function (x, y) { return E.rankOf(y) - E.rankOf(x); });
      txt += ' الخمسة: ' + C.cardsText(set) + '.';
      var unused = p.hole.filter(function (c) { return !b.ids[c]; });
      if (unused.length) txt += ' ' + C.cardsText(unused) + ' مش داخلة.';
    }
    el.textContent = txt;
    el.hidden = false;
  }

  // Tap a seat: who this player is, in words, from what he has actually seen them do.
  var STYLE_AR = {
    tight: 'لاعب حريص: بيلعب كروت قليلة وقوية. لو رفع، غالباً معه حاجة حقيقية.',
    solid: 'لاعب متوازن: بيلعب حسب الموقف، مش متسرع ومش خايف.',
    loose: 'لاعب بيحب يلعب كروت كتير، حتى الضعيفة — فمش كل رفعانة منه معناها قوة.',
    aggro: 'لاعب شرس: بيرفع ويضغط كتير، وممكن يكون معه كروت عادية.'
  };
  function openSeatPop(seat) {
    var pop = $('#seat-pop');
    if (!pop) return;
    var p = T.players[seat];
    var prof = (S.profiles && S.profiles[p.name]) || { hands: 0, raises: 0, folds: 0, seen: null };
    var style = p.style || AI.pick(seat, T.seatCount);
    $('#sp-name').textContent = p.name;
    $('#sp-style').textContent = STYLE_AR[style.id] || '';
    var bits = [];
    bits.push('لعب ' + C.arNum(prof.hands) + ' إيد من ' + C.arNum(S.hands) + '.');
    bits.push('رفع ' + C.arNum(prof.raises) + ' مرة، وساب الإيد ' + C.arNum(prof.folds) + ' مرة.');
    bits.push(prof.seen && prof.seen.length ? 'آخر إيد ورّاها: ' + C.cardsText(prof.seen) + '.' : 'لسه ماشفناهوش يكشف كروته.');
    $('#sp-stats').textContent = bits.join(' ');
    pop.hidden = false;
  }
  function closeSeatPop() { var pop = $('#seat-pop'); if (pop) pop.hidden = true; }

  // His draws, in Arabic, right under his made hand - before anything about the board.
  var SUIT_AR = ['سباتي', 'قلب', 'ديناري', 'كوبا'];
  function drawLine() {
    var p = T.players[0];
    if (!p || p.hole.length < 2 || T.board.length < 3 || T.board.length >= 5) return '';
    var d = C.drawInfo(p.hole, T.board);
    if (!d) return '';
    var bits = [];
    if (d.flushDraw) bits.push('عندك فلاش درو: أربع كروت ' + SUIT_AR[d.suit] + ' ومحتاج الخامس — ' + C.arNum(9) + ' كروت تكمّله.');
    if (d.openEnded) bits.push('وعندك ستريت درو مفتوح: ' + C.arNum(d.straightOuts) + ' كروت تكمّل الستريت.');
    else if (d.gutshot) bits.push('وعندك ستريت درو بكارت واحد (جات شوت): لازم كارت معيّن يكمّله.');
    if (d.flushDraw && (d.openEnded || d.gutshot)) bits.push('ولو الكارت اللي نزل ' + SUIT_AR[d.suit] + '، يبقى ستريت فلاش.');
    return bits.join(' ');
  }
  function renderDraw() {
    var el = $('#coach-draw');
    if (!el) return;
    var txt = drawLine();
    if (!txt) { el.hidden = true; el.textContent = ''; return; }
    el.textContent = txt;
    el.hidden = false;
  }

  // The five cards that actually make his hand, marked on the table, with each card's owner in words.
  function bestFiveNow() {
    var p = T.players[0];
    if (!p.hole.length || T.board.length < 3) return null;
    var set = C.best5(p.hole.concat(T.board)) || [];
    var ids = {};
    set.forEach(function (c) { ids[c] = 1; });
    return { set: set, ids: ids };
  }
  function markBest() {
    var b = bestFiveNow();
    var p = T.players[0];
    var boardEls = document.querySelectorAll('#cards .card');
    var heroEls = document.querySelectorAll('#hero-hand .card');
    T.board.forEach(function (c, i) {
      var el = boardEls[i];
      if (el) el.classList.toggle('inhand', !!(b && b.ids[c]));
    });
    (p.hole || []).forEach(function (c, i) {
      var el = heroEls[i];
      if (!el) return;
      el.classList.toggle('inhand', !!(b && b.ids[c]));
      el.classList.toggle('unused', !!(b && !b.ids[c]));
    });
  }
  function renderFive() {
    // folded into renderRank: one sentence, one row
    var el = $('#coach-five');
    if (el) { el.hidden = true; el.textContent = ''; }
    return;
    /* eslint-disable no-unreachable */
    if (!el) return;
    var p = T.players[0];
    var b = bestFiveNow();
    if (!b) { el.hidden = true; return; }
    var mine = p.hole.filter(function (c) { return b.ids[c]; });
    var board = b.set.filter(function (c) { return T.board.indexOf(c) >= 0; });
    var unused = p.hole.filter(function (c) { return !b.ids[c]; });
    var txt = 'خمسة الكروت اللي بيعملوا إيدك: ' + C.cardsText(board) + ' من الأرض';
    txt += mine.length ? ' + ' + C.cardsText(mine) + ' من إيدك' : ' — والأرض لوحدها عملت الإيد';
    if (unused.length) txt += '. ' + C.cardsText(unused) + ' مش داخل فيها.';
    el.textContent = txt;
    el.hidden = false;
  }

  // Win chance, on the same line as the hand itself: a number he can watch move.
  // It is a simulation against typical hands, and the sentence says so.
  var eqCache = { key: '', eq: 0 };
  // same state, same number: a seeded generator keeps the meter from twitching between renders
  function seeded(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () {
      h += 0x6D2B79F5;
      var t = h;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function liveOpponents() {
    return T.players.filter(function (q, i) { return i > 0 && !q.folded && q.hole.length; }).length;
  }
  // one opponent, two, or n - in words, because the number means nothing without it
  function oppWord(n) {
    if (n === 1) return 'خصم واحد';
    if (n === 2) return 'خصمين';
    return n <= 10 ? 'خصوم' : 'خصم';
  }

  function outsNow(p) {
    if (T.board.length < 3 || T.board.length >= 5) return 0;
    var cur = C.describe(p.hole, T.board).cat;
    var dead = {};
    p.hole.concat(T.board).forEach(function (c) { dead[c] = 1; });
    var n = 0;
    for (var i = 0; i < 52; i++) {
      if (dead[i]) continue;
      if (C.describe(p.hole, T.board.concat([i])).cat > cur) n++;
    }
    return n;
  }
  function renderMath() {
    var box = $('#coach-math'), pct = $('#eq-pct'), fill = $('#eq-fill'), odds = $('#math-odds');
    if (!box) return;
    var p = T.players[0];
    var live = liveOpponents();
    if (!p.hole.length || T.over || live < 1) { box.hidden = true; return; }
    var key = p.hole.join(',') + '|' + T.board.join(',') + '|' + live;
    if (key !== eqCache.key) {
      // 5,000 runouts, cached per street: about 6ms on a desktop, so one recompute per
      // street costs less than a frame, and two hands compared side by side agree
      eqCache = { key: key, eq: E.equity(p.hole, T.board, live, E.EQUITY_RUNOUTS, seeded(key)) };
    }
    var pc = Math.round(eqCache.eq * 100);
    // never a bare zero: 0% reads as "you cannot win", when the truth is "almost never"
    var pct = pc < 1 ? 'أقل من 1٪' : C.arNum(pc) + '٪';
    var si = streetIndex(T.street);
    if (!T.over && handEq[si] === undefined) handEq[si] = { eq: pc, board: T.board.length, opps: live };
    // the method rides on the same line as the number, so it costs no felt; the
    // assumption behind it moves into التفاصيل where the long sentences live
    $('#eq-pct').textContent = 'فرصتك تكسب ' + pct + ' ضد ' + (live === 1 ? 'خصم واحد' : live === 2 ? 'خصمين' : C.arNum(live) + ' خصوم') + ' — من ' + E.EQUITY_RUNOUTS.toLocaleString('en-US') + ' توزيع';
    var detBox = $('#coach-detail');
    if (detBox && !detBox.querySelector('.eq-assume')) {
      var ap = document.createElement('p');
      ap.className = 'eq-assume';
      ap.textContent = 'الفرصة دي محسوبة على أساس إن إيد كل خصم عادية، لأن كروته مش مكشوفة.';
      detBox.appendChild(ap);
    }
    fill.style.width = pc < 1 ? '2px' : Math.max(3, pc) + '%';
    fill.className = pc >= 60 ? 'good' : pc >= 35 ? 'mid' : 'low';
    var legal = T.actor === 0 ? T.legal(0) : null;
    if (legal && legal.toCall > 0 && T.board.length >= 3) {
      var need = Math.round(legal.toCall / (T.pot + legal.toCall) * 100);
      odds.hidden = false;
      odds.textContent = 'الكول محتاج ' + C.arNum(need) + '٪' + ' وإنت عندك ' + pct + ' — ' + (pc > need ? 'كوّن.' : 'ارمي.');
    } else {
      odds.hidden = true;
    }
    box.hidden = false;

  }

  // A pair can come off the board alone. Say so, or "you have a pair" reads as a bug.
  function pairSource(hole, board, cat) {
    if (cat !== 1 || board.length < 3) return '';
    var rank = function (c) { return typeof c === 'number' ? c % 13 : (c.r !== undefined ? c.r : c.rank); };
    var seen = {}, paired = null, mine = false;
    board.forEach(function (c) { var r = rank(c); seen[r] = (seen[r] || 0) + 1; });
    Object.keys(seen).forEach(function (r) { if (seen[r] >= 2 && !paired) paired = r; });
    hole.forEach(function (c) { if (seen[rank(c)]) mine = true; });
    if (!paired || mine) return '';
    return ' (الزوج جاي من الأرض، مش من كروتك)';
  }

  // the amount the coach last told him to raise to, if it said raise
  function adviceAmount() { return lastAdvice && lastAdvice.action === 'raise' ? lastAdvice.amount : 0; }

  function renderActions() {
    var mine = T && !T.over && T.actor === 0;
    var legal = mine ? T.legal(0) : null;
    var fold = $('#b-fold'), call = $('#b-call'), raise = $('#b-raise');

    fold.disabled = !mine;
    call.disabled = !mine;
    raise.disabled = !mine || !legal.canRaise;

    if (!mine) {
      call.innerHTML = 'Check';
      raise.innerHTML = 'Raise';
      return;
    }
    if (legal.toCall > 0) {
      call.innerHTML = (legal.isAllInCall ? 'All in ' : 'Call ') + '<small>' + num(legal.toCall) + '</small>';
    } else {
      call.innerHTML = 'Check <small>free</small>';
    }
    // the button shows the same number the coach just told him to raise to
    var adviceTo = adviceAmount();
    var target = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, adviceTo || legal.minRaiseTo));
    // the space before <small> keeps the button's spoken and copied text readable:
    // "Raise to 50", not "Raiseto 50" (the small element sits on its own line anyway)
    raise.innerHTML = (legal.maxRaiseTo === legal.minRaiseTo ? 'All in' : 'Raise') +
      ' <small>to ' + num(target) + '</small>';
  }

  /* ---------- coach strip ---------- */
  function showCoach(line, verdict, advice) {
    var lineEl = $('#coach-line');
    lineEl.innerHTML = G.link(line);
    setTimeout(fitSeats, 0);
    lineEl.dataset.hole = T && T.players[0] && T.players[0].hole.length ? C.cardsText(T.players[0].hole) : '';
    var det = $('#coach-detail');
    var more = $('#coach-more');
    if (advice) {
      det.innerHTML = '';
      var already = $('#coach-line').textContent;
      (advice.lines || []).forEach(function (t) {
        if (already.indexOf(t) >= 0) return; // do not repeat the line he already sees
        var p = document.createElement('p');
        p.innerHTML = G.link(t);
        det.appendChild(p);
      });
      (advice.detail || []).forEach(function (t) {
        var p = document.createElement('p');
        p.innerHTML = G.link(t);
        det.appendChild(p);
      });
      if (verdict) {
        var v = document.createElement('p');
        v.className = 'verdict';
        v.textContent = verdict;
        det.appendChild(v);
      }
    } else {
      det.innerHTML = '';
      det.hidden = true;
    }
    // no second copy of the same sentence, and no dead "details" control
    if (!det.innerHTML.trim() || det.textContent.trim() === $('#coach-line').textContent.trim()) {
      det.innerHTML = '';
      det.hidden = true;
      more.hidden = true;
    } else {
      more.hidden = false;
    }
  }

  function idleCoach() {
    if (!T || T.over) return;
    var p = T.players[0];
    if (!p.hole.length) return;
    // the teaching sentence is Arabic: the poker words stay English because that is
    // how the game is spoken, but the explanation he learns from is in his language
    var txt;
    if (T.board.length < 3) {
      var hi = Math.max(E.rankOf(p.hole[0]), E.rankOf(p.hole[1]));
      var lo = Math.min(E.rankOf(p.hole[0]), E.rankOf(p.hole[1]));
      var suited = E.suitOf(p.hole[0]) === E.suitOf(p.hole[1]);
      var ch = C.chen(hi, lo, suited);
      var word = { raise: 'إيد قوية، ارفعها', call: 'إيد تنفع تلعبها', marginal: 'إيد متوسطة', fold: 'إيد ضعيفة' }[C.tierOf(ch)];
      txt = 'معاك ' + C.cardsText(p.hole) + ' ' + (suited ? 'من نفس اللون' : 'من لونين') + '، ' + word + '. الـpot فيه ' + num(T.pot) + '.';
    } else {
      var d = C.describe(p.hole, T.board);
      txt = 'معاك ' + C.handNameAr(d, p.hole, T.board) + '. الـpot فيه ' + num(T.pot) + '.';
      var dr = C.drawInfo(p.hole, T.board);
      if (dr) txt += ' ولسه عندك فرصة تتحسن على الكارت الجاي.';
    }
    var legal = T.actor === 0 ? T.legal(0) : null;
    if (legal && legal.toCall > 0) {
      txt += ' الـcall محتاج ' + num(legal.toCall) + '.';
    }
    var opp = opponentLine();
    if (opp) txt += ' ' + opp;
    showCoach(txt, '', null);
  }

  // what the other player just did, and what it usually means
  function opponentLine() {
    if (!lastBot || !T || T.over) return '';
    var p = T.players[lastBot.seat];
    if (!p) return '';
    var name = p.name;
    var a = lastBot.action;
    if (a === 'fold') return name + ' fold، إيده خرجت من الجولة.';
    if (a === 'check') return name + ' check، فمفيش بيت منه.';
    if (a === 'call') return name + ' call بـ' + num(lastBot.amount) + ' عشان يكمل.';
    if (a === 'allin' || a === 'raise' || a === 'bet') {
      var to = lastBot.to || lastBot.amount;
      return name + (a === 'allin' ? ' all in بـ' : a === 'bet' ? ' bet بـ' : ' raise لـ') + num(to) + '.';
    }
    return '';
  }

  /* ---------- hand over ---------- */
  /* ---------- the tournament: blinds climb, nobody rebuys ---------- */
  var TOUR_LEVELS = [
    { sb: 10, bb: 20 }, { sb: 20, bb: 40 }, { sb: 30, bb: 60 }, { sb: 50, bb: 100 },
    { sb: 80, bb: 160 }, { sb: 120, bb: 240 }, { sb: 200, bb: 400 }
  ];
  function tourLevel() { return TOUR_LEVELS[Math.min(S.tour ? S.tour.level : 0, TOUR_LEVELS.length - 1)]; }
  function startTournament() {
    S.mode = 'tour';
    S.tour = { hero: 1500, stacks: [0, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500], level: 0, hands: 0, every: 10 };
    S.hands = 0;
    save();
    buildTable();
    newHand();
  }
  function tourLeft() {
    var n = 0;
    if (S.tour.hero > 0) n++;
    for (var i = 1; i < T.seatCount; i++) if ((S.tour.stacks[i] || 0) > 0) n++;
    return n;
  }
  function showTourBust() {
    var place = tourLeft() + 1;   // the players still standing all finish above him
    var box = document.querySelector('#sheet-bust');
    if (!box) return;
    document.querySelectorAll('.sheet').forEach(function (el) { el.hidden = true; });
    $('#m-chips').textContent = num(0);
    box.hidden = false;
    var head = box.querySelector('h2'), body = box.querySelector('p'), btn = box.querySelector('#b-rebuy');
    if (head) head.textContent = 'انتهت البطولة — المركز ' + C.arNum(place);
    if (body) body.textContent = 'خرجت ومعاك ' + C.arNum(place) + ' من ' + C.arNum(T.seatCount) + '. ' +
      (place === 1 ? 'كسبت البطولة كلها.' : 'المرة الجاية حاول تصبر على الإيدين الضعيفة لما البلايندز تعلى.');
    if (btn) btn.textContent = 'بطولة جديدة';
    var last = $('#bust-last');
    if (last) {
      var txt = lastHandLine();
      last.textContent = txt;
      last.hidden = !txt;
    }
  }

  function onHandOver() {
    render();
    var potWon = T.results && T.results.pots ? T.results.pots.reduce(function (a, p) { return a + p.amount; }, 0) : 0;
    if (potWon) { $('#pot-n').textContent = num(potWon); var pc = document.querySelector('#pot .chip'); if (pc) pc.src = 'img/chip-' + chipArt(potWon) + '.png'; }
    var hero = T.players[0];
    S.chips = hero.stack;
    if (S.mode === 'tour' && S.tour) {
      S.tour.mid = false;
      S.tour.hero = hero.stack;
      for (var si = 1; si < T.seatCount; si++) S.tour.stacks[si] = T.players[si].stack;
      S.tour.hands++;
      if (S.tour.hands % S.tour.every === 0) S.tour.level++;
    }
    save();
    var won = hero.won || 0;
    var lost = hero.contributed || 0;
    if (!S.goals) S.goals = { showdowns: 0, wins: 0, hands: 0 };
    S.goals.hands = S.hands;
    if (!T.results.byFold && !hero.folded) {
      S.goals.showdowns++;
      // did he have a real hand when the cards went over? that is what turns an
      // aggressive player from "strong" into "betting too much"
      if (!S.read) S.read = { acts: 0, aggr: 0, showdowns: 0, real: 0 };
      S.read.showdowns++;
      var madeCat = C.describe(hero.hole, T.board);
      if (madeCat && madeCat.cat >= 1) S.read.real++;
    }
    if (won > lost) S.goals.wins++;
    var info = { hero: hero, board: T.board, won: won, lost: lost, byFold: T.results.byFold };
    if (!T.results.byFold) {
      T.results.hands.forEach(function (h) {
        if (h.seat > 0 && S.profiles && S.profiles[T.players[h.seat].name] && h.hole) {
          S.profiles[T.players[h.seat].name].seen = h.hole.slice();
        }
      });
      var others = T.results.hands.filter(function (h) { return h.seat !== 0; });
      others.sort(function (a, b) { return b.score - a.score; });
      if (others.length) { info.opponentHole = others[0].hole; info.opponentName = T.players[others[0].seat].name; }
    }
    info.tip = tipForHand(won, lost);
    recordHand(info, won, lost);
    var text = C.review(info);
    var net = won - lost;
    showBanner('<h2>مراجعة الإيد</h2><b>' + iso((net > 0 ? '+' : '') + (net || 0).toLocaleString('en-US')) + ' شيب صافي</b><div id="review-duel"></div><div id="review-body"></div><div id="review-more" hidden>اسحب ⌄</div>', true);
    var duel = duelInfo();
    var duelBox = $('#review-duel');
    if (duel) {
      duelBox.dir = 'rtl';
      duelBox.innerHTML = '<div class="duel-side' + (duel.win === 'mine' ? ' win' : '') + '"><span>إيدك</span><b>' + duel.mine + '</b></div>' +
        '<div class="duel-side' + (duel.win === 'theirs' ? ' win' : '') + '"><span>' + duel.rival + '</span><b>' + duel.theirs + '</b></div>' +
        '<p class="duel-verdict">' + duel.verdict + '</p>';
    }
    // the leak finder is built but not yet verified in real play: it stays switched
    // off so nothing unverified reaches the table
    if (LEAKS_ON) recordLeaks();
    var reviewBody = $('#review-body');
    explainResult().forEach(function (line) {
      var p = document.createElement('p');
      p.lang = 'ar'; p.dir = 'rtl'; p.textContent = line;
      reviewBody.appendChild(p);
    });
    var leak = LEAKS_ON ? leakLine() : '';
    if (leak) {
      var lp = document.createElement('p');
      lp.className = 'leak-line'; lp.lang = 'ar'; lp.dir = 'rtl'; lp.textContent = leak;
      reviewBody.appendChild(lp);
    }
    // the review scrolls inside the sheet: mark it when it does, so only then does
    // its last line fade out rather than ending on a hard cut
    markReviewScroll();
    window.addEventListener('resize', markReviewScroll);
    window.addEventListener('resize', function () { fitSeats(); });
    showCoach(text, '', null);
    S.since = (S.since || 0) + 1;
    var summaryDue = S.since >= 20 && S.history.length >= 20;
    if (summaryDue) S.since = 0;
    save();
    var next = document.createElement('button');
    next.type = 'button';
    next.className = 'banner-next';
    next.textContent = S.chips < BB ? 'كمّل وخد شيب ببلاش' : 'الإيد الجاية ›';
    next.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (!T || !T.over) return;
      clearTimers();
      if (summaryDue) { summaryDue = false; showSession(); }
      else newHand();
    });
    $('#banner').appendChild(next);
    // a hand can produce more text than the panel can show, so the bottom edge has to
    // say "there is more" while there is: a fade on the body and a one-word hint that
    // goes away the moment he reaches the end
    var rbEl = $('#review-body');
    if (rbEl) rbEl.addEventListener('scroll', syncReviewScroll);
    requestAnimationFrame(syncReviewScroll);
    setTimeout(syncReviewScroll, 60);
    syncReviewScroll();
  }

  /* One computation decides both the fade and the hint, and it runs on every scroll,
     on resize and after every render. If either element is missing it says so out
     loud - a hint that silently does not exist is worse than no hint at all. */
  function syncReviewScroll() {
    var rb = $('#review-body');
    var more = $('#review-more');
    if (!rb) return;
    if (!more) {
      // self-healing: if a review was built without the hint, put it back rather than
      // leaving a body that scrolls with nothing saying so
      console.warn('syncReviewScroll: #review-more missing, recreating it');
      var bn = $('#banner');
      if (bn) {
        more = document.createElement('div');
        more.id = 'review-more';
        more.textContent = 'اسحب ⌄';
        bn.appendChild(more);
      }
    }
    var over = rb.scrollHeight > rb.clientHeight + 1;
    var atEnd = rb.scrollTop + rb.clientHeight >= rb.scrollHeight - 4;
    var show = over && !atEnd;
    rb.classList.toggle('scrolls', show);
    if (more) more.hidden = !show;
  }
  window.__syncReviewScroll = syncReviewScroll;

  function markReviewScroll() { syncReviewScroll(); }

  // the board as it would have run out, from the cards still in the deck
  function boardRunOut() {
    var full = T.board.slice();
    var need = 5 - full.length;
    if (need > 0 && T.deck && T.deck.length >= T.dealIndex + need) {
      full = full.concat(T.deck.slice(T.dealIndex, T.dealIndex + need));
    }
    return full;
  }

  // the winner whose hand he actually had to beat
  function rivalSeat() {
    if (!T.results || T.results.byFold) return null;
    var pots = T.results.pots || [];
    var best = null;
    pots.forEach(function (pot) {
      if (pot.eligible.indexOf(0) < 0) return;
      if (!best || pot.amount > best.amount) best = pot;
    });
    var seats = best ? best.eligible : (T.results.hands || []).map(function (h) { return h.seat; });
    seats = seats.filter(function (s) { return s !== 0; });
    if (!seats.length) return null;
    seats.sort(function (a, b) { return T.results.scores[b] - T.results.scores[a]; });
    return seats[0];
  }

  // the two hands side by side, for the review panel
  function duelInfo() {
    if (!T.results || T.results.byFold) return null;
    var hero = T.players[0];
    if (hero.folded || !hero.hole.length) return null;
    var seat = rivalSeat();
    if (seat === null) return null;
    var mine = C.describe(hero.hole, T.board);
    var theirs = C.describe(T.players[seat].hole, T.board);
    return {
      mine: C.handNameAr(mine, hero.hole, T.board), mineName: mine.name,
      theirs: C.handNameAr(theirs, T.players[seat].hole, T.board), theirsName: theirs.name,
      rival: T.players[seat].name,
      win: mine.score > theirs.score ? 'mine' : mine.score < theirs.score ? 'theirs' : 'tie',
      verdict: mine.score > theirs.score ? 'إيدك أعلى، فالشيب ليك' : mine.score < theirs.score ? 'إيده أعلى، فالشيب ليه' : 'الاتنين نفس القوة، فالشيب اتقسم'
    };
  }

  var STREET_AR = ['قبل الفلوپ', 'على الفلوپ', 'على الترن', 'على الريفر'];
  function equityStory() {
    var keys = Object.keys(handEq).map(Number).filter(function (k) {
      return isFinite(k) && handEq[k] && typeof handEq[k].eq === 'number';
    }).sort(function (a, b) { return a - b; });
    if (keys.length < 2) return '';
    var bits = keys.map(function (k) {
      var o = handEq[k].opps;
      return STREET_AR[k] + ' ' + C.arNum(handEq[k].eq) + '٪' + (o !== undefined ? ' ضد ' + C.arNum(o) : '');
    });
    var txt = 'فرصتك كانت: ' + bits.join(' · ') + '.';
    var a0 = handEq[keys[0]], aN = handEq[keys[keys.length - 1]];
    if (a0.opps !== undefined && aN.opps !== undefined && a0.opps !== aN.opps) {
      return txt + ' عدد الخصوم قل من ' + C.arNum(a0.opps) + ' لـ ' + C.arNum(aN.opps) + '، فالنسبة مش مقارنة مباشرة.';
    }
    var first = a0.eq, last = aN.eq;
    if (last > first + 8) txt += ' فرصتك كبرت مع الكروت اللي نزلت.';
    else if (last < first - 8) {
      var worst = keys[keys.length - 1];
      var card = T.board[handEq[worst].board - 1];
      var name = card !== undefined ? C.cardsText([card]) : '';
      txt += ' فرصتك نزلت' + (name ? ' مع ' + name : '') + ' — الكارت ده قوّى إيد الخصم أو بوّظ إيدك.';
    } else txt += ' فرصتك فضلت زي ما هي تقريبًا.';
    return txt;
  }

  /* ---------- the leak finder ----------
     It watches the decisions he actually made, keeps only the last twenty hands,
     and names the mistake he repeats most, in one sentence he can use next hand. */
  var LEAK_TEXT = {
    oop: function (n) { return 'ملحوظة: بتكول من أول الكراسي بإيد ضعيفة (' + C.arNum(n) + ' مرات في آخر 20 إيد). استنى إيد أحسن قبل ما تحط فلوس.'; },
    chase: function (n) { return 'ملحوظة: بتكول على درو والسعر مش مستاهل (' + C.arNum(n) + ' مرات). لو نسبة اللي محتاجه أعلى من فرصتك، الفولد أوفر.'; },
    foldbest: function (n) { return 'ملحوظة: بتفولد على بيت صغير وإيدك كويسة (' + C.arNum(n) + ' مرات). لما التكلفة صغيرة كده، الكول غالباً أحسن.'; },
    loose: function (n) { return 'ملحوظة: بتلعب إيدين كتير (' + C.arNum(n) + ' من آخر 20 إيد). جرب تستنى إيد قوية بدل ما تدخل بأي حاجة.'; }
  };

  function leakKindOf(d) {
    if (d.street === 'preflop' && d.action === 'call' && d.chen !== null && d.chen < 6 &&
        (d.pos === 'UTG' || d.pos === 'MP' || d.pos === 'SB')) return 'oop';
    if (d.street !== 'preflop' && d.action === 'call' && d.toCall > 0 && d.eq !== null && d.pot > 0) {
      var need = 100 * d.toCall / (d.pot + d.toCall);
      if (d.eq < need - 6) return 'chase';
    }
    if (d.street !== 'preflop' && d.action === 'fold' && d.toCall > 0 && d.pot > 0 &&
        d.toCall <= d.pot * 0.3 && d.eq !== null && d.eq >= 45) return 'foldbest';
    return null;
  }

  function recordLeaks() {
    if (!S.leaks) S.leaks = [];
    if (!S.vpip) S.vpip = [];
    decisions.forEach(function (d) {
      var k = leakKindOf(d);
      if (k) S.leaks.push({ k: k, h: S.hands });
      if (d.street === 'preflop' && (d.action === 'call' || d.action === 'raise' || d.action === 'allin')) {
        S.vpip.push(S.hands);
      }
    });
    var since = S.hands - 20;
    S.leaks = S.leaks.filter(function (l) { return l.h >= since; });
    S.vpip = S.vpip.filter(function (h) { return h >= since; });
    S.handsSeen = Math.min(20, (S.handsSeen || 0) + 1);
  }

  function leakLine() {
    if (!S.leaks) return '';
    var counts = {};
    S.leaks.forEach(function (l) { counts[l.k] = (counts[l.k] || 0) + 1; });
    // the loose one is about how often he enters a pot, not about a single decision
    var vp = S.vpip ? S.vpip.length : 0;
    var handsInWindow = S.handsSeen || 0;
    if (handsInWindow >= 12 && vp >= 11) counts.loose = vp;
    var best = null;
    Object.keys(counts).forEach(function (k) {
      if (counts[k] >= 3 && (!best || counts[k] > counts[best])) best = k;
    });
    if (!best) return '';
    return LEAK_TEXT[best](counts[best]);
  }

  function goalLine() {
    if (!S.goals) return '';
    var g = S.goals, target = 3;
    if (g.showdowns < target) return 'هدف الجلسة: 3 مواجهات مكشوفة — وصلت ' + C.arNum(g.showdowns) + ' من ' + C.arNum(target) + '. كمّل لحد ما تشوف كروت حد قصادك.';
    if (g.wins < target) return 'هدف الجلسة: 3 إيدات تكسبها — كسبت ' + C.arNum(g.wins) + ' من ' + C.arNum(target) + '.';
    return 'خلصت أهداف الجلسة (' + C.arNum(g.showdowns) + ' مواجهات، ' + C.arNum(g.wins) + ' كسبت). الهدف الجديد: 3 مواجهات كمان.';
  }

  function explainResult() {
    var hero = T.players[0];
    var net = hero.won - hero.contributed;
    var lines = [];
    var story = equityStory();
    if (story) lines.push(story);
    // the session goal belongs on the dashboard, not inside the hand review:
    // it is about the session, and it made the review read in two directions
    if (hero.folded) {
      lines.push('عملت فولد، فخرجت من المنافسة على الشيب اللي في الطاولة. مكنش لازم تدفع شيب تاني.');
      var winSeat = null;
      if (T.results.byFold && T.results.winners && T.results.winners.length) winSeat = T.results.winners[0].seat;
      else if (T.results.pots) {
        var big = null;
        T.results.pots.forEach(function (pot) { if (!big || pot.amount > big.amount) big = pot; });
        if (big && big.eligible.length) {
          winSeat = big.eligible.slice().sort(function (a, b) { return T.results.scores[b] - T.results.scores[a]; })[0];
        }
      }
      var full = boardRunOut();
      if (winSeat !== null && winSeat !== 0 && full.length === 5 && hero.hole.length === 2) {
        var mineF = C.describe(hero.hole, full);
        var theirsF = C.describe(T.players[winSeat].hole, full);
        var extra = full.length > T.board.length ? 'الجدول كان هيكمل بـ ' + C.arDigits(C.cardsText(full.slice(T.board.length))) + '. ' : '';
        var def = function (m, h) { return C.handNameAr(m, h, full); };
        lines.push('لو كنت كملت: ' + extra + 'إيدك كانت هتبقى ' + def(mineF, hero.hole) + '، وإيد ' + T.players[winSeat].name + ' ' + def(theirsF, T.players[winSeat].hole) + '، يعني ' + (mineF.score > theirsF.score ? 'كنت هتكسب الشيب' : mineF.score < theirsF.score ? 'كنت هتخسر برضه' : 'كنتم هتتقاسموا الشيب') + '.');
        lines.push('ده اللي كان ممكن يحصل لو فضلت في الإيد، مش اللي حصل.');
      }
    } else if (T.results.byFold) {
      lines.push('كسبت الشيب اللي في الطاولة لأن كل اللاعبين التانيين سابوا الإيد. مش لازم تكون إيدك أقوى، والكروت مفيش داعي تتكشف.');
    } else {
      var mine = C.describe(hero.hole, T.board);
      var mineFive = C.best5(hero.hole.concat(T.board)) || [];
      lines.push('إيدك: ' + C.handNameAr(mine, hero.hole, T.board) + ' (' + C.cardsText(mineFive) + ').');
      // the number he watched on the table, first, so the rest can add up to it
      var tablePot = (T.results.pots || []).reduce(function (a, p) { return a + p.amount; }, 0);
      var back = hero.won, put = hero.contributed, diff = back - put;
      if (put || back) {
        lines.push('الطاولة كان فيها ' + C.arNum(tablePot) + ' شيب، وإنت خدت منهم ' + C.arNum(back) +
          ' وحطيت ' + C.arNum(put) + '، يعني ' + (diff > 0 ? 'زدت ' + C.arNum(diff) : diff < 0 ? 'نقصت ' + C.arNum(-diff) : 'عدد الشيب اللي معاك متغيرش') + '.');
      }
      var pots = (T.results.pots || []).slice();
      if (pots.length > 1) {
        lines.push('فيه أكتر من بوت: اللي دخل بكل اللي معاه بيتنافس على اللي دفعه بس.');
      }
      pots.forEach(function (pot) {
        var name = pots.length > 1 ? (pot === pots[0] ? 'البوت الأساسي' : 'بوت زيادة') : 'البوت';
        if (pot.eligible.indexOf(0) < 0) {
          lines.push(name + ' فيه ' + C.arNum(pot.amount) + ' شيب، وإنت مش فيه: مدفعتش الجزء ده، فمش من حقك تنافس عليه.');
          return;
        }
        var others = pot.eligible.filter(function (s) { return s !== 0; });
        if (!others.length) {
          lines.push(name + ' فيه ' + C.arNum(pot.amount) + ' شيب رجعلك لأن مفيش حد تاني كان مؤهل ينافس عليه.');
          return;
        }
        var bestSeat = others.slice().sort(function (a, b) { return T.results.scores[b] - T.results.scores[a]; })[0];
        var rival = T.players[bestSeat];
        var theirs = C.describe(rival.hole, T.board);
        var verdict = mine.score > theirs.score ? 'كسبته' : mine.score < theirs.score ? 'خسرته' : 'اتقسم';
        var why;
        if (mine.score === theirs.score) why = ' أحسن خمس كروت عندكم نفس القوة، فالجزء ده بيتقسم.';
        else if (mine.cat === theirs.cat) why = (mine.score > theirs.score ? ' إيدك أعلى. ' : ' إيده أعلى. ') + C.explainContest(mine.score > theirs.score ? mine : theirs, mine.score > theirs.score ? theirs : mine);
        else if (mine.score > theirs.score) why = ' وإيدك أعلى منه: ' + C.CAT_AR[mine.cat] + ' قصاد ' + C.CAT_AR[theirs.cat] + '.';
        else why = ' وإيده أعلى منك: ' + C.CAT_AR[theirs.cat] + ' قصاد ' + C.CAT_AR[mine.cat] + '.';
        lines.push(name + ' فيه ' + C.arNum(pot.amount) + ' شيب — ' + verdict + '. أقوى إيد قصادك كانت عند ' + rival.name + ': ' + C.handNameAr(theirs, rival.hole, T.board) + ' (' + C.cardsText(C.best5(rival.hole.concat(T.board)) || []) + ')' + why);
      });
    }

    return lines;
  }

  function recordHand(info, won, lost) {
    var hero = T.players[0];
    var mine = C.describe(hero.hole, T.board);
    var rec = {
      n: S.hands,
      hole: C.cardsText(hero.hole),
      board: T.board.length ? C.cardsText(T.board) : '',
      made: mine.name,
      madeAr: C.handNameAr(mine, hero.hole, T.board),
      net: won - lost,
      won: won > 0,
      byFold: !!T.results.byFold,
      acts: decisions.map(function (d) { return d.action; }).join(' / ')
    };
    // everything the replayer needs, kept per hand
    var streets = Object.keys(handEq).map(Number).filter(function (k) {
      return isFinite(k) && handEq[k] && typeof handEq[k].eq === 'number';
    }).sort(function (a, b) { return a - b; }).map(function (k) {
      return { s: k, len: handEq[k].board, eq: handEq[k].eq, opps: handEq[k].opps };
    });
    rec.replay = { hole: hero.hole.slice(), board: T.board.slice(), streets: streets, net: won - lost };
    S.history.unshift(rec);
    if (S.history.length > 40) S.history.length = 40;
    save();
  }

  // One gentle line, and only when it helps. Never a score of his mistakes.
  function tipForHand(won, lost) {
    var last = decisions[decisions.length - 1];
    if (!last || !last.advice) return '';
    if (last.advice === 'fold' && last.action === 'call' && lost > 0) {
      return 'الكوتش كان هيقولك fold هنا، ومفيش مشكلة. كلها نسب.';
    }
    if (last.advice === 'raise' && last.action !== 'raise' && won > 0) {
      return 'الإيد دي كانت تستاهل raise، وخدت الـpot برضه.';
    }
    return '';
  }

  function showBanner(html, sticky) {
    var b = $('#banner');
    b.innerHTML = html;
    b.hidden = false;
    if (!sticky) b.dataset.soft = '1';
  }
  function hideBanner() { $('#banner').hidden = true; }

  function showSession() {
    var h = S.history.slice(0, 20);
    if (h.length !== 20) return;
    var won = h.filter(function (r) { return r.won; }).length;
    var net = h.reduce(function (a, r) { return a + r.net; }, 0);
    var best = h.slice().sort(function (a, b) { return b.net - a.net; })[0];
    var box = document.createElement('div');
    box.className = 'sheet-in center';
    box.innerHTML =
      '<h2>الجلسة لحد دلوقتي</h2>' +
      '<div class="sum-grid">' +
        '<div><b>' + h.length + '</b><span>' + (h.length === 1 ? 'إيد' : 'إيدين') + '</span></div>' +
        '<div><b>' + won + '</b><span>كسبتها</span></div>' +
        '<div><b>' + iso((net >= 0 ? '+' : '') + (net || 0).toLocaleString('en-US')) + '</b><span>شيب</span></div>' +
      '</div>' +
      (best && best.net > 0 ? '<p class="fine">أحسن إيد: ' + best.hole + ' — ' + (best.madeAr || best.made) + '، ' + iso('+' + (best.net || 0).toLocaleString('en-US')) + '.</p>' : '') +
      '<p class="fine">الإيد الجاية لما تكون جاهز.</p>' +
      '<button type="button" class="wide go" id="b-session-go">الإيد الجاية ›</button>';
    var sheet = document.createElement('div');
    sheet.className = 'sheet';
    sheet.id = 'sheet-session';
    sheet.appendChild(box);
    document.getElementById('app').appendChild(sheet);
    box.querySelector('#b-session-go').addEventListener('click', function () {
      sheet.remove();
      if (T && T.over) { clearTimers(); newHand(); }
    });
  }

  // the last hand's line, carried onto the sheet: the sheet covers the coach strip,
  // so the explanation of the hand he just lost has to travel with it
  function lastHandLine() {
    var line = $('#coach-line');
    return line ? line.textContent.trim() : '';
  }
  function showBust() {
    // one sheet at a time: the dashboard or the menu must not sit under it
    document.querySelectorAll('.sheet').forEach(function (el) { el.hidden = true; });
    $('#raise-panel').hidden = true;
    $('#sheet-bust').hidden = false;
    $('#m-chips').textContent = num(S.chips);
    var last = $('#bust-last');
    if (last) {
      var txt = lastHandLine();
      last.textContent = txt;
      last.hidden = !txt;
    }
  }

  /* exported for the second half of this file */
  window.__poker = {
    get T() { return T; }, S: S, save: save, newHand: newHand, buildTable: buildTable,
    heroAct: heroAct, render: render, idleCoach: idleCoach, showCoach: showCoach,
    readPressure: function (r) { if (r !== undefined) AI.setRead(r); return AI.readPressure(); },
    AI_DIFFS: AI.DIFFS,
    setDiff: function (id) {
      AI.setDiff(id);
      var el = $('#t-diff');
      if (el && AI.DIFFS[id]) el.textContent = AI.DIFFS[id].label;
    },
    clearTimers: clearTimers, later: later, num: num, placeOf: placeOf,
    setTable: function (t) { T = t; }, cardEl: cardEl, positionOf: positionOf,
    BB: BB, START_CHIPS: START_CHIPS,
    adviceAmount: adviceAmount, openSeatPop: openSeatPop,
    startTournament: startTournament, showTourBust: showTourBust, tourLevel: tourLevel,
    explainResult: explainResult, duelInfo: duelInfo, boardRunOut: boardRunOut
  };
})();

/* ---------- buttons, sheets, the hand chart ---------- */
(function () {
  'use strict';
  var P = window.__poker;
  var E = window.PokerEngine, C = window.PokerCoach, G = window.PokerGlossary;
  var $ = function (s) { return document.querySelector(s); };

  function openSheet(id) {
    // one sheet at a time, except the small term card which rides on top of the table
    if (id !== 'term-pop') {
      ['sheet-chart', 'sheet-menu', 'sheet-help', 'sheet-start', 'sheet-bust', 'sheet-guide', 'sheet-replay', 'sheet-drill'].forEach(function (o) {
        if (o !== id) $('#' + o).hidden = true;
      });
    }
    $('#' + id).hidden = false;
  }
  function closeSheet(id) { $('#' + id).hidden = true; }
  function closeAll() {
    ['sheet-chart', 'sheet-menu', 'sheet-help', 'sheet-bust', 'sheet-guide', 'sheet-replay', 'sheet-drill'].forEach(function (id) { closeSheet(id); });
  }

  /* actions */
  $('#b-fold').addEventListener('click', function () { P.heroAct('fold'); });
  $('#b-call').addEventListener('click', function () {
    var T = P.T; if (!T || T.over || T.actor !== 0) return;
    var legal = T.legal(0);
    P.heroAct(legal.canCheck ? 'check' : 'call');
  });
  $('#b-raise').addEventListener('click', function () {
    var T = P.T; if (!T || T.over || T.actor !== 0) return;
    openRaise();
  });

  /* raise panel */
  function openRaise() {
    var T = P.T, legal = T.legal(0);
    if (!legal.canRaise) return;
    var sl = $('#rp-slider');
    sl.min = legal.minRaiseTo;
    sl.max = legal.maxRaiseTo;
    var advice = P.adviceAmount ? P.adviceAmount() : 0;
    sl.value = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, advice || legal.minRaiseTo));
    sl.step = 1;
    $('#rp-amount').textContent = P.num(+sl.value);
    $('#rp-hint').textContent = raiseHint(+sl.value);
    $('#raise-panel').hidden = false;
  }
  function closeRaise() { $('#raise-panel').hidden = true; }

  // what a raise actually does: how much of the pot it is, and what it leaves him
  function raiseHint(v) {
    var T = P.T;
    if (!T) return '—';
    var pay = v - T.players[0].bet;
    return 'بيزود ' + P.num(pay) + ' شيب دلوقتي، ويسيبلك ' + P.num(T.players[0].stack - pay) + ' شيب في الستاك.';
  }

  $('#rp-slider').addEventListener('input', function () {
    $('#rp-amount').textContent = P.num(+this.value);
    $('#rp-hint').textContent = raiseHint(+this.value);
  });
  $('#rp-cancel').addEventListener('click', closeRaise);
  $('#rp-ok').addEventListener('click', function () {
    var v = +$('#rp-slider').value;
    closeRaise();
    P.heroAct('raise', v);
  });
  document.querySelectorAll('.rp-presets button').forEach(function (b) {
    b.addEventListener('click', function () {
      var T = P.T, legal = T.legal(0);
      var target = legal.minRaiseTo;
      var preset = b.dataset.preset;
      if (preset === 'half') target = T.currentBet + Math.round(T.pot / 2);
      if (preset === 'pot') target = T.currentBet + T.pot;
      if (preset === 'allin') target = legal.maxRaiseTo;
      target = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, target));
      $('#rp-slider').value = target;
      $('#rp-amount').textContent = P.num(target);
      $('#rp-hint').textContent = raiseHint(target);
    });
  });

  /* coach expand */
  $('#coach-main').addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.term')) return; // the word opens its own card
    var d = $('#coach-detail');
    if ($('#coach-more').hidden) return; // nothing more to show
    d.hidden = !d.hidden;
    $('#coach-more').textContent = d.hidden ? 'التفاصيل ›' : 'إخفاء ‹';
  });

  /* sheets */
  function paintGoal() {
    var el = document.querySelector('#goal-line');
    if (!el) return;
    var g = P.S.goals || { showdowns: 0, wins: 0 };
    var txt = g.showdowns < 3
      ? 'هدف الجلسة: 3 مواجهات مكشوفة — وصلت ' + C.arNum(g.showdowns) + ' من ' + C.arNum(3) + '.'
      : g.wins < 3
        ? 'هدف الجلسة: 3 إيدات تكسبها — كسبت ' + C.arNum(g.wins) + ' من ' + C.arNum(3) + '.'
        : 'خلصت أهداف الجلسة (' + C.arNum(g.showdowns) + ' مواجهات، ' + C.arNum(g.wins) + ' كسبت).';
    el.textContent = txt;
    el.hidden = false;
  }
  $('#b-chart').addEventListener('click', function () { paintGoal();
    buildChart(); openSheet('sheet-chart'); showTab('chart');
  });
  $('#b-menu').addEventListener('click', function () {
    $('#m-chips').textContent = P.num(P.S.chips);
    $('#m-hands').textContent = P.num(P.S.hands);
    document.querySelectorAll('.seg button[data-seats]').forEach(function (b) {
      b.classList.toggle('on', +b.dataset.seats === P.S.seats);
    });
    document.querySelectorAll('.seg button[data-diff]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.diff === P.S.diff);
    });
    openSheet('sheet-menu');
  });
  $('#m-help').addEventListener('click', function () { closeSheet('sheet-menu'); openSheet('sheet-help'); });

  /* ---------- the guide: worked hands he can step through ---------- */
  var guideStage = {};
  function renderGuide() {
    var list = $('#guide-list');
    if (!list || !window.PokerGuide) return;
    list.innerHTML = '';
    window.PokerGuide.forEach(function (ex) {
      var st = guideStage[ex.id] || 0;
      var stage = ex.stages[st];
      var wrap = document.createElement('div');
      wrap.className = 'gx';
      var h = document.createElement('b');
      h.textContent = ex.title;
      wrap.appendChild(h);
      var mine = ex.hole.map(function (c) { return E.parseCard(c); });
      var board = stage.board.map(function (c) { return E.parseCard(c); });
      var set = C.best5(mine.concat(board)) || [];
      var ids = {};
      set.forEach(function (c) { ids[c] = 1; });
      var row = document.createElement('div');
      row.className = 'gx-cards';
      mine.forEach(function (c) {
        var el = P.cardEl(c, 'sm');
        el.classList.add(ids[c] ? 'inhand' : 'unused');
        row.appendChild(el);
      });
      var sep = document.createElement('span');
      sep.className = 'gx-sep';
      sep.textContent = '+';
      row.appendChild(sep);
      board.forEach(function (c) {
        var el = P.cardEl(c, 'sm');
        if (ids[c]) el.classList.add('inhand');
        row.appendChild(el);
      });
      wrap.appendChild(row);
      var t = document.createElement('p');
      t.className = 'gx-txt';
      t.textContent = stage.text;
      wrap.appendChild(t);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'gx-more';
      b.textContent = st < ex.stages.length - 1 ? 'شوف اللي بعده ›' : 'من الأول ↺';
      b.addEventListener('click', function () {
        guideStage[ex.id] = (st + 1) % ex.stages.length;
        renderGuide();
      });
      wrap.appendChild(b);
      list.appendChild(wrap);
    });
  }
  var spx = document.querySelector('#sp-x');
  if (spx) spx.addEventListener('click', function (e) { e.stopPropagation(); document.querySelector('#seat-pop').hidden = true; });
  document.addEventListener('click', function (e) {
    var pop = document.querySelector('#seat-pop');
    if (pop && !pop.hidden && !pop.contains(e.target) && !(e.target.closest && e.target.closest('.seat'))) pop.hidden = true;
  });

  var mtour = document.querySelector('#m-tour');
  if (mtour) mtour.addEventListener('click', function () { closeSheet('sheet-menu'); P.startTournament(); });

  var mdrill = document.querySelector('#m-drill');
  if (mdrill) mdrill.addEventListener('click', function () {
    closeSheet('sheet-menu');
    drillAt = 0; drillDone = 0; drillRight = 0;
    renderDrill();
    openSheet('sheet-drill');
  });

  $('#m-guide').addEventListener('click', function () {
    closeSheet('sheet-menu');
    renderGuide();
    openSheet('sheet-guide');
  });
  $('#m-reset').addEventListener('click', function () {
    P.S.chips = P.START_CHIPS; P.S.hands = 0; P.save();
    closeSheet('sheet-menu');
    P.buildTable(); P.newHand();
  });
  document.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { closeSheet(b.dataset.close); });
  });
  document.querySelectorAll('.seg button[data-diff]').forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.dataset.diff;
      if (!P.AI_DIFFS || !P.AI_DIFFS[id]) return;
      P.S.diff = id; P.save();
      P.setDiff(id);
      document.querySelectorAll('.seg button[data-diff]').forEach(function (o) {
        o.classList.toggle('on', o.dataset.diff === id);
      });
      closeSheet('sheet-menu');
    });
  });
  document.querySelectorAll('.seg button[data-seats]').forEach(function (b) {
    b.addEventListener('click', function () {
      var seats = +b.dataset.seats;
      if (seats === P.S.seats) return;
      P.S.seats = seats; P.save();
      closeSheet('sheet-menu');
      P.clearTimers();
      P.buildTable(); P.newHand();
    });
  });
  $('#b-rebuy').addEventListener('click', function () {
    closeSheet('sheet-bust');
    if (P.S.mode === 'tour') { P.startTournament(); return; }
    P.S.chips = P.START_CHIPS; P.save();
    P.buildTable(); P.newHand();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeAll(); closeRaise(); }
  });

  /* dashboard tabs */
  function showTab(name) {
    document.querySelectorAll('.tabs button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tab === name);
    });
    $('#tab-chart').hidden = name !== 'chart';
    $('#tab-hands').hidden = name !== 'hands';
    $('#tab-combos').hidden = name !== 'combos';
    if (name === 'hands') renderHands();
    if (name === 'combos') { combosDone = false; renderCombos(); }
  }
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.dataset.tab); });
  });

  // the row he opens to review a hand: the actions read forward, from the start of the
  // hand, and when they will not fit the count of what is left follows them
  function actsShort(acts) {
    if (!acts) return 'من غير حركة';
    var list = String(acts).split(' / ');
    if (list.length <= 3) return list.join(' / ');
    return list.slice(0, 3).join(' / ') + ' +' + (list.length - 3);
  }

  function renderHands() {
    var list = $('#hands-list'), sum = $('#hands-summary');
    var h = P.S.history || [];
    if (!h.length) {
      sum.textContent = 'لسه مفيش إيدين. العب إيد وهتلاقيها هنا.';
      list.innerHTML = '';
      return;
    }
    var won = h.filter(function (r) { return r.won; }).length;
    var net = h.reduce(function (a, r) { return a + r.net; }, 0);
    sum.textContent = h.length + (h.length === 1 ? ' إيد، ' : ' إيدين، ') + won + ' كسبتها، الصافي '
      + (net >= 0 ? '+' : '') + P.num(net) + ' شيب.';
    list.innerHTML = h.map(function (r) {
      return '<div class="hrow ' + (r.won ? 'up' : 'down') + '">' +
        '<div class="hcards"><b>' + r.hole + '</b><span>' + (r.board ? r.board : 'من غير فلوب') + '</span></div>' +
        '<div class="hmid"><b>' + (r.madeAr || r.made) + '</b><span dir="ltr">' + actsShort(r.acts) + '</span></div>' +
        '<div class="hnet">' + (r.net >= 0 ? '+' : '') + P.num(r.net) + '</div>' +
        (r.replay ? '<button type="button" class="hreplay" data-n="' + r.n + '">شوف ›</button>' : '') +
        '</div>';
    }).join('');
    list.querySelectorAll('.hreplay').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var rec = (P.S.history || []).filter(function (r) { return String(r.n) === btn.dataset.n; })[0];
        if (rec) openReplay(rec);
      });
    });
  }

  /* ---------- the drill ---------- */
  var drillAt = 0, drillDone = 0, drillRight = 0;
  function drillVerdict(spot, eq) {
    var need = spot.toCall / (spot.pot + spot.toCall);
    if (eq > 0.72) return { act: 'raise', need: need };
    if (eq >= need + 0.06) return { act: 'call', need: need };
    return { act: 'fold', need: need };
  }
  function renderDrill() {
    var body = document.querySelector('#drill-body');
    if (!body || !window.PokerDrill) return;
    var total = window.PokerDrill.length;
    if (drillAt > 0 && drillAt % total === 0) { renderDrillScore(body, total); return; }
    var spot = window.PokerDrill[drillAt % window.PokerDrill.length];
    var hole = spot.hole.map(function (c) { return E.parseCard(c); });
    var board = spot.board.map(function (c) { return E.parseCard(c); });
    var eq = E.equity(hole, board, spot.opps, E.EQUITY_RUNOUTS);
    var v = drillVerdict(spot, eq);
    var set = C.best5(hole.concat(board)) || [];
    var ids = {};
    set.forEach(function (c) { ids[c] = 1; });
    var html = '<div class="dr-head">موقف ' + C.arNum((drillAt % window.PokerDrill.length) + 1) + ' من ' + C.arNum(window.PokerDrill.length) + '</div>';
    html += '<div class="rp-row"><span class="rp-label">إيدك</span><div class="rp-cards">';
    hole.forEach(function (c) { html += '<span class="rp-card on">' + P.cardEl(c, 'sm').outerHTML + '</span>'; });
    html += '</div></div>';
    html += '<div class="rp-row"><span class="rp-label">الأرض</span><div class="rp-cards">';
    for (var i = 0; i < 5; i++) {
      html += i < board.length ? '<span class="rp-card' + (ids[board[i]] ? ' on' : '') + '">' + P.cardEl(board[i], 'sm').outerHTML + '</span>'
        : '<span class="rp-slot"></span>';
    }
    html += '</div></div>';
    html += '<div class="dr-price">البوت ' + C.arNum(spot.pot) + ' · مطلوب منك ' + C.arNum(spot.toCall) + ' · ' + oppWord2(spot.opps) + '</div>';
    html += '<div class="dr-ask">إيه القرار الصح؟</div>';
    html += '<div class="dr-btns"><button type="button" data-act="fold">ارمي</button><button type="button" data-act="call">كوّن</button><button type="button" data-act="raise">ارفع</button></div>';
    html += '<div id="dr-result" hidden></div>';
    body.innerHTML = html;
    body.querySelectorAll('.dr-btns button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var picked = btn.dataset.act;
        var right = picked === v.act;
        drillDone++; if (right) drillRight++;
        var res = document.getElementById('dr-result');
        res.hidden = false;
        res.className = 'dr-res ' + (right ? 'ok' : 'no');
        var names = { fold: 'ارمي', call: 'كوّن', raise: 'ارفع' };
        res.innerHTML =
          '<div class="dr-verdict">' + (right ? 'صح' : 'الصح: ' + names[v.act]) + '</div>' +
          '<div class="dr-math">فرصتك ' + C.arNum(Math.round(eq * 100)) + '٪ ضد ' + C.arNum(spot.opps) + ' خصوم، والكول محتاج ' + C.arNum(Math.round(v.need * 100)) + '٪.</div>' +
          '<div class="dr-why">' + spot.why + '</div>' +
          '<button type="button" class="dr-next">الموقف اللي بعده ›</button>';
        res.querySelector('.dr-next').addEventListener('click', function () { drillAt++; renderDrill(); });
        body.querySelectorAll('.dr-btns button').forEach(function (x) { x.disabled = true; });
      });
    });
  }

  function renderDrillScore(body, total) {
    var pct = drillDone ? Math.round(drillRight / drillDone * 100) : 0;
    body.innerHTML = '<div class="dr-head">خلصت ' + C.arNum(total) + ' مواقف</div>' +
      '<div class="dr-score">' + C.arNum(drillRight) + ' من ' + C.arNum(drillDone) + ' صح — ' + C.arNum(pct) + '٪</div>' +
      '<div class="dr-why">' + (pct >= 75 ? 'مستواك كويس. جرّب تاني وأسرع، أو ارجع للطاولة وطبّق.' :
        pct >= 40 ? 'نص الطريق. أهم حاجة إنك تسأل نفسك سؤالين: فرصتي كام، والكول محتاج كام؟' :
        'لسه بتتعلم، وده طبيعي. راجع الدليل الأول وبعدين ارجع للتدريب.') + '</div>' +
      '<button type="button" class="dr-next" id="dr-restart">تدرّب تاني ›</button>';
    body.querySelector('#dr-restart').addEventListener('click', function () {
      drillAt = 0; drillDone = 0; drillRight = 0; renderDrill();
    });
  }

  /* ---------- the replayer ---------- */
  var STREET_NAMES = ['قبل الفلوپ', 'على الفلوپ', 'على الترن', 'على الريفر'];
  function oppWord2(n) { return n === 1 ? 'خصم واحد' : n === 2 ? 'خصمين' : C.arNum(n) + ' خصوم'; }
  function openReplay(rec) {
    var body = $('#replay-body');
    if (!body || !rec.replay) return;
    var rp = rec.replay;
    var stops = rp.streets.length ? rp.streets : [{ s: 0, len: 0, eq: null }];
    // open on the first street that has a board, so there is a five-card hand to see
    var at = 0;
    for (var si2 = 0; si2 < stops.length; si2++) { if (stops[si2].len >= 3) { at = si2; break; } }
    function draw() {
      var st = stops[at];
      var board = rp.board.slice(0, st.len);
      var hole = rp.hole;
      var set = C.best5(hole.concat(board)) || [];
      var ids = {};
      set.forEach(function (c) { ids[c] = 1; });
      var made = board.length >= 3 ? C.describe(hole, board) : null;
      var html = '<div class="rp-head">' + STREET_NAMES[st.s] + ' · إيد رقم ' + P.num(rec.n) + '</div>';
      html += '<div class="rp-row"><span class="rp-label">إيدك</span><div class="rp-cards">';
      hole.forEach(function (c) {
        html += '<span class="rp-card' + (ids[c] ? ' on' : ' off') + '">' + P.cardEl(c, 'sm').outerHTML + '</span>';
      });
      html += '</div></div>';
      html += '<div class="rp-row"><span class="rp-label">الأرض</span><div class="rp-cards">';
      for (var i = 0; i < 5; i++) {
        if (i < board.length) html += '<span class="rp-card' + (ids[board[i]] ? ' on' : '') + '">' + P.cardEl(board[i], 'sm').outerHTML + '</span>';
        else html += '<span class="rp-card empty"><span class="card sm"></span></span>';
      }
      html += '</div></div>';
      if (made) html += '<div class="rp-made">' + C.handNameAr(made, hole, board) + '</div>';
      if (st.eq !== null && st.eq !== undefined) {
        html += '<div class="rp-eq">فرصتك كانت ' + (st.eq < 1 ? 'أقل من 1٪' : C.arNum(st.eq) + '٪') +
          (st.opps !== undefined ? ' ضد ' + oppWord2(st.opps) : '') +
          ' — على أساس إن إيد كل خصم عادية</div>';
      }
      if (at > 0) {
        var prev = stops[at - 1];
        if (prev.opps !== undefined && st.opps !== undefined && prev.opps !== st.opps) {
          html += '<div class="rp-why">عدد الخصوم كان ' + C.arNum(prev.opps) + ' وبقى ' + C.arNum(st.opps) + ' — النسبة اتغيرت عشان كده، مش عشان الكروت بس.</div>';
        } else if (prev.eq !== null && st.eq !== null && prev.eq !== undefined && st.eq !== undefined) {
          var d = st.eq - prev.eq;
          html += '<div class="rp-why">' + (d > 3 ? 'فرصتك كبرت ' + C.arNum(Math.abs(d)) + ' نقطة على ' + STREET_NAMES[st.s].replace('على ', '') + '.'
            : d < -3 ? 'فرصتك نزلت ' + C.arNum(Math.abs(d)) + ' نقطة على ' + STREET_NAMES[st.s].replace('على ', '') + '.'
            : 'فرصتك تقريبًا زي ما هي.') + '</div>';
        }
      }
      html += '<div class="rp-nav">' +
        '<button type="button" class="rp-prev"' + (at === 0 ? ' disabled' : '') + '>‹ اللي قبل</button>' +
        '<span>' + C.arNum(at + 1) + ' / ' + C.arNum(stops.length) + '</span>' +
        '<button type="button" class="rp-next"' + (at === stops.length - 1 ? ' disabled' : '') + '>اللي بعده ›</button>' +
        '</div>';
      body.innerHTML = html;
      body.querySelector('.rp-prev').addEventListener('click', function () { if (at > 0) { at--; draw(); } });
      body.querySelector('.rp-next').addEventListener('click', function () { if (at < stops.length - 1) { at++; draw(); } });
    }
    draw();
    openSheet('sheet-replay');
  }


  /* every hand, drawn with real cards, strongest first */
  var COMBOS = [
    { key: 'Royal flush', ar: 'رويال فلاش', cards: 'As Ks Qs Js Ts',
      why: 'أقوى إيد ممكنة في البوكر: خمس كروت ورا بعض بنفس اللون من الآس لتحت. مفيش حاجة تغلبها.' },
    { key: 'Straight flush', ar: 'ستريت فلاش', cards: '9h 8h 7h 6h 5h',
      why: 'خمس كروت ورا بعض وبنفس اللون. بتغلب الكوادر، ومفيش أعلى منها غير الرويال.' },
    { key: 'Four of a kind', ar: 'كوادر', cards: 'Qs Qh Qd Qc 7s',
      why: 'أربع كروت بنفس الرقم. مفيش حاجة تغلبها غير الستريت فلاش.' },
    { key: 'Full house', ar: 'فول هاوس', cards: 'Js Jh Jd 8c 8s',
      why: 'تلاتة من رقم واتنين من رقم تاني. ترتيبها أعلى من الفلاش.' },
    { key: 'Flush', ar: 'فلاش', cards: 'Ad Jd 8d 5d 2d',
      why: 'خمس كروت بنفس اللون. بتغلب الستريت، ولو اتنين عندهم فلاش الأعلى كارت بيكسب.' },
    { key: 'Straight', ar: 'ستريت', cards: '9c 8d 7s 6h 5c',
      why: 'خمس كروت ورا بعض، ومش كلهم من نفس النوع. بتغلب التريبس.' },
    { key: 'Three of a kind', ar: 'تريبس', cards: '7s 7h 7d Kc 4s',
      why: 'تلات كروت بنفس الرقم. بتغلب التو بار.' },
    { key: 'Two pair', ar: 'تو بار', cards: 'As Ah 9c 9d 3s',
      why: 'زوجين مختلفين. بتغلب الزوج الواحد.' },
    { key: 'Pair', ar: 'زوج', cards: 'Ks Kh Qd 9c 4s',
      why: 'كرتين بنفس الرقم. بتغلب الكارت العالي بس.' },
    { key: 'High card', ar: 'كارت عالي', cards: 'As Qd 9c 6h 3s',
      why: 'مفيش أي حاجة متجمعة. أضعف إيد على الطاولة، وبتحكم بأعلى كارت.' }
  ];
  var combosDone = false;
  var CAT_KEYS = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];

  function comboCard(str) {
    var el = document.createElement('div');
    el.className = 'card sm';
    var c = E.parseCard(str);
    if (E.suitOf(c) === 1 || E.suitOf(c) === 2) el.classList.add('red');
    el.innerHTML = '<span>' + C.RANK_SHORT[E.rankOf(c)] + '</span><span class="s">' + C.SUIT_SYM[E.suitOf(c)] + '</span>';
    return el;
  }

  function renderCombos() {
    if (combosDone) return;
    combosDone = true;
    var list = $('#combos-list');
    var live = T && T.players[0].hole.length && T.board.length >= 3 ? C.describe(T.players[0].hole, T.board).cat : -1;
    var liveKey = live >= 0 ? CAT_KEYS[live] : null;
    COMBOS.forEach(function (h, i) {
      var row = document.createElement('div');
      row.className = 'combo' + (liveKey === h.key ? ' mine' : '');
      var rank = document.createElement('div');
      rank.className = 'combo-rank';
      rank.textContent = i + 1;
      row.appendChild(rank);
      var cards = document.createElement('div');
      cards.className = 'combo-cards';
      h.cards.split(' ').forEach(function (c) { cards.appendChild(comboCard(c)); });
      row.appendChild(cards);
      var txt = document.createElement('div');
      txt.className = 'combo-txt';
      txt.innerHTML = '<b>' + h.ar + (liveKey === h.key ? ' <em>إنت هنا دلوقتي</em>' : '') + '</b><i dir="ltr">' + h.key + '</i><span>' + h.why + '</span>';
      row.appendChild(txt);
      list.appendChild(row);
    });

    // Same board for both players. Each has kings; the ace kicker wins.
    var k = $('#kicker-block');
    k.innerHTML = '<h3 dir="rtl">ليه الكيكر بيفرق؟</h3><p dir="rtl">دي الكروت المشتركة للاتنين:</p>';
    var shared = document.createElement('div');
    shared.className = 'combo-cards';
    'Ks Qd 9c 4h 2s'.split(' ').forEach(function(c) { shared.appendChild(comboCard(c)); });
    k.appendChild(shared);
    var duel = document.createElement('div');
    duel.className = 'kicker-duel';
    [['Kh As', 'لاعب 1 · كيكر آس', true], ['Kd Js', 'لاعب 2 · كيكر كوين', false]].forEach(function (side) {
      var box = document.createElement('div');
      box.className = 'kicker-side' + (side[2] ? ' win' : '');
      var cs = document.createElement('div');
      cs.className = 'combo-cards';
      side[0].split(' ').forEach(function (c) { cs.appendChild(comboCard(c)); });
      box.appendChild(cs);
      var cap = document.createElement('div');
      cap.className = 'kicker-cap';
      cap.textContent = side[1];
      box.appendChild(cap);
      duel.appendChild(box);
    });
    k.appendChild(duel);
    var note = document.createElement('p');
    note.className = 'kicker-note';
    note.dir = 'rtl';
    note.textContent = 'الاتنين معاهم زوج كينج. الأول معاه آس والتاني أعلى كارت زيادة عنده هو الكوين اللي على الطاولة، فالأول يكسب. لو الاتنين معاهم زوج آس والطاولة فيها كينج، الكينج مشترك ومش بيدي حد ميزة لوحده.';
    k.appendChild(note);
  }

  /* the starting-hand dashboard */
  var chartData = null, chartByKey = null;
  function buildChart() {
    if (chartData) return;
    chartData = C.chart();
    chartByKey = {};
    chartData.forEach(function (h) { chartByKey[h.key] = h; });

    var legend = $('#chart-legend');
    legend.innerHTML = '';
    [['raise', 'قوية: raise'], ['call', 'تنفع: call'], ['marginal', 'رخيصة بس'], ['fold', 'fold']].forEach(function (pair) {
      var s = document.createElement('span');
      s.innerHTML = '<i style="background:' + colorOf(pair[0]) + '"></i>' + pair[1];
      legend.appendChild(s);
    });

    var grid = $('#chart-grid');
    grid.innerHTML = '';
    var order = [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
    order.forEach(function (rv) {
      order.forEach(function (cv) {
        var hi = Math.max(rv, cv), lo = Math.min(rv, cv);
        var suited = rv !== cv && cv < rv;
        var key = C.handKey(hi, lo, suited);
        var h = chartByKey[key];
        var b = document.createElement('button');
        b.type = 'button';
        b.className = h ? h.tier : 'fold';
        b.textContent = rv === cv ? C.RANK_SHORT[hi] + C.RANK_SHORT[lo]
          : C.RANK_SHORT[hi] + C.RANK_SHORT[lo] + (suited ? 's' : 'o');
        b.addEventListener('click', function () {
          grid.querySelectorAll('.picked').forEach(function (x) { x.classList.remove('picked'); });
          b.classList.add('picked');
          var t = C.TIER[h.tier];
          $('#chart-note').innerHTML = '<b dir="ltr">' + key + '</b> — رقم ' + h.rank + ' من 169. ' + t.ar;
          showChartCards(h);
          // the readout lives under the grid now, so bring it into view on a pick
          var ro = document.querySelector('#chart-readout');
          if (ro && ro.scrollIntoView) ro.scrollIntoView({ block: 'nearest' });
        });
        grid.appendChild(b);
      });
    });
  }
  // the two cards behind a cell, drawn: pairs use both suits of the rank,
  // suited hands share spades, offsuit hands are spades and diamonds
  function showChartCards(h) {
    var box = $('#chart-cards');
    box.innerHTML = '';
    var hi = h.hi, lo = h.lo;
    var cards;
    if (hi === lo) cards = [E.cardId(hi, 0), E.cardId(lo, 1)];
    else if (h.suited) cards = [E.cardId(hi, 0), E.cardId(lo, 0)];
    else cards = [E.cardId(hi, 0), E.cardId(lo, 2)];
    cards.forEach(function (c) {
      var el = document.createElement('div');
      el.className = 'card sm';
      if (E.suitOf(c) === 1 || E.suitOf(c) === 2) el.classList.add('red');
      el.innerHTML = '<span>' + C.RANK_SHORT[E.rankOf(c)] + '</span><span class="s">' + C.SUIT_SYM[E.suitOf(c)] + '</span>';
      box.appendChild(el);
    });
  }

  function colorOf(tier) {
    return { raise: '#59b47a', call: '#d8c268', marginal: '#7b8f5f', fold: '#2b3a33' }[tier];
  }

  /* every term is a tap target */
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('.term') : null;
    if (!el) return;
    e.stopPropagation();
    e.preventDefault();
    var text = G.explain(el.dataset.t);
    if (!text) return;
    $('#term-title').textContent = el.textContent;
    $('#term-body').textContent = text;
    openSheet('term-pop');
  });

  /* boot: nothing is dealt until he taps */
  P.buildTable();
  // a tournament that was live when the tab closed comes back as the same tournament:
  // its level, its blinds and everyone's stack
  if (P.S.mode === 'tour' && P.S.tour) {
    var lv = P.tourLevel();
    P.T.sb = lv.sb; P.T.bb = lv.bb;
    P.T.players[0].stack = P.S.tour.hero;
    for (var ti = 1; ti < P.T.seatCount; ti++) P.T.players[ti].stack = P.S.tour.stacks[ti] || 0;
    var bstart = document.querySelector('#b-start');
    if (bstart) bstart.textContent = 'كمّل البطولة';
    // coming back to a live tournament: say where he stands, not a generic welcome
    var back = 'بطولتك لسه شغالة: مستوى ' + C.arNum((P.S.tour.level || 0) + 1) + '، والـblinds ' +
      C.arNum(lv.sb) + ' / ' + C.arNum(lv.bb) + '، ومعاك ' + C.arNum(P.S.tour.hero) + ' شيب.';
    if (P.S.tour.mid) {
      back += ' الإيد اللي كنت فيها اتلغت لأنك سيبته، فرجعلك الشيب اللي كان معاك قبلها.';
      P.S.tour.mid = false;
      P.save();
    }
    P.showCoach(back + ' كمّل لما تحب.', null, null);
  }
  P.render();
  if (P.S.mode === 'tour' && P.S.tour && P.S.tour.hero <= 0) {
    P.showTourBust();
  } else {
    openSheet('sheet-start');
  }
  $('#b-start').addEventListener('click', function () {
    closeSheet('sheet-start');
    P.newHand();
  });
  $('#b-start-help').addEventListener('click', function () { openSheet('sheet-help'); });
  try { localStorage.setItem('poker.coach.help', '1'); } catch (e) {}
})();
