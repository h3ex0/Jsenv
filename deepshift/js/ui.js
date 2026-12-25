(function () {
  'use strict';

  const DS = window.DS, E = DS.ECON;
  const byId = function (id) { return document.getElementById(id); };
  const SCREENS = ['mine', 'company', 'talents', 'settings'];

  // Text on the screens is drawn from the same 3x5 glyphs as the HUD. el() only
  // records what the words are; pixelise() draws them once the node is in the
  // page, because the glyphs take the colour of whatever the node sits in.
  const PX_TAG = { h2: 3, h3: 3, b: 3, small: 2 };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) {
      n.classList.add('px');
      n.dataset.px = String(PX_TAG[tag] || 2);
      n.dataset.text = String(text);
      if (tag === 'p' || tag === 'div') n.dataset.wrap = '1';
    }
    return n;
  }
  // Cash the player is about to be paid, exactly as it will be paid. The HUD
  // abbreviates to three figures, which is fine for a running total and wrong for
  // a price: a row that says 1.58K and then pays 1536 has softened the number.
  function exactCash(n) {
    return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  // A button label is drawn from the same 3x5 glyphs as the HUD. Long labels drop
  // a step in scale so they still fit the box.
  function button(cls, text, onClick) {
    const b = el('button', cls);
    b.type = 'button';
    b.addEventListener('click', onClick);
    if (text) {
      const s = el('span', 'px'), k = text.length > 12 ? 3 : 4;
      s.dataset.px = String(k);
      s.dataset.text = text;        // pixelise() draws it once it is in the page
      b.appendChild(s);
      b.setAttribute('aria-label', text);
    }
    return b;
  }

  // Every screen is one scrolling column built from code. Screens are rebuilt
  // after a purchase or a finished day; live numbers are written in refresh().
  class Ui {
    // actions: start, haul, end, resume, bought, peaceful, wipe
    constructor(econ, actions) {
      this.econ = econ;
      this.actions = actions;
      this.tab = 'mine';
      this.before = 'mine';      // where the settings were opened from
      this.wiping = false;
      this.picking = -1;      // the plot waiting for a building, -1 for none
      this.inspecting = -1;   // the built plot being looked at, -1 for none
      this.buys = [];            // [button, offer, currency] of the visible screen
      this.plants = [];
      this.tabs = {};
      ['mine', 'company', 'talents'].forEach((name) => {
        const b = byId('tab-' + name);
        b.appendChild(DS.png(name, 24));
        const lbl = el('span', 'px');
        lbl.dataset.px = '3';
        lbl.dataset.text = name;
        b.appendChild(lbl);
        this.tabLabels = this.tabLabels || {};
        this.tabLabels[name] = lbl;
        b.addEventListener('click', () => this.show(name));
        this.tabs[name] = b;
      });
      // The top bar is the same header on every screen: the two numbers are pixel
      // type like the mine's, not smooth text in a game that has none.
      this.statCash = byId('hud-cash');
      this.statResearch = byId('hud-research');
      const top = byId('top');
      if (top) {
        (function walk(n) {
          const kids = n.children || [];
          for (let i = 0; i < kids.length; i++) {
            const c = kids[i];
            if (c.dataset && c.dataset.text !== undefined) DS.px(c, c.dataset.text, Number(c.dataset.px) || 2);
            walk(c);
          }
        })(top);
      }
      [this.statCash, this.statResearch].forEach((n) => {
        if (!n) return;
        n.classList.add('px');
        n.dataset.px = '3';
      });
      const gear = byId('b-settings');
      gear.appendChild(DS.icon('settings', 24));
      gear.addEventListener('click', () => this.show(this.tab === 'settings' ? this.before : 'settings'));
      this.haulBtn = byId('b-haul');
      this.endBtn = byId('b-end');
      // The label sits in its own span so the icon beside it survives a redraw.
      const dress = (btn, icon) => {
        btn.textContent = '';
        btn.classList.remove('px');
        btn.appendChild(DS.png(icon, 32));
        const lbl = el('span', 'px');
        lbl.dataset.px = '3';
        btn.appendChild(lbl);
        return lbl;
      };
      this.haulLabel = dress(this.haulBtn, 'send-cart');
      this.endLabel = dress(this.endBtn, 'climb-home');
      this.haulBtn.addEventListener('click', () => (this.paused ? actions.resume() : actions.haul()));
      this.endBtn.addEventListener('click', actions.end);
      this.bar = byId('bar');
      this.card = byId('card');
    }

    show(name) {
      if (name === 'settings' && this.tab !== 'settings') this.before = this.tab;
      this.tab = name;
      document.body.dataset.tab = name;
      this.wiping = false;
      SCREENS.forEach((s) => { byId('s-' + s).hidden = s !== name; });
      Object.keys(this.tabs).forEach((s) => {
        DS.flag(this.tabs[s], 'on', s === name);
        const lbl = this.tabLabels && this.tabLabels[s];
        if (lbl) { lbl._pxColour = null; DS.px(lbl, s, 3); }
        this.tabs[s].setAttribute('aria-current', s === name ? 'page' : 'false');
      });
      this.build();
      this.actions.shown(name);
    }

    build() {
      this.buys = [];
      this.plants = [];
      if (this.tab === 'mine') this.buildCard();
      if (this.tab === 'company') this.buildCompany();
      if (this.tab === 'talents') this.buildTalents();
      if (this.tab === 'settings') this.buildSettings();
      this.pixelise();
      // Once more after layout: at build time the columns have no width yet, and
      // a line wrapped against a guessed width runs off the edge on a real phone.
      if (window.requestAnimationFrame) window.requestAnimationFrame(() => this.pixelise());
      this.refresh(0);
    }

    // Draws every word on the open screen in pixel type, wrapping the ones that
    // are allowed to wrap to the width they actually have.
    pixelise() {
      const self = this;
      const roots = [byId('s-' + this.tab)];
      if (this.tab === 'mine') roots.push(this.card);   // the card is its own screen
      (function walk(node) {
        const kids = node.children || [];
        for (let i = 0; i < kids.length; i++) {
          const n = kids[i];
          if (n.classList && n.classList.contains('px') && n.dataset.text !== undefined) self.draw(n, n.dataset.text);
          walk(n);
        }
      })({ children: roots.filter(Boolean) });
    }

    draw(n, text) {
      const k = Number(n.dataset.px) || 2;
      const tight = k <= 2;
      let chars = 0;
      if (n.dataset.wrap) {
        // The element's own width is the column it sits in, so measure that first;
        // the old 24 px of slack came off a column that is already the real one and
        // broke lines a word early.
        const room = (n.clientWidth || (n.parentNode && n.parentNode.clientWidth) || 360) - 8;
        chars = Math.max(8, Math.floor(room / (4 * k)));
      }
      DS.px(n, text, k, chars, tight);
    }

    // ---- Mine: the card between two shifts --------------------------------

    buildCard() {
      const s = this.econ.s, last = s.last, card = this.card;
      card.hidden = this.running;
      this.bar.hidden = !this.running;
      if (this.running) return;
      card.replaceChildren();
      if (last) {
        // No quota and no day: the trip reports what came up and what it cost.
        card.appendChild(el('h2', last.net > 0 ? 'good' : 'bad', 'Trip home'));
        card.appendChild(el('p', '', 'Haul ' + DS.fmt(last.value) + ', fuel ' + DS.fmt(last.fuel) +
          ', net ' + DS.fmt(last.net) + ', ' + last.depth + ' m deep, +' + DS.fmt(last.research) + ' research.'));
        if (last.opened) card.appendChild(el('p', 'good', last.opened + ' level is open.'));
      } else {
        card.appendChild(el('h2', '', 'Welcome to the mine'));
        card.appendChild(el('p', '', 'Drive with the arrows and dig with DIG - or drag on the rock, which does both. ' +
          'The cart fills with ore; send it up, and climb home when the trip is done.'));
      }
      card.appendChild(this.ladder());
      // The ore is his, and he can turn it into cash without the plants. Stated
      // with the number it actually pays, not a promise: raw ore is worth three
      // times its own price this way, and refining is still worth five.
      const oreUnits = this.econ.s.ore.reduce(function (a, b) { return a + b; }, 0);
      const oreCash = Math.floor(this.econ.oreCash());
      if (oreUnits >= 1 && oreCash > 0) {
        card.appendChild(el('p', 'dim', 'Ore in the yard: ' + DS.fmt(Math.round(oreUnits)) +
          '. Sold raw it is ' + exactCash(oreCash) + ' cash; the refinery makes more of it.'));
        card.appendChild(button('', 'Sell the ore', this.actions.sellOre));
      }
      card.appendChild(button('primary', last ? 'Go back down' : 'Go down', this.actions.start));
    }

    ladder() {
      const box = el('div', 'ladder'), level = this.econ.s.level;
      E.LEVELS.forEach(function (name, i) {
        const step = el('span', i < level ? 'on' : i === level ? 'next' : '', name);
        step.style.borderTopColor = i < level ? DS.ORES[Math.min(4, i)].base : '';
        box.appendChild(step);
      });
      const wrap = el('div');
      wrap.appendChild(box);
      if (level < E.LEVELS.length) {
        wrap.appendChild(el('p', 'dim', E.LEVELS[level] + ' opens when you reach ' + this.econ.floorDepth() * DS.M_PER_ROW +
          ' m.'));
      }
      return wrap;
    }

    // ---- Purchases --------------------------------------------------------

    // One line of a list: icon, what it is, what it changes, what it pays, buy.
    row(icon, name, change, offer, currency, why, buy, cls) {
      const row = el('div', 'row ' + (cls || '')), text = el('div', 'text');
      row.appendChild(DS.icon(icon, 32));
      const nameLine = el('b', '', name);
      nameLine.dataset.wrap = '1';        // the longest name still has to fit the column
      text.appendChild(nameLine);
      // The change line is a sentence too, and on the talents screen it is long
      // enough to run under the buy button: wrap it against the real column.
      const changeLine = el('span', 'change', change);
      changeLine.dataset.wrap = '1';
      text.appendChild(changeLine);
      // What the row says about payback, in words and straight off the forecast.
      // A decimal there ("3.8") claimed a precision this model does not have; the
      // nearest shift is the honest figure, and it is computed, never asserted.
      const WORD = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
      const shiftsWord = (n) => {
        if (!(n < 9.95)) return 'more than ten shifts';
        const k = Math.max(1, Math.round(n));
        return 'about ' + WORD[k] + (k === 1 ? ' shift' : ' shifts');
      };
      const pays = shiftsWord(offer.shifts);
      // A talent is paid for in research and a module in cash, so the same number
      // means two different things: what a module earns back, and how much digging
      // a talent's research costs. Say which one the row is showing.
      const research = currency === 'research';
      const whyLine = el('span', 'dim', !offer.parent ? why
        : offer.open ? 'about +' + DS.fmt(offer.gain) + ' cash a trip, ' +
            (research ? pays + ' of digging to afford' : 'pays back in ' + pays)
          : offer.shifts === Infinity ? why
            : research ? 'Opens at ' + shiftsWord(E.OPEN_AT * 4) + ' of digging, now ' + pays
              : 'Opens when it pays back in ' + shiftsWord(E.OPEN_AT) + ', now ' + pays);
      whyLine.dataset.wrap = '1';     // it is a sentence, not a label
      text.appendChild(whyLine);
      row.appendChild(text);
      const b = button('buy ' + currency, '', () => { if (buy()) this.actions.bought(); });
      const cost = el('span', 'px');
      const k = offer.open ? 3 : 2;   // the word LOCKED has to fit the column
      cost.dataset.px = String(k);
      cost.dataset.text = offer.open ? DS.fmt(offer.cost) : 'Locked';
      b.appendChild(cost);
      if (offer.open) b.appendChild(el('small', '', currency));
      b.setAttribute('aria-label', 'Buy ' + name + ' for ' + DS.fmt(offer.cost) + ' ' + currency);
      row.appendChild(b);
      this.buys.push([b, offer, currency]);
      return row;
    }

    // ---- Company ----------------------------------------------------------

    // The yard: twelve plots. Tap an empty one to build, tap a building to look
    // at it. Nothing is dragged: a thumb taps twice and it is done.
    plantIndex(b) {
      const plants = this.econ.s.buildings.filter(function (x) {
        return x.type === 'refinery' || x.type === 'workshop';
      });
      return plants.indexOf(b);
    }

    buildYard(root) {
      const e = this.econ, s = e.s;
      root.appendChild(el('h2', '', 'Yard'));
      root.appendChild(el('p', 'dim', s.buildings.length + ' of 12 plots used. Tap an empty plot to build.'));
      // Power and fuel are the two things that can stop the yard without a word,
      // so they are stated here, not only in the shift HUD.
      const cut = e.powerCut(), dry = e.dry();
      const pwr = el('p', 'sysline' + (cut ? ' weak' : ''),
        'Power ' + DS.fmt(e.draw()) + ' of ' + DS.fmt(e.power()) + (cut ? ' - plants stopped' : ''));
      const fuel = el('p', 'sysline' + (dry ? ' weak' : ''),
        'Fuel ' + DS.fmt(Math.floor(e.fuelNow())) + ' in the tank' + (dry ? ' - the drill cannot cut' : ''));
      root.appendChild(pwr);
      root.appendChild(fuel);
      const grid = el('div', 'yard');
      for (let i = 0; i < 12; i++) {
        const b = s.buildings.filter(function (x) { return x.plot === i; })[0];
        const cell = el('button', 'plot' + (b ? ' taken' : '') + (this.picking === i ? ' picking' : '') +
          (this.inspecting === i ? ' looking' : ''));
        cell.type = 'button';
        if (b) {
          const art = el('canvas', 'plot-art');
          art.width = art.height = 56;
          art.setAttribute('aria-hidden', 'true');
          const g = art.getContext('2d');
          g.scale(56 / DS.TILE, 56 / DS.TILE);
          DS.YardArt.building(g, b.type, 0, 0);
          cell.appendChild(art);
          cell.appendChild(el('span', 'glyph', E.BUILD_TYPES[b.type].name));
          if (b.left > 0) {
            cell.appendChild(el('span', 'sub', Math.ceil(b.left) + 's'));
          } else if (b.type === 'refinery' || b.type === 'workshop') {
            cell.appendChild(el('span', 'sub', s.plants[this.plantIndex(b)].length + '/' + E.MAX_SLOTS));
          }
        } else {
          cell.appendChild(el('span', 'glyph', '+'));
        }
        const plot = i;
        cell.addEventListener('click', () => {
          // An empty plot offers a building; a built one answers for itself.
          this.picking = b ? -1 : (this.picking === plot ? -1 : plot);
          this.inspecting = b ? (this.inspecting === plot ? -1 : plot) : -1;
          this.build();
        });
        grid.appendChild(cell);
      }
      root.appendChild(grid);

      // What the building on this plot is for, and what it is doing about it right
      // now. The yard used to be twelve names: a player could own a coal yard and
      // never learn that it was the thing keeping the drill fed.
      if (this.inspecting >= 0) {
        const plot = this.inspecting;
        const b = s.buildings.filter(function (x) { return x.plot === plot; })[0];
        if (b) {
          const def = E.BUILD_TYPES[b.type];
          let doing = '';
          if (b.type === 'refinery' || b.type === 'workshop') {
            const plant = b.type === 'refinery' ? 0 : 1, lv = e.live(plant);
            doing = lv.on
              ? 'Running: ' + DS.fmt(lv.inRate) + ' a second in, ' + DS.fmt(lv.outRate) + ' out.'
              : lv.stock > 0
                ? 'Stopped with ' + DS.fmt(Math.round(lv.stock)) + ' waiting in front of it.'
                : 'Nothing in front of it yet.';
          } else if (b.type === 'storage') {
            doing = 'Your cart holds ' + DS.fmt(e.effect('cart') + e.storageBonus()) + ' ore.';
          } else if (b.type === 'office') {
            doing = 'You make ' + DS.fmt(e.researchPerShift()) + ' research a shift.';
          } else if (b.type === 'windmill') {
            doing = 'The yard draws ' + DS.fmt(e.draw()) + ' of ' + DS.fmt(e.power()) + '.';
          } else if (b.type === 'coal') {
            doing = 'The tank is at ' + DS.fmt(Math.floor(e.fuelNow())) + '.';
          }
          const box = el('section', 'picker');
          box.appendChild(el('h3', '', def.name));
          box.appendChild(el('p', 'dim', def.what + ' ' + doing));
          if (b.left > 0) box.appendChild(el('p', 'dim', Math.ceil(b.left) + ' s until it is finished.'));
          if (b.type !== 'refinery' && b.type !== 'workshop') {
            box.appendChild(el('p', 'dim', 'Taking it down pays back ' +
              Math.floor(def.cost * 0.5) + ' cash.'));
            const down = button('plain', 'Take it down', () => {
              this.inspecting = -1;
              this.actions.demolish(b.plot);
            });
            box.appendChild(down);
          }
          root.appendChild(box);
        }
      }

      // Work in progress: what is going up, how long is left, and what the
      // coins would take off the clock. Cash finishes it, time finishes it free.
      const going = s.buildings.filter(function (b) { return b.left > 0; });
      if (going.length) {
        const box = el('section', 'picker');
        box.appendChild(el('h3', '', 'Under construction'));
        going.forEach((b) => {
          const cost = e.rushCost(b.plot);
          const row = el('button', 'pickrow' + (s.cash >= cost ? '' : ' off'));
          row.type = 'button';
          row.disabled = s.cash < cost;
          row.appendChild(el('b', '', E.BUILD_TYPES[b.type].name));
          row.appendChild(el('span', 'dim', Math.ceil(b.left) + ' s left'));
          row.appendChild(el('span', 'cost', 'Finish ' + cost + ' cash'));
          row.addEventListener('click', () => { this.actions.rush(b.plot); });
          box.appendChild(row);
        });
        root.appendChild(box);
      }

      if (this.picking >= 0) {
        const plot = this.picking;
        const box = el('section', 'picker');
        box.appendChild(el('h3', '', 'Plot ' + (plot + 1) + ': what goes here?'));
        Object.keys(E.BUILD_TYPES).forEach((type) => {
          const def = E.BUILD_TYPES[type], cost = e.buildingCost(type), afford = s.cash >= cost;
          const row = el('button', 'pickrow' + (afford ? '' : ' off'));
          row.type = 'button';
          row.disabled = !afford;
          row.appendChild(el('b', '', def.name));
          row.appendChild(el('span', 'dim', def.what));
          row.appendChild(el('span', 'cost', cost + ' cash'));
          row.addEventListener('click', () => {
            this.picking = -1;
            this.actions.build(type, plot);
          });
          box.appendChild(row);
        });
        root.appendChild(box);
      }
    }

    buildCompany() {
      const root = byId('s-company'), e = this.econ;
      root.replaceChildren();
      this.nightLine = el('p', 'night');
      this.nightLine.classList.add('px');
      this.nightLine.dataset.px = '2';
      this.nightLine.dataset.wrap = '1';
      root.appendChild(this.nightLine);
      this.buildYard(root);
      E.PLANTS.forEach((def, p) => {
        const box = el('section', 'plant'), slots = e.s.plants[p], n = e.plant(p);
        const head = el('div', 'head');
        head.appendChild(el('h2', '', def.name));
        head.appendChild(el('span', 'dim', slots.length + ' of ' + E.MAX_SLOTS + ' slots'));
        box.appendChild(head);
        const art = el('canvas', 'plant-art');
        art.setAttribute('aria-hidden', 'true');
        box.appendChild(art);

        const live = el('div', 'live'), cell = {};
        [['in', 'In ' + def.input], ['out', 'Out ' + def.output], ['rate', 'A second'], ['value', 'Value a second']]
          .forEach(function (c) {
            const d = el('div');
            d.appendChild(el('span', 'dim', c[1]));
            const v = d.appendChild(el('b', '', '0'));
            v.dataset.px = '3';
            cell[c[0]] = v;
            live.appendChild(d);
          });
        box.appendChild(live);
        box.appendChild(el('p', 'dim', 'Set up for ' + n.batch.toFixed(1) + ' per batch, ' + n.cycles.toFixed(2) + ' batches a second, ' +
          n.yield.toFixed(1) + ' ' + def.output + ' from each.'));

        const idle = 'No gain yet: this plant already works through the whole yard';
        slots.forEach((m, i) => {
          box.appendChild(this.row(m.type, E.MODULES[m.type].name + ' ' + m.level, this.change(p, m.type),
            e.moduleOffer(p, i), 'cash', idle, () => e.buyModule(p, i)));
        });
        if (slots.length < E.MAX_SLOTS) {
          box.appendChild(el('h3', '', 'Slot ' + (slots.length + 1) + ': choose a module'));
          Object.keys(E.MODULES).forEach((type) => {
            box.appendChild(this.row(type, 'New ' + E.MODULES[type].name.toLowerCase(), this.change(p, type),
              e.slotOffer(p, type), 'cash', idle, () => e.buySlot(p, type)));
          });
        }
        root.appendChild(box);
        this.plants.push({ art: art, cell: cell, t: 0 });
      });
    }

    change(p, type) {
      const a = this.econ.plant(p), b = this.econ.plant(p, type);
      if (type === 'batch') return a.batch.toFixed(1) + ' to ' + b.batch.toFixed(1) + ' per batch';
      if (type === 'speed') return a.cycles.toFixed(2) + ' to ' + b.cycles.toFixed(2) + ' batches/s';
      return a.yield.toFixed(1) + ' to ' + b.yield.toFixed(1) + ' ' + E.PLANTS[p].output + ' each';
    }

    // ---- Talents ----------------------------------------------------------

    buildTalents() {
      const root = byId('s-talents'), e = this.econ;
      root.replaceChildren();
      root.appendChild(el('p', 'dim', 'Research comes from depth alone: one point for every 10 m of your deepest trip' +
        (e.officeResearch() ? ', and ' + DS.fmt(e.officeResearch()) + ' more for each office in the yard' : '') +
        '. Talents are permanent and have no last level.'));
      const add = (parent, depth) => {
        E.TALENTS.filter(function (t) { return t.parent === parent; }).forEach((t) => {
          const level = e.s.talents[t.id];
          // One precision everywhere: two decimals below ten, whole numbers at ten
          // and above, so 1.00 to 1.20x and 10 to 14 read as the same kind of figure.
          // One precision everywhere, by kind: things you count (a cart's load, a
          // depth in metres) are whole numbers, things that multiply or flow are
          // two decimals. So 10 to 14 ore per load, 0 to 6 m deeper, 1.00 to 1.20x.
          const whole = t.id === 'cart' || t.id === 'deep';
          const show = function (l) {
            const v = t.id === 'deep' ? e.startRow(l) * DS.M_PER_ROW : e.effect(t.id, l);
            return v.toFixed(whole ? 0 : 2);
          };
          const up = t.parent && E.TALENTS.find(function (x) { return x.id === t.parent; }).name;
          const why = t.parent && !e.s.talents[t.parent] ? 'Needs ' + up + ' first'
            : t.id === 'deep' ? 'No gain yet: open the next level of the mine first'
              : 'No gain yet: the cart is no longer what holds you up';
          const row = this.row(t.id, t.name + (level ? ' ' + level : ''), show(level) + ' to ' + show(level + 1) + t.unit +
              (t.id === 'cart' || t.id === 'haul' ? ', and +2% ore from every tile' : ''),
            e.talentOffer(t.id), 'research', why, function () { return e.buyTalent(t.id); }, 'node d' + depth);
          root.appendChild(row);
          add(t.id, depth + 1);
        });
      };
      add(null, 0);
    }

    // ---- Settings ---------------------------------------------------------

    buildSettings() {
      const root = byId('s-settings'), s = this.econ.s;
      root.replaceChildren();
      root.appendChild(el('h2', '', 'Settings'));
      const line = el('div', 'row wide'), text = el('div', 'text');
      text.appendChild(el('b', '', 'The mine'));
      text.appendChild(el('span', 'dim', 'No clock and no target: a trip ends when you climb home, ' +
        'and it pays for its own fuel.'));
      line.appendChild(text);
      root.appendChild(line);

      const wipe = el('div', 'row wide'), what = el('div', 'text');
      what.appendChild(el('b', '', 'Reset progress'));
      what.appendChild(el('span', 'dim', this.wiping ? 'This erases the company, the talents and every trip you have made.' : 'Start again from the beginning.'));
      wipe.appendChild(what);
      if (!this.wiping) {
        wipe.appendChild(button('buy danger', 'Reset', () => { this.wiping = true; this.buildSettings(); }));
        root.appendChild(wipe);
      } else {
        root.appendChild(wipe);
        const pair = el('div', 'pair');
        pair.appendChild(button('plain', 'Keep playing', () => { this.wiping = false; this.buildSettings(); }));
        pair.appendChild(button('danger', 'Erase everything', () => this.actions.wipe()));
        root.appendChild(pair);
      }
      root.appendChild(el('p', 'dim', 'Deep Shift 1.0, save version ' + E.VERSION + '. The game saves by itself every five seconds, on this device only.'));

      // The web build lives inside Realm Hub, so it carries a way back out.
      const hub = el('div', 'row wide'), hubText = el('div', 'text');
      hubText.appendChild(el('b', '', 'Realm Hub'));
      hubText.appendChild(el('span', 'dim', 'The other worlds on this site.'));
      hub.appendChild(hubText);
      hub.appendChild(button('plain', 'Worlds', () => { window.location.href = '../index.html'; }));
      root.appendChild(hub);
      this.pixelise();     // the settings screen rebuilds itself without build()
      root.appendChild(button('plain', 'Back', () => this.show(this.before)));
    }

    // ---- Live numbers -----------------------------------------------------

    refresh(dt) {
      const s = this.econ.s;
      if (this.statCash) DS.put(this.statCash, DS.fmt(s.cash));
      if (this.statResearch) DS.put(this.statResearch, DS.fmt(s.research));
      for (let i = 0; i < this.buys.length; i++) {
        const b = this.buys[i], off = !(b[1].open && s[b[2]] >= b[1].cost);
        if (b[0].disabled !== off) b[0].disabled = off;
      }
      if (this.tab === 'mine' && this.running) {
        const full = this.shift.load() >= this.shift.capacity - 0.05;
        const away = this.shift.cartState !== 'yard';
        DS.put(this.haulLabel, this.paused ? 'Resume' : this.shift.cartState === 'loading' ? 'Loading the cart'
          : this.shift.cartState === 'down' ? 'Cart going down'
          : this.shift.cartState === 'up' ? 'Cart coming up'
          : full ? 'Send cart' : 'Send cart');
        DS.flag(this.haulBtn, 'alert', full && !this.paused);
        const idle = !this.paused && (away || this.shift.load() < 0.01);
        if (this.haulBtn.disabled !== idle) this.haulBtn.disabled = idle;
        // The way home is always there. The quota only changes what it says.
        if (this.endBtn.hidden) this.endBtn.hidden = false;
        DS.put(this.endLabel, 'Climb home');
      }
      if (this.tab !== 'company') return;
      DS.put(this.nightLine, s.night > 0 ? 'The plants work for ' + Math.ceil(s.night) + ' s. What is left then goes to a contract smelter for 60% of its worth.'
        : this.running ? 'The plants start when you come home.' : 'No ore banked yet. A trip fills the plants.');
      for (let p = 0; p < this.plants.length; p++) {
        const view = this.plants[p], live = this.econ.live(p);
        if (live.on) view.t += dt * Math.min(4, 0.6 + live.plant.cycles);
        DS.put(view.cell.in, DS.fmt(live.stock));
        DS.put(view.cell.out, DS.fmt(p ? this.econ.made : E.sum(s.ingots)));
        DS.put(view.cell.rate, live.outRate.toFixed(2));
        DS.put(view.cell.value, DS.fmt(live.value));
        // A plant with real art shows it; one without keeps the code drawing.
        const img = DS.YardArt.iconFor(p === 0 ? 'refinery' : 'workshop');
        if (img) {
          const cv = view.art, g = cv.getContext('2d');
          g.clearRect(0, 0, cv.width, cv.height);
          const k = Math.min(cv.width / img.width, cv.height / img.height);
          const w = img.width * k, h = img.height * k;
          g.drawImage(img, (cv.width - w) / 2, cv.height - h, w, h);
        } else {
          DS.PlantArt.draw(view.art, p, live, view.t);
        }
      }
    }
  }

  DS.Ui = Ui;
})();
