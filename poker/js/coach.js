/* The coach: names hands in Arabic, ranks starting hands, and turns the maths of
   one decision into two plain lines. No DOM here either. */
(function (root, factory) {
  var api = factory(root.PokerEngine || (typeof require === 'function' ? require('./engine.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PokerCoach = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E) {
  'use strict';

  var RANK_AR = ['٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '١٠', 'جاك', 'كوين', 'كينج', 'آس'];
  var RANK_SHORT = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  var SUIT_AR = ['سبيد ♠', 'قلب ♥', 'ديموند ♦', 'كلوفر ♣'];
  var SUIT_SYM = ['♠', '♥', '♦', '♣'];

  function best5(cards) {
    var best = -1, bestSet = null;
    var n = cards.length;
    for (var a = 0; a < n - 4; a++)
      for (var b = a + 1; b < n - 3; b++)
        for (var c = b + 1; c < n - 2; c++)
          for (var d = c + 1; d < n - 1; d++)
            for (var e = d + 1; e < n; e++) {
              var set = [cards[a], cards[b], cards[c], cards[d], cards[e]];
              var s = E.eval7(set);
              if (s > best) { best = s; bestSet = set; }
            }
    return bestSet;
  }

  // {name, detail, beats, loses} for the best five of hole+board.
  function describe(hole, board) {
    var all = hole.concat(board);
    if (all.length < 5) {
      return { name: 'إيد مبدئية', detail: 'لسه مفيش فلوب', beats: '', loses: '' };
    }
    var five = best5(all);
    var score = E.eval7(five);
    var cat = E.catOf(score);
    var ranks = five.map(function (c) { return E.rankOf(c); }).sort(function (a, b) { return b - a; });
    var suits = five.map(function (c) { return E.suitOf(c); });
    var rc = {};
    ranks.forEach(function (r) { rc[r] = (rc[r] || 0) + 1; });
    var groups = Object.keys(rc).map(function (r) { return { r: +r, n: rc[r] }; })
      .sort(function (x, y) { return y.n - x.n || y.r - x.r; });
    var flushSuit = suits.every(function (s) { return s === suits[0]; }) ? suits[0] : -1;

    var out = { name: '', detail: '', beats: '', loses: '' };
    switch (cat) {
      case 8:
        out.name = 'ستريت فلاش';
        out.detail = 'خمس كروت ورا بعض بنفس اللون لحد ' + RANK_AR[groups[0].r];
        break;
      case 7:
        out.name = 'كوادر ' + RANK_AR[groups[0].r];
        out.detail = 'أربع كروت ' + RANK_AR[groups[0].r] + '، ومحدش يقدر يغلبها غير ستريت فلاش';
        break;
      case 6:
        out.name = 'فول هاوس';
        out.detail = 'تلاتة ' + RANK_AR[groups[0].r] + ' واتنين ' + RANK_AR[groups[1].r];
        break;
      case 5:
        out.name = 'فلاش ' + SUIT_AR[flushSuit];
        out.detail = 'خمس كروت ' + SUIT_SYM[flushSuit] + '، أعلاها ' + RANK_AR[ranks[0]];
        break;
      case 4:
        out.name = 'ستريت';
        out.detail = 'خمس كروت ورا بعض لحد ' + RANK_AR[ranks[0]];
        break;
      case 3:
        out.name = 'تريبس ' + RANK_AR[groups[0].r];
        out.detail = 'تلات كروت ' + RANK_AR[groups[0].r];
        break;
      case 2:
        out.name = 'تو بار';
        out.detail = 'اتنين ' + RANK_AR[groups[0].r] + ' واتنين ' + RANK_AR[groups[1].r];
        break;
      case 1:
        var kick = ranks.filter(function (r) { return r !== groups[0].r; })[0];
        out.name = 'بوكيت ' + RANK_AR[groups[0].r];
        out.detail = 'اتنين ' + RANK_AR[groups[0].r] + '، وأعلى كيكر معاهم ' + RANK_AR[kick];
        break;
      default:
        out.name = 'كارت عالي';
        out.detail = 'مفيش حاجة متجمعة، أعلى كارت ' + RANK_AR[ranks[0]];
    }
    out.beats = BEATS[cat];
    out.loses = LOSES[cat];
    out.cat = cat;
    out.score = score;
    out.five = five;
    return out;
  }

  var BEATS = [
    'مفيش حاجة — ده أضعف ترتيب على الطاولة',
    'كارت عالي وبس',
    'بوكيت واحد',
    'تو بار',
    'تريبس وفول هاوس',
    'ستريت وتريبس',
    'فلاش وستريت',
    'أي حاجة غير ستريت فلاش',
    'مفيش — أقوى إيد في اللعبة'
  ];
  var LOSES = [
    'أي حاجة اتجمعت',
    'أي بوكيت أعلى منك أو أي حاجة متجمعة',
    'تريبس أو أعلى',
    'ستريت أو أعلى',
    'فلاش أو أعلى',
    'فول هاوس أو أعلى',
    'كوادر أو ستريت فلاش',
    'ستريت فلاش بس',
    'مفيش'
  ];

  /* ---------- starting hands ---------- */
  // Chen formula: a quick, well-known score for a two-card starting hand.
  function chen(r1, r2, suited) {
    var hi = Math.max(r1, r2), lo = Math.min(r1, r2);
    var pts = hi === 12 ? 10 : hi === 11 ? 8 : hi === 10 ? 7 : hi === 9 ? 6 : (hi + 2) / 2;
    if (hi === lo) pts = Math.max(pts * 2, 5);
    if (suited) pts += 2;
    var gap = hi - lo - 1;
    if (hi !== lo) {
      if (gap === 1) pts -= 1;
      else if (gap === 2) pts -= 2;
      else if (gap === 3) pts -= 4;
      else if (gap >= 4) pts -= 5;
      if (gap <= 1 && hi < 10) pts += 1; // straight bonus
    }
    return Math.max(0, Math.ceil(pts));
  }

  function handKey(r1, r2, suited) {
    var hi = Math.max(r1, r2), lo = Math.min(r1, r2);
    return RANK_SHORT[hi] + RANK_SHORT[lo] + (hi === lo ? '' : suited ? 's' : 'o');
  }

  // Every one of the 169 starting hands, best first.
  function chart() {
    var out = [];
    for (var a = 12; a >= 0; a--) {
      for (var b = 12; b >= 0; b--) {
        var hi = Math.max(a, b), lo = Math.min(a, b);
        var pairs = [true, false];
        for (var i = 0; i < (hi === lo ? 1 : 2); i++) {
          var suited = hi === lo ? false : pairs[i];
          var s = chen(hi, lo, suited);
          out.push({ hi: hi, lo: lo, suited: suited, key: handKey(hi, lo, suited), chen: s, tier: tierOf(s) });
        }
      }
    }
    out.sort(function (x, y) { return y.chen - x.chen; });
    out.forEach(function (h, i) { h.rank = i + 1; });
    return out;
  }

  function tierOf(s) {
    if (s >= 10) return 'raise';
    if (s >= 8) return 'raise';
    if (s >= 6) return 'call';
    if (s >= 4) return 'marginal';
    return 'fold';
  }

  var TIER_AR = {
    raise: { label: 'العبها بقوة', short: 'ارفع', color: 'raise' },
    call: { label: 'تنفع تكمل', short: 'كول', color: 'call' },
    marginal: { label: 'لو رخيصة ووضعك متأخر', short: 'رخيصة', color: 'marginal' },
    fold: { label: 'فولد', short: 'فولد', color: 'fold' }
  };

  function positionLabel(position) {
    return { blinds: 'بلندز', early: 'بدري', middle: 'وسط', late: 'متأخر' }[position] || 'وسط';
  }

  function cardsText(cards) {
    return cards.map(function (c) {
      return RANK_SHORT[E.rankOf(c)] + SUIT_SYM[E.suitOf(c)];
    }).join(' ');
  }

  /* ---------- draws ---------- */
  function drawInfo(hole, board) {
    if (board.length < 3 || board.length === 5) return null;
    var all = hole.concat(board);
    var suitCount = [0, 0, 0, 0];
    all.forEach(function (c) { suitCount[E.suitOf(c)]++; });
    var flushDraw = suitCount.some(function (n) { return n === 4; });
    var mask = 0;
    all.forEach(function (c) { mask |= (1 << E.rankOf(c)); });
    var straightOuts = 0;
    for (var r = 0; r < 13; r++) {
      if (mask & (1 << r)) continue;
      var m = mask | (1 << r);
      if (hasFiveRun(m)) straightOuts++;
    }
    var openEnded = straightOuts >= 2;
    var gutshot = straightOuts === 1;
    var outs = 0;
    if (flushDraw) outs += 9;
    if (openEnded) outs += 8; else if (gutshot) outs += 4;
    if (flushDraw && openEnded) outs -= 2; // two of the straight outs are flush outs
    if (!outs) return null;
    var cardsLeft = board.length === 3 ? 2 : 1;
    var chance = cardsLeft === 2 ? Math.min(1, outs * 0.04) : Math.min(1, outs * 0.02);
    return {
      outs: outs, flushDraw: flushDraw, openEnded: openEnded, gutshot: gutshot,
      chance: chance,
      text: (flushDraw ? 'عندك فلاش درو' : openEnded ? 'عندك ستريت درو مفتوح' : 'عندك جات شوت')
        + ' — ' + outs + ' كارت تنفعك، يعني حوالي ' + Math.round(chance * 100) + '٪'
    };
  }

  function hasFiveRun(mask) {
    for (var hi = 12; hi >= 4; hi--) {
      var m = ((1 << (hi + 1)) - 1) ^ ((1 << (hi - 4)) - 1);
      if ((mask & m) === m) return true;
    }
    var wheel = (1 << 12) | 1 | 2 | 4 | 8;
    return (mask & wheel) === wheel;
  }

  /* ---------- one decision ---------- */
  // ctx: {hole, board, street, pot, toCall, stack, opponents, position, bigBlind}
  function advise(ctx) {
    var hole = ctx.hole, board = ctx.board || [];
    var opps = Math.max(1, ctx.opponents || 1);
    var pot = ctx.pot || 0, toCall = ctx.toCall || 0;
    var lines = [], detail = [];
    var action = 'check', amount = 0, eq = 0, potOdds = 0;

    if (ctx.street === 'preflop') {
      var hi = Math.max(E.rankOf(hole[0]), E.rankOf(hole[1]));
      var lo = Math.min(E.rankOf(hole[0]), E.rankOf(hole[1]));
      var suited = E.suitOf(hole[0]) === E.suitOf(hole[1]);
      var s = chen(hi, lo, suited);
      var pos = ctx.position || 'middle';
      var openFrom = pos === 'late' ? 5 : pos === 'middle' ? 6 : pos === 'blinds' ? 6 : 7;
      var facingRaise = ctx.raisedBefore || false;
      var pair = hi === lo;

      lines.push('إيدك ' + cardsText(hole) + ' — ' + (pair ? 'بوكيت.' : suited ? 'من نفس اللون، وده بيزود فرص الفلاش.' : 'من لونين مختلفين.'));
      lines.push('قوتها: ' + TIER_AR[tierOf(s)].label + ' (' + s + ' من ٢٠).');

      if (facingRaise) {
        if (s >= 10) { action = 'raise'; lines.push('إيد قوية قدام رفعة — ارفع تاني.'); }
        else if (s >= 8) { action = 'call'; lines.push('تنفع تكمل قدام الرفعة، بس متزودش بنفسك.'); }
        else { action = 'fold'; lines.push('الرفعة دي غالية على إيد زي دي — فولد.'); }
      } else if (s >= openFrom) {
        action = 'raise'; amount = Math.round(ctx.bigBlind * (s >= 11 ? 3 : 2.5));
        lines.push('إيد قوية من وضع ' + positionLabel(pos) + ' — ارفع ' + amount + ' بدل ما تكمل بس.');
      } else if (s >= openFrom - 2 && (pos === 'late' || pos === 'blinds')) {
        action = 'call'; lines.push('إيد متوسطة، وفي وضع متأخر ينفع تكمل برخص.');
      } else if (toCall === 0) {
        action = 'check'; lines.push('إيد ضعيفة — شيك واقفل الرهان.');
      } else {
        action = 'fold'; lines.push('إيد ضعيفة على رهان — فولد وريّح فلوسك.');
      }
      eq = s / 20;
      detail.push('سكور الإيد دي ' + s + ' من ٢٠ — ' + TIER_AR[tierOf(s)].label + '.');
      detail.push('وضعك على الطاولة: ' + positionLabel(pos) + '.');
    } else {
      var d = describe(hole, board);
      eq = E.equity(hole, board, opps, 260);
      var draw = drawInfo(hole, board);
      lines.push('إيدك دلوقتي: ' + d.name + ' — ' + d.detail + '.');
      if (toCall > 0) {
        potOdds = toCall / (pot + toCall);
        lines.push('الپوت ' + pot + ' وعليك تدفع ' + toCall + '، يعني لازم تكسب ' + Math.round(potOdds * 100)
          + '٪ من المرات على الأقل. فرصك الحقيقية ' + Math.round(eq * 100) + '٪.');
        if (eq > 0.72) { action = 'raise'; amount = Math.round(pot * 0.7); }
        else if (eq >= potOdds + 0.06) { action = 'call'; }
        else { action = 'fold'; }
      } else {
        potOdds = 0;
        if (eq > 0.62) { action = 'raise'; amount = Math.round(pot * 0.6); }
        else { action = 'check'; }
      }
      detail.push('بتغلب: ' + d.beats + '.');
      detail.push('بتخسر قدام: ' + d.loses + '.');
      if (draw) detail.push(draw.text);
      detail.push('حسبة الفرص: شغّلنا ' + 260 + ' توزيع عشوائي لباقي الكروت وطلعلك ' + Math.round(eq * 100) + '٪ فوز.');
    }

    var verdict = {
      fold: 'القرار: فولد — الإيد دي مش بتستاهل الفلوس اللي فيها.',
      call: 'القرار: كول ' + (toCall || '') + ' — الأرقام في صالحك.',
      check: 'القرار: شيك — متحطش فلوس في إيد مش جاهزة.',
      raise: 'القرار: ارفع' + (amount ? ' لـ ' + amount : '') + ' — خلي الخصم هو اللي يدفع.'
    }[action];

    return {
      action: action, amount: amount, equity: eq, potOdds: potOdds,
      lines: lines, detail: detail, verdict: verdict
    };
  }

  /* ---------- after the hand ---------- */
  // One short, kind paragraph: what happened and what to try next time.
  function review(info) {
    var bits = [];
    var hero = info.hero;
    var mine = describe(hero.hole, info.board);
    bits.push('كنت شايل ' + cardsText(hero.hole) + '، وأحسن إيد وصلتلها ' + mine.name + '.');
    if (info.byFold) {
      bits.push(info.won > 0 ? 'كلهم سابوا الإيد، وخدت الپوت.' : 'سِبت الإيد، ومحدش دفع.');
    } else if (info.opponentHole) {
      bits.push('اللي كان قصادك شايل ' + cardsText(info.opponentHole) + '، وأحسن إيد عنده '
        + describe(info.opponentHole, info.board).name + '.');
    }
    if (info.tip) bits.push(info.tip);
    return bits.join(' ');
  }

  return {
    RANK_AR: RANK_AR, RANK_SHORT: RANK_SHORT, SUIT_AR: SUIT_AR, SUIT_SYM: SUIT_SYM,
    best5: best5, describe: describe, chen: chen, chart: chart, tierOf: tierOf, TIER_AR: TIER_AR,
    handKey: handKey, positionLabel: positionLabel, cardsText: cardsText, drawInfo: drawInfo, advise: advise, review: review
  };
});
