(function () {
  'use strict';

  const DS = window.DS;

  // On-screen controls for the browser build. The machine has always been driven
  // by dragging, which a mouse does and a thumb mostly does not: on a phone the
  // drag competes with the page and there is no keyboard to fall back on. These
  // buttons write the same three signals the drag writes - steer, hold and the
  // aim - so a thumb, a stylus or a mouse all drive the rig the same way.
  function TouchPad(pit, input) {
    this.input = input;
    this.state = { left: false, right: false, down: false, up: false, dig: false };

    const root = document.createElement('div');
    root.id = 'pad';
    root.innerHTML =
      '<div class="pad-cross">' +
        '<button type="button" class="pd up" data-k="up" aria-label="Aim the bit up">&#9650;</button>' +
        '<button type="button" class="pd left" data-k="left" aria-label="Drive left">&#9664;</button>' +
        '<button type="button" class="pd down" data-k="down" aria-label="Aim the bit down">&#9660;</button>' +
        '<button type="button" class="pd right" data-k="right" aria-label="Drive right">&#9654;</button>' +
      '</div>' +
      '<button type="button" class="pd dig" data-k="dig" aria-label="Dig">DIG</button>';
    pit.appendChild(root);
    this.root = root;

    const press = (k, on) => {
      if (this.state[k] === on) return;
      this.state[k] = on;
      const b = root.querySelector('[data-k="' + k + '"]');
      if (b) b.classList.toggle('on', on);
      this.apply();
    };

    root.querySelectorAll('[data-k]').forEach((b) => {
      const k = b.dataset.k;
      const down = (e) => {
        // The pad lives inside the pit, and the pit's own drag handler would read
        // this press as a drag from a standstill - hold on, steer zero - and take
        // the buttons' signals away. The pad owns its presses and stops them here.
        e.preventDefault(); e.stopPropagation();
        try { b.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
        press(k, true);
      };
      const up = (e) => { e.preventDefault(); e.stopPropagation(); press(k, false); };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('lostpointercapture', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });

    // A pointer released anywhere ends every press: a thumb sliding off a button
    // must not leave the machine driving into a wall.
    const releaseAll = () => { ['left', 'right', 'down', 'up', 'dig'].forEach((k) => press(k, false)); };
    root.addEventListener('pointermove', (e) => e.stopPropagation());
    window.addEventListener('pointerup', releaseAll);
    window.addEventListener('pointercancel', releaseAll);
    window.addEventListener('blur', releaseAll);

    // The keyboard, for a desktop with no hand on the mouse. Without this the arrow
    // keys scroll the page instead, which reads as the mine sliding upwards when you
    // press up - the machine itself never moves.
    const KEYS = {
      ArrowLeft: 'left', KeyA: 'left',
      ArrowRight: 'right', KeyD: 'right',
      ArrowDown: 'down', KeyS: 'down',
      ArrowUp: 'up', KeyW: 'up',
      Space: 'dig'
    };
    const typing = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    const onKey = (e, on) => {
      const k = KEYS[e.code];
      if (!k || e.ctrlKey || e.metaKey || e.altKey) return;
      if (typing(document.activeElement)) return;
      e.preventDefault();     // arrows drive the rig; they must not scroll the page
      press(k, on);
    };
    window.addEventListener('keydown', (e) => { if (KEYS[e.code]) e.preventDefault(); if (!e.repeat) onKey(e, true); });
    window.addEventListener('keyup', (e) => onKey(e, false));
    window.addEventListener('blur', releaseAll);
  }

  TouchPad.prototype.apply = function () {
    const s = this.state;
    const steer = (s.right ? 1 : 0) - (s.left ? 1 : 0);
    const hold = s.dig || s.left || s.right || s.down || s.up;
    this.input.set(steer, hold, s.down, s.up);
  };

  DS.TouchPad = TouchPad;
})();
