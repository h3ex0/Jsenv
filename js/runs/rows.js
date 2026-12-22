/* The clicker look: one counter card, one focal press target, and a rail of rows.
 *
 * Four clickers share this so they read as one family, and each passes its own palette so they stay
 * distinguishable: Sparkforge cool near-black and amber, Coin & Cask warm, Kiln earth and fire, Mycelium green.
 *
 * The rules this file enforces, because they are easy to break one draw call at a time:
 * - figures are monospaced, so a number that grows does not shove its neighbours around;
 * - the bright accent means "you can act on this" and nothing else - owned rows are green, locked rows are grey,
 *   and only an affordable row is amber;
 * - ink on amber is dark, never white;
 * - a row that cannot be afforded yet carries a thin bar of how close it is, and its order never changes. */
(function () {
  'use strict';
  const MONO = '"SF Mono", ui-monospace, Menlo, Consolas, "Liberation Mono", monospace';

  const PAL = {
    sparkforge: { wash: 'rgba(6,10,17,.86)', accent: '#f5b53d', ink: '#1a1205', text: '#e6edf5', dim: '#8fa3b8', owned: '#4ade80', rail: 'rgba(10,16,24,.82)', line: 'rgba(148,163,184,.22)' },
    coincask: { wash: 'rgba(24,14,7,.84)', accent: '#f2b25c', ink: '#20130a', text: '#f7e9d7', dim: '#b79a7d', owned: '#86efac', rail: 'rgba(28,17,9,.82)', line: 'rgba(215,180,140,.22)' },
    kiln: { wash: 'rgba(20,12,7,.86)', accent: '#ff8a3d', ink: '#1d0f05', text: '#f6e6d6', dim: '#b99a86', owned: '#a3e635', rail: 'rgba(24,14,8,.84)', line: 'rgba(214,160,120,.22)' },
    mycel: { wash: 'rgba(5,15,10,.86)', accent: '#7ee0a5', ink: '#04140b', text: '#e4f6ec', dim: '#8fb9a3', owned: '#a7f3d0', rail: 'rgba(7,22,14,.84)', line: 'rgba(140,200,165,.22)' }
  };

  function pal(name) { return PAL[name] || PAL.sparkforge; }

  function round(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }

  /** A figure in a monospaced face: same width per digit, so the row never jitters as the number grows. */
  function num(ctx, text, x, y, size, color, align, weight) {
    ctx.font = (weight || 800) + ' ' + size + 'px ' + MONO;
    ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  }

  /** A small rounded chip; returns its width so callers can lay out a row of them. */
  function chip(ctx, text, x, y, size, color, bg) {
    ctx.font = '800 ' + size + 'px ' + MONO;
    const w = ctx.measureText(text).width + size * 1.3, hh = size * 1.9;
    ctx.fillStyle = bg || 'rgba(255,255,255,.07)';
    round(ctx, x, y - hh / 2, w, hh, hh / 2); ctx.fill();
    ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + size * 0.65, y);
    return w;
  }

  /** The counter card: the number second in the hierarchy, under the press target. */
  function counter(ctx, o) {
    const p = o.p;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.04)';
    round(ctx, o.x, o.y, o.w, o.h, 12); ctx.fill();
    ctx.strokeStyle = p.line; ctx.lineWidth = 1; ctx.stroke();
    const cx = o.x + o.w / 2;
    const hasProg = o.prog != null;
    num(ctx, o.value, cx, o.y + o.h * 0.28, o.size || 34, p.text, 'center');
    ctx.font = '800 11px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = p.dim; ctx.fillText(o.unit, cx, o.y + o.h * 0.28 + (o.size || 34) * 0.60);
    const sizes = o.chips.map((c) => { ctx.font = '800 12px ' + MONO; return ctx.measureText(c.t).width + 12 * 1.3 + 10; });
    const total = sizes.reduce((a, b) => a + b, 0);
    let x = cx - total / 2;
    const chipY = o.y + (hasProg ? o.h * 0.60 : o.h * 0.70);
    o.chips.forEach((c, i) => { chip(ctx, c.t, x, chipY, 12, c.hot ? p.ink : p.dim, c.hot ? p.accent : 'rgba(255,255,255,.06)'); x += sizes[i]; });
    if (hasProg) {
      const bx = o.x + 12, bw = o.w - 24, by = o.y + o.h - 26;
      ctx.fillStyle = 'rgba(255,255,255,.10)'; round(ctx, bx, by, bw, 6, 3); ctx.fill();
      ctx.fillStyle = p.accent; round(ctx, bx, by, Math.max(2, bw * Math.min(1, o.prog)), 6, 3); ctx.fill();
      if (o.note) {
        ctx.font = '700 11px system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillStyle = p.dim; ctx.fillText(o.note, bx, o.y + o.h - 10);
      }
    }
    ctx.restore();
  }

  /**
   * One rung of a ladder.
   * o: { name, sub, state: 'owned'|'open'|'locked', price, unlock, prog, icon }
   */
  function row(ctx, h, x, y, w, hh, o) {
    const p = o.p;
    const owned = o.state === 'owned', open = o.state === 'open', locked = o.state === 'locked';
    const can = open && o.prog >= 1;
    ctx.save();
    ctx.fillStyle = owned ? 'rgba(74,222,128,.10)' : can ? 'rgba(255,255,255,.06)' : 'rgba(255,255,255,.035)';
    round(ctx, x, y, w, hh, 10); ctx.fill();
    if (can) { ctx.strokeStyle = p.accent; ctx.lineWidth = 1.6; round(ctx, x, y, w, hh, 10); ctx.stroke(); }
    // the accent bar says what the row is, and only an actionable row is bright
    ctx.fillStyle = owned ? p.owned : can ? p.accent : 'rgba(255,255,255,.10)';
    round(ctx, x, y + hh * 0.16, 3, hh * 0.68, 2); ctx.fill();
    const nameC = owned ? p.owned : locked ? p.dim : p.text;
    const sz = Math.max(11, Math.min(15, hh * 0.34));
    if (o.icon) window.RunIcons.draw(ctx, o.icon, x + 22, y + hh * 0.36, sz * 1.15, nameC, 2.2);
    ctx.font = '800 ' + sz + 'px system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = nameC; ctx.fillText(o.name, x + 36, y + hh * 0.36);
    ctx.font = '700 ' + Math.max(9, sz * 0.78) + 'px system-ui';
    ctx.fillStyle = p.dim; ctx.fillText(o.sub, x + 36, y + hh * 0.74);
    const rx = x + w - 12;
    if (owned) {
      ctx.font = '800 11px system-ui'; const t = 'OWNED';
      const tw = ctx.measureText(t).width + 16;
      ctx.fillStyle = 'rgba(74,222,128,.16)'; round(ctx, rx - tw, y + hh * 0.28, tw, hh * 0.44, hh * 0.22); ctx.fill();
      ctx.fillStyle = p.owned; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(t, rx - tw / 2, y + hh * 0.51);
    } else if (locked) {
      ctx.font = '800 ' + Math.max(9, sz * 0.8) + 'px system-ui';
      ctx.fillStyle = p.dim; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText('unlocks at ' + o.unlock, rx, y + hh * 0.52);
    } else {
      // price: dark ink on amber when it can be taken, plain when it cannot
      const txt = o.price;
      ctx.font = '800 ' + Math.max(11, sz) + 'px ' + MONO;
      const tw = ctx.measureText(txt).width + 18;
      if (can) {
        ctx.fillStyle = p.accent; round(ctx, rx - tw, y + hh * 0.22, tw, hh * 0.42, hh * 0.21); ctx.fill();
        ctx.fillStyle = p.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(txt, rx - tw / 2, y + hh * 0.44);
      } else {
        ctx.fillStyle = p.dim; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText(txt, rx, y + hh * 0.44);
        // how close this row is, as a thin bar under the price
        const bw = Math.min(70, w * 0.26);
        ctx.fillStyle = 'rgba(255,255,255,.12)'; round(ctx, rx - bw, y + hh * 0.66, bw, 3, 1.5); ctx.fill();
        ctx.fillStyle = p.accent; round(ctx, rx - bw, y + hh * 0.66, Math.max(2, bw * Math.max(0, Math.min(1, o.prog))), 3, 1.5); ctx.fill();
      }
    }
    ctx.restore();
  }

  /** The HTML twin of row(), for the toolbar under the field. */
  function card(o) {
    const can = o.state === 'open' && o.prog >= 1;
    const cls = 'tb-card row' + (o.state === 'owned' ? ' owned' : can ? ' can' : o.state === 'locked' ? ' locked' : '');
    const right = o.state === 'owned' ? '<span class="r-price">OWNED</span>'
      : o.state === 'locked' ? '<span class="r-price">unlocks at ' + o.unlock + '</span>'
        : '<span class="r-price">' + o.price + '</span>';
    const bar = o.state === 'open' && !can ? '<i class="r-prog"><i style="width:' + Math.round(Math.min(1, o.prog) * 100) + '%"></i></i>' : '';
    return `<button class="${cls}" data-tool="${o.id}"${o.hidden ? ' hidden' : ''}>
      <span class="r-name">${o.icon || ''} ${o.name}</span><span class="r-sub">${o.sub}</span>${right}${bar}</button>`;
  }

  /* The counter card and the play area are shared furniture, so their footprint is stated once here.
     CARD is the card's own rect (it never moves); PLAY is the field left of the rail, which is the room a
     target actually has. A target must clear the card's bottom edge plus GAP, and sit centred in PLAY, at
     every width - that is the rule the layout sweep checks. */
  const CARD = { x: 14, y: 66, h: 108, bottom: 174, gap: 14 };
  function playW(W, wide) { return wide ? W * 0.58 : W; }
  function targetTop() { return CARD.bottom + CARD.gap; }
  /** Vertical placement of a target of height h: below the card, then centred in what is left. */
  function targetY(H, h) {
    const top = targetTop(), avail = Math.max(h, H - 8 - top);
    return Math.round(top + (avail - h) / 2);
  }
  /** The largest a target may be and still clear the card at this height. */
  function targetFit(H, want) { return Math.min(want, Math.max(40, H - 8 - targetTop())); }

  window.RunUI = { pal: pal, num: num, chip: chip, counter: counter, row: row, card: card, MONO: MONO,
    CARD: CARD, playW: playW, targetTop: targetTop, targetY: targetY, targetFit: targetFit };
})();
