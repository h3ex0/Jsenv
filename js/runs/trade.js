/* Engine: Trade Voyage — buy low, sell high across ports in 30 days; pirates and storms force choices. */
(function () {
  'use strict';
  const { W, H, rand, esc } = window.RunHost;
  const DAYS = 30;
  const GOODS = [
    { n: 'Rum', i: '🍾', p: 20 }, { n: 'Spices', i: '🌶️', p: 45 }, { n: 'Silk', i: '🧵', p: 80 }, { n: 'Sugar', i: '🍬', p: 12 }, { n: 'Gunpowder', i: '💣', p: 60 }
  ];
  const PORTS = [
    { n: 'Port Royal', x: 150, y: 150 }, { n: 'Tortuga Cove', x: 420, y: 110 }, { n: 'Skull Isle', x: 780, y: 140 },
    { n: 'Sapphire Bay', x: 230, y: 410 }, { n: 'Coral Keys', x: 560, y: 330 }, { n: 'Fort Brimstone', x: 840, y: 440 }
  ];

  function Trade(host, o) {
    this.h = host; this.d = host.d; this.G = host.G; this.lvl = o.level; this.diff = o.diff;
    const th = window.runTheme(this.d.id, 'trade');
    this.goods = th.goods || GOODS; this.land = !!th.land;
    this.w = { raider: th.raider || 'Pirates', raiderIcon: th.raiderIcon || '☠', hazard: th.hazard || ['⛈ STORM', 'A storm battered the ship'],
      find: th.find || ['🪙 FLOTSAM', 'You fished a floating chest from the sea'], hull: th.hull || 'Hull', gun: th.gun || 'cannon', crew: th.crew || 'crew',
      yard: th.land ? 'Outfitter' : 'Shipyard', travel: th.land ? 'On the road' : 'At sea', go: th.land ? 'Setting out' : 'Setting sail' };
    const m = (k) => host.metaLv(k);
    this.gold = Math.round((300 + 60 * m('gold')) * host.prestigeBonus());
    this.target = Math.round(2400 * this.diff);
    this.hold = 20 + 5 * m('hold'); this.hull = 100; this.maxHull = 100 + 10 * m('hull'); this.hull = this.maxHull;
    this.cannons = 2 + Math.floor(m('cannons') / 2); this.crew = 10;
    this.day = 1; this.port = 0; this.offer = null; this.contract = null; this.contractsDone = 0; this.cargo = this.goods.map(() => 0); this.paid = this.goods.map(() => 0);
    this.ports = PORTS.map((p, i) => Object.assign({}, p, { n: (th.ports || [])[i] || p.n, mult: this.goods.map(() => rand(0.55, 1.6)), drift: this.goods.map(() => 1), i }));
    // make sure each port has a clear specialty: one cheap good and one in demand
    /* A port's specialty used to be 0.45-0.6x and its demand 1.5-1.8x: a 3x spread on a single hold of 20
       units, and measured on real runs that was the whole game - 300 gold became 3046 by day 13 of 30, with
       17 days unspent. The spread is 1.9x now, so one hold is a good trade rather than the win, and the
       difficulty squeezes it toward 1 as it raises the target: the ladder is length and thinner margins
       together, not the same single run made longer. */
    const squeeze = 1 - Math.min(0.30, 0.10 * (this.diff - 1));
    this.ports.forEach((p, i) => {
      const sp = rand(0.62, 0.74), dm = rand(1.30, 1.44);
      p.mult[i % 5] = 1 - (1 - sp) * squeeze;
      p.mult[(i + 2) % 5] = 1 + (dm - 1) * squeeze;
    });
    this.event = null; this.sail = null; this.hover = -1; this.log = []; this.t = 0; this.over = false; this.choosing = false;
    this.rollOffer();
    this.trail = []; this.heel = 0; this.prevAng = null; this.crewPose = { x: 0, y: 0 };
    this.ship = { x: PORTS[0].x, y: PORTS[0].y, ang: 0 }; this.selfPose = { x: 0, y: 0, h: 74 };
    this.pirates = 0; this.trades = 0; this.profit = 0; this.notoriety = 0; this.bounty = 0; this.boarders = []; this.clash = null;
    this.news('Your voyage begins. Reach ' + this.target + ' gold net worth within ' + DAYS + ' days.');
  }

  Trade.prototype.price = function (pi, g) {
    const p = this.ports[pi];
    let v = this.goods[g].p * p.mult[g] * p.drift[g];
    if (this.event && this.event.port === pi && this.event.good === g && this.day <= this.event.until) v *= this.event.mult;
    return Math.max(2, Math.round(v));
  };
  Trade.prototype.buyPrice = function (g) { return Math.ceil(this.price(this.port, g) * 1.05); };
  Trade.prototype.sellPrice = function (g) { return Math.floor(this.price(this.port, g) * 0.95); };
  Trade.prototype.used = function () { return this.cargo.reduce((a, b) => a + b, 0); };
  Trade.prototype.worth = function () { return this.gold + this.cargo.reduce((a, n, g) => a + n * this.sellPrice(g), 0); };
  Trade.prototype.news = function (s) { this.log.unshift({ d: this.day, s }); this.log = this.log.slice(0, 6); };

  Trade.prototype.buy = function (g, n) {
    if (n < 0) return this.sell(g, -n);
    if (this.sail || this.over) return;
    const pr = this.buyPrice(g);
    n = Math.min(n, this.hold - this.used(), Math.floor(this.gold / pr));
    if (n <= 0) return;
    this.gold -= n * pr; this.paid[g] = (this.paid[g] * this.cargo[g] + pr * n) / (this.cargo[g] + n); this.cargo[g] += n; this.trades++;
    this.h.text(this.ship.x, this.ship.y - 40, `-${n * pr} gold`, '#fca5a5', 14);
  };
  Trade.prototype.sell = function (g, n) {
    if (this.sail || this.over) return;
    n = Math.min(n, this.cargo[g]); if (n <= 0) return;
    const pr = this.sellPrice(g);
    this.gold += n * pr; this.cargo[g] -= n; this.trades++;
    const prof = Math.round((pr - this.paid[g]) * n); this.profit += prof;
    this.h.text(this.ship.x, this.ship.y - 40, `+${n * pr} gold${prof ? ` (${prof > 0 ? '+' : ''}${prof} profit)` : ''}`, prof >= 0 ? '#fde68a' : '#fca5a5', 15);
    this.h.burst(this.ship.x, this.ship.y - 20, 12, '#fde68a', 160);
  };
  Trade.prototype.shipyard = function (what) {
    if (this.sail) return;
    const c = this.yardCost(what);
    if (this.gold < c || c <= 0) return;
    this.gold -= c;
    if (what === 'repair') this.hull = this.maxHull;
    if (what === 'hold') this.hold += 10;
    if (what === 'cannon') this.cannons++;
    if (what === 'crew') this.crew += 3;
  };
  Trade.prototype.yardCost = function (what) {
    if (what === 'repair') return Math.ceil((this.maxHull - this.hull) * 2);
    if (what === 'hold') return 150 + (this.hold - 20) * 12;
    if (what === 'cannon') return 120 + this.cannons * 40;
    if (what === 'crew') return 60;
  };
  Trade.prototype.daysTo = function (pi) { const a = this.ports[this.port], b = this.ports[pi]; return Math.max(1, Math.ceil(Math.hypot(a.x - b.x, a.y - b.y) / 130)); };
  Trade.prototype.setSail = function (pi) {
    if (this.sail || this.clash || pi === this.port || this.over || this.choosing) return;
    const days = this.daysTo(pi);
    this.sail = { from: this.port, to: pi, t: 0, dur: 1 + days * 0.6, days, evDone: false, evAt: rand(0.35, 0.7) };
    this.h.text(this.ship.x, this.ship.y - 50, `${this.w.go} · ${days} day${days > 1 ? 's' : ''}`, '#bae6fd', 15);
  };
  Trade.prototype.retire = function () { if (!this.sail && !this.clash && this.worth() >= this.target) this.end(); };

  Trade.prototype.passDays = function (n) {
    for (let i = 0; i < n; i++) {
      this.day++;
      for (const p of this.ports) p.drift = p.drift.map((v) => Math.max(0.6, Math.min(1.6, v * rand(0.92, 1.08) * 0.97 + 0.03)));
      if (Math.random() < 0.3) {
        const port = Math.floor(rand(0, 6)), good = Math.floor(rand(0, 5)), up = Math.random() < 0.5;
        this.event = { port, good, mult: up ? 1.8 : 0.5, until: this.day + 4 };
        const msg = up ? `${this.goods[good].n} shortage in ${this.ports[port].n}! Prices soar.` : `${this.goods[good].n} glut in ${this.ports[port].n}. Prices crash.`;
        this.news(msg);
        this.h.banner('📰 NEWS', msg, up ? '#fde68a' : '#93c5fd');
      }
    }
  };

  /* ---------- sea events ---------- */
  Trade.prototype.seaEvent = function () {
    const r = Math.random(), chance = 0.3 + this.sail.days * 0.06;
    if (Math.random() > chance) return;
    if (r < 0.42) this.pirateEncounter();
    else if (r < 0.64) this.merchantEncounter();
    else if (r < 0.8) {
      const dmg = Math.round(rand(10, 28));
      this.hull -= dmg; this.h.shake(12); this.h.flash(0.25);
      this.news(`${this.w.hazard[1]} (-${dmg} ${this.w.hull.toLowerCase()}).`); this.h.banner(this.w.hazard[0], `-${dmg} ${this.w.hull.toLowerCase()}`, '#93c5fd');
      if (this.hull <= 0) this.end(true);
    } else {
      const g = Math.round(rand(40, 140) * this.diff); this.gold += g;
      this.news(`${this.w.find[1]} (+${g} gold).`); this.h.banner(this.w.find[0], `+${g} gold`, '#fde68a');
    }
  };
  /* Your own choice to turn pirate: a fat merchant crosses your course. Take it and you gain cargo
     and gold and a bounty that makes every raider afterwards stronger; let it pass and nothing changes. */
  Trade.prototype.merchantEncounter = function () {
    this.choosing = true;
    const g = Math.floor(Math.random() * this.goods.length), qty = 2 + Math.floor(Math.random() * 3);
    const fee = Math.round((30 + this.day * 6) * this.diff);
    const ov = this.h.overlay;
    ov.className = 'run-overlay show dim';
    ov.innerHTML = `<div class="run-card"><div class="run-kicker">${this.land ? '🐎' : '⛵'} MERCHANT SAIL</div>
      <h2>A ${this.land ? 'caravan' : 'merchantman'} crosses your course, heavy and slow</h2>
      <p class="run-goal">Its hold carries ${qty} ${esc(this.goods[g].n)}. Your bounty is ${this.bounty}.${this.bounty ? ' The patrols know your colours.' : ''}</p>
      <div class="perk-row">
        <button class="perk" data-c="raid"><span>☠️</span><b>Raid it</b><small>+${qty} ${esc(this.goods[g].n)}, some gold, but bounty +1</small></button>
        <button class="perk" data-c="escort"><span>🛡️</span><b>Escort it</b><small>+${fee} gold, no bounty</small></button>
        <button class="perk" data-c="pass"><span>💨</span><b>Let it pass</b><small>nothing gained, nothing risked</small></button>
      </div></div>`;
    ov.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => {
      ov.className = 'run-overlay'; ov.innerHTML = ''; this.choosing = false;
      const c = b.dataset.c;
      if (c === 'pass') { this.news(`You let the ${this.land ? 'caravan' : 'merchantman'} pass.`); return; }
      if (c === 'escort') { this.gold += fee; this.news(`Escorted the ${this.land ? 'caravan' : 'merchantman'} for ${fee} gold.`); this.h.banner('ESCORT PAID', `+${fee} gold`, '#86efac'); return; }
      // raid: crew go over the side, cargo comes back, and the sea remembers
      const free = this.hold - this.used();
      const take = Math.min(qty, Math.max(0, free));
      this.cargo[g] += take; this.paid[g] = this.paid[g] || 0;
      const loot = Math.round((20 + this.day * 4) * this.diff);
      this.gold += loot; this.bounty++; this.notoriety++;
      const hurt = Math.round(rand(6, 14));
      this.hull -= hurt;
      this.boarders = Array.from({ length: Math.min(5, Math.max(2, Math.round(this.crew / 4))) }, (_, i) => ({ p: -i * 0.12, side: 1 }));
      this.news(`Raided the ${this.land ? 'caravan' : 'merchantman'}: +${take} ${this.goods[g].n}, +${loot} gold, -${hurt} ${this.w.hull.toLowerCase()}, bounty ${this.bounty}.`);
      this.h.banner('PRIZE TAKEN', `+${take} ${this.goods[g].n} · +${loot} gold`, '#f87171');
      if (this.hull <= 0) this.end(true);
    });
  };
  /* Raiders level up on you. Every encounter you survive raises your notoriety, and with it the
     strength and the kind of the next crew: boarders, then privateers, then corsairs, then reavers. */
  const CLASH_GAP = 150; // px between the two while they trade fire
  const RAIDER_RANKS = ['boarders', 'privateers', 'corsairs', 'reavers', 'the black fleet'];
  Trade.prototype.pirateEncounter = function () {
    this.choosing = true;
    const rank = Math.min(RAIDER_RANKS.length, this.notoriety + 1);
    const kind = RAIDER_RANKS[rank - 1];
    const power = Math.round((25 + this.day * 2.5) * this.diff * (1 + 0.16 * this.notoriety) * (1 + 0.10 * this.bounty)), mine = this.cannons * 10 + this.crew * 2;
    const toll = Math.round(this.gold * 0.25), flee = Math.max(0.15, Math.min(0.85, 0.75 - this.used() / this.hold * 0.35));
    const odds = Math.round(Math.max(5, Math.min(95, mine / (mine + power) * 100)));
    const ov = this.h.overlay;
    ov.className = 'run-overlay show dim';
    ov.innerHTML = `<div class="run-card"><div class="run-kicker">${this.w.raiderIcon} ${esc(kind)} · rank ${['I', 'II', 'III', 'IV', 'V'][rank - 1]}</div><h2>${esc(kind)} in ${esc(this.d.boss)}'s pay block your way</h2>
      <p class="run-goal">Their strength ${power} vs your ${mine} (${this.cannons} ${esc(this.w.gun)}s, ${this.crew} ${esc(this.w.crew)}). You have weathered ${this.notoriety} crew${this.notoriety === 1 ? '' : 's'} so far, and each one comes better than the last.</p>
      <div class="perk-row">
        <button class="perk" data-c="fight"><span>⚔️</span><b>Fight</b><small>~${odds}% to win · loot their hold</small></button>
        <button class="perk" data-c="flee"><span>💨</span><b>Flee</b><small>${Math.round(flee * 100)}% chance · lighter loads run faster</small></button>
        <button class="perk" data-c="pay"><span>💰</span><b>Pay tribute</b><small>Lose ${toll} gold, sail on safely</small></button>
      </div></div>`;
    ov.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => {
      ov.className = 'run-overlay'; ov.innerHTML = ''; this.choosing = false;
      const c = b.dataset.c;
      if (c === 'pay') { this.gold -= toll; this.notoriety++; this.news(`Paid ${toll} gold in tribute to the ${kind}. They grow bolder.`); return; }
      if (c === 'flee') {
        if (Math.random() < flee) { this.notoriety++; this.news(`You outran the ${kind}.`); this.h.banner('ESCAPED', `The ${kind} fall behind`, '#86efac'); return; }
        const lost = this.cargo.map((n) => Math.ceil(n * 0.4)); this.cargo = this.cargo.map((n, g) => n - lost[g]);
        this.hull -= 12; this.news('Caught while fleeing! They seized 40% of your cargo.'); this.h.banner('CAUGHT', `Lost 40% of cargo, -12 ${this.w.hull.toLowerCase()}`, '#f87171'); this.h.shake(10);
        if (this.hull <= 0) this.end(true);
        return;
      }
      // fight: a raider pulls alongside and you trade volleys you can watch (updateClash runs it)
      const side = this.ship.x > W * 0.6 ? -1 : 1;
      this.clash = { side, kind, power, mine, rounds: 0, taken: 0, next: 0.55, turn: 'us', settle: 0,
        foe: { x: this.ship.x + side * CLASH_GAP * 2, y: this.ship.y + 14, h: 74, hp: power * 3, max: power * 3 } };
    });
  };
  /* One exchange: you fire, it lands, they fire back if they are still standing. Same dice as ever - at most eight
     rounds, and they only answer while they live - but every point of damage now arrives with the shot that did it. */
  Trade.prototype.updateClash = function (dt) {
    const c = this.clash, f = c.foe, me = this.selfPose, A = this.h.anim;
    f.x += (this.ship.x + c.side * CLASH_GAP - f.x) * Math.min(1, dt * 6);
    if (c.settle > 0) { c.settle -= dt; if (c.settle <= 0) this.endClash(); return; }
    c.next -= dt;
    if (c.next > 0 || c.turn === 'wait') return;
    const style = this.land ? 'arrow' : 'fireball';
    const shell = (from, to, hit, tint) => {
      A.lunge(from, to.x, to.y, 9);
      const n = 3; // a volley of three, the last one carries the blow
      for (let i = 0; i < n; i++) A.shoot({ x: from.x, y: from.y - 34 - i * 7, tx: to.x + rand(-14, 14), ty: to.y - rand(18, 46), speed: 420 - i * 45, style, color: tint, size: 0.8, onHit: i === n - 1 ? hit : null });
    };
    if (c.turn === 'us') {
      c.rounds++; c.turn = 'wait';
      const d = c.mine * rand(0.7, 1.3);
      shell(me, f, () => {
        f.hp -= d; A.hit(f, me.x, me.y, Math.round(d), { size: 16, crit: d > c.mine * 1.22 });
        if (f.hp <= 0) {
          A.die(f, 'f1', f.h, { fromX: me.x, color: '#fb923c', flip: c.side > 0 });
          this.h.burst(f.x, f.y - 24, 34, '#fb923c', 300); this.h.shake(12); c.settle = 0.8;
        } else { c.turn = 'them'; c.next = 0.12; }
      }, '#fde68a');
    } else {
      c.turn = 'wait';
      const d = Math.round(c.power * 0.22 * rand(0.6, 1.4));
      shell(f, me, () => {
        this.hull -= d; c.taken += d; A.hit(me, f.x, f.y, '-' + d, { size: 16, color: '#f87171' });
        if (this.hull <= 0 || c.rounds >= 8) c.settle = 0.5; else { c.turn = 'us'; c.next = 0.12; }
      }, '#f87171');
    }
  };
  Trade.prototype.endClash = function () {
      const { kind, power, rounds, taken } = this.clash, them = this.clash.foe.hp;
      this.clash = null;
      if (this.hull <= 0) { this.end(true); return; }
      if (them <= 0) {
        this.pirates++; this.notoriety++;
        const loot = Math.round(power * rand(4, 8)); this.gold += loot; this.crew = Math.max(4, this.crew - Math.floor(rand(0, 3)));
        const next = RAIDER_RANKS[Math.min(RAIDER_RANKS.length - 1, this.notoriety)];
        this.news(`Victory over the ${kind} in ${rounds} rounds (+${loot} gold, -${taken} ${this.w.hull.toLowerCase()}). Word spreads: next time it is ${next}.`);
        this.h.banner(`${kind.toUpperCase()} BEATEN`, `+${loot} gold · next: ${next}`, '#fde68a');
      } else { this.news(`The ${this.w.raider.toLowerCase()} broke off after ${rounds} rounds (-${taken} ${this.w.hull.toLowerCase()}).`); }
  };

  /* ---------- input ---------- */
  Trade.prototype.portAt = function (x, y) { return this.ports.findIndex((p) => Math.hypot(p.x - x, p.y - y) < 46); };
  Trade.prototype.pointer = function (type, x, y) {
    const pi = this.portAt(x, y);
    if (type === 'move') this.hover = pi;
    if (type === 'down' && pi >= 0) this.setSail(pi);
  };
  Trade.prototype.key = function (e) {
    const n = +e.key;
    if (n >= 1 && n <= 6) this.setSail(n - 1);
    else if (e.code === 'KeyR') this.retire();
    else return false;
  };

  /* ---------- toolbar: market + shipyard ---------- */
  Trade.prototype.toolbarHTML = function () { return '<div class="trade-ui" data-trade></div>'; };
  /* A port posts one job: carry a load to another port by a day for a fee. Taking it is a bet on your
     hold and on the sea, and the fee is worth more than the goods would fetch there. */
  Trade.prototype.rollOffer = function () {
    const here = this.ports[this.port];
    const g = Math.floor(Math.random() * this.goods.length);
    let to = Math.floor(Math.random() * this.ports.length);
    if (to === this.port) to = (to + 1) % this.ports.length;
    const qty = 3 + Math.floor(Math.random() * 4);
    const pay = Math.round(qty * this.goods[g].p * rand(1.6, 2.4));
    this.offer = { g, qty, to, pay, due: this.day + 6 };
  };
  Trade.prototype.takeContract = function () {
    if (!this.offer || this.contract) return;
    this.contract = this.offer; this.offer = null;
    this.news(`Contract taken: ${this.contract.qty} ${this.goods[this.contract.g].n} to ${this.ports[this.contract.to].n} by day ${this.contract.due} for ${this.contract.pay} gold.`);
  };
  Trade.prototype.checkContract = function () {
    const c = this.contract;
    if (!c) { this.rollOffer(); return; }
    if (this.port === c.to && this.cargo[c.g] >= c.qty) {
      this.cargo[c.g] -= c.qty; this.gold += c.pay; this.contractsDone++;
      this.news(`Contract delivered at ${this.ports[c.to].n}: +${c.pay} gold.`);
      this.h.banner('CONTRACT PAID', `+${c.pay} gold`, '#86efac');
      this.contract = null; this.rollOffer();
    } else if (this.day > c.due) {
      this.news(`Contract for ${this.ports[c.to].n} lapsed unpaid.`);
      this.contract = null; this.rollOffer();
    }
  };
  Trade.prototype.tool = function (t) {
    const [a, b] = t.split(':');
    if (a === 'buy') this.buy(+b, +t.split(':')[2]);
    if (a === 'sell') this.sell(+b, +t.split(':')[2]);
    if (a === 'yard') this.shipyard(b);
    if (a === 'retire') this.retire();
    if (a === 'take') this.takeContract();
  };
  Trade.prototype.toolbarUpdate = function (tb) {
    const el = tb.querySelector('[data-trade]');
    const sig = [this.port, this.day, this.gold, this.cargo.join(), this.hull, this.hold, this.cannons, this.crew, !!this.sail, this.contract ? 'c' + this.contract.pay : '-', this.offer ? 'o' + this.offer.pay : '-'].join('|');
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    const here = this.ports[this.port], free = this.hold - this.used();
    el.innerHTML = `
      <div class="market">
        <div class="mk-head"><b>${this.sail ? (this.land ? '🛞 ' : '⛵ ') + this.w.travel + '…' : (this.land ? '🏪' : '⚓') + ' Market of ' + esc(here.n)}</b>
          <span>Hold ${this.used()}/${this.hold}${this.used() ? ` · paid ${this.cargo.reduce((a, n, g) => a + n * this.paid[g], 0)}g · worth ${this.cargo.reduce((a, n, g) => a + n * this.sellPrice(g), 0)}g` : ''}</span></div>
        <table><tr><th>Good</th><th>Buy</th><th>Sell</th><th class="mk-btns">Hold · quantity</th></tr>
        ${this.goods.map((g, i) => {
          const bp = this.buyPrice(i), sp = this.sellPrice(i), cheap = here.mult[i] < 0.75, dear = here.mult[i] > 1.3;
          const pnl = this.cargo[i] ? Math.round(sp - this.paid[i]) : null;
          return `<tr><td>${g.i} ${g.n}${cheap ? ' <span class="tag good">cheap</span>' : ''}${dear ? ' <span class="tag hot">in demand</span>' : ''}</td>
            <td>${bp}</td><td>${sp}${pnl != null ? ` <small class="${pnl >= 0 ? 'good' : 'bad'}">(${pnl >= 0 ? '+' : ''}${pnl})</small>` : ''}</td><td class="mk-btns">
            <span class="mk-qty"><button class="btn tiny" data-tool="buy:${i}:-1" ${this.sail || !this.cargo[i] ? 'disabled' : ''} title="Sell one">−</button>
            <b>${this.cargo[i]}</b>
            <button class="btn tiny" data-tool="buy:${i}:1" ${this.sail || free < 1 || this.gold < bp ? 'disabled' : ''} title="Buy one">+</button></span>
            <button class="btn tiny" data-tool="buy:${i}:10" ${this.sail || free < 1 || this.gold < bp ? 'disabled' : ''}>×10</button>
            <button class="btn tiny" data-tool="buy:${i}:999" ${this.sail || free < 1 || this.gold < bp ? 'disabled' : ''}>Max</button>
            <button class="btn tiny" data-tool="sell:${i}:1" ${this.sail || !this.cargo[i] ? 'disabled' : ''}>Sell 1</button>
            <button class="btn tiny" data-tool="sell:${i}:999" ${this.sail || !this.cargo[i] ? 'disabled' : ''}>Sell all</button></td></tr>`;
        }).join('')}</table>
      </div>
      <div class="yard">
        <div class="mk-head"><b>🛠 ${this.w.yard}</b></div>
        ${[['repair', `🔧 Repair ${this.w.hull.toLowerCase()} (${Math.round(this.hull)}/${this.maxHull})`], ['hold', '📦 +10 cargo space'], ['cannon', `${this.land ? '🛡️' : '💣'} +1 ${this.w.gun} (${this.cannons})`], ['crew', `👥 +3 ${this.w.crew} (${this.crew})`]]
          .map(([k, l]) => `<button class="btn tiny" data-tool="yard:${k}" ${this.sail || this.gold < this.yardCost(k) || this.yardCost(k) <= 0 ? 'disabled' : ''}>${l} · ${this.yardCost(k)}g</button>`).join('')}
        <div class="mk-contract">${this.contract
          ? `📜 <b>${this.contract.qty} ${esc(this.goods[this.contract.g].n)}</b> to ${esc(this.ports[this.contract.to].n)} by day ${this.contract.due} · <b>+${this.contract.pay}g</b>${this.cargo[this.contract.g] >= this.contract.qty ? ' <span class="tag good">loaded</span>' : ''}`
          : this.offer
            ? `📜 Contract on offer: ${this.offer.qty} ${esc(this.goods[this.offer.g].n)} to ${esc(this.ports[this.offer.to].n)} by day ${this.offer.due} for <b>${this.offer.pay}g</b> <button class="btn tiny" data-tool="take" ${this.sail ? 'disabled' : ''}>Take it</button>`
            : '📜 No contract posted here.'}</div>
        <button class="btn tiny primary" data-tool="retire" ${this.sail || this.worth() < this.target ? 'disabled' : ''}>🏁 Retire rich [R]</button>
        <div class="mk-log">${this.log.map((l) => `<div><small>Day ${l.d}</small> ${esc(l.s)}</div>`).join('')}</div>
      </div>`;
  };

  /* ---------- simulation ---------- */
  Trade.prototype.update = function (dt) {
    this.t += dt;
    if (this.boarders.length) {
      for (const b of this.boarders) b.p += dt * 1.4;
      this.boarders = this.boarders.filter((b) => b.p < 1.2);
    }
    if (this.over || this.choosing) return;
    if (this.clash) { this.updateClash(dt); return; } // the road waits while you fight
    const s = this.sail;
    if (s) {
      s.t += dt / s.dur;
      const a = this.ports[s.from], b = this.ports[s.to], k = Math.min(1, s.t), e = k * k * (3 - 2 * k);
      const nx = a.x + (b.x - a.x) * e, ny = a.y + (b.y - a.y) * e + Math.sin(k * Math.PI) * 30;
      this.ship.ang = Math.atan2(ny - this.ship.y, nx - this.ship.x);
      this.ship.x = nx; this.ship.y = ny;
      if (Math.random() < dt * 20) this.h.burst(nx - Math.cos(this.ship.ang) * 30, ny + 10, 1, 'rgba(186,230,253,.8)', 30, 0);
      // a wake that lingers behind the hull, and a heel into the turn
      this.trail.push({ x: nx, y: ny + 16, at: this.t });
      while (this.trail.length > 26) this.trail.shift();
      const pa = this.prevAng == null ? this.ship.ang : this.prevAng;
      const da = Math.atan2(Math.sin(this.ship.ang - pa), Math.cos(this.ship.ang - pa));
      this.heel += (Math.max(-0.2, Math.min(0.2, -da * 5)) - this.heel) * Math.min(1, dt * 6);
      this.prevAng = this.ship.ang;
      if (!s.evDone && k >= s.evAt) { s.evDone = true; this.seaEvent(); }
      if (k >= 1 && !this.over) {
        this.port = s.to; this.sail = null; this.trail = []; this.heel = 0; this.prevAng = null; this.passDays(s.days); this.checkContract();
        this.h.text(b.x, b.y - 50, `Arrived at ${b.n} · Day ${Math.min(this.day, DAYS)}`, '#bae6fd', 16);
        if (this.day >= DAYS) this.end();
      }
    }
  };
  Trade.prototype.end = function (sunk) {
    if (this.over) return;
    this.over = true;
    const worth = sunk ? Math.round(this.gold * 0.5) : this.worth();
    const win = !sunk && worth >= this.target;
    const score = worth + (win ? 1000 * this.lvl + Math.max(0, DAYS - this.day) * 50 : 0);
    if (sunk) { // it goes down where it stood
      this.sunk = true; this.h.anim.die({ x: this.ship.x, y: this.ship.y + 14 }, 'u1', 58, { color: '#fb923c' }); this.h.burst(this.ship.x, this.ship.y, 40, '#fb923c', 320);
      this.h.banner(this.land ? 'CARAVAN LOST' : 'SHIPWRECKED', this.land ? 'Your caravan was destroyed' : 'Your ship went down', '#f87171'); this.h.shake(20); }
    else this.h.banner(win ? 'A FORTUNE MADE' : 'VOYAGE OVER', '', win ? '#fde68a' : '#f87171');
    setTimeout(() => this.h.finish({ win, score, sub: sunk ? (this.land ? 'The road claimed your caravan and half your gold.' : 'The sea claimed your ship and half your gold.') : win ? `Net worth ${worth} beat the target of ${this.target}.` : `Net worth ${worth}, short of ${this.target}.`,
      lines: [['Net worth', worth], ['Target', this.target], ['Days used', Math.min(this.day, DAYS) + ' / ' + DAYS], ['Trading profit', this.profit], [this.w.raider + ' beaten', this.pirates]] }), 1300);
  };
  Trade.prototype.giveUp = function () { this.end(); };

  /* ---------- drawing ---------- */
  Trade.prototype.draw = function (ctx) {
    const h = this.h;
    h.drawBg(0.35, false);
    const th = window.runTheme(this.d.id, 'trade') || {};
    const tint = th.tint || (this.land ? '#422a12' : '#082f49'), tintA = th.tintA != null ? th.tintA : 0.45;
    const tintRgba = (a) => { const n = parseInt(String(tint).slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
    if (this.land) {
      // overland map: the world's own dust over its art, with dotted roads between every pair of towns
      ctx.fillStyle = tintRgba(tintA); ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(253,230,138,.12)'; ctx.lineWidth = 3; ctx.setLineDash([4, 10]);
      for (let i = 0; i < this.ports.length; i++) for (let j = i + 1; j < this.ports.length; j++) { const a = this.ports[i], b = this.ports[j]; if (Math.hypot(a.x - b.x, a.y - b.y) < 420) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } }
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = tintRgba(/\/stage\//.test(h.bgSrc()) ? tintA * 0.3 : tintA); ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(186,230,253,.12)'; ctx.lineWidth = 2;
      for (let y = 40; y < H; y += 46) { ctx.beginPath(); for (let x = 0; x <= W; x += 20) ctx.lineTo(x, y + Math.sin(x * 0.03 + this.t * 1.5 + y) * 5); ctx.stroke(); }
    }
    // air: what the world throws into the wind, drifting across the map
    if (th.air) {
      const col = th.air === 'dust' ? '210,170,110' : th.air === 'ash' ? '170,180,170' : th.air === 'pollen' ? '180,220,140' : '225,240,255';
      for (let i = 0; i < 46; i++) {
        const sp = 0.12 + (i % 7) * 0.05, x = ((i * 97 + this.t * 26 * sp) % (W + 60)) - 30;
        const y = 30 + ((i * 53) % (H - 60)) + Math.sin(this.t * 0.7 + i) * 12;
        ctx.fillStyle = `rgba(${col},${0.10 + (i % 4) * 0.045})`;
        ctx.beginPath(); ctx.arc(x, y, 1 + (i % 3) * 0.8, 0, Math.PI * 2); ctx.fill();
      }
    }
    // boarders going over the side and coming back with the prize
    if (this.boarders.length) {
      for (const b of this.boarders) {
        const k = Math.min(1, b.p), dir = this.ship.face || 1;
        const bx = this.ship.x + dir * (30 + 70 * k), by = this.ship.y + 22 + Math.sin(k * Math.PI) * -18;
        b.x = bx; b.y = by; b.h = 40;
        this.h.anim.sprite('u1', b, bx, by, 40, { flip: dir < 0, shadow: false });
        if (k > 0.5 && k < 0.6) this.h.burst(bx, by - 8, 4, '#fca5a5', 90);
      }
    }
    // route preview
    const tgt = this.sail ? this.sail.to : this.hover;
    if (tgt >= 0 && tgt !== this.port) {
      const a = this.ports[this.sail ? this.sail.from : this.port], b = this.ports[tgt];
      ctx.setLineDash([8, 8]); ctx.strokeStyle = 'rgba(253,230,138,.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 - 30, b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
      if (!this.sail) h.label(`${this.daysTo(tgt)} day${this.daysTo(tgt) > 1 ? 's' : ''} · click to sail`, (a.x + b.x) / 2, (a.y + b.y) / 2 - 30, 13, '#fde68a', 'center');
    }
    // islands
    this.ports.forEach((p, i) => {
      const here = i === this.port && !this.sail;
      ctx.font = '22px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (this.land) {
        ctx.fillStyle = 'rgba(120,83,40,.9)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 6, 44, 22, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(253,230,138,.5)'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillText('🏘️', p.x - 12, p.y - 6); ctx.fillText(this.goods[i % this.goods.length].i, p.x + 16, p.y - 2);
      } else {
        ctx.fillStyle = 'rgba(253,230,138,.85)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 6, 44, 24, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `hsl(${120 + i * 8} 45% 32%)`; ctx.beginPath(); ctx.ellipse(p.x, p.y, 36, 19, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillText('🌴', p.x - 14, p.y - 8); ctx.fillText('🏠', p.x + 12, p.y - 4);
      }
      if (here || i === this.hover) { ctx.strokeStyle = here ? '#fde68a' : '#bae6fd'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(p.x, p.y + 4, 52, 30, 0, 0, Math.PI * 2); ctx.stroke(); }
      h.label(`${i + 1}. ${p.n}`, p.x, p.y + 42, 13, here ? '#fde68a' : '#fff', 'center');
      const cheap = p.mult.indexOf(Math.min(...p.mult)), dear = p.mult.indexOf(Math.max(...p.mult));
      h.label(`${this.goods[cheap].i}↓ ${this.goods[dear].i}↑`, p.x, p.y + 60, 12, '#cbd5e1', 'center');
      if (this.event && this.event.port === i && this.day <= this.event.until) h.label((this.event.mult > 1 ? '📈 ' : '📉 ') + this.goods[this.event.good].i, p.x + 46, p.y - 22, 14, this.event.mult > 1 ? '#fde68a' : '#93c5fd', 'center');
    });
    // wake: a tapering ribbon of foam behind a moving hull
    if (this.trail.length > 1) {
      ctx.save(); ctx.lineCap = 'round'; ctx.globalCompositeOperation = 'lighter';
      for (let i = 1; i < this.trail.length; i++) {
        const a = i / this.trail.length;
        ctx.strokeStyle = `rgba(205,242,255,${0.55 * a * a})`; ctx.lineWidth = 4 + 16 * a;
        ctx.beginPath(); ctx.moveTo(this.trail[i - 1].x, this.trail[i - 1].y); ctx.lineTo(this.trail[i].x, this.trail[i].y); ctx.stroke();
      }
      ctx.restore();
    }
    // ship
    const dir = this.sail && Math.cos(this.ship.ang) < 0 ? -1 : 1;
    this.selfPose.x = this.ship.x; this.selfPose.y = this.ship.y + 14;
    const face = this.clash ? this.clash.side : dir, sp = h.anim.pose(this.selfPose, 74, true);
    if (!(this.over && this.sunk)) {
      ctx.save(); if (sp.flash) ctx.filter = 'brightness(1.9)';
      if (this.land) this.drawCaravan(ctx, this.ship.x + sp.x, this.ship.y + 14 + sp.y, face);
      else {
        this.drawShip(ctx, this.ship.x + sp.x, this.ship.y + 14 + sp.y + Math.sin(this.t * 2) * 2, face);
        // your own hand at the rail
        this.crewPose.x = this.ship.x + sp.x + face * 2; this.crewPose.y = this.ship.y + sp.y + 1 + Math.sin(this.t * 2) * 2;
        h.anim.sprite('u1', this.crewPose, this.crewPose.x, this.crewPose.y, 40, { flip: face < 0, shadow: false });
      }
      ctx.restore();
    }
    if (this.clash && this.clash.foe.hp > 0) {
      const f = this.clash.foe, fp = h.anim.pose(f, f.h, true);
      if (this.land) h.anim.sprite('f1', f, f.x, f.y, f.h, { flip: this.clash.side > 0, shadow: 'soft', glow: 'rgba(248,113,113,.7)', glowSize: 12 });
      else {
        ctx.save(); if (fp.flash) ctx.filter = 'brightness(1.9)';
        this.drawShip(ctx, f.x + fp.x, f.y + fp.y + Math.sin(this.t * 2 + 2) * 2, -this.clash.side, '#7f1d1d');
        h.sprite('f1', f.x + fp.x, f.y - 12 + fp.y + Math.sin(this.t * 2 + 2) * 2, 44, { flip: this.clash.side > 0, shadow: false }); ctx.restore();
      }
      h.anim.bar(f, f.x - 36, f.y - f.h - 30, 72, 7, f.hp / f.max, '#ef4444', '#f97316');
      h.label(this.clash.kind.toUpperCase(), f.x, f.y - f.h - 40, 13, '#fca5a5', 'center');
      h.anim.bar(this.selfPose, this.ship.x - 36, f.y - f.h - 30, 72, 7, this.hull / this.maxHull, '#16a34a', '#4ade80');
    }
    // HUD
    let x = 12;
    x += h.pill(`📅 Day ${Math.min(this.day, DAYS)} / ${DAYS}`, x, 12, '#bae6fd') + 6;
    x += h.pill(`🪙 ${this.gold} gold`, x, 12, '#fde68a') + 6;
    x += h.pill(`💎 Worth ${this.worth()} / ${this.target}`, x, 12, this.worth() >= this.target ? '#86efac' : '#fff') + 6;
    h.anim.bar(this, x + 4, 16, 160, 16, this.hull / this.maxHull, '#b45309', '#fbbf24', `${this.w.hull} ${Math.max(0, Math.round(this.hull))}`);
    if (this.day === 1 && !this.sail) h.label(`Buy goods that are cheap here, then click a ${this.land ? 'town' : 'port'} where they are in demand`, W / 2, H - 22, 15, '#e5e7eb', 'center');
  };

  /** Overland runs: the trade caravan's lead unit sprite pulling a covered wagon. */
  Trade.prototype.drawCaravan = function (ctx, x, y, dir) {
    const bob = this.sail ? Math.abs(Math.sin(this.t * 8)) * 2 : 0;
    ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(0, 4, 50, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7c4a22'; ctx.strokeStyle = '#2a1a0c'; ctx.lineWidth = 2; ctx.fillRect(-46, -26 - bob, 52, 16); ctx.strokeRect(-46, -26 - bob, 52, 16);
    ctx.fillStyle = '#f5f0e1'; ctx.beginPath(); ctx.moveTo(-46, -26 - bob); ctx.quadraticCurveTo(-20, -66 - bob, 6, -26 - bob); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (const wx of [-36, -4]) { ctx.fillStyle = '#3b2412'; ctx.beginPath(); ctx.arc(wx, -6, 9, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#a16207'; ctx.beginPath(); ctx.moveTo(wx - 8 * Math.cos(this.t * 6), -6 - 8 * Math.sin(this.t * 6)); ctx.lineTo(wx + 8 * Math.cos(this.t * 6), -6 + 8 * Math.sin(this.t * 6)); ctx.stroke(); }
    ctx.restore();
    this.crewPose.x = x + dir * 32; this.crewPose.y = y + 2 - bob;
    this.h.anim.sprite('u1', this.crewPose, this.crewPose.x, this.crewPose.y, 58, { flip: dir < 0, shadow: false });
  };
  Trade.prototype.drawShip = function (ctx, x, y, dir, sail) {
    ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1); ctx.rotate(Math.sin(this.t * 1.6) * 0.04 + this.heel);
    ctx.fillStyle = 'rgba(186,230,253,.35)'; ctx.beginPath(); ctx.ellipse(0, 4, 46, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5b3a1e'; ctx.strokeStyle = '#2a1a0c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-42, -14); ctx.lineTo(44, -14); ctx.lineTo(30, 2); ctx.lineTo(-32, 2); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#7c4a22'; ctx.fillRect(-36, -20, 18, 6);
    ctx.fillStyle = '#111'; for (let i = 0; i < Math.min(5, this.cannons); i++) { ctx.beginPath(); ctx.arc(-24 + i * 12, -7, 2.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = '#3b2412'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-8, -14); ctx.lineTo(-8, -78); ctx.moveTo(18, -14); ctx.lineTo(18, -64); ctx.stroke();
    const wv = Math.sin(this.t * 3) * 2;
    ctx.fillStyle = sail || '#f5f0e1'; ctx.strokeStyle = sail ? '#450a0a' : '#cbbf9e'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-8, -74); ctx.quadraticCurveTo(14 + wv, -58, -8, -40); ctx.lineTo(-30, -40); ctx.quadraticCurveTo(-14 + wv, -58, -30, -74); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(18, -60); ctx.quadraticCurveTo(36 + wv, -46, 18, -24); ctx.lineTo(2, -24); ctx.quadraticCurveTo(16 + wv, -44, 2, -60); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.moveTo(-8, -78); ctx.lineTo(10, -84 + wv); ctx.lineTo(-8, -88); ctx.fill();
    ctx.font = '10px serif'; ctx.textAlign = 'center'; ctx.fillText('☠', 0, -82);
    ctx.restore();
  };

  window.RunEngines.trade = {
    label: 'Trade Voyage', icon: '⛵',
    goal: (d) => { const t = window.runTheme(d.id, 'trade'); return `You have ${DAYS} days to turn your gold into a fortune. Buy low, sell high, upgrade your ${t.land ? 'caravan' : 'ship'} and survive ${(t.raider || 'pirates').toLowerCase()} and ${t.hazard ? t.hazard[0].replace(/^\S+\s/, '').toLowerCase() + 's' : 'storms'}.`; },
    controls: ['Click a destination (or <kbd>1</kbd>–<kbd>6</kbd>) to travel', 'Buy and sell in the market below', 'Choose: fight, flee or pay raiders', '<kbd>R</kbd> retire once the target is met'],
    meta: (G) => [
      { k: 'gold', name: 'Investors', icon: '💰', desc: '+60 starting gold', base: 120, max: Infinity },
      { k: 'hold', name: 'Bigger Hold', icon: '📦', desc: '+5 cargo space', base: 180, max: Infinity },
      { k: 'hull', name: 'Oak Planking', icon: '🪵', desc: '+10 max hull', base: 150, max: Infinity },
      { k: 'cannons', name: 'Gun Deck', icon: '💣', desc: '+1 cannon every 2 levels', base: 200, max: Infinity }
    ],
    metaNames: (id) => (window.runTheme(id, 'trade').land ? { hull: 'Iron-shod Wheels', cannons: 'Hired Guards' } : {}),
    create: (host, o) => new Trade(host, o)
  };
})();
