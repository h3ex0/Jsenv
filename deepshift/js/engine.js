(function () {
  'use strict';

  const DS = window.DS;
  const STEP = DS.STEP;
  const MAX_FRAME = 0.1;   // a stall slows the game down instead of spiralling

  // Real time goes into an accumulator and is spent in whole STEPs, so the
  // simulation is identical at 30, 60 or 120 Hz. The remainder becomes the
  // render interpolation factor.
  class Engine {
    constructor(step, render) {
      this.step = step;
      this.render = render;
      this.acc = 0;
      this.last = -1;
      this.fps = 60;
      this.manual = false;   // true while the review hook owns the clock
      this.tick = this.tick.bind(this);
    }

    start() { requestAnimationFrame(this.tick); }

    tick(now) {
      requestAnimationFrame(this.tick);
      const dt = this.last < 0 ? 0 : Math.max(0, (now - this.last) / 1000);
      this.last = now;
      if (dt > 0 && dt < 1) this.fps += (1 / dt - this.fps) * 0.05;
      if (this.manual) return;

      this.acc += Math.min(dt, MAX_FRAME);
      while (this.acc >= STEP) {
        this.step();
        this.acc -= STEP;
      }
      this.render(this.acc / STEP);
    }

    pause() {
      this.manual = true;
      this.acc = 0;
    }

    resume() { this.manual = false; }

    advance(n) {
      this.pause();
      for (let i = 0; i < n; i++) this.step();
      this.render(1);
    }
  }

  DS.Engine = Engine;
})();
