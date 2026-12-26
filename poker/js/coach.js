/* The coach: names hands in plain poker English, ranks starting hands, and turns
   the maths of one decision into two lines a beginner can act on. */
(function (root, factory) {
  var api = factory(root.PokerEngine || (typeof require === 'function' ? require('./engine.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PokerCoach = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E) {
  'use strict';

  var RANK_SHORT = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  var RANK_WORD = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'];
  var RANK_PLURAL = ['Twos', 'Threes', 'Fours', 'Fives', 'Sixes', 'Sevens', 'Eights', 'Nines', 'Tens', 'Jacks', 'Queens', 'Kings', 'Aces'];
  var SUIT_WORD = ['spades', 'hearts', 'diamonds', 'clubs'];
  var SUIT_SYM = ['\u2660', '\u2665', '\u2666', '\u2663'];

  function best5(cards) {
    var best = -1, bestSet = null, n = cards.length;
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

  var BEATS = [
    'Nothing below it: this is the weakest hand at the table',
    'High card only',
    'One pair',
    'Two pair',
    'Three of a kind and lower categories',
    'A straight or three of a kind',
    'A flush or a straight',
    'Anything but a straight flush',
    'Nothing - it is the strongest hand in poker'
  ];
  var LOSES = [
    'Any made hand',
    'Any higher pair or any made hand',
    'Three of a kind or better',
    'A straight or better',
    'A flush or better',
    'A full house or better',
    'Four of a kind or a straight flush',
    'Only a straight flush',
    'Nothing'
  ];

  function preflopName(hole) {
    if (!hole || hole.length < 2) return 'No hand';
    var hi = Math.max(E.rankOf(hole[0]), E.rankOf(hole[1]));
    var lo = Math.min(E.rankOf(hole[0]), E.rankOf(hole[1]));
    if (hi === lo) return 'Pocket ' + RANK_PLURAL[hi];
    var suited = E.suitOf(hole[0]) === E.suitOf(hole[1]);
    return RANK_WORD[hi] + '-' + RANK_WORD[lo] + (suited ? ' suited' : ' offsuit');
  }

  // What the board itself is telling him: draws that are live, or a dry flop.
  function boardTexture(board) {
    if (!board || board.length < 3) return '';
    var suits = [0, 0, 0, 0], ranks = {};
    board.forEach(function (c) {
      suits[E.suitOf(c)]++;
      var r = E.rankOf(c);
      ranks[r] = (ranks[r] || 0) + 1;
    });
    var parts = [];
    var suitMax = Math.max.apply(null, suits);
    if (suitMax >= 3) parts.push(suitMax + ' cards share a suit, so a flush is possible');
    else if (suitMax === 2 && board.length < 5) parts.push('two cards share a suit, so a flush draw is possible');
    var paired = Object.keys(ranks).some(function (r) { return ranks[r] >= 2; });
    if (paired) parts.push('the board is paired');
    var rs = board.map(function (c) { return E.rankOf(c); }).sort(function (a, b) { return a - b; });
    if (rs[rs.length - 1] - rs[0] <= 4 && !paired) parts.push('the cards are close together, so straights are live');
    if (!parts.length) parts.push('no obvious pattern in the shared cards');
    return parts.join(', ');
  }

  // "top pair", "second pair", "overpair" - the words players actually use
  function madeLabel(hole, board) {
    if (!board || board.length < 3) return '';
    var boardRanks = board.map(function (c) { return E.rankOf(c); }).sort(function (a, b) { return b - a; });
    var holeRanks = hole.map(function (c) { return E.rankOf(c); });
    if (holeRanks[0] === holeRanks[1]) {
      return holeRanks[0] > boardRanks[0] ? 'an overpair' : 'an underpair';
    }
    if (holeRanks.indexOf(boardRanks[0]) >= 0) return 'top pair';
    if (boardRanks[1] !== undefined && holeRanks.indexOf(boardRanks[1]) >= 0) return 'second pair';
    return '';
  }

  function describe(hole, board) {
    var all = hole.concat(board);
    if (all.length < 5) return { name: preflopName(hole), detail: 'الإيد خلصت قبل الفلوب', beats: '', loses: '' };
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
    var out = { name: '', detail: '', beats: BEATS[cat], loses: LOSES[cat], cat: cat, score: score, five: five };

    switch (cat) {
      case 8:
        out.name = 'Straight flush, ' + RANK_WORD[E.tieOf(score)[0]] + ' high';
        out.detail = 'five in a row, all ' + SUIT_WORD[flushSuit];
        break;
      case 7:
        out.name = 'Four of a kind, ' + RANK_PLURAL[groups[0].r];
        out.detail = 'all four ' + RANK_PLURAL[groups[0].r];
        break;
      case 6:
        out.name = 'Full house, ' + RANK_PLURAL[groups[0].r] + ' over ' + RANK_PLURAL[groups[1].r];
        out.detail = 'three ' + RANK_PLURAL[groups[0].r] + ' and two ' + RANK_PLURAL[groups[1].r];
        break;
      case 5:
        out.name = 'Flush, ' + SUIT_WORD[flushSuit];
        out.detail = 'five ' + SUIT_WORD[flushSuit] + ', ' + RANK_WORD[ranks[0]] + ' high';
        break;
      case 4:
        out.name = 'Straight, ' + RANK_WORD[E.tieOf(score)[0]] + ' high';
        out.detail = 'five in a row';
        break;
      case 3:
        out.name = 'Three of a kind, ' + RANK_PLURAL[groups[0].r];
        out.detail = 'three ' + RANK_PLURAL[groups[0].r];
        break;
      case 2:
        out.name = 'Two pair, ' + RANK_PLURAL[groups[0].r] + ' and ' + RANK_PLURAL[groups[1].r];
        out.detail = 'two ' + RANK_PLURAL[groups[0].r] + ' and two ' + RANK_PLURAL[groups[1].r];
        break;
      case 1:
        var kick = ranks.filter(function (r) { return r !== groups[0].r; })[0];
        out.name = 'Pair of ' + RANK_PLURAL[groups[0].r];
        out.detail = 'two ' + RANK_PLURAL[groups[0].r] + ', best kicker ' + RANK_WORD[kick];
        break;
      default:
        out.name = RANK_WORD[ranks[0]] + ' high';
        out.detail = 'nothing made, best card ' + RANK_WORD[ranks[0]];
    }
    return out;
  }

  /* ---------- starting hands ---------- */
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
      if (gap <= 1 && hi < 10) pts += 1;
    }
    return Math.max(0, Math.ceil(pts));
  }

  function handKey(r1, r2, suited) {
    var hi = Math.max(r1, r2), lo = Math.min(r1, r2);
    return RANK_SHORT[hi] + RANK_SHORT[lo] + (hi === lo ? '' : suited ? 's' : 'o');
  }

  function chart() {
    var out = [];
    // 169 hands: 13 pairs plus each of the 78 rank combinations twice, suited and
    // offsuit. Walking hi/lo only once each way is what keeps it at 169 - the old
    // loop walked both orderings and pushed four entries for every non-pair.
    for (var hi = 12; hi >= 0; hi--) {
      for (var lo = hi; lo >= 0; lo--) {
        if (hi === lo) {
          var sp = chen(hi, lo, false);
          out.push({ hi: hi, lo: lo, suited: false, key: handKey(hi, lo, false), chen: sp, tier: tierOf(sp) });
        } else {
          var ss = chen(hi, lo, true), so = chen(hi, lo, false);
          out.push({ hi: hi, lo: lo, suited: true, key: handKey(hi, lo, true), chen: ss, tier: tierOf(ss) });
          out.push({ hi: hi, lo: lo, suited: false, key: handKey(hi, lo, false), chen: so, tier: tierOf(so) });
        }
      }
    }
    out.sort(function (x, y) {
      // strongest first; ties broken by the grid's own order so the rank is stable
      return y.chen - x.chen || y.hi - x.hi || y.lo - x.lo || (x.suited === y.suited ? 0 : x.suited ? -1 : 1);
    });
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

  var TIER = {
    raise: { label: 'قوية: ارفعها', short: 'RAISE', why: 'قوية كفاية تحط فلوس فيها الأول',
             ar: 'إيد قوية: ارفعها، وده معناه إنك تحط فلوس فيها الأول.' },
    call: { label: 'تنفع: call', short: 'CALL', why: 'تستاهل تشوف فلوب لو السعر مناسب',
             ar: 'إيد تنفع: كول لو السعر رخيص، بس متزودش بنفسك.' },
    marginal: { label: 'رخيصة بس، ومن الآخر', short: 'CHEAP', why: 'تنفع لو التكلفة قليلة وانت بتتكلم آخر',
             ar: 'رخيصة بس: تنفع لو التكلفة قليلة وانت بتتكلم في الآخر.' },
    fold: { label: 'fold', short: 'FOLD', why: 'بتخسر فلوس على المدى الطويل',
             ar: 'فولد: الإيد دي بتخسر فلوس على المدى الطويل.' }
  };

  var LOSES_AR = [
    'أي تجميعة معمولة', 'أي زوج أعلى أو أي تجميعة', 'تلاتة أو أعلى', 'ستريت أو أعلى',
    'فلاش أو أعلى', 'فول هاوس أو أعلى', 'كوادر أو ستريت فلاش', 'ستريت فلاش بس', 'مفيش حاجة'
  ];

  // the board in Arabic, the same facts the English texture line reports
  function boardTextureAr(board) {
    if (!board || board.length < 3) return '';
    var suits = [0, 0, 0, 0], ranks = {};
    board.forEach(function (c) {
      suits[E.suitOf(c)]++;
      var r = E.rankOf(c);
      ranks[r] = (ranks[r] || 0) + 1;
    });
    var parts = [];
    var suitMax = Math.max.apply(null, suits);
    if (suitMax >= 3) parts.push(suitMax + ' كروت من نفس اللون، فالفلاش ممكن');
    else if (suitMax === 2 && board.length < 5) parts.push('كارتين من نفس اللون، فالفلاش درو ممكن');
    var paired = Object.keys(ranks).some(function (r) { return ranks[r] >= 2; });
    if (paired) parts.push('عليه زوج');
    var rs = board.map(function (c) { return E.rankOf(c); }).sort(function (a, b) { return a - b; });
    var run = 1, bestRun = 1;
    for (var i = 1; i < rs.length; i++) {
      if (rs[i] === rs[i - 1] + 1) { run++; bestRun = Math.max(bestRun, run); } else run = 1;
    }
    if (bestRun >= 3) parts.push('الكروت قريبة من بعض، فالستريت ممكن');
    // a low board is a true and useful thing to say when nothing else fits
    var top = Math.max.apply(null, rs);
    if (!parts.length && top <= 8) parts.push('كروت الأرض كلها صغيرة، فالإيد القوية فيها مش سهلة');
    if (!parts.length) parts.push('مفيش حاجة واضحة');
    return parts.join('، و');
  }

  // the coach strip speaks Arabic, the details panel keeps the English explanation
  function posAr(p) {
    return { blinds: 'البلاندز', early: 'أول الكراسي', middle: 'وسط الكراسي', late: 'آخر الكراسي' }[p] || 'وسط الكراسي';
  }
  function positionLabel(p) {
    return { blinds: 'the blinds', early: 'early position', middle: 'middle position', late: 'late position' }[p] || 'middle position';
  }

  // two cards are a left-to-right run: "K♥ 9♠". Inside an Arabic sentence the bidi
  // algorithm would otherwise reorder them, and he would read a hand he does not hold,
  // so the run is wrapped in a left-to-right isolate (U+2066 ... U+2069).
  function cardsText(cards) {
    var t = cards.map(function (c) { return RANK_SHORT[E.rankOf(c)] + SUIT_SYM[E.suitOf(c)]; }).join(' ');
    return t ? '\u2066' + t + '\u2069' : t;
  }

  function drawInfo(hole, board) {
    if (board.length < 3 || board.length === 5) return null;
    var all = hole.concat(board);
    var suitCount = [0, 0, 0, 0];
    all.forEach(function (c) { suitCount[E.suitOf(c)]++; });
    var flushDraw = suitCount.some(function (n) { return n === 4; });
    var mask = 0;
    all.forEach(function (c) { mask |= (1 << E.rankOf(c)); });
    var outsForStraight = 0;
    for (var r = 0; r < 13; r++) {
      if (mask & (1 << r)) continue;
      if (hasFiveRun(mask | (1 << r))) outsForStraight++;
    }
    var openEnded = outsForStraight >= 2, gutshot = outsForStraight === 1;
    var outs = 0;
    if (flushDraw) outs += 9;
    if (openEnded) outs += 8; else if (gutshot) outs += 4;
    if (flushDraw && openEnded) outs -= 2;
    else if (flushDraw && gutshot) outs -= 1;
    if (!outs) return null;
    var cardsLeft = board.length === 3 ? 2 : 1;
    var chance = cardsLeft === 2 ? Math.min(1, outs * 0.04) : Math.min(1, outs * 0.02);
    var suit = -1;
    for (var su = 0; su < 4; su++) if (suitCount[su] === 4) suit = su;
    return {
      outs: outs, chance: chance, suit: suit,
      flushDraw: flushDraw, openEnded: openEnded, gutshot: gutshot,
      straightOuts: outsForStraight,
      text: (flushDraw && (openEnded || gutshot) ? 'Flush draw and straight draw'
        : flushDraw ? 'Flush draw'
        : openEnded ? 'Open-ended straight draw' : 'Gutshot') +
        ': ' + outs + ' cards help you, about ' + Math.round(chance * 100) + '% to get there'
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
  function advise(ctx) {
    var hole = ctx.hole, board = ctx.board || [];
    var opps = Math.max(1, ctx.opponents || 1);
    var pot = ctx.pot || 0, toCall = ctx.toCall || 0;
    var lines = [], detail = [];
    var action = 'check', amount = 0, eq = 0;
    var callPot = ctx.callPot == null ? pot : ctx.callPot;
    var potOdds = toCall > 0 ? toCall / (callPot + toCall) : 0;
    // the price in one Arabic sentence: what the call costs, what is in the pot, and
    // the share of the time he has to win for it to be right. No English field name
    // with a colon, and no label left standing without its number.
    var price = toCall > 0 ? 'الـcall محتاج ' + iso(toCall) + ' شيب، والـpot فيه ' + iso(callPot) +
      '. عشان الكول يبقى صح لازم تكسب ' + iso(Math.round(potOdds * 100) + '٪') + ' من المرات.' : '';

    if (ctx.street === 'preflop') {
      var hi = Math.max(E.rankOf(hole[0]), E.rankOf(hole[1]));
      var lo = Math.min(E.rankOf(hole[0]), E.rankOf(hole[1]));
      var suited = E.suitOf(hole[0]) === E.suitOf(hole[1]);
      var s = chen(hi, lo, suited);
      var pos = ctx.position || 'middle';
      var openFrom = pos === 'late' ? 5 : pos === 'middle' ? 6 : pos === 'blinds' ? 6 : 7;
      var facingRaise = ctx.raisedBefore && toCall > 0;
      var pair = hi === lo;

      lines.push('معاك ' + cardsText(hole) + '، ' + (pair ? 'pair من إيدك.' : suited ? 'من نفس اللون، فالفلاش أقرب.' : 'من لونين.'));
      detail.push('تقييم الإيد: ' + iso(s) + ' من 20. ده دليل تقريبي مش قاعدة.');

      if (facingRaise) {
        lines.push((ctx.raiser ? ctx.raiser : 'حد قصادك') + ' raise لـ ' + iso(ctx.currentBet) + '. ' + price);
        var expensive = toCall >= ctx.stack * 0.25 || ctx.currentBet >= ctx.bigBlind * 8;
        if (s >= 12 && !expensive && ctx.canRaise !== false) { action = 'raise'; amount = ctx.minRaiseTo; }
        else if (s >= (expensive ? 14 : 8)) { action = 'call'; }
        else { action = 'fold'; }
        detail.push('الـraise بيحط فلوس أكتر في الطريق. الـraise الكبير محتاج إيد أقوى، وممكن يكون bluff.');
      } else if (s >= openFrom) {
        action = 'raise'; amount = Math.round(ctx.bigBlind * (s >= 11 ? 3 : 2.5));
        lines.push('إيد قوية من ' + posAr(pos) + '، ارفع لـ ' + iso(amount) + ' بدل ما تعمل call.');
      } else if (s >= openFrom - 2 && (pos === 'late' || pos === 'blinds')) {
        action = 'call'; lines.push('إيد متوسطة، ورخيصة تشوف فلوب من ' + posAr(pos) + '.');
      } else if (toCall === 0) {
        action = 'check'; lines.push('إيد ضعيفة، اعمل check وخد فلوب ببلاش.');
      } else {
        action = 'fold'; lines.push('إيد ضعيفة قصاد بيت، fold وحافظ على شيبك.');
      }
      eq = Math.min(0.9, s / 20);
      detail.push('حساب Chen بيدي كل إيد من 20: البيرز والكروت الكبيرة واللي من نفس اللون بتاخد أعلى درجة.');
      detail.push('مكانك: ' + posAr(pos) + '. اللي بيتكلم آخر بيشوف كل حاجة قبله.');
    } else {
      var d = describe(hole, board);
      eq = E.equity(hole, board, opps, E.EQUITY_RUNOUTS);
      var draw = drawInfo(hole, board);
      lines.push('معاك ' + handNameAr(d, hole, board) + '.');
      if (draw) lines.push('وعندك درو لسه ممكن يتحسن على الكارت الجاي.');
      if (toCall > 0) {
        lines.push(price + ' فرصتك تكسب ضد ' + (opps === 1 ? 'خصم واحد' : opps === 2 ? 'خصمين' : iso(opps) + ' خصوم') + ': ' + iso(Math.round(eq * 100) + '٪') + '.');
        if (eq > 0.72) { action = 'raise'; amount = Math.round(pot * 0.7); }
        else if (eq >= potOdds + 0.06) { action = 'call'; }
        else { action = 'fold'; }
      } else {
        if (eq > 0.62) { action = 'raise'; amount = Math.round(pot * 0.6); }
        else { action = 'check'; }
      }
      if (d.cat === 0) detail.push('الكارت العالي ممكن يكسب كارت عالي أقل منه.');
      detail.push('بيغلبها: ' + (LOSES_AR[d.cat] || 'أي حاجة أعلى') + '.');
      var tex = boardTexture(board);
      if (tex) detail.push('الـboard: ' + boardTextureAr(board) + '.');
      if (draw) detail.push('وعندك درو: ' + iso(draw.outs) + ' كارت يظبط إيدك، يعني فرصة تقريبية ' + iso(Math.round(draw.chance * 100) + '٪') + '.');
      detail.push('الـequity محسوبة من ' + iso(E.EQUITY_RUNOUTS.toLocaleString('en-US')) + ' توزيع عشوائي للكروت الجاية ضد ' + (opps === 1 ? 'خصم واحد' : opps === 2 ? 'خصمين' : iso(opps) + ' خصوم') + '.');
    }

    if (action === 'call' && !toCall) action = 'check';
    if (action === 'raise' && ctx.canRaise === false) action = toCall ? (eq >= potOdds ? 'call' : 'fold') : 'check';
    if (action === 'raise' && ctx.minRaiseTo != null) amount = Math.max(ctx.minRaiseTo, Math.min(ctx.maxRaiseTo, amount || ctx.minRaiseTo));
    var verdict = {
      fold: 'القرار: fold، الإيد دي مش مستاهلة الشيب.',
      call: 'القرار: call بـ' + iso(toCall || '') + '، الأرقام في صالحك.',
      check: 'القرار: check، متحطش فلوس بإيد لسه مش جاهزة.',
      raise: 'القرار: raise' + (amount ? ' لـ ' + iso(amount) : '') + '، خليهم يدفعوا عشان يكملوا.'
    }[action];

    if (ctx.street === 'preflop' && ctx.raisedBefore && toCall) {
      var tipAr = action === 'raise' ? 'ارفع لـ ' + amount : action === 'call' ? 'اعمل call' : action === 'fold' ? 'اعمل fold' : 'اعمل check';
      lines.push('نصيحتي هنا: ' + tipAr + '.');
    }
    return { action: action, amount: amount, equity: eq, potOdds: potOdds, lines: lines, detail: detail, verdict: verdict };
  }

  var HAND_AR = [
    'كارت عالي: الكروت مبتعملش زوج أو أي تجميعة، فبنقارن الكروت من الأعلى للأقل.',
    'زوج: كارتين بنفس الرقم.',
    'زوجين: كارتين من رقم وكارتين من رقم تاني.',
    'تلاتة من نفس الرقم: تلات كروت بنفس الرقم.',
    'ستريت: خمس كروت أرقامهم ورا بعض.',
    'فلاش: خمس كروت من نفس النوع، زي خمس قلوب ♥، مش لازم يكونوا ورا بعض.',
    'فول هاوس: تلات كروت من رقم وكارتين من رقم تاني.',
    'كوادر: أربع كروت بنفس الرقم.',
    'ستريت فلاش: خمس كروت أرقامهم ورا بعض وكلهم من نفس النوع.'
  ];
  var AR_RANKS = ['2','3','4','5','6','7','8','9','10','جاك','كوين','كينج','آس'];
  function explainContest(winning, losing) {
    if (winning.score === losing.score) return 'أحسن خمس كروت عندكم نفس القوة، فبتتقاسموا الشيب في الجزء ده.';
    if (winning.cat !== losing.cat) return 'التجميعة دي ترتيبها أعلى من تجميعة الإيد التانية، حتى لو الإيد التانية فيها كارت لوحده أعلى.';
    var w = E.tieOf(winning.score), l = E.tieOf(losing.score);
    for (var i = 0; i < w.length; i++) {
      if (w[i] === l[i]) continue;
      var isKicker = (winning.cat === 1 || winning.cat === 3 || winning.cat === 7) && i > 0 || winning.cat === 2 && i > 1;
      return 'نفس نوع التجميعة. أول فرق في المقارنة: ' + AR_RANKS[w[i]] + ' أعلى من ' + AR_RANKS[l[i]] + (isKicker ? '، وده الكارت الزيادة (الكيكر).' : '.');
    }
    return '';
  }
  function arDigits(s) { return String(s).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[+d]; }); }
  // Western digits on purpose: Arabic-Indic 5 (٥) is a circle and reads as a zero,
  // and every number on the table - pot, stacks, blinds - is written the Western way
  // every number that lands in an Arabic sentence is wrapped in a left-to-right
  // isolate, so its sign, its separators and its digits keep their own order
  function arNum(n) { return iso((Math.round(n || 0)).toLocaleString('en-US')); }
  // numbers inside Arabic sentences keep their own direction, so a sign or a
  // thousands separator never lands on the wrong side
  function iso(s) { return '\u2066' + s + '\u2069'; }
  var CAT_AR = ['كارت عالي', 'زوج', 'زوجين', 'تلاتة', 'ستريت', 'فلاش', 'فول هاوس', 'كوادر', 'ستريت فلاش'];
  function describeArabic(made) { return HAND_AR[made.cat] || ''; }

  // The hand he is holding, named: "زوج آس", "زوجين، آس وتسعة", not the definition.
  var RANK_AR = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'جاك', 'كوين', 'كينج', 'آس'];
  var RANK_AR_NAME = ['اثنين', 'تلاتة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'تمانية', 'تسعة', 'عشرة', 'جاك', 'كوين', 'كينج', 'آس'];
  function handNameAr(made, hole, board) {
    if (!made) return '';
    var set = best5((hole || []).concat(board || [])) || [];
    var counts = {};
    set.forEach(function (c) { var r = E.rankOf(c); counts[r] = (counts[r] || 0) + 1; });
    var byCount = Object.keys(counts).map(Number).sort(function (a, b) { return counts[b] - counts[a] || b - a; });
    var c = made.cat;
    // the cards outside the main grouping decide a lot of hands, so they are named:
    // two sets of trips are not a tie, the kicker is the difference
    var usedRanks = c === 1 ? [byCount[0]] : c === 2 ? [byCount[0], byCount[1]]
      : c === 3 ? [byCount[0]] : c === 6 ? [byCount[0], byCount[1]]
      : c === 7 ? [byCount[0]] : [];
    var kickers = byCount.filter(function (r) { return usedRanks.indexOf(r) < 0; });
    function kk(n) {
      var out = kickers.slice(0, n).map(function (r) { return RANK_AR_NAME[r]; });
      return out.length ? out.join(' و') : '';
    }
    if (c === 1) return 'زوج ' + RANK_AR_NAME[byCount[0]] + (kickers.length ? '، والكيكر ' + kk(1) : '');
    if (c === 2) return 'زوجين، ' + RANK_AR_NAME[byCount[0]] + ' و' + RANK_AR_NAME[byCount[1]] + (kickers.length ? '، والخامس ' + kk(1) : '');
    if (c === 3) return 'تلاتة ' + RANK_AR_NAME[byCount[0]] + (kickers.length ? '، والكيكر ' + kk(2) : '');
    if (c === 6) return 'فول هاوس، ' + RANK_AR_NAME[byCount[0]] + ' على ' + RANK_AR_NAME[byCount[1]];
    if (c === 7) return 'كوادر ' + RANK_AR_NAME[byCount[0]];
    if (c === 4 || c === 5 || c === 8) {
      var hi = Math.max.apply(null, set.map(function (x) { return E.rankOf(x); }));
      return CAT_AR[c] + ' أعلى كارت فيه ' + RANK_AR_NAME[hi];
    }
    var top = Math.max.apply(null, set.map(function (x) { return E.rankOf(x); }));
    return CAT_AR[c] + ' (أعلى كارت ' + RANK_AR_NAME[top] + ')';
  }
  // where a category sits on the ladder: 1 is the best hand, 9 the worst
  function ladder(cat) {
    var order = [8, 7, 6, 5, 4, 3, 2, 1, 0];
    var at = order.indexOf(cat);
    return {
      rows: order.map(function (c) { return { cat: c, name: CAT_AR[c], on: c === cat }; }),
      place: at < 0 ? 0 : 9 - at,
      stronger: at > 0 ? CAT_AR[order[at - 1]] : null,
      weaker: at >= 0 && at < order.length - 1 ? CAT_AR[order[at + 1]] : null
    };
  }
  // the name he is actually holding ("زوج خمسات، والكيكر كينج"), not just the category:
  // a named hand always carries its rank and its kicker
  function rankLine(cat, hole, board) {
    if (cat === undefined || cat === null || cat < 0) return '';
    var L = ladder(cat);
    var name = CAT_AR[cat];
    if (hole && hole.length === 2) {
      var specific = handNameAr(describe(hole, board || []), hole, board || []);
      if (specific) name = specific;
    }
    if (!L.stronger) return 'إيدك إنت: ' + name + '. مفيش حاجة في اللعبة تغلبها.';
    if (!L.weaker) return 'إيدك إنت: ' + name + '. أي تجميعة أعلى بتغلبك.';
    return 'إيدك إنت: ' + name + ' — بتغلب ' + L.weaker + '. اللي بيغلبك: ' + L.stronger + ' أو أي حاجة أعلى.';
  }

  /* ---------- after the hand ---------- */
  // the review sentence, in Arabic, naming the hand the Arabic way the panel does
  function review(info) {
    var bits = [];
    var hero = info.hero;
    var mine = describe(hero.hole, info.board);
    var mineAr = handNameAr(mine, hero.hole, info.board);
    if (info.board && info.board.length >= 5) {
      bits.push('كنت ماسك ' + cardsText(hero.hole) + '، وأحسن خمسة عندك كانت ' + mineAr + '.');
    } else if (info.board && info.board.length >= 3) {
      bits.push('كنت ماسك ' + cardsText(hero.hole) + '، وأحسن خمسة عندك كانت ' + mineAr + ' لما الإيد خلصت.');
    } else {
      bits.push('كنت ماسك ' + cardsText(hero.hole) + '، والإيد خلصت قبل الفلوب.');
    }
    if (hero.folded) {
      bits.push('إنت عملت fold، فسلمت حقك في الـpot.');
    } else if (info.byFold) {
      bits.push('كل اللي قصادك عملوا fold، فخدت الـpot من غير ما توري كروتك.');
    } else if (info.opponentHole) {
      // who held what: "اللي كان قصادك" says plainly that the cards belong to the
      // other player, so a tired reader never has to work out whose hand is whose
      var vs = 'اللي كان قصادك ' + (info.opponentName ? info.opponentName + ' ' : '') + 'كان ماسك ' + cardsText(info.opponentHole);
      if (info.board && info.board.length >= 5) vs += '، وأحسن خمسة عنده كانت ' + handNameAr(describe(info.opponentHole, info.board), info.opponentHole, info.board);
      bits.push(vs + '.');
    }
    if (info.tip) bits.push(info.tip);
    return bits.join(' ');
  }

  return {
    RANK_SHORT: RANK_SHORT, RANK_WORD: RANK_WORD, SUIT_WORD: SUIT_WORD, SUIT_SYM: SUIT_SYM,
    explainContest: explainContest, describeArabic: describeArabic,
    CAT_AR: CAT_AR, ladder: ladder, rankLine: rankLine, arDigits: arDigits, arNum: arNum, handNameAr: handNameAr, RANK_AR_NAME: RANK_AR_NAME,
    best5: best5, describe: describe, preflopName: preflopName, chen: chen, chart: chart, tierOf: tierOf, TIER: TIER,
    boardTexture: boardTexture, madeLabel: madeLabel,
    handKey: handKey, positionLabel: positionLabel, cardsText: cardsText, drawInfo: drawInfo, advise: advise, review: review
  };
});
