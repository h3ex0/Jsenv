(function () {
  'use strict';

  const DS = window.DS;
  const T = DS.TILE, STEP = DS.STEP;

  const HALF_W = 36, HEIGHT = 70;             // collision box; (x, y) is bottom centre
  const SCALE = HALF_W / 27;                  // art units to world units, the rig is drawn 52 wide
  const EDGE = 6;                             // rock left standing at the sides of the mine
  const MIN_X = EDGE + HALF_W, MAX_X = DS.COLS * T - MIN_X;
  const MAX_SPEED = 170, ACCEL = 460, BRAKE = 700;
  const GRAVITY = 1500, MAX_FALL = 700;
  const CLIMB_SPEED = 95;      // pixels a second hauling itself up one cell
  const REACH = 14;                           // max gap to a wall the arm can bite
  const HOLD_DELAY = 0.14;                    // so the start of a drag is not a dig
  const TOOTH = 18;                           // bucket pivot to teeth
  const MAX_PITCH = 0.035, MAX_HEAVE = 7;   // about two degrees: the machine stays level

  // Pose channels. The whole visible pose lives in flat arrays so it can be
  // copied, sprung and interpolated without allocating.
  // X, Y and TREAD are world units, all other lengths are art units (see SCALE).
  // Arm channels are relative to (x, y) with +x meaning "forward".
  const P = {
    X: 0, Y: 1, PITCH: 2, HEAVE: 3, SWAY: 4, SLEW: 5,
    TIP_X: 6, TIP_Y: 7, BUCKET: 8, TREAD: 9, LOAD: 10, WHEEL: 11, COUNT: 16
  };
  const WHEELS = 5;
  const WHEEL_X = new Float64Array([-13, -6.5, 0, 6.5, 13]);

  const WINCH = 720, WINCH_ACC = 1500;        // hauling up to the lift

  const NONE = -1, WINDUP = 0, STRIKE = 1, BITE = 2, RECOVER = 3;
  const PHASE_NAMES = ['windup', 'strike', 'bite', 'recover'];
  const FRONT = 0, DOWN = 1, UP = 2;

  // 5 + 4 + 3 + 4 = 16 steps per stroke at stroke 1, contact on step 9, so a
  // tile that needs n hits breaks after 9 + 16 * (n - 1) steps. The pace factor
  // in stepDig stretches all four phases together on harder rock.
  const PHASE_TIME = new Float64Array([5 * STEP, 4 * STEP, 3 * STEP, 4 * STEP]);

  // Arm keys [tipX, tipY, bucketAngle] at the end of each phase.
  // A drill, not a hammer. The bit never leaves the rock: each stroke draws the
  // arm back a few units, feeds it into the face, rolls the teeth through the
  // cut and draws back again, so the tip stays inside the hole it is making.
  // The travel that matters is forward, into the face; the vertical swing is
  // small on purpose, because a tip that rises and falls is a pickaxe.
  const KEYS = [
    new Float64Array([26, -30, -0.5,   34, -26, 0.5,     40, -24, 1.1,     30, -28, 0.4]),
    new Float64Array([26, -30, 0.9,    31, -14, 1.6,     33, -6, 2.2,      28, -24, 1.5]),
    // Reaching up: the bit presses into the roof and stays there, rolling.
    new Float64Array([15, -58, -1.5,   12, -70, -2.3,    12, -74, -2.8,    16, -60, -1.9])
  ];
  // Body targets per phase: pitch and sway are "forward positive", heave is down positive.
  // The springs only get part of the way there in a phase this short.
  // A rig that is boring leans on the bit: it does not rear back and drop onto
  // the rock, so the lean and the heave stay small and the push is forward.
  const LEAN = new Float64Array([-0.06, 0.12, 0.06, 0]);
  const PUSH = new Float64Array([-3, 7, 3, 0]);
  const SINK = new Float64Array([0.6, 0.2, 0.4, 0]);

  const EASE_DRIVE = DS.blend(10), EASE_ACC = DS.blend(14), EASE_LOAD = DS.blend(12);

  class Digger {
    constructor() {
      this.pose = new Float64Array(P.COUNT);
      this.prev = new Float64Array(P.COUNT);
      this.vel = new Float64Array(P.COUNT);
      this.shown = new Float64Array(P.COUNT);   // interpolated, written by the renderer
      this.from = new Float64Array(3);          // arm pose when the current phase began
      this.queue = new Int32Array(48);          // tiles opened by one blow, see spill()
      this.onBreak = null;                      // called with (col, row, ore) for every opened tile
      this.load = 0;                            // how full the cart is, for the art
      this.loadOre = 0;
      this.setStats(1, 1);
      this.reset();
    }

    // Two separate stats. Speed sets how fast the bit turns, so it sets the
    // stroke rate; power is what the blow can break, so it sets the damage each
    // contact lands. A bit that is too soft for the stratum still bites, but it
    // takes so many blows that the rig shudders and the HUD says what to buy.
    // The economy's fuel tank, handed in by the shift.
    setTank(econ) { this.tank = econ || null; }
    setStats(power, speed) {
      this.power = Math.max(0.1, power || 1);
      this.speed = Math.max(0.1, speed || 1);
      this.stroke = this.speed;   // no cap: a faster bit is faster, full stop
      this.force = this.power;
    }

    reset() {
      this.climb = 0;
      this.x = (DS.START_COL + 0.5) * T;
      this.y = (DS.START_ROW + 1) * T;
      this.startY = this.y;
      this.vx = 0; this.vy = 0;
      this.drive = 0;
      this.acc = 0;
      this.face = 1;
      this.grounded = true;
      this.held = 0;
      this.ticks = 0;

      this.phase = NONE;
      this.phaseT = 0;
      this.mode = FRONT;            // mode, col, row: current target
      this.col = 0; this.row = 0;
      this.hasTarget = false;
      this.digReach = 0;
      this.carry = 0;               // force left over from the last broken tile
      this.path = null;             // tiles still to travel while on the winch
      this.pathAt = 0;
      this.speed = 0;

      const p = this.pose;
      p.fill(0);
      p[P.X] = this.x;
      p[P.Y] = this.y;
      p[P.SLEW] = 1;
      p[P.TIP_X] = 26; p[P.TIP_Y] = -20; p[P.BUCKET] = 1.9;
      this.prev.set(p);
      this.shown.set(p);
      this.vel.fill(0);
    }

    // Puts the digger somewhere else at once, for a restored shift.
    place(x, y) {
      this.x = this.pose[P.X] = this.prev[P.X] = this.shown[P.X] = DS.clamp(x, MIN_X, MAX_X);
      this.y = this.pose[P.Y] = this.prev[P.Y] = this.shown[P.Y] = y;
      this.grounded = false;
    }

    get depth() { return Math.max(0, (this.y - this.startY) / T * 2); }
    get phaseName() { return this.phase === NONE ? 'none' : PHASE_NAMES[this.phase]; }

    step(input, grid, parts, rubble, cam) {
      this.prev.set(this.pose);
      this.ticks++;
      if (this.path) {
        this.stepWinch(grid);
        return;
      }
      this.held = input.hold ? this.held + STEP : 0;

      const steer = input.hold ? input.steer : 0;
      if (this.phase === NONE) {
        if (steer > 0.05) this.face = 1;
        else if (steer < -0.05) this.face = -1;
        this.pickTarget(grid, steer, input.hold && input.aimDown, input.hold && input.aimUp);
      }

      // Going down, the rig can keep cutting while it sinks into the cut it just
      // made: the bit is already over the next cell, so waiting for the tracks to
      // land only puts a hole in the rhythm.
      const canDig = this.grounded || ((this.mode === DOWN || this.mode === UP) && this.hasTarget);
      const wantDig = input.hold && this.hasTarget && canDig &&
        (steer !== 0 || this.held >= HOLD_DELAY);
      const inReach = this.driveTracks(steer, wantDig, grid);
      this.digging = wantDig;

      // Going down, the next stroke starts while the rig is still settling into
      // the cut it just made: the bit keeps working as the machine sinks, instead
      // of the machine falling a cell and then starting again.
      const canStart = inReach || ((this.mode === DOWN || this.mode === UP) && this.hasTarget);
      if (this.phase === NONE && wantDig && canStart &&
          this.pose[P.SLEW] * this.face > 0.9) {
        this.enter(WINDUP, grid);
      }

      this.moveX(grid, parts, cam);
      this.moveY(grid, parts, cam);

      if (this.phase !== NONE) this.stepDig(input, steer, grid, parts, rubble, cam);
      // Travelling to the next cell with the bit already cocked: the machine
      // never drops its arm to rest between one cell and the next.
      else if (wantDig && this.hasTarget) this.readyArm();
      else this.restArm();

      this.stepBody(grid);
      this.emitAmbient(grid, parts);
    }

    // path: grid indices from the digger's tile to the lift.
    startWinch(path, speed) {
      this.path = path;
      this.winchSpeed = speed || WINCH;
      this.pathAt = 0;
      this.phase = NONE;
      this.hasTarget = false;
      this.vx = this.vy = this.drive = this.speed = this.held = 0;
      this.climb = 0;
      this.grounded = false;
    }

    stepWinch(grid) {
      const top = this.winchSpeed || WINCH;
      this.speed = Math.min(top, this.speed + WINCH_ACC * STEP);
      let left = this.speed * STEP;
      while (left > 0 && this.pathAt < this.path.length) {
        const at = this.path[this.pathAt], r = Math.floor(at / DS.COLS);
        const dx = (at - r * DS.COLS + 0.5) * T - this.x, dy = (r + 1) * T - this.y;
        const d = Math.hypot(dx, dy);
        if (d <= left) {
          this.x += dx;
          this.y += dy;
          left -= d;
          this.pathAt++;
        } else {
          this.x += dx / d * left;
          this.y += dy / d * left;
          left = 0;
        }
      }
      if (this.pathAt >= this.path.length) {
        this.path = null;
        this.grounded = true;
        this.vel[P.HEAVE] += 60;
      }
      this.restArm();
      this.stepBody(grid);
    }

    // Front tile if there is one. With no steering and open space ahead, the
    // tile underneath. Pulling down always means underneath.
    pickTarget(grid, steer, aimDown, aimUp) {
      const c = Math.floor(this.x / T), r = Math.floor((this.y - 1) / T);
      if (aimUp && grid.canDig(c, r - 1)) {
        this.mode = UP; this.col = c; this.row = r - 1;
        this.hasTarget = true;
        return;
      }
      if (!aimDown && !aimUp && grid.canDig(c + this.face, r)) {
        this.mode = FRONT; this.col = c + this.face; this.row = r;
        this.hasTarget = true;
      } else if ((aimDown || (steer === 0 && !aimUp)) && grid.canDig(c, r + 1)) {
        this.mode = DOWN; this.col = c; this.row = r + 1;
        this.hasTarget = true;
      } else {
        this.hasTarget = false;
      }
    }

    // Sets vx and returns whether the target is within biting distance.
    driveTracks(steer, wantDig, grid) {
      let want = steer * MAX_SPEED;
      let inReach = false;

      if (!this.grounded) {
        want *= 0.5;
      } else if (wantDig || this.phase !== NONE) {
        if (this.mode === FRONT) {
          const gap = this.face > 0
            ? this.col * T - (this.x + HALF_W)
            : (this.x - HALF_W) - (this.col + 1) * T;
          inReach = gap <= REACH;
          if (inReach || this.phase !== NONE) want = this.face * DS.clamp((gap - 4) * 9, -60, 60);
          else if (steer === 0) want = this.face * DS.clamp(gap * 5, 40, 120);
        } else {
          // Park under the cell above (or slightly back in the shaft going down) so
          // the bucket fits in front of the tracks.
          const off = DS.clamp((this.col + 0.5) * T - (this.mode === UP ? 0 : this.face * 2), MIN_X, MAX_X) - this.x;
          inReach = Math.abs(off) < 2.5;
          want = DS.clamp(off * 8, -90, 90);
        }
      } else if (steer === 0) {
        // Hanging over a hole: roll to its centre so the digger drops in cleanly.
        const c = Math.floor(this.x / T);
        if (!grid.isSolid(c, Math.floor((this.y + 1) / T))) {
          want = DS.clamp(((c + 0.5) * T - this.x) * 8, -90, 90);
        }
      }

      this.drive += (want - this.drive) * EASE_DRIVE;
      const rate = (Math.abs(this.drive) > Math.abs(this.vx) ? ACCEL : BRAKE) * STEP;
      const dv = DS.clamp(this.drive - this.vx, -rate, rate);
      this.vx += dv;
      this.acc += (dv / STEP - this.acc) * EASE_ACC;
      return inReach;
    }

    moveX(grid, parts, cam) {
      if (this.vx === 0) return;
      const dir = this.vx > 0 ? 1 : -1;
      const nx = this.x + this.vx * STEP;
      const c = Math.floor((nx + dir * HALF_W) / T);
      const r0 = Math.floor((this.y - HEIGHT) / T), r1 = Math.floor((this.y - 1) / T);
      let blocked = false;
      for (let r = r0; r <= r1; r++) if (grid.isSolid(c, r)) blocked = true;
      if (!blocked && nx >= MIN_X && nx <= MAX_X) {
        this.x = nx;
        return;
      }
      this.x = DS.clamp(!blocked ? nx : dir > 0 ? c * T - HALF_W : (c + 1) * T + HALF_W, MIN_X, MAX_X);
      const speed = Math.abs(this.vx);
      this.vx = 0;
      if (speed > 80) {
        this.vel[P.PITCH] += dir * speed * 0.006;
        this.vel[P.SWAY] += dir * speed * 0.35;
        cam.kick(dir * speed * 0.5, 0);
        const rock = DS.strata(c, r1);
        for (let i = 0; i < 4; i++) {
          parts.dust(this.x + dir * HALF_W, this.y - 6 - i * 12, -dir * 30, -12, 6, rock.light);
        }
      }
    }

    moveY(grid, parts, cam) {
      // Climbing into the pocket it just cut overhead. It hauls itself up on the
      // cut it made - slow, with the tracks scrabbling - rather than floating.
      if (this.climb > 0) {
        const step = Math.min(this.climb, CLIMB_SPEED * STEP);
        this.y -= step;
        this.climb -= step;
        this.vy = 0;
        this.grounded = true;
        // The arm stays braced against the roof it just cut and the rig shudders
        // as it hauls itself up, so it reads as work rather than as a rise.
        const k = KEYS[UP], ease = 0.22;
        this.pose[P.TIP_X] += (k[6] - this.pose[P.TIP_X]) * ease;
        this.pose[P.TIP_Y] += (k[7] - this.pose[P.TIP_Y]) * ease;
        this.pose[P.BUCKET] += (k[8] - this.pose[P.BUCKET]) * ease;
        this.jolt = (this.jolt || 0) + STEP;
        if (this.jolt > 0.15) {
          this.jolt = 0;
          this.vel[P.HEAVE] += 9;
          const rock = DS.strata(Math.floor(this.x / T), Math.floor(this.y / T));
          parts.dust(this.x - 11, this.y - 2, -24, 16, 6, rock.light);
          parts.dust(this.x + 11, this.y - 2, 24, 16, 6, rock.light);
        }
        if (this.climb <= 1e-6) {
          this.climb = 0;
          this.y = Math.round(this.y / T) * T;
          this.vel[P.HEAVE] -= 30;
          const rock = DS.strata(Math.floor(this.x / T), Math.floor(this.y / T));
          for (let i = 0; i < 4; i++) parts.dust(this.x + (i - 2) * 8, this.y - 2, (i - 2) * 30, 20, 7, rock.light);
        }
        return;
      }
      const wasGrounded = this.grounded;
      // A rig wedged in a one-cell shaft holds itself up on the walls: that is
      // what lets it keep working above the hole it made. In a wide pocket there
      // is nothing to brace against and it falls, which is the honest answer.
      {
        const c = Math.floor(this.x / T), r = Math.floor(this.y / T);
        const walled = grid.isSolid(c - 1, r) && grid.isSolid(c + 1, r);
        // Only while it is working the roof: going down it has to sink into the
        // cut it makes, and bracing there would hold it up for ever.
        if (walled && !grid.isSolid(c, r) && this.mode === UP) {
          this.vy = 0;
          this.grounded = true;
          return;
        }
      }
      // Cutting its own way down: the rig pulls itself into the cut it just made
      // instead of free-falling a cell between strokes.
      const pull = this.digging && this.vy >= 0 ? GRAVITY * 3.6 : GRAVITY;
      const cap = this.digging ? MAX_FALL * 2 : MAX_FALL;
      this.vy = Math.min(cap, this.vy + pull * STEP);
      const ny = this.y + this.vy * STEP;
      const r = Math.floor(ny / T);
      const c0 = Math.floor((this.x - HALF_W + 0.01) / T);
      const c1 = Math.floor((this.x + HALF_W - 0.01) / T);
      this.grounded = false;
      for (let c = c0; c <= c1; c++) if (grid.isSolid(c, r)) this.grounded = true;
      if (!this.grounded) {
        this.y = ny;
        return;
      }
      const impact = this.vy;
      this.y = r * T;
      this.vy = 0;
      if (!wasGrounded && impact > 120) {
        // Land with weight: the body compresses, the tracks throw a ring of dust
        // out to both sides, and the camera takes the drop with it.
        this.vel[P.HEAVE] += impact * 0.4;
        this.vel[P.TIP_Y] += impact * 0.25;
        this.vel[P.SWAY] += (this.x % 2 < 1 ? 1 : -1) * impact * 0.06;
        cam.kick(0, impact * 0.5);
        const rock = DS.strata(c0, Math.min(r, DS.ROWS - 1));
        for (let i = 0; i < 6; i++) {
          const side = i % 2 ? 1 : -1;
          parts.dust(this.x + side * (10 + i * 4), this.y - 2, side * (50 + i * 14), -10 - i * 3, 9, rock.light);
        }
      }
    }

    enter(phase, grid, spent) {
      const p = this.pose;
      this.phase = phase;
      this.phaseT = spent || 0;     // keeps the pace exact at every stroke speed
      this.from[0] = p[P.TIP_X];
      this.from[1] = p[P.TIP_Y];
      this.from[2] = p[P.BUCKET];
      // A worn tile has a hollow, so later bites go deeper.
      if (phase === WINDUP) {
        this.brokeNow = false;
        this.digReach = grid.wear(this.col, this.row) * 10;
        // How the blow is going to go, for the HUD: blows needed against this
        // stratum, and the power that would cut it in a few. The rig shudders
        // while it is losing the fight, so it reads as the bit struggling rather
        // than as a bug that stopped the machine.
        const need = DS.HITS[grid.hard[this.row * DS.COLS + this.col]] / Math.max(0.1, this.force);
        this.stalling = need > 6;
        this.needPower = this.stalling ? Math.ceil(DS.HITS[grid.hard[this.row * DS.COLS + this.col]] / 6 * 10) / 10 : 0;
      }
    }

    // The arm is keyframed while digging: every phase eases from wherever the
    // arm was when the phase began, so a cancelled or repeated dig never jumps.
    stepDig(input, steer, grid, parts, rubble, cam) {
      const released = !input.hold || steer * this.face < -0.3;
      if (released && (this.phase === WINDUP || this.phase === RECOVER)) {
        this.phase = NONE;
        this.restArm();
        return;
      }

      this.phaseT += STEP * this.stroke;
      // Soft rock strokes quicker than hard rock: the arm keeps its shape, the
      // beat gets faster, so a sand cell goes in a fraction of a second and basalt
      // takes several blows you can see.
      const hard0 = grid.hard[this.row * DS.COLS + this.col] || 1;
      const pace = 0.62 + 0.075 * hard0;
      const time = PHASE_TIME[this.phase] * pace;
      const u = Math.min(1, this.phaseT / time);
      // Windup arrives at the top early and holds there: the pause before the
      // blow is what makes the arm read as a machine working rather than posing.
      const e = this.phase === STRIKE ? u * u * u          // still accelerating at contact
        : this.phase === BITE ? DS.easeOut(u)
        : this.phase === WINDUP ? DS.easeOut(u)
        : DS.easeInOut(u);

      const key = KEYS[this.mode], k = this.phase * 3;
      const deep = this.phase === STRIKE || this.phase === BITE ? this.digReach : 0;
      this.setArm(P.TIP_X, DS.lerp(this.from[0], key[k] + (this.mode === FRONT ? deep : 0), e));
      this.setArm(P.TIP_Y, DS.lerp(this.from[1], key[k + 1] + (this.mode === DOWN ? deep : 0), e));
      this.setArm(P.BUCKET, DS.lerp(this.from[2], key[k + 2], e));

      // A hammer lands once and lifts away. A drill is in the rock the whole
      // time, so the hole keeps throwing spoil while it is cutting: two chips a
      // frame out of the bite point, falling back and down, all through the
      // strike and the bite and not only on the contact frame.
      if ((this.phase === STRIKE || this.phase === BITE) && !(this.tank && this.tank.dry())) {
        const px = this.pose[P.TIP_X] + Math.cos(this.pose[P.BUCKET]) * TOOTH;
        const py = this.pose[P.TIP_Y] + Math.sin(this.pose[P.BUCKET]) * TOOTH;
        const bx = this.x + this.face * px * SCALE, by = this.y + py * SCALE;
        const rock = DS.strata(this.col, this.row);
        // The cuttings come back along the boom, not straight down: an auger
        // carries spoil out of the hole, and a stream that travels up the arm
        // away from the bit is what makes the cut read as boring.
        for (let i = 0; i < 3; i++) {
          const along = 0.35 + i * 0.3;
          parts.dust(bx - this.face * (4 + i * 7), by - 2 - i * 2,
            -this.face * (34 + along * 40), -6 - i * 10, 2 + (i % 2), rock.light);
        }
      }

      if (this.phaseT < time - 1e-9) return;
      if (this.phase === STRIKE) this.contact(grid, parts, rubble, cam);
      // A broken cell does not end the stroke: the bit comes back out of the hole
      // it made, finds the next cell and goes into it, with no rest between. The
      // only time the arm goes fully to rest is when there is nothing left to cut.
      if (this.phase === BITE && this.brokeNow) {
        this.brokeNow = false;
        this.phase = NONE;
        this.pickTarget(grid, steer, input.hold && input.aimDown, input.hold && input.aimUp);
        if (this.hasTarget && this.grounded && this.pose[P.SLEW] * this.face > 0.9) {
          this.enter(WINDUP, grid, this.phaseT - time);
          return;
        }
        this.restArm();
        return;
      }
      if (this.phase === RECOVER) this.phase = NONE;
      else this.enter(this.phase + 1, grid, this.phaseT - time);
    }

    // Keeps the channel's velocity valid for when the springs take over again.
    setArm(i, value) {
      this.vel[i] = (value - this.pose[i]) / STEP;
      this.pose[i] = value;
    }

    contact(grid, parts, rubble, cam) {
      // The drill runs on fuel. A dry tank stops the bit, not the machine: it can
      // still drive and climb out, it just cannot cut until fuel is bought.
      if (this.tank && this.tank.dry()) {
        this.carry = 0;
        this.stalling = true;
        return;
      }
      const p = this.pose, v = this.vel;
      const c = this.col, r = this.row, i = r * DS.COLS + c;
      const hard = grid.hard[i], ore = grid.ore[i];
      const rock = DS.strata(c, r);
      const down = this.mode === DOWN, up = this.mode === UP;
      const biteX = this.x + this.face * (p[P.TIP_X] + Math.cos(p[P.BUCKET]) * TOOTH) * SCALE;
      const biteY = this.y + (p[P.TIP_Y] + Math.sin(p[P.BUCKET]) * TOOTH) * SCALE;
      const side = (down ? 2 : up ? 4 : 0) + (this.face > 0 ? 0 : 1);

      // Every blow costs fuel, whatever it breaks: that is what makes power and
      // speed worth buying once the tank, not a clock, is the budget.
      if (this.tank) this.tank.burnStroke(hard, this.speed, this.power, this.thrift);
      const broke = grid.hit(c, r, side, this.force + this.carry);
      this.brokeNow = broke;
      this.carry = 0;
      parts.bite(biteX, biteY, up ? 1.57 : down ? -1.57 : Math.atan2(-0.6, -this.face), hard, rock, ore);
      if (broke) {
        this.opened(c, r, ore, grid, parts, rubble);
        this.spill(c, r, side, grid, parts, rubble);
        // A cell cut overhead leaves a pocket the rig has to get up into: it does
        // not float, it climbs, and the climb is the work the player asked for.
        if (up) this.climb = T;
      }

      // Recoil: the harder the rock, the more of the blow comes back.
      const power = 0.7 + hard * 0.2;
      if (up) {
        // The roof pushes back: the rig is shoved down into its own tracks.
        v[P.HEAVE] += 40 * power;
        v[P.PITCH] += this.face * 0.6 * power;
      } else if (down) {
        v[P.HEAVE] -= 65 * power;
        v[P.PITCH] -= this.face * 0.9 * power;
      } else {
        this.vx -= this.face * 40 * power;     // must be made up again within one stroke
        v[P.PITCH] -= this.face * 1.15 * power;
        v[P.SWAY] -= this.face * 75 * power;
        v[P.HEAVE] -= 22 * power;
      }

      const kick = (hard >= 3 ? 70 + hard * 28 : 50) + (broke ? 80 : 0);
      if (down) cam.kick(0, kick);
      // Into a wall the rig is leaning on the bit, so the frame shudders rather
      // than being shoved: a full-strength kick on every stroke is what made a
      // continuous cut read as a series of blows.
      else cam.kick(this.face * kick * 0.45, kick * 0.18);
    }

    opened(c, r, ore, grid, parts, rubble) {
      parts.shatter(c * T, r * T, DS.strata(c, r), ore);
      rubble.add(c, r, grid);
      if (this.onBreak) this.onBreak(c, r, ore);
    }

    // Force the broken tile did not need runs on along any vein it touches.
    // What is left after that goes into the next blow.
    spill(c, r, side, grid, parts, rubble) {
      const q = this.queue;
      let extra = grid.excess, n = 1;
      q[0] = r * DS.COLS + c;
      for (let i = 0; i < n && extra > 0; i++) {
        const y = Math.floor(q[i] / DS.COLS), x = q[i] - y * DS.COLS;
        for (let k = 0; k < 4 && extra > 0; k++) {
          const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
          if (!grid.canDig(nx, ny)) continue;
          const at = ny * DS.COLS + nx, ore = grid.ore[at];
          if (!ore) continue;
          if (!grid.hit(nx, ny, side, extra)) { extra = 0; break; }
          extra = grid.excess;
          this.opened(nx, ny, ore, grid, parts, rubble);
          if (n < q.length) q[n++] = at;
        }
      }
      this.carry = Math.min(extra, 8);
    }

    spring(i, target, w, damp) {
      this.vel[i] += ((target - this.pose[i]) * w - 2 * damp * this.vel[i]) * w * STEP;
      this.pose[i] += this.vel[i] * STEP;
    }

    readyArm() {
      const key = KEYS[this.mode], k = 0;
      this.spring(P.TIP_X, key[k], 16, 0.5);
      this.spring(P.TIP_Y, key[k + 1] - 5, 16, 0.45);
      this.spring(P.BUCKET, key[k + 2], 14, 0.4);
    }

    restArm() {
      const go = Math.abs(this.vx) / MAX_SPEED;
      const lag = this.acc * this.face * 0.009;
      this.spring(P.TIP_X, 26 + 2 * go - lag, 13, 0.55);
      this.spring(P.TIP_Y, -20 - 7 * go - (this.grounded ? 0 : 9), 13, 0.5);
      this.spring(P.BUCKET, 1.9 - 0.45 * go + lag * 0.05, 12, 0.45);
    }

    stepBody(grid) {
      const p = this.pose, digging = this.phase !== NONE;
      p[P.X] = this.x;
      p[P.Y] = this.y;

      const floor = Math.floor((this.y + 2) / T);
      for (let i = 0; i < WHEELS; i++) {
        const wx = this.x + WHEEL_X[i] * SCALE;
        const held = this.grounded && grid.isSolid(Math.floor(wx / T), floor);
        this.spring(P.WHEEL + i, held ? floorBump(wx) : 4, 32, 0.42);
      }
      const slope = (p[P.WHEEL + WHEELS - 1] - p[P.WHEEL]) / 26;

      this.spring(P.PITCH, DS.clamp(this.acc * 0.00005 + slope * 0.12 +
        (digging ? this.face * LEAN[this.phase] * 0.25 : 0), -0.03, 0.03), 15, 0.36);
      // Lean into the direction of travel, and let it drop the moment the tracks
      // stop: the spring is stiffer at low speed so there is no drift after a stop.
      const travel = this.vx / MAX_SPEED;
      const lean = travel * 3.2 + this.acc * 0.004;
      this.spring(P.SWAY, lean + (digging ? this.face * PUSH[this.phase] : 0),
        Math.abs(this.vx) > 20 ? 17 : 30, Math.abs(this.vx) > 20 ? 0.45 : 0.7);
      this.spring(P.HEAVE, digging ? SINK[this.phase] : 0, 23, 0.36);
      this.limit(P.PITCH, MAX_PITCH);
      this.limit(P.HEAVE, MAX_HEAVE);
      this.limit(P.SWAY, 8);
      this.spring(P.SLEW, this.face, 14, 1);

      // Tracks grind forward a little while the bucket is loaded against a wall.
      const slip = this.mode === FRONT && (this.phase === STRIKE || this.phase === BITE)
        ? this.face * 60 : 0;
      p[P.TREAD] += (this.vx + slip) * STEP;

      const load = this.phase === BITE || this.phase === RECOVER ? 1 : 0;
      p[P.LOAD] += (load - p[P.LOAD]) * EASE_LOAD;
    }

    limit(i, max) {
      if (this.pose[i] > max) { this.pose[i] = max; this.vel[i] = Math.min(0, this.vel[i]); }
      else if (this.pose[i] < -max) { this.pose[i] = -max; this.vel[i] = Math.max(0, this.vel[i]); }
    }

    emitAmbient(grid, parts) {
      const busy = this.phase !== NONE || Math.abs(this.drive) > 30;
      if (this.ticks % (busy ? 7 : 22) === 0) {
        parts.dust(this.x - this.pose[P.SLEW] * 29 * SCALE, this.y - 58 * SCALE, -this.vx * 0.1, -34, busy ? 4.5 : 3, '#8d8781');
      }
      if (this.grounded && Math.abs(this.vx) > 45 && this.ticks % 5 === 0) {
        const dir = this.vx > 0 ? 1 : -1;
        const c = Math.floor(this.x / T), r = Math.min(DS.ROWS - 1, Math.floor((this.y + 1) / T));
        parts.dust(this.x - dir * 30, this.y - 3, -dir * 28, -16, 5, DS.strata(c, r).light);
      }
      if (this.hasTarget && this.ticks % 4 === 0 && grid.stage(this.col, this.row) === 3) {
        const side = grid.side[this.row * DS.COLS + this.col];
        parts.crumble(this.col, this.row, side, DS.strata(this.col, this.row));
      }
    }

    interpolate(alpha) {
      for (let i = 0; i < P.COUNT; i++) {
        this.shown[i] = this.prev[i] + (this.pose[i] - this.prev[i]) * alpha;
      }
      return this.shown;
    }
  }

  // Small unevenness the road wheels ride over; negative is up.
  function floorBump(x) {
    return -1 - Math.sin(x * 0.13) * 0.8 - Math.sin(x * 0.31 + 1.3) * 0.7;
  }

  DS.POSE = P;
  DS.WHEEL_X = WHEEL_X;
  DS.DIGGER_SCALE = SCALE;
  DS.Digger = Digger;
})();
