/* Poker engine: cards, hand ranking, and a no-limit Texas Hold'em table.
   Pure logic, no DOM, no globals besides the exported object. The test harness
   in tests/ loads the same file in node, so what is verified there is what runs. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PokerEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ---------- cards ---------- */
  // A card is an integer: rank * 4 + suit. rank 0..12 is 2..A, suit 0..3 is s,h,d,c.
  var RANK_CHARS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  var SUIT_CHARS = ['s', 'h', 'd', 'c'];
  var CATS = ['high', 'pair', 'twopair', 'trips', 'straight', 'flush', 'fullhouse', 'quads', 'straightflush'];
  var BASE = 15;
  var P = 759375; // 15^5

  function cardId(rank, suit) { return rank * 4 + suit; }
  function rankOf(c) { return c >> 2; }
  function suitOf(c) { return c & 3; }
  function cardStr(c) { return RANK_CHARS[rankOf(c)] + SUIT_CHARS[suitOf(c)]; }
  function parseCard(s) {
    var r = RANK_CHARS.indexOf(s[0].toUpperCase());
    var u = SUIT_CHARS.indexOf(s[1].toLowerCase());
    if (r < 0 || u < 0) throw new Error('bad card ' + s);
    return cardId(r, u);
  }
  function makeDeck() {
    var d = [];
    for (var i = 0; i < 52; i++) d.push(i);
    return d;
  }
  function shuffle(deck, rng) {
    rng = rng || Math.random;
    for (var i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = deck[i]; deck[i] = deck[j]; deck[j] = t;
    }
    return deck;
  }

  /* ---------- ranking ---------- */
  function straightHigh(mask) {
    for (var hi = 12; hi >= 4; hi--) {
      var m = ((1 << (hi + 1)) - 1) ^ ((1 << (hi - 4)) - 1);
      if ((mask & m) === m) return hi;
    }
    var wheel = (1 << 12) | (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3);
    if ((mask & wheel) === wheel) return 3; // A-2-3-4-5, five high
    return -1;
  }

  function encode(cat, tie) {
    var s = cat * P;
    for (var i = 0; i < 5; i++) s += (tie[i] || 0) * Math.pow(BASE, 4 - i);
    return s;
  }

  // Score any 5 to 7 cards. Higher is better.
  function eval7(cards) {
    var rc = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var sc = [0, 0, 0, 0];
    var mask = 0;
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i], r = c >> 2, u = c & 3;
      rc[r]++; sc[u]++; mask |= (1 << r);
    }
    var flushSuit = -1;
    for (var u2 = 0; u2 < 4; u2++) if (sc[u2] >= 5) flushSuit = u2;

    if (flushSuit >= 0) {
      var fmask = 0, fr = [];
      for (var j = 0; j < cards.length; j++) {
        if ((cards[j] & 3) === flushSuit) { var rr = cards[j] >> 2; fmask |= (1 << rr); fr.push(rr); }
      }
      var sf = straightHigh(fmask);
      if (sf >= 0) return encode(8, [sf]);
      fr.sort(function (a, b) { return b - a; });
      return encode(5, fr.slice(0, 5));
    }

    var st = straightHigh(mask);
    var quads = [], trips = [], pairs = [];
    for (var r2 = 12; r2 >= 0; r2--) {
      var n = rc[r2];
      if (n === 4) quads.push(r2);
      else if (n === 3) trips.push(r2);
      else if (n === 2) pairs.push(r2);
    }
    if (quads.length) {
      var q = quads[0], kick = 0;
      for (var r3 = 12; r3 >= 0; r3--) if (r3 !== q && rc[r3]) { kick = r3; break; }
      return encode(7, [q, kick]);
    }
    if (trips.length >= 2) return encode(6, [trips[0], trips[1]]);
    if (trips.length === 1 && pairs.length >= 1) return encode(6, [trips[0], pairs[0]]);
    if (st >= 0) return encode(4, [st]);
    if (trips.length === 1) {
      var k = [];
      for (var r4 = 12; r4 >= 0 && k.length < 2; r4--) if (r4 !== trips[0] && rc[r4]) k.push(r4);
      return encode(3, [trips[0]].concat(k));
    }
    if (pairs.length >= 2) {
      var k2 = [];
      for (var r5 = 12; r5 >= 0 && k2.length < 1; r5--) {
        if (r5 !== pairs[0] && r5 !== pairs[1] && rc[r5]) k2.push(r5);
      }
      return encode(2, [pairs[0], pairs[1]].concat(k2));
    }
    if (pairs.length === 1) {
      var k3 = [];
      for (var r6 = 12; r6 >= 0 && k3.length < 3; r6--) if (r6 !== pairs[0] && rc[r6]) k3.push(r6);
      return encode(1, [pairs[0]].concat(k3));
    }
    var k4 = [];
    for (var r7 = 12; r7 >= 0 && k4.length < 5; r7--) if (rc[r7]) k4.push(r7);
    return encode(0, k4);
  }

  function catOf(score) { return Math.floor(score / P); }
  function tieOf(score) {
    var rest = score - catOf(score) * P;
    var out = [];
    for (var i = 0; i < 5; i++) {
      var p = Math.pow(BASE, 4 - i);
      out.push(Math.floor(rest / p));
      rest -= out[i] * p;
    }
    return out;
  }

  /* ---------- equity by simulation ---------- */
  // How often `hole` wins (ties counted as a share) against `opponents` random
  // hands, with `board` already out. Used by the coach and the bots.
  // oppHoles: optional fixed opponent hands (for tests and known showdowns).
  // Left out, each opponent gets a random hand, which is what the win-chance meter shows.
  /* one number, in one place: every screen that quotes the runout count reads this,
     so a sentence can never claim a method the engine did not use */
  var EQUITY_RUNOUTS = 5000;

  function equity(hole, board, opponents, iters, rng, oppHoles) {
    rng = rng || Math.random;
    if (opponents < 1) return 1;
    iters = iters || 150;
    var dead = {};
    hole.concat(board).forEach(function (c) { dead[c] = 1; });
    if (oppHoles) oppHoles.forEach(function (h) { h.forEach(function (c) { dead[c] = 1; }); });
    var live = [];
    for (var i = 0; i < 52; i++) if (!dead[i]) live.push(i);
    var needBoard = 5 - board.length;
    var total = 0;
    for (var t = 0; t < iters; t++) {
      // partial shuffle of what we need
      var pool = live.slice();
      var need = needBoard + (oppHoles ? 0 : opponents * 2);
      for (var k = 0; k < need; k++) {
        var j = k + Math.floor(rng() * (pool.length - k));
        var tmp = pool[k]; pool[k] = pool[j]; pool[j] = tmp;
      }
      var full = board.slice();
      for (var b = 0; b < needBoard; b++) full.push(pool[b]);
      var mine = eval7(hole.concat(full));
      var best = -1, ties = 0;
      for (var o = 0; o < opponents; o++) {
        var oh = oppHoles ? oppHoles[o] : [pool[needBoard + o * 2], pool[needBoard + o * 2 + 1]];
        var s = eval7(oh.concat(full));
        if (s > mine) { best = s; break; }
        if (s === mine) ties++;
      }
      if (best > mine) continue;
      total += 1 / (ties + 1);
    }
    return total / iters;
  }

  /* ---------- the table ---------- */
  var STREET_NAMES = ['preflop', 'flop', 'turn', 'river'];

  function Table(opts) {
    opts = opts || {};
    this.seatCount = opts.seats || 6;
    this.sb = opts.sb || 10;
    this.bb = opts.bb || 20;
    this.startStack = opts.startStack || 2000;
    this.rng = opts.rng || Math.random;
    this.names = opts.names || ['You', 'Sara', 'Karim', 'Nour', 'Hassan', 'Mariam', 'Tarek', 'Layla', 'Omar'];
    this.players = [];
    for (var i = 0; i < this.seatCount; i++) {
      this.players.push({
        seat: i, name: this.names[i % this.names.length], isHero: i === 0,
        stack: this.startStack, hole: [], folded: true, allIn: false,
        bet: 0, contributed: 0, hasActed: false, raiseRights: true,
        lastAction: '', sittingOut: false, won: 0, style: null
      });
    }
    this.button = this.seatCount - 1;
    this.handNo = 0;
    this.board = [];
    this.street = 'preflop';
    this.currentBet = 0;
    this.minRaise = this.bb;
    this.actor = -1;
    this.pot = 0;
    this.over = true;
    this.events = [];
    this.results = null;
  }

  Table.prototype.emit = function (type, data) {
    var e = { type: type, t: this.events.length };
    if (data) for (var k in data) e[k] = data[k];
    this.events.push(e);
    return e;
  };

  Table.prototype.live = function () {
    return this.players.filter(function (p) { return !p.folded; });
  };
  Table.prototype.canAct = function (p) {
    return !p.folded && !p.allIn && p.stack > 0;
  };

  Table.prototype.nextSeat = function (from, pred) {
    for (var i = 1; i <= this.seatCount; i++) {
      var s = (from + i) % this.seatCount;
      if (pred(this.players[s], s)) return s;
    }
    return -1;
  };

  Table.prototype.startHand = function () {
    var self = this;
    this.handNo++;
    this.board = [];
    this.street = 'preflop';
    this.currentBet = 0;
    this.minRaise = this.bb;
    this.pot = 0;
    this.over = false;
    this.results = null;
    this.events = [];

    this.players.forEach(function (p) {
      p.hole = [];
      p.folded = true;
      p.allIn = false;
      p.bet = 0;
      p.contributed = 0;
      p.hasActed = false;
      p.raiseRights = true;
      p.lastAction = '';
      p.won = 0;
      p.sittingOut = p.stack <= 0;
    });

    // players who are in this hand
    var seated = this.players.filter(function (p) { return p.stack > 0; });
    if (seated.length < 2) { this.over = true; return this.events; }

    this.button = this.nextSeat(this.button, function (p) { return p.stack > 0; });
    var sbSeat, bbSeat;
    if (seated.length === 2) {
      sbSeat = this.button;
      bbSeat = this.nextSeat(this.button, function (p) { return p.stack > 0; });
    } else {
      sbSeat = this.nextSeat(this.button, function (p) { return p.stack > 0; });
      bbSeat = this.nextSeat(sbSeat, function (p) { return p.stack > 0; });
    }
    this.sbSeat = sbSeat;
    this.bbSeat = bbSeat;

    var deck = shuffle(makeDeck(), this.rng);
    this.deck = deck;
    this.dealIndex = 0;

    this.players.forEach(function (p) {
      if (p.stack > 0) { p.folded = false; p.hole = []; }
    });
    // two cards each, one at a time, starting left of the button
    for (var round = 0; round < 2; round++) {
      var s = this.button;
      for (var i = 0; i < this.seatCount; i++) {
        s = (s + 1) % this.seatCount;
        var p = this.players[s];
        if (!p.folded) p.hole.push(this.deck[this.dealIndex++]);
      }
    }

    this.postBlind(sbSeat, this.sb, 'sb');
    this.postBlind(bbSeat, this.bb, 'bb');

    this.currentBet = Math.max(this.players[sbSeat].bet, this.players[bbSeat].bet, this.bb);
    this.minRaise = this.bb;
    this.actor = this.nextSeat(bbSeat, function (p) { return !p.folded && !p.allIn && p.stack > 0; });
    this.emit('hand', { handNo: this.handNo });
    this.maybeRunOut();
    return this.events;
  };

  Table.prototype.postBlind = function (seat, amount, kind) {
    var p = this.players[seat];
    var pay = Math.min(amount, p.stack);
    p.stack -= pay;
    p.bet += pay;
    p.contributed += pay;
    if (p.stack === 0) p.allIn = true;
    p.lastAction = kind;
    this.pot += pay;
    this.emit('blind', { seat: seat, amount: pay, kind: kind });
  };

  Table.prototype.legal = function (seat) {
    var p = this.players[seat];
    var toCall = Math.max(0, this.currentBet - p.bet);
    var maxTo = p.bet + p.stack;
    var canRaise = this.canAct(p) && p.raiseRights && maxTo > this.currentBet;
    var minTo = Math.min(maxTo, this.currentBet + this.minRaise);
    return {
      seat: seat,
      toCall: Math.min(toCall, p.stack),
      canCheck: toCall === 0,
      canCall: toCall > 0 && p.stack > 0,
      canFold: true,
      canRaise: canRaise,
      minRaiseTo: minTo,
      maxRaiseTo: maxTo,
      isAllInCall: toCall >= p.stack && toCall > 0
    };
  };

  Table.prototype.act = function (seat, action, amount) {
    if (this.over) throw new Error('hand is over');
    if (seat !== this.actor) throw new Error('not your turn: ' + seat + ' vs ' + this.actor);
    var p = this.players[seat];
    if (!this.canAct(p)) throw new Error('cannot act');
    var legal = this.legal(seat);
    var toCall = Math.max(0, this.currentBet - p.bet);
    var paid = 0;

    if (action === 'fold') {
      p.folded = true;
      p.lastAction = 'fold';
      this.emit('action', { seat: seat, action: 'fold' });
    } else if (action === 'check') {
      if (toCall > 0) throw new Error('cannot check facing a bet');
      p.lastAction = 'check';
      this.emit('action', { seat: seat, action: 'check' });
    } else if (action === 'call') {
      paid = Math.min(toCall, p.stack);
      p.stack -= paid; p.bet += paid; p.contributed += paid; this.pot += paid;
      if (p.stack === 0) p.allIn = true;
      p.lastAction = p.allIn ? 'allin' : 'call';
      this.emit('action', { seat: seat, action: 'call', amount: paid, allIn: p.allIn });
    } else if (action === 'raise') {
      var target = Math.round(amount);
      if (target > p.bet + p.stack) target = p.bet + p.stack;
      var maxTo = p.bet + p.stack;
      var isAllIn = target >= maxTo;
      if (target <= this.currentBet && !isAllIn) throw new Error('raise must beat the current bet');
      if (!isAllIn && target < this.currentBet + this.minRaise) throw new Error('raise below the minimum');
      if (!legal.canRaise && !isAllIn) throw new Error('raising is closed');
      paid = target - p.bet;
      var raiseSize = target - this.currentBet;
      p.stack -= paid; p.bet = target; p.contributed += paid; this.pot += paid;
      if (p.stack === 0) p.allIn = true;
      if (raiseSize >= this.minRaise) {
        this.minRaise = raiseSize;
        this.players.forEach(function (q) { q.raiseRights = true; });
      }
      this.currentBet = Math.max(this.currentBet, target);
      p.lastAction = p.allIn ? 'allin' : (this.board.length ? 'bet' : 'raise');
      this.emit('action', { seat: seat, action: p.lastAction, amount: paid, to: target, allIn: p.allIn });
    } else if (action === 'allin') {
      var to = p.bet + p.stack;
      return this.act(seat, 'raise', to);
    } else {
      throw new Error('unknown action ' + action);
    }

    p.hasActed = true;
    p.raiseRights = false;

    if (this.live().length === 1) {
      this.finishByFold();
      return this.events;
    }
    this.advance();
    return this.events;
  };

  Table.prototype.advance = function () {
    var self = this;
    var next = this.nextSeat(this.actor, function (p) {
      return !p.folded && !p.allIn && p.stack > 0 && (!p.hasActed || p.bet < self.currentBet);
    });
    if (next !== -1) { this.actor = next; return; }
    // betting round over
    this.players.forEach(function (p) { p.bet = 0; p.hasActed = false; p.raiseRights = true; p.lastAction = ''; });
    this.currentBet = 0;
    this.minRaise = this.bb;
    this.emit('roundEnd', { street: this.street });
    if (this.street === 'river') { this.showdown(); return; }
    this.street = STREET_NAMES[STREET_NAMES.indexOf(this.street) + 1];
    var count = this.street === 'flop' ? 3 : 1;
    for (var i = 0; i < count; i++) this.board.push(this.deck[this.dealIndex++]);
    this.emit('deal', { street: this.street, board: this.board.slice() });
    this.actor = this.nextSeat(this.button, function (p) { return !p.folded && !p.allIn && p.stack > 0; });
    this.maybeRunOut();
  };

  // Everyone still in is all-in (or only one player can still bet): no more
  // betting is possible, so the rest of the board comes out at once.
  Table.prototype.maybeRunOut = function () {
    var actors = this.players.filter(function (p) { return !p.folded && !p.allIn && p.stack > 0; });
    if (actors.length > 1) return;
    if (this.live().length < 2) return;
    while (this.street !== 'river') {
      this.street = STREET_NAMES[STREET_NAMES.indexOf(this.street) + 1];
      var count = this.street === 'flop' ? 3 : 1;
      for (var i = 0; i < count; i++) this.board.push(this.deck[this.dealIndex++]);
      this.emit('deal', { street: this.street, board: this.board.slice() });
    }
    this.showdown();
  };

  Table.prototype.finishByFold = function () {
    var winner = this.live()[0];
    var amount = this.pot;
    winner.stack += amount;
    winner.won = amount;
    this.pot = 0;
    this.over = true;
    this.results = {
      byFold: true,
      pots: [{ amount: amount, winners: [winner.seat] }],
      winners: [{ seat: winner.seat, amount: amount }],
      scores: null
    };
    this.emit('win', { seat: winner.seat, amount: amount, byFold: true });
  };

  Table.prototype.pots = function () {
    var contribs = this.players.map(function (p) { return p.contributed; });
    var levels = contribs.filter(function (c) { return c > 0; })
      .filter(function (c, i, a) { return a.indexOf(c) === i; })
      .sort(function (a, b) { return a - b; });
    var pots = [], prev = 0, pending = 0;
    for (var i = 0; i < levels.length; i++) {
      var lvl = levels[i], amount = 0, eligible = [];
      for (var s = 0; s < this.players.length; s++) {
        var p = this.players[s];
        var part = Math.min(p.contributed, lvl) - Math.min(p.contributed, prev);
        if (part > 0) amount += part;
        if (!p.folded && p.contributed >= lvl) eligible.push(s);
      }
      // A layer nobody still in the hand paid into is dead money: it belongs to
      // the players left, so it rides with the next pot they can win. Without
      // this the chips of a folded deep stack would vanish at showdown.
      if (!eligible.length) { pending += amount; prev = lvl; continue; }
      if (amount + pending > 0) pots.push({ amount: amount + pending, eligible: eligible, level: lvl });
      pending = 0;
      prev = lvl;
    }
    if (pending > 0) {
      if (pots.length) pots[pots.length - 1].amount += pending;
      else {
        var live = [];
        for (var q = 0; q < this.players.length; q++) if (!this.players[q].folded) live.push(q);
        if (live.length) pots.push({ amount: pending, eligible: live, level: prev });
      }
    }
    return pots;
  };

  Table.prototype.showdown = function () {
    var self = this;
    var scores = {};
    this.players.forEach(function (p) {
      if (!p.folded) scores[p.seat] = eval7(p.hole.concat(self.board));
    });
    var pots = this.pots();
    var winnersAll = [];
    pots.forEach(function (pot) {
      if (!pot.eligible.length) return;
      var best = -1;
      pot.eligible.forEach(function (s) { if (scores[s] > best) best = scores[s]; });
      var winners = pot.eligible.filter(function (s) { return scores[s] === best; });
      // odd chips go to the first winner left of the button
      winners.sort(function (a, b) {
        var da = (a - self.button + self.seatCount) % self.seatCount;
        var db = (b - self.button + self.seatCount) % self.seatCount;
        return da - db;
      });
      var share = Math.floor(pot.amount / winners.length);
      var odd = pot.amount - share * winners.length;
      winners.forEach(function (s, i) {
        var amt = share + (i < odd ? 1 : 0);
        self.players[s].stack += amt;
        self.players[s].won += amt;
        winnersAll.push({ seat: s, amount: amt });
      });
      self.emit('pot', { amount: pot.amount, winners: winners, level: pot.level });
    });
    this.pot = 0;
    this.over = true;
    this.results = {
      byFold: false,
      pots: pots,
      winners: winnersAll,
      scores: scores,
      board: this.board.slice(),
      hands: this.players.filter(function (p) { return !p.folded; }).map(function (p) {
        return { seat: p.seat, hole: p.hole.slice(), score: scores[p.seat] };
      })
    };
    this.emit('showdown', {});
  };

  Table.prototype.state = function () {
    return {
      street: this.street, board: this.board.slice(), pot: this.pot,
      currentBet: this.currentBet, minRaise: this.minRaise, actor: this.actor,
      button: this.button, sbSeat: this.sbSeat, bbSeat: this.bbSeat,
      handNo: this.handNo, over: this.over
    };
  };

  return {
    RANK_CHARS: RANK_CHARS, SUIT_CHARS: SUIT_CHARS, CATS: CATS,
    cardId: cardId, rankOf: rankOf, suitOf: suitOf, cardStr: cardStr, parseCard: parseCard,
    makeDeck: makeDeck, shuffle: shuffle,
    eval7: eval7, catOf: catOf, tieOf: tieOf, equity: equity, EQUITY_RUNOUTS: EQUITY_RUNOUTS,
    Table: Table
  };
});
