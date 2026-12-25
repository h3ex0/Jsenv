(function () {
  'use strict';

  const DS = window.DS;
  const T = DS.TILE;
  const FLOOR = (DS.START_ROW + 1) * T, CEILING = DS.CHAMBER_TOP * T;
  const X = DS.LIFT_X, WHEEL_Y = CEILING + 26;

  // Everything in the mine that is neither rock nor digger: the lift with its
  // cable, the crew beside it, and the gate over a sealed level. World units.
  function draw(ctx, digger, grid, left, width, crew, pose, shift) {
    if (grid.floor < DS.ROWS) seal(ctx, grid.floor * T, left, width);
    if (pose[DS.POSE.Y] < 1400) {
      for (let i = 0; i < Math.min(6, crew); i++) miner(ctx, i, digger.ticks);
      lift(ctx, digger, pose);
    }
    if (shift) cart(ctx, shift);
    if (digger.path) cable(ctx, digger, pose);
  }

  function lift(ctx, digger, pose) {
    // Frame
    ctx.fillStyle = '#3d2c1c';
    ctx.fillRect(X - 37, CEILING + 6, 8, FLOOR - CEILING - 6);
    ctx.fillRect(X + 29, CEILING + 6, 8, FLOOR - CEILING - 6);
    ctx.fillRect(X - 42, CEILING + 6, 84, 10);
    ctx.fillStyle = '#6b4f30';
    ctx.fillRect(X - 37, CEILING + 16, 2.5, FLOOR - CEILING - 16);
    ctx.fillRect(X + 29, CEILING + 16, 2.5, FLOOR - CEILING - 16);
    ctx.fillRect(X - 42, CEILING + 6, 84, 2.5);

    // Cage on its rope
    ctx.strokeStyle = '#8f8a84';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(X + 9, WHEEL_Y);
    ctx.lineTo(X + 9, CEILING + 48);
    ctx.stroke();
    ctx.fillStyle = '#17191d';
    ctx.fillRect(X - 25, CEILING + 48, 50, 56);
    ctx.fillStyle = '#6e5c3c';
    ctx.fillRect(X - 27, CEILING + 46, 54, 5);
    ctx.fillRect(X - 27, CEILING + 101, 54, 5);
    ctx.strokeStyle = '#4c3f28';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = -2; i <= 2; i++) {
      ctx.moveTo(X + i * 11, CEILING + 51);
      ctx.lineTo(X + i * 11, CEILING + 101);
    }
    ctx.stroke();

    // Wheel, turning with the winch
    const a = digger.path ? pose[DS.POSE.Y] * 0.1 : 0;
    ctx.strokeStyle = '#6e5c3c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(X, WHEEL_Y, 10, 0, 6.2832);
    ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const cs = Math.cos(a + i * 1.047) * 9, sn = Math.sin(a + i * 1.047) * 9;
      ctx.moveTo(X - cs, WHEEL_Y - sn);
      ctx.lineTo(X + cs, WHEEL_Y + sn);
    }
    ctx.stroke();

    // Signal lamp
    ctx.fillStyle = digger.path ? '#ff5a3c' : '#a3271b';
    ctx.beginPath();
    ctx.arc(X + 36, CEILING + 24, 4.5, 0, 6.2832);
    ctx.fill();
  }

  // The winch rope runs up the way the digger will take.
  function cable(ctx, digger, pose) {
    ctx.strokeStyle = '#9a948c';
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pose[DS.POSE.X], pose[DS.POSE.Y] - 66);
    for (let i = digger.pathAt + 1; i < digger.path.length; i++) {
      const at = digger.path[i], r = Math.floor(at / DS.COLS);
      ctx.lineTo((at - r * DS.COLS + 0.5) * T, (r + 0.35) * T);
    }
    ctx.lineTo(X, WHEEL_Y + 10);
    ctx.stroke();
  }

  // The cart: a hopper on two wheels riding the shaft, loaded while it waits at
  // the machine. What it carries is drawn as a fill, so capacity is visible.
  function cart(ctx, shift) {
    // The cart runs on the ground he dug, so it is drawn where it actually is; the
    // timbered shaft and its guide line belong to the lift and are only drawn there.
    const y = shift.cartY, x = shift.cartX || X, w = 34, h = 26;
    const onLift = Math.abs(x - X) < 10;
    if (onLift && y > FLOOR - 8) shaft(ctx, y + 20);
    if (onLift) {
      ctx.strokeStyle = '#6b6f74';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, WHEEL_Y + 10);
      ctx.lineTo(x, y - h / 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#4d5560';
    ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctx.fillStyle = '#2f3742';
    ctx.fillRect(x - w / 2 + 2, y - h / 2 + 2, w - 4, h - 8);
    const load = shift.cartState === 'up' || shift.cartState === 'loading'
      ? DS.ECON.sum(shift.carry) : 0;
    const fill = Math.min(1, load / Math.max(1, shift.capacity));
    if (fill > 0.02) {
      ctx.fillStyle = '#c8703a';
      ctx.fillRect(x - w / 2 + 3, y + h / 2 - 4 - (h - 10) * fill, w - 6, (h - 10) * fill);
    }
    ctx.fillStyle = '#8a8f96';
    ctx.fillRect(x - w / 2, y - h / 2, w, 3);
    ctx.fillStyle = '#22282f';
    ctx.beginPath(); ctx.arc(x - w / 4, y + h / 2, 4.5, 0, 6.2832); ctx.fill();
    ctx.beginPath(); ctx.arc(x + w / 4, y + h / 2, 4.5, 0, 6.2832); ctx.fill();
  }

  // Below the chamber the cart rides a timbered shaft: open black between two
  // guides, ties every few metres. Without it the cart reads as a box crossing
  // solid rock, which is not what a mine looks like.
  function shaft(ctx, bottom) {
    const len = bottom - FLOOR + 8;
    ctx.fillStyle = '#0a0b0e';
    ctx.fillRect(X - 16, FLOOR - 8, 32, len);
    ctx.fillStyle = '#3d2c1c';
    ctx.fillRect(X - 19, FLOOR - 8, 4, len);
    ctx.fillRect(X + 15, FLOOR - 8, 4, len);
    ctx.fillStyle = '#6b4f30';
    ctx.fillRect(X - 19, FLOOR - 8, 1.5, len);
    ctx.fillRect(X + 15, FLOOR - 8, 1.5, len);
    for (let t = FLOOR + 26; t < bottom - 6; t += 44) {
      ctx.fillStyle = '#3d2c1c';
      ctx.fillRect(X - 19, t, 38, 4);
      ctx.fillStyle = '#6b4f30';
      ctx.fillRect(X - 19, t, 38, 1.4);
    }
  }

  function miner(ctx, i, ticks) {
    const x = (i % 2 ? 13.6 + i * 0.32 : 8.4 + i * 0.36) * T, dir = i % 2 ? 1 : -1;
    const swing = Math.sin(ticks * 0.11 + i * 1.7);
    ctx.save();
    ctx.translate(x, FLOOR);
    ctx.scale(dir, 1);
    ctx.fillStyle = '#2c3440';
    ctx.fillRect(-5, -13, 4, 13);
    ctx.fillRect(1, -13, 4, 13);
    ctx.fillStyle = '#9c2f22';
    ctx.fillRect(-6, -28, 12, 16);
    ctx.fillStyle = '#caa07a';
    ctx.fillRect(-3.5, -36, 8, 8);
    ctx.fillStyle = '#7b8792';
    ctx.beginPath();
    ctx.arc(0, -35, 6.5, Math.PI, 6.2832);
    ctx.lineTo(8.5, -34);
    ctx.lineTo(-6.5, -34);
    ctx.fill();
    ctx.fillStyle = '#fff3cf';
    ctx.fillRect(4.5, -39, 3, 3);
    // Pick
    ctx.translate(3, -23);
    ctx.rotate(-0.5 + swing * 0.6);
    ctx.strokeStyle = '#7a5a34';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-3, 0);
    ctx.lineTo(17, 0);
    ctx.stroke();
    ctx.strokeStyle = '#a7a5a3';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(14, -8);
    ctx.quadraticCurveTo(20, 0, 14, 8);
    ctx.stroke();
    ctx.restore();
  }

  // Steel plates over the first row of a level that is not open yet.
  function seal(ctx, y, left, width) {
    ctx.fillStyle = 'rgba(4,5,9,0.45)';
    ctx.fillRect(left - 2, y, width + 4, 2000);
    const c0 = Math.floor(left / T), c1 = Math.floor((left + width) / T);
    for (let c = c0; c <= c1; c++) {
      const x = c * T;
      ctx.fillStyle = '#3b3f47';
      ctx.fillRect(x, y + 3, T, 17);
      ctx.fillStyle = '#626873';
      ctx.fillRect(x, y + 3, T, 2);
      ctx.fillStyle = '#a3271b';
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const sx = x + 10 + i * 24;
        ctx.moveTo(sx, y + 17);
        ctx.lineTo(sx + 9, y + 7);
        ctx.lineTo(sx + 17, y + 7);
        ctx.lineTo(sx + 8, y + 17);
      }
      ctx.fill();
      ctx.fillStyle = '#17191d';
      ctx.fillRect(x - 1, y + 3, 2, 17);
    }
  }

  DS.LiftArt = { draw: draw };
})();
