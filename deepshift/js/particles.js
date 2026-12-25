(function () {
  'use strict';

  const DS = window.DS;
  const T = DS.TILE, STEP = DS.STEP;
  const CAPACITY = 320;
  const DUST = 0, SPARK = 1, DEBRIS = 2, ORE_CHUNK = 3, FLASH = 4;

  class Particle {
    constructor() {
      this.type = DUST;
      this.x = 0; this.y = 0;
      this.px = 0; this.py = 0;
      this.vx = 0; this.vy = 0;
      this.life = 0; this.max = 1;
      this.size = 1;
      this.rot = 0; this.prot = 0; this.vr = 0;
      this.color = '#fff'; this.edge = '#fff';
    }
  }

  class Particles {
    constructor() {
      // Pool rule: every particle is created here. Live ones occupy [0, count);
      // killing one swaps it with the last live one. When full, spawns are dropped.
      this.pool = new Array(CAPACITY);
      for (let i = 0; i < CAPACITY; i++) this.pool[i] = new Particle();
      this.count = 0;
      this.rng = new DS.Rng(1);
    }

    reset(seed) {
      this.count = 0;
      this.rng.seed(seed ^ 0x5bd1e995);
    }

    spawn(type, x, y, vx, vy, life, size, color, edge) {
      if (this.count === CAPACITY) return;
      const p = this.pool[this.count++];
      p.type = type;
      p.x = p.px = x;
      p.y = p.py = y;
      p.vx = vx; p.vy = vy;
      p.life = p.max = life;
      p.size = size;
      p.rot = p.prot = this.rng.range(0, 6.28);
      p.vr = this.rng.range(-12, 12);
      p.color = color; p.edge = edge;
    }

    // Dust hangs: a longer life and a slower fall, so the cloud is still there
    // a second after the blow instead of snapping out of existence.
    dust(x, y, vx, vy, size, color) {
      this.spawn(DUST, x, y, vx, vy, this.rng.range(2.0, 3.0), size, color, color);
    }

    // The instant the teeth meet the face: a bright disc that is gone in a
    // tenth of a second. Drawn additively, so it reads as the bit striking.
    flash(x, y, size, color) {
      this.spawn(FLASH, x, y, 0, 0, this.rng.range(0.07, 0.12), size, color, color);
    }

    // Bucket teeth meeting rock. `angle` points away from the rock face.
    bite(x, y, angle, hard, rock, ore) {
      const g = this.rng;
      const sparks = 4 + hard * 3;
      for (let i = 0; i < sparks; i++) {
        const a = angle + g.range(-1.1, 1.1), s = g.range(140, 330 + hard * 35);
        this.spawn(SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s,
          g.range(0.14, 0.36), g.range(1.2, 2.4), i % 3 ? '#ffc65c' : '#fff3cf', '');
      }
      // Rock falls: small chips dropping away from the teeth, not a spray.
      // They are thrown in the rock's own colours, which is why they were
      // invisible: brown chips on brown rock at the same value. Two of them now
      // carry a hot colour and every one keeps its dark edge, so the movement at
      // the face reads before the colour of it does.
      for (let i = 0; i < 12; i++) {
        const hot = i % 6 === 0;
        this.spawn(DEBRIS, x, y, g.range(-40, 40), g.range(20, 210),
          g.range(0.7, 1.35), g.range(2.2, 5.2),
          hot ? '#ffd98a' : (i % 3 ? rock.light : rock.base), rock.dark);
      }
      for (let i = 0; i < 5; i++) {
        const a = angle + g.range(-1.2, 1.2), s = g.range(20, 80);
        this.dust(x, y, Math.cos(a) * s, Math.sin(a) * s, g.range(6, 11), rock.light);
      }
      if (ore) {
        const o = DS.ORES[Math.max(0, Math.min(4, ore - 1))];
        // Ore sprays: up and out from the seam, and two heavier lumps that come
        // away slowly and tumble further, so it reads as a vein giving way.
        for (let i = 0; i < 7; i++) {
          const a = angle + g.range(-0.7, 0.7), s = g.range(150, 330);
          this.spawn(ORE_CHUNK, x, y, Math.cos(a) * s, Math.sin(a) * s - g.range(120, 260),
            g.range(1.0, 1.7), g.range(3.5, 6.5), o.base, o.light);
        }
        for (let i = 0; i < 2; i++) {
          const a = angle + g.range(-0.4, 0.4);
          this.spawn(ORE_CHUNK, x, y, Math.cos(a) * g.range(70, 130), -g.range(150, 240),
            g.range(1.4, 2.0), g.range(9, 13), o.base, o.light);
        }
      }
    }

    // Grit and dust trickling off a tile that is about to go. `side` as in Grid.hit.
    crumble(c, r, side, rock) {
      const g = this.rng;
      const above = side >= 2;
      const x = above ? c * T + g.range(6, T - 6) : side === 0 ? c * T - 3 : (c + 1) * T + 3;
      const y = above ? r * T - 3 : r * T + g.range(4, T * 0.6);
      const out = above ? g.range(-1, 1) : side === 0 ? -1 : 1;
      this.spawn(DEBRIS, x, y, out * g.range(5, 40), above ? g.range(-110, -40) : g.range(0, 40),
        g.range(0.4, 0.8), g.range(1.5, 3.2), rock.light, rock.base);
      this.dust(x, y, out * g.range(4, 26), above ? -20 : g.range(60, 150), g.range(4, 7), rock.light);
    }

    // A whole tile letting go. (x, y) is its top-left corner.
    shatter(x, y, rock, ore) {
      const g = this.rng;
      for (let i = 0; i < 18; i++) {
        this.spawn(DEBRIS, x + g.range(12, T - 12), y + g.range(12, T - 12),
          g.range(-150, 150), g.range(-230, 20), g.range(0.7, 1.6), g.range(3, 8),
          i % 2 ? rock.base : rock.light, rock.dark);
      }
      for (let i = 0; i < 10; i++) {
        this.dust(x + g.range(10, T - 10), y + g.range(20, T - 6),
          g.range(-60, 60), g.range(-50, 10), g.range(10, 19), rock.light);
      }
      this.flash(x, y, ore ? 34 : 24, ore ? DS.ORES[Math.max(0, Math.min(4, ore - 1))].light : '#fff4d6');
      if (ore) {
        const o = DS.ORES[Math.max(0, Math.min(4, ore - 1))];
        // The cell comes out as one piece: a lump of its own ore, big enough to
        // read as the thing that was in the rock, thrown clear and tumbling.
        this.spawn(ORE_CHUNK, x + T / 2, y + T / 2,
          g.range(-90, 90), g.range(-260, -170), g.range(1.6, 2.0), g.range(13, 17),
          o.base, o.light);
        // Chips around it, so the lump breaks out of something rather than
        // appearing on its own.
        for (let i = 0; i < 9; i++) {
          this.spawn(ORE_CHUNK, x + g.range(18, T - 18), y + g.range(18, T - 18),
            g.range(-130, 130), g.range(-300, -90), g.range(1.1, 1.7), g.range(4, 8),
            o.base, o.light);
        }
      }
    }

    step(grid) {
      let i = 0;
      while (i < this.count) {
        const p = this.pool[i];
        p.life -= STEP;
        if (p.life <= 0) {
          this.count--;
          this.pool[i] = this.pool[this.count];
          this.pool[this.count] = p;
          continue;
        }
        p.px = p.x; p.py = p.y; p.prot = p.rot;
        if (p.type === FLASH) { i++; continue; }   // a flash hangs where it struck
        if (p.type === DUST) {
          p.vx *= 0.985;
          p.vy = p.vy * 0.982 - 0.22;
          p.x += p.vx * STEP;
          p.y += p.vy * STEP;
        } else {
          p.vy += (p.type === SPARK ? 520 : 950) * STEP;
          collide(p, grid);
        }
        i++;
      }
    }

    // Dust and solid chunks: drawn under the darkness overlay so they are lit by the lamp.
    drawChunks(ctx, alpha, top, bottom) {
      for (let i = 0; i < this.count; i++) {
        const p = this.pool[i];
        if (p.type === SPARK || p.y < top - 20 || p.y > bottom + 20) continue;
        const x = DS.lerp(p.px, p.x, alpha), y = DS.lerp(p.py, p.y, alpha);
        const f = p.life / p.max;
        ctx.fillStyle = p.color;
        if (p.type === DUST) {
          ctx.globalAlpha = 0.34 * f;
          ctx.beginPath();
          ctx.arc(x, y, p.size * (1.7 - 0.9 * f), 0, 6.2832);
          ctx.fill();
          continue;
        }
        ctx.globalAlpha = 1;
        const s = p.size * Math.min(1, f * 4);   // shrink away over the last quarter
        const rot = DS.lerp(p.prot, p.rot, alpha);
        const cs = Math.cos(rot) * s, sn = Math.sin(rot) * s;
        ctx.beginPath();
        ctx.moveTo(x + cs, y + sn);
        ctx.lineTo(x - sn * 0.8, y + cs * 0.8);
        ctx.lineTo(x - cs * 0.9, y - sn * 0.9);
        ctx.lineTo(x + sn * 0.7, y - cs * 0.7);
        ctx.closePath();
        ctx.fill();
        if (s > 1.6) {
          ctx.fillStyle = p.edge;
          ctx.beginPath();
          ctx.moveTo(x + cs, y + sn);
          ctx.lineTo(x - sn * 0.8, y + cs * 0.8);
          ctx.lineTo(x, y);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    // Sparks: drawn over the darkness, additively, because they emit light.
    drawSparks(ctx, alpha) {
      ctx.lineCap = 'round';
      for (let i = 0; i < this.count; i++) {
        const p = this.pool[i];
        const x = DS.lerp(p.px, p.x, alpha), y = DS.lerp(p.py, p.y, alpha);
        if (p.type === FLASH) {
          const f = p.life / p.max;
          ctx.globalAlpha = 0.85 * f;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(x, y, p.size * (1.4 - 0.5 * f), 0, 6.2832);
          ctx.fill();
          ctx.globalAlpha = 0.5 * f;
          ctx.beginPath();
          ctx.arc(x, y, p.size * 0.55, 0, 6.2832);
          ctx.fill();
          continue;
        }
        if (p.type !== SPARK) continue;
        ctx.globalAlpha = Math.min(1, p.life / p.max * 1.6);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - p.vx * 0.035, y - p.vy * 0.035);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  function collide(p, grid) {
    const nx = p.x + p.vx * STEP, ny = p.y + p.vy * STEP;
    const c = Math.floor(p.x / T), r = Math.floor(p.y / T);
    // Particles born inside a tile being bitten fly out of it unhindered.
    if (grid.isSolid(c, r)) {
      p.x = nx; p.y = ny;
      p.rot += p.vr * STEP;
      return;
    }
    if (grid.isSolid(Math.floor(nx / T), r)) p.vx *= -0.35;
    else p.x = nx;

    // Must stay above 0, or a resting particle would count as inside the floor.
    const reach = p.size * 0.6;
    const below = Math.floor((ny + reach) / T);
    if (p.vy > 0 && grid.isSolid(Math.floor(p.x / T), below)) {
      p.y = below * T - reach;
      p.vy = p.vy > 60 ? p.vy * -0.36 : 0;
      p.vx *= 0.72;
      p.vr = p.vx * 0.12;
    } else if (p.vy < 0 && grid.isSolid(Math.floor(p.x / T), Math.floor(ny / T))) {
      p.vy *= -0.2;
    } else {
      p.y = ny;
    }
    p.rot += p.vr * STEP;
  }

  DS.Particles = Particles;
})();
