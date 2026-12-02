export interface PhysicsOptions {
  radius: number;        // mouse influence radius (px)
  push: number;          // impulse strength (px/s^2)
  stiffness: number;     // spring k
  damping: number;       // spring c
  assembly: boolean;
  idleMotion: boolean;
}

const easeOutCubic = (p: number) => 1 - Math.pow(1 - p, 3);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export class ParticleSystem {
  readonly n: number;
  hx: Float32Array; hy: Float32Array;     // home
  sx: Float32Array; sy: Float32Array;     // assembly start
  cx: Float32Array;                       // arc curvature
  ox: Float32Array; oy: Float32Array;     // spring offset
  vx: Float32Array; vy: Float32Array;
  delay: Float32Array; dur: Float32Array; seed: Float32Array;
  ci: Uint8Array; b: Float32Array;
  index: Int32Array;                      // grid lookup col+row*cols -> particle
  px: Float32Array; py: Float32Array; pa: Float32Array; // render outputs

  constructor(
    cells: { col: number; row: number; ci: number; b: number }[],
    public cols: number, public rows: number,
    public originX: number, public originY: number,
    public cellW: number, public cellH: number,
    viewW: number, viewH: number, public opts: PhysicsOptions,
  ) {
    const n = (this.n = cells.length);
    const f = () => new Float32Array(n);
    this.hx = f(); this.hy = f(); this.sx = f(); this.sy = f(); this.cx = f();
    this.ox = f(); this.oy = f(); this.vx = f(); this.vy = f();
    this.delay = f(); this.dur = f(); this.seed = f(); this.b = f();
    this.px = f(); this.py = f(); this.pa = f();
    this.ci = new Uint8Array(n);
    this.index = new Int32Array(cols * rows).fill(-1);
    for (let i = 0; i < n; i++) {
      const c = cells[i];
      this.index[c.col + c.row * cols] = i;
      this.ci[i] = c.ci; this.b[i] = c.b;
      const hx = (this.hx[i] = originX + (c.col + 0.5) * cellW);
      const hy = (this.hy[i] = originY + (c.row + 0.5) * cellH);
      this.seed[i] = Math.random() * 1000;
      if (opts.assembly) {
        if (Math.random() < 0.55) { // from viewport edges
          const side = (Math.random() * 4) | 0, m = 40;
          if (side === 0) { this.sx[i] = Math.random() * viewW; this.sy[i] = -m; }
          else if (side === 1) { this.sx[i] = viewW + m; this.sy[i] = Math.random() * viewH; }
          else if (side === 2) { this.sx[i] = Math.random() * viewW; this.sy[i] = viewH + m; }
          else { this.sx[i] = -m; this.sy[i] = Math.random() * viewH; }
        } else { // drifting in from nearby space
          const a = Math.random() * Math.PI * 2, r = 120 + Math.random() * 380;
          this.sx[i] = hx + Math.cos(a) * r; this.sy[i] = hy + Math.sin(a) * r;
        }
        // centre-out wave plus noise so the face resolves organically
        const dx = (hx - viewW / 2) / viewW, dy = (hy - viewH / 2) / viewH;
        this.delay[i] = Math.hypot(dx, dy) * 1.4 + Math.random() * 1.3;
        this.dur[i] = 2.2 + Math.random() * 1.4;
        this.cx[i] = (Math.random() - 0.5) * 220;
      } else {
        this.sx[i] = hx; this.sy[i] = hy; this.delay[i] = 0; this.dur[i] = 0.001;
      }
    }
  }

  step(dt: number, t: number, mx: number, my: number, active: boolean, mvx = 0, mvy = 0) {
    const { radius: R, push, stiffness: k, damping: c, idleMotion } = this.opts;

    if (active) {
      const reach = R * 1.35;
      const c0 = Math.max(0, Math.floor((mx - reach - this.originX) / this.cellW));
      const c1 = Math.min(this.cols - 1, Math.ceil((mx + reach - this.originX) / this.cellW));
      const r0 = Math.max(0, Math.floor((my - reach - this.originY) / this.cellH));
      const r1 = Math.min(this.rows - 1, Math.ceil((my + reach - this.originY) / this.cellH));
      for (let r = r0; r <= r1; r++) for (let q = c0; q <= c1; q++) {
        const i = this.index[q + r * this.cols];
        if (i < 0) continue;
        const x = this.hx[i] + this.ox[i], y = this.hy[i] + this.oy[i];
        let dx = x - mx, dy = y - my;
        const d2 = dx * dx + dy * dy;
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2);
        if (d < 0.001) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; }
        const inv = 1 / Math.max(d, 0.001);
        const fall = 1 - d / R;
        const s = fall * fall * push * dt;
        this.vx[i] += dx * inv * s; this.vy[i] += dy * inv * s;
        // drag along with cursor velocity for a fluid, cloud-like feel
        this.vx[i] += mvx * fall * 0.06; this.vy[i] += mvy * fall * 0.06;
        // slight tangential swirl for organic motion
        this.vx[i] += -dy * inv * s * 0.25; this.vy[i] += dx * inv * s * 0.25;
      }
    }

    for (let i = 0; i < this.n; i++) {
      // spring back to exact home
      this.vx[i] += (-k * this.ox[i] - c * this.vx[i]) * dt;
      this.vy[i] += (-k * this.oy[i] - c * this.vy[i]) * dt;
      this.ox[i] += this.vx[i] * dt; this.oy[i] += this.vy[i] * dt;

      const p = clamp01((t - this.delay[i]) / this.dur[i]);
      const e = easeOutCubic(p);
      const arc = Math.sin(Math.PI * e) * this.cx[i];
      let x = this.sx[i] + (this.hx[i] - this.sx[i]) * e;
      let y = this.sy[i] + (this.hy[i] - this.sy[i]) * e;
      const ddx = this.hx[i] - this.sx[i], ddy = this.hy[i] - this.sy[i];
      const len = Math.sqrt(ddx * ddx + ddy * ddy) || 1;
      x += (-ddy / len) * arc; y += (ddx / len) * arc;
      if (idleMotion) {
        const s = this.seed[i];
        const amp = 0.7 * e;
        x += Math.sin(t * 0.9 + s) * amp; y += Math.cos(t * 0.8 + s * 1.7) * amp;
      }
      this.px[i] = x + this.ox[i]; this.py[i] = y + this.oy[i];
      this.pa[i] = clamp01(p * 3);
    }
  }
}
