(function () {
  'use strict';

  const DS = window.DS;

  // A pixel font of 5-row glyphs, drawn one game pixel at a time. The HUD is text over pixel
  // art, and smooth type over chunky art is what makes a screen look wrong, so
  // every HUD string is drawn from these glyphs and scaled by the same factor as
  // the scene: one glyph pixel is one game pixel.
  // Glyphs are variable width: three columns for most letters, four for A, B and
  // N, five for M and W. Three columns cannot tell A from H or M from N - the
  // difference is a single pixel, which at HUD size read as "CLINE HOME" and
  // "HINE" on the user's phone. The wide letters earn their extra columns because
  // they are the ones people read wrong.
  const G = {
    '0': ['###', '#.#', '#.#', '#.#', '###'], '1': ['.#.', '##.', '.#.', '.#.', '###'],
    '2': ['###', '..#', '###', '#..', '###'], '3': ['###', '..#', '.##', '..#', '###'],
    '4': ['#.#', '#.#', '###', '..#', '..#'], '5': ['###', '#..', '###', '..#', '###'],
    '6': ['###', '#..', '###', '#.#', '###'], '7': ['###', '..#', '..#', '.#.', '.#.'],
    '8': ['###', '#.#', '###', '#.#', '###'], '9': ['###', '#.#', '###', '..#', '###'],
    // A's crossbar sits one row lower than H's, so the two cannot be read for each
    // other even when the apex pixel is lost at HUD size.
    A: ['.##.', '#..#', '#..#', '####', '#..#'], B: ['###.', '#..#', '###.', '#..#', '###.'],
    C: ['.##', '#..', '#..', '#..', '.##'], D: ['##.', '#.#', '#.#', '#.#', '##.'],
    E: ['###', '#..', '##.', '#..', '###'], F: ['###', '#..', '##.', '#..', '#..'],
    G: ['.##', '#..', '#.#', '#.#', '.##'], H: ['#.#', '#.#', '###', '#.#', '#.#'],
    I: ['###', '.#.', '.#.', '.#.', '###'], J: ['..#', '..#', '..#', '#.#', '.#.'],
    K: ['#.#', '#.#', '##.', '#.#', '#.#'], L: ['#..', '#..', '#..', '#..', '###'],
    M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'], N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
    // O rounded into four columns: at three it was a D with the corners knocked off.
    O: ['.##.', '#..#', '#..#', '#..#', '.##.'], P: ['##.', '#.#', '##.', '#..', '#..'],
    Q: ['.#.', '#.#', '#.#', '##.', '.##'], R: ['##.', '#.#', '##.', '#.#', '#.#'],
    S: ['.##', '#..', '.#.', '..#', '##.'], T: ['###', '.#.', '.#.', '.#.', '.#.'],
    U: ['#.#', '#.#', '#.#', '#.#', '###'], V: ['#.#', '#.#', '#.#', '#.#', '.#.'],
    W: ['#...#', '#...#', '#.#.#', '##.##', '#...#'], X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
    Y: ['#.#', '#.#', '.#.', '.#.', '.#.'], Z: ['###', '..#', '.#.', '#..', '###'],
    ':': ['...', '.#.', '...', '.#.', '...'], '.': ['...', '...', '...', '...', '.#.'],
    ',': ['...', '...', '...', '.#.', '#..'], '/': ['..#', '..#', '.#.', '#..', '#..'],
    '-': ['...', '...', '###', '...', '...'], '+': ['...', '.#.', '###', '.#.', '...'],
    '%': ['#.#', '..#', '.#.', '#..', '#.#'], ' ': ['...', '...', '...', '...', '...'],
    '$': ['.#.', '##.', '.#.', '.##', '.#.'], 'x': ['...', '#.#', '.#.', '#.#', '...'],
    '!': ['.#.', '.#.', '.#.', '...', '.#.'], '?': ['##.', '..#', '.#.', '...', '.#.']
  };
  const ADV = 4;                                   // the width a plain glyph takes: 3 plus its gap

  function colourOf(el) {
    // The headless test page has no computed styles; colour is cosmetic there, so
    // the font still measures and draws instead of throwing.
    if (typeof getComputedStyle !== 'function') return '#ffffff';
    const c = getComputedStyle(el).color;
    return c || '#ffffff';
  }

  // Draws `text` into `el` as pixel glyphs. The element keeps its box; the canvas
  // inside it is one pixel per glyph pixel and scaled by `scale` screen pixels, so
  // it lands on the same grid as the art.
  function glyphOf(ch) { return G[ch.toUpperCase()] || G['?']; }
  function textWidth(str, gap) {
    let w = 0;
    for (let i = 0; i < str.length; i++) w += glyphOf(str[i])[0].length + (i < str.length - 1 ? gap : 0);
    return w;
  }
  // Breaks a line into the words that fit in maxChars, so a paragraph set in
  // pixel type wraps by word the way the same words would in any other font.
  // Measured in pixels, not characters: M and W are five columns wide, so
  // counting characters let a line of them run past the edge of its box.
  function wrap(str, maxChars, gap) {
    if (!maxChars) return [str];
    const budget = maxChars * ADV;
    if (textWidth(str, gap) <= budget) return [str];
    const lines = [];
    let line = '';
    str.split(/\s+/).forEach(function (word) {
      const next = line ? line + ' ' + word : word;
      if (line && textWidth(next, gap) > budget) { lines.push(line); line = word; }
      else line = next;
    });
    if (line) lines.push(line);
    return lines;
  }

  function px(el, text, scale, maxChars, tight) {
    if (!el) return;
    scale = scale || 5;
    const gap = tight ? 0 : 1;
    const str = String(text);
    const lines = wrap(str, maxChars, gap);
    // Width is per line, not per character: M and W are five columns wide and the
    // rest are three or four, so a fixed advance would either clip them or leave
    // ragged holes in the middle of words.
    const lineW = function (line) { return Math.max(1, textWidth(line, gap)); };
    const col = colourOf(el);
    const key = lines.join('\n') + (tight ? '|t' : '') + '|' + (maxChars || 0);
    if (el._pxText === key && el._pxColour === col && el._pxScale === scale) return;
    el._pxText = key; el._pxColour = col; el._pxScale = scale;
    // The glyphs are pixels, but the word stays in the DOM behind them: screen
    // readers and anything that reads textContent still find it.
    if (el.replaceChildren) el.replaceChildren(); else el.textContent = '';
    lines.forEach(function (line) {
      const cv = document.createElement('canvas');
      cv.style.imageRendering = 'pixelated';
      cv.style.display = 'block';
      const w = lineW(line), h = 5;
      // Drawn at the device resolution, not at one pixel per glyph pixel and left
      // for the compositor to stretch: a canvas scaled by a fractional amount
      // samples unevenly, which showed as hairlines through the glyphs and a
      // clipped bottom row on a 2x phone.
      const k = Math.max(1, Math.round(scale * Math.min(3, window.devicePixelRatio || 1)));
      cv.width = w * k; cv.height = h * k;
      cv.style.width = (w * scale) + 'px';
      cv.style.height = (h * scale) + 'px';
      const g = cv.getContext('2d');
      g.fillStyle = col;
      let cx = 0;
      for (let i = 0; i < line.length; i++) {
        const glyph = glyphOf(line[i]);
        for (let y = 0; y < 5; y++) {
          for (let x = 0; x < glyph[y].length; x++) {
            if (glyph[y][x] === '#') g.fillRect((cx + x) * k, y * k, k, k);
          }
        }
        cx += glyph[0].length + gap;
      }
      el.appendChild(cv);
    });
    const sr = document.createElement('span');
    sr.className = 'sr';
    sr.textContent = str;
    el.appendChild(sr);
  }
  DS.pxWrap = wrap;

  DS.px = px;
})();
