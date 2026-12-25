(function () {
  'use strict';

  const DS = window.DS;
  const DEAD = 12, FULL = 60;      // CSS px of drag for zero and full throttle
  const AIM_DOWN = 28;

  // Events only write these fields; the simulation reads them once per fixed step.
  class Input {
    constructor(el) {
      this.hold = false;
      this.steer = 0;              // -1..1
      this.aimDown = false;
      this.aimUp = false;
      this.onFirstUse = null;
      this.pointer = null;
      this.ox = 0; this.oy = 0;

      el.addEventListener('pointerdown', (e) => {
        if (this.pointer !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
        this.pointer = e.pointerId;
        // Synthetic events used by automated tests have no capturable pointer.
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
        this.ox = e.clientX;
        this.oy = e.clientY;
        this.set(0, true, false);
        e.preventDefault();
      });
      el.addEventListener('pointermove', (e) => {
        if (e.pointerId === this.pointer) this.drag(e.clientX, e.clientY);
      });
      const end = (e) => { if (e.pointerId === this.pointer) this.release(); };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('lostpointercapture', end);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      window.addEventListener('blur', () => this.release());
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); });
    }

    drag(x, y) {
      // The anchor trails the finger so reversing responds at once after a long drag.
      this.ox = DS.clamp(this.ox, x - FULL, x + FULL);
      this.oy = DS.clamp(this.oy, y - FULL, y);
      const dx = x - this.ox, dy = y - this.oy, ax = Math.abs(dx);
      const down = dy > AIM_DOWN && dy > ax * 1.2;
      // Drag up to put the bit in the roof. It is his to aim, not the game's.
      const up = -dy > AIM_DOWN && -dy > ax * 1.2;
      const power = down || up || ax < DEAD ? 0 : 0.25 + 0.75 * (ax - DEAD) / (FULL - DEAD);
      this.set(dx < 0 ? -power : power, true, down, up);
    }

    set(steer, hold, aimDown, aimUp) {
      this.steer = steer;
      this.hold = hold;
      this.aimDown = aimDown;
      this.aimUp = !!aimUp;
      if (hold && this.onFirstUse) {
        this.onFirstUse();
        this.onFirstUse = null;
      }
    }

    release() {
      this.pointer = null;
      this.set(0, false, false);
    }
  }

  DS.Input = Input;
})();
