/* Drill mode: one spot at a time, he answers, the numbers explain it.
   The right answer is computed live with the same rule as the coach, so the
   drill can never disagree with the table. */
(function (root) {
  var spots = [
    { hole: ['As', 'Ad'], board: [], pot: 60, toCall: 40, opps: 1,
      why: 'أقوى إيد في اللعبة قبل الفلوپ. متلعبش بيها بهدوء — ارفع عشان اللي معه كروت أقل يدفع.' },
    { hole: ['7d', '2c'], board: ['Kh', '9s', '4c'], pot: 200, toCall: 120, opps: 2,
      why: 'مفيش زوج، مفيش درو، وأعلى كارت عندك 7. الكول هنا بيدفع فلوس على إيد مش هتكسب بيها.' },
    { hole: ['Ad', 'Kd'], board: ['Qd', '7d', '2c'], pot: 300, toCall: 100, opps: 2,
      why: 'أربع كروت ديناري + كارتين عاليين. بتدفع 100 عشان تكسب 400 — الحساب في صالحك.' },
    { hole: ['9d', '8d'], board: ['Ad', '5d', 'Kc'], pot: 100, toCall: 300, opps: 2,
      why: 'نفس الفلاش درو، بس السعر غالي: بتدفع 300 عشان تكسب 400. الفرق بين السعرين هو اللي بيحدد.' },
    { hole: ['As', 'Qc'], board: ['Qh', '7s', '4d'], pot: 200, toCall: 50, opps: 2,
      why: 'زوج كوين مع كيكر آس. إيد قوية — ارفع بدل ما تسيب خصمك يشوف الكارت الجاي ببلاش.' },
    { hole: ['7c', '7h'], board: ['7d', 'Ks', '2c', '9d', '3h'], pot: 500, toCall: 200, opps: 1,
      why: 'تلاتة 7 على الريفر. اللي بيرفع قصادك غالباً معه K، فخليه يدفع أكتر.' },
    { hole: ['Ts', '9s'], board: ['8d', '7c', '2h'], pot: 400, toCall: 200, opps: 4,
      why: 'ستريت درو، بس في أربع خصوم والكول غالي. كل ما الخصوم يزيدوا، الفرصة بتقل.' },
    { hole: ['Kc', 'Jd'], board: ['Qh', '8s', '3c'], pot: 300, toCall: 250, opps: 2,
      why: 'كارت عالي بس. اللي بيدفع 250 في بوت 300 عنده حاجة، وإنت مش عندك.' }
  ];
  root.PokerDrill = spots;
})(typeof globalThis !== 'undefined' ? globalThis : this);
