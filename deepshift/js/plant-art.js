(function () {
  'use strict';

  const DS = window.DS;
  const H = 84;                // height in CSS px, must match .plant-art in style.css

  function resize(canvas) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round((canvas.clientWidth || 300) * dpr)), h = Math.round(H * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return dpr;
  }

  // Goods in on the left, machine in the middle, goods out on the right. `t` is
  // plant time: it runs at the plant's own pace and stands still when it is idle.
  function draw(canvas, p, live, t) {
    const k = resize(canvas), ctx = canvas.getContext('2d'), w = canvas.width / k, mid = w / 2;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = '#0c0f14';
    ctx.fillRect(0, 0, w, H);
    ctx.fillStyle = '#151a21';
    for (let i = 0; i * 46 < w + 46; i++) {
      ctx.fillRect(i * 46 + 1, 2, 44, 20);
      ctx.fillRect(i * 46 - 22, 24, 44, 20);
    }
    belt(ctx, 0, mid - 34, t);
    belt(ctx, mid + 34, w, t);

    const ore = DS.ORES[Math.max(0, Math.min(4, (live.type || 1) - 1))];
    if (live.stock > 0.01) {
      for (let x = (t * 40) % 26 - 26; x < mid - 30; x += 26) if (x > -10) lump(ctx, x, 55, ore);
    }
    if (live.on) {
      for (let x = mid + 30 + (t * 40) % 34; x < w + 10; x += 34) {
        if (p === 0) ingot(ctx, x, 55, ore);
        else gear(ctx, x, 50, 9, t * 2, ore.base, ore.light);
      }
    }
    if (p === 0) furnace(ctx, mid, t, live.on);
    else press(ctx, mid, t, live.on);
  }

  function belt(ctx, x0, x1, t) {
    ctx.fillStyle = '#2b2f36';
    ctx.fillRect(x0, 62, x1 - x0, 7);
    ctx.fillStyle = '#4b515b';
    ctx.fillRect(x0, 62, x1 - x0, 1.5);
    ctx.fillStyle = '#14171c';
    for (let x = x0 + (t * 40) % 14; x < x1; x += 14) ctx.fillRect(x, 64, 2, 5);
    ctx.fillStyle = '#1d2127';
    for (let x = x0 + 12; x < x1; x += 40) ctx.fillRect(x, 69, 5, 15);
  }

  function lump(ctx, x, y, o) {
    ctx.fillStyle = o.base;
    ctx.beginPath();
    ctx.moveTo(x - 8, y + 7); ctx.lineTo(x - 6, y - 3); ctx.lineTo(x + 1, y - 7);
    ctx.lineTo(x + 8, y - 1); ctx.lineTo(x + 7, y + 7);
    ctx.fill();
    ctx.fillStyle = o.light;
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 3); ctx.lineTo(x + 1, y - 7); ctx.lineTo(x, y);
    ctx.fill();
  }

  function ingot(ctx, x, y, o) {
    ctx.fillStyle = o.base;
    ctx.beginPath();
    ctx.moveTo(x - 11, y + 7); ctx.lineTo(x - 7, y - 3); ctx.lineTo(x + 7, y - 3); ctx.lineTo(x + 11, y + 7);
    ctx.fill();
    ctx.fillStyle = o.light;
    ctx.fillRect(x - 7, y - 3, 14, 3);
  }

  function gear(ctx, x, y, r, a, color, light) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const at = a + i * 0.3927, d = i % 4 < 2 ? r * 1.2 : r * 0.88;
      if (i) ctx.lineTo(x + Math.cos(at) * d, y + Math.sin(at) * d);
      else ctx.moveTo(x + Math.cos(at) * d, y + Math.sin(at) * d);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.5, 0, 6.2832);
    ctx.fill();
    ctx.fillStyle = '#0c0f14';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.25, 0, 6.2832);
    ctx.fill();
  }

  function furnace(ctx, x, t, on) {
    ctx.fillStyle = '#3a4048';
    ctx.fillRect(x + 12, 0, 14, 24);
    ctx.fillStyle = '#4a515b';
    ctx.beginPath();
    ctx.moveTo(x - 38, 84); ctx.lineTo(x - 32, 24); ctx.lineTo(x + 32, 24); ctx.lineTo(x + 38, 84);
    ctx.fill();
    ctx.fillStyle = '#666e7a';
    ctx.fillRect(x - 34, 20, 68, 6);
    const flicker = on ? 0.75 + 0.25 * Math.sin(t * 19) * Math.sin(t * 7.3) : 0;
    ctx.fillStyle = '#120d0b';
    ctx.beginPath();
    ctx.arc(x, 58, 17, Math.PI, 6.2832);
    ctx.lineTo(x + 17, 78);
    ctx.lineTo(x - 17, 78);
    ctx.fill();
    if (!on) return;
    ctx.globalAlpha = flicker;
    ctx.fillStyle = '#d8401f';
    ctx.beginPath();
    ctx.arc(x, 62, 14, Math.PI, 6.2832);
    ctx.lineTo(x + 14, 78);
    ctx.lineTo(x - 14, 78);
    ctx.fill();
    ctx.fillStyle = '#ffc94d';
    ctx.beginPath();
    ctx.moveTo(x - 10, 78);
    ctx.lineTo(x - 5, 62 - Math.sin(t * 11) * 4);
    ctx.lineTo(x, 68);
    ctx.lineTo(x + 5, 60 + Math.sin(t * 13) * 4);
    ctx.lineTo(x + 10, 78);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function press(ctx, x, t, on) {
    const down = on ? Math.pow(Math.abs(Math.sin(t * 3)), 4) * 14 : 0;
    ctx.fillStyle = '#4a515b';
    ctx.fillRect(x - 36, 12, 9, 72);
    ctx.fillRect(x + 27, 12, 9, 72);
    ctx.fillRect(x - 38, 70, 76, 14);
    ctx.fillStyle = '#666e7a';
    ctx.fillRect(x - 38, 8, 76, 10);
    ctx.fillStyle = '#a7a5a3';
    ctx.fillRect(x - 5, 18, 10, 14 + down);
    ctx.fillStyle = '#b3261e';
    ctx.fillRect(x - 21, 30 + down, 42, 15);
    ctx.fillStyle = '#e0a62a';
    ctx.fillRect(x - 21, 42 + down, 42, 3);
    ctx.fillStyle = '#1d2127';
    ctx.fillRect(x - 21, 64, 42, 6);
  }

  DS.PlantArt = { draw: draw };
})();
