/* The bots. Each seat has a temperament, and every decision comes from the same
   two numbers a player would use: how often this hand wins, and what the pot is
   charging to stay in. */
(function (root, factory) {
  var api = factory(root.PokerEngine || (typeof require === 'function' ? require('./engine.js') : null),
                    root.PokerCoach || (typeof require === 'function' ? require('./coach.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PokerAI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E, C) {
  'use strict';

  var STYLES = [
    { id: 'tight', name: 'حريص', open: 6, aggr: 0.32, bluff: 0.04, callBias: -0.03 },
    { id: 'solid', name: 'متوازن', open: 5, aggr: 0.45, bluff: 0.08, callBias: 0 },
    { id: 'loose', name: 'مغامر', open: 4, aggr: 0.55, bluff: 0.14, callBias: 0.04 },
    { id: 'aggro', name: 'شرس', open: 4, aggr: 0.7, bluff: 0.2, callBias: 0.02 }
  ];

  function pick(seat, seatCount) {
    // deterministic per seat so a table keeps its characters
    return STYLES[(seat * 7 + seatCount) % STYLES.length];
  }

  // where he is sitting decides how wide he plays: the same hand is a fold first
  // to act and a call on the button. Order after the big blind: UTG, MP, CO, BTN, SB.
  function positionOf(table, seat) {
    var seats = table.seatCount;
    if (seats < 3) return 'BTN';
    var bb = table.bbSeat;
    if (bb === undefined || bb < 0) return 'MP';
    var d = (seat - bb + seats) % seats;
    if (d === 0) return 'BB';
    if (d === 1) return 'UTG';
    if (d === 2) return 'MP';
    if (d === 3) return 'CO';
    if (d === 4) return 'BTN';
    return 'SB';
  }
  // how much tighter (plus) or wider (minus) than the seat's baseline the hand is played
  var POS_TIGHT = { UTG: 2.5, MP: 2.15, CO: 1.3, BTN: 0.6, SB: 2.0, BB: 1.5 };

  /* What the table has noticed about the player: how often he bets and raises, and how
     often he shows up with a real hand when the cards are turned over. Not his cards -
     the same read a person builds after a few orbits. */
  var READ = null;
  function setRead(r) { READ = r || null; }

  /* Four table difficulties. The cards, the rules and the equity engine are identical
     in all four - only how the bots behave changes. The numbers below move the preflop
     bar, how often they raise, how much they bluff, and how much of the session read
     they act on. */
  var DIFFS = {
    easy:    { id: 'easy',    label: 'إيزي',    openAdj: -3.0, raisedAdj: -2.4, aggrMul: 0.45, bluff: 0.0,  read: 0.0, threeBet: 0.0, callThresh: -0.08 },
    medium:  { id: 'medium',  label: 'ميديوم',  openAdj: -1.9, raisedAdj: -1.8, aggrMul: 1.0,  bluff: 1.0,  read: 1.0, threeBet: 0.35, callThresh: 0 },
    hard:    { id: 'hard',    label: 'هارد',    openAdj: -1.5, raisedAdj: -1.4, aggrMul: 2.2,  bluff: 1.3,  read: 1.25, threeBet: 1.2, callThresh: 0.02 },
    extreme: { id: 'extreme', label: 'إكستريم', openAdj: -1.7, raisedAdj: -1.6, aggrMul: 2.8,  bluff: 2.2,  read: 1.7, threeBet: 1.8, callThresh: -0.04 }
  };
  var DIFF = 'medium';
  function setDiff(id) { DIFF = DIFFS[id] ? id : 'medium'; }
  function diffId() { return DIFF; }
  function diff() { return DIFFS[DIFF] || DIFFS.medium; }
  function readPressure() {
    if (!READ || READ.acts < 20) return 0;
    var aggr = READ.aggr / Math.max(1, READ.acts);
    var real = READ.showdowns ? READ.real / READ.showdowns : 0.5;
    var over = (aggr - 0.45) * 2.2 + (0.55 - real) * 1.2;
    return Math.max(0, Math.min(1, over));
  }

  function decide(table, seat, rng) {
    rng = rng || Math.random;
    var d = diff();
    var press = readPressure() * d.read;
    var p = table.players[seat];
    var legal = table.legal(seat);
    var style = p.style || pick(seat, table.seatCount);
    var liveOpponents = table.players.filter(function (q) {
      return q.seat !== seat && !q.folded && !q.allIn;
    }).length;
    var opps = Math.max(1, table.live().length - 1);
    var pot = table.pot;
    var toCall = legal.toCall;

    var eq;
    if (table.street === 'preflop') {
      var hi = Math.max(E.rankOf(p.hole[0]), E.rankOf(p.hole[1]));
      var lo = Math.min(E.rankOf(p.hole[0]), E.rankOf(p.hole[1]));
      var suited = E.suitOf(p.hole[0]) === E.suitOf(p.hole[1]);
      var s = C.chen(hi, lo, suited);
      eq = Math.min(0.85, s / 22);
      var raised = table.currentBet > table.bb;
      var pos = positionOf(table, seat);
      var tight = POS_TIGHT[pos] === undefined ? 1 : POS_TIGHT[pos];
      // the blinds already have money in and close the action, so they defend wider
      var blindDisc = 0;
      if (raised && pos === 'BB') blindDisc = -1.0;
      else if (raised && pos === 'SB') blindDisc = -0.5;
      var need = style.open + (raised ? 2 + d.raisedAdj : 0) + tight + blindDisc + d.openAdj;
      if (s >= need + 1.6 && rng() < (0.62 + style.aggr * 0.35) * d.aggrMul) {
        return raiseTo(table, seat, legal, pot * (0.9 + rng() * 0.4) + toCall * 2);
      }
      if (s >= need || (s >= need - 2.4 && toCall <= table.bb * 1.6 && rng() < 0.62)) {
        if (toCall === 0) return { action: 'check' };
        return { action: 'call' };
      }
      if (toCall === 0) return { action: 'check' };
      // a cheap look from the blinds with a hand that is close: the price is the reason
      var cheap = toCall <= table.bb * (pos === 'BB' ? 1 : 0.6);
      if (cheap && rng() < (pos === 'BB' ? 0.45 : 0.32) * d.aggrMul) return { action: 'call' };
      // easy is meant to see flops: it limps along for a small price with almost anything
      if (d.id === 'easy' && toCall <= table.bb * 1.2 && rng() < 0.5) return { action: toCall === 0 ? 'check' : 'call' };
      return { action: 'fold' };
    }

    eq = E.equity(p.hole, table.board, opps, 130, rng);
    var potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
    var edge = eq - potOdds + style.callBias;

    // nobody can call anyway: just keep going
    if (liveOpponents === 0) return toCall > 0 ? { action: 'call' } : { action: 'check' };

    if (toCall === 0) {
      if (eq > 0.55 || (rng() < style.bluff * d.bluff * (1 - 0.6 * press) && table.board.length >= 3)) {
        var size = pot * (0.45 + style.aggr * 0.35);
        return raiseTo(table, seat, legal, size);
      }
      return { action: 'check' };
    }

    // a bet has to be answered with a real edge, not with any pair: the old
    // thresholds called with almost anything and the table never folded
    // against a player the table has read as betting too much, the bar for calling
    // comes down and the bar for raising comes down a little: they look him up wider
    var bar = 0.30 - 0.10 * press - d.threeBet * 0.12;
    if (edge > bar && rng() < (0.40 + style.aggr * 0.40) * d.aggrMul) {
      return raiseTo(table, seat, legal, pot * (0.6 + rng() * 0.5) + toCall);
    }
    if (edge > 0.14 - 0.07 * press + d.callThresh) return { action: 'call' };
    if (edge > 0.06 - 0.04 * press + d.callThresh && rng() < 0.2 + 0.25 * press) return { action: 'call' };
    return { action: 'fold' };
  }

  function raiseTo(table, seat, legal, add) {
    var p = table.players[seat];
    if (!legal.canRaise) return legal.toCall > 0 ? { action: 'call' } : { action: 'check' };
    var target = Math.round(table.currentBet + Math.max(table.minRaise, add));
    if (target >= legal.maxRaiseTo) {
      // only shove with something real
      return legal.maxRaiseTo > table.currentBet * 3 && Math.random() < 0.25
        ? { action: 'raise', amount: legal.maxRaiseTo }
        : (legal.toCall > 0 ? { action: 'call' } : { action: 'check' });
    }
    if (target < legal.minRaiseTo) target = legal.minRaiseTo;
    return { action: 'raise', amount: target };
  }

  return { STYLES: STYLES, pick: pick, decide: decide, setRead: setRead, readPressure: readPressure, DIFFS: DIFFS, setDiff: setDiff, diffId: diffId };
});
