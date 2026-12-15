// Little things that share her world: fireflies, a dry leaf, snowflakes, a butterfly, a paper airplane, a paper ball,
// a trophy and a yarn trail. Pure state stepped by the engine; the renderer only draws what `out()` returns.
import type { Rect, Surface, Vec, World } from './types.ts';

export type PropKind = 'mote' | 'leaf' | 'flake' | 'butterfly' | 'plane' | 'ball' | 'trophy' | 'sparkle' | 'yarn';

export interface PropOut {
  kind: PropKind;
  x: number;
  y: number;
  /** opacity 0..1 */
  a: number;
  /** rotation, radians */
  r: number;
  /** size / animation phase / trail index, depending on the kind */
  s: number;
  /** variant (trophy: 0 leaf, 1 feather, 2 paperclip; butterfly: 1 when wings are open) */
  v?: number;
}

/** What the props need to know about her each frame. */
export interface Me {
  pos: Vec;
  facing: 1 | -1;
  /** she is loafing (snow lands on her head) */
  loafing: boolean;
  /** she is in a proper sleep (a butterfly may visit) */
  sleeping: boolean;
  /** she is asleep with her eyes shut (the sleep drawing): the only time fireflies exist */
  eyesClosed?: boolean;
  /** free to be watched, distracted, tempted */
  surfaceY: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const TAU = Math.PI * 2;

interface Mote { bx: number; by: number; ph: number; age: number; life: number; x: number; y: number; rx: number; ry: number; sp: number; lag: number; cx: number; cy: number; z: number; gone: number; visit: number; vk: number }
interface Leaf { x: number; y: number; dir: 1 | -1; age: number; rot: number; hit: { vx: number; vy: number; t: number } | null }
interface Flake { x: number; y: number; ph: number; landed: number | null; dx: number; dy: number }
interface Butterfly { state: 'in' | 'perch' | 'out'; t: number; x: number; y: number; side: 1 | -1 }
interface Plane { slide?: number; x: number; y: number; vx: number; vy: number; age: number; batted: number | null; rot: number; landedT?: number; sink?: number; vx0?: number }
interface Ball { x: number; y: number; vx: number; age: number; rot: number; lo: number; hi: number }
interface Trophy { x: number; y: number; kind: number; surface: Surface; age: number; dx: number }

export class Props {
  motes: Mote[] = [];
  leaf: Leaf | null = null;
  flakes: Flake[] = [];
  butterfly: Butterfly | null = null;
  plane: Plane | null = null;
  ball: Ball | null = null;
  trophy: Trophy | null = null;
  trail: Array<{ x: number; y: number }> = [];
  private cd: Record<string, number> = {};
  private trailAt = 0;
  /** seconds her eyes have been shut, and when the next firefly may come to look at her nose */
  private closedT = 0;
  private nextVisit = 0;
  private t = 0;

  private rng: () => number;
  constructor(rng: () => number) { this.rng = rng; }

  private ok(n: string) { return (this.cd[n] ?? 0) <= this.t; }
  private later(n: string, s: number) { this.cd[n] = this.t + s; }
  private range(a: number, b: number) { return a + this.rng() * (b - a); }

  /** Is it a season for this? (month 0-11) */
  static twilight(clock: number) { return clock >= 17.5 || clock < 5; }   // dusk right through the night
  static autumn(m: number) { return m === 9 || m === 10; }
  static winter(m: number) { return m === 11 || m === 0; }
  static spring(m: number) { return m >= 2 && m <= 4; }

  step(w: World, dt: number, me: Me, floorY: number, clock: number) {
    this.t = w.t;
    const s = w.screen;
    const month = w.month ?? new Date().getMonth();

    // ---- fireflies: they exist only while she sleeps with her eyes shut. A few circle her head, closing in the deeper she
    // sleeps; now and then one comes down to hover at her nose. The moment her eyes open they wink out.
    const headY = me.pos.y - (me.sleeping ? 34 : 64);
    const nose = { x: me.pos.x + me.facing * 48, y: me.pos.y - 34 };
    this.closedT = me.eyesClosed ? this.closedT + dt : 0;
    const keep = !!me.eyesClosed && (Props.twilight(clock) || !!w.fireflies) && !w.fullscreenApp;
    if (keep && this.closedT > 1.5) {
      while (this.motes.length < 4 && this.ok('mote')) {
        this.later('mote', this.range(0.6, 2));
        const side = this.rng() < 0.5 ? -1 : 1;
        this.motes.push({
          bx: 0, by: 0, ph: this.rng() * TAU, age: 0, life: this.range(40, 80), x: me.pos.x + side * 200, y: headY - 60,
          rx: this.range(34, 78), ry: this.range(12, 30), sp: this.range(0.55, 1.5) * (this.rng() < 0.5 ? -1 : 1),
          lag: this.range(2.2, 4.5), cx: me.pos.x + side * 240, cy: headY - 80, z: 0, gone: 0, visit: 0, vk: 0,
        });
      }
      if (this.closedT > 8 && this.t >= this.nextVisit && this.motes.length > 1) {
        this.nextVisit = this.t + this.range(16, 30);
        const m = this.motes[Math.floor(this.rng() * this.motes.length)]!;
        if (m.age > 4) m.visit = 4.5;
      }
    }
    const tight = 1 - 0.3 * Math.min(1, this.closedT / 25);
    for (const m of this.motes) {
      m.age += dt;
      m.gone = keep ? Math.max(0, m.gone - dt) : Math.min(1, m.gone + dt / 0.25);   // she woke: gone in a quarter of a second
      m.visit = Math.max(0, m.visit - dt);
      m.vk += ((m.visit > 0 && keep ? 1 : 0) - m.vk) * Math.min(1, dt * 1.8);
      m.cx += (me.pos.x - m.cx) * Math.min(1, dt * m.lag);
      m.cy += (headY - m.cy) * Math.min(1, dt * m.lag);
      const a = m.ph + m.age * m.sp, settle = Math.min(1, m.age / 3);
      m.z = Math.cos(a);                                         // which side of her head it is on, for size
      const ox = m.cx + Math.sin(a) * m.rx * tight * settle + (1 - settle) * 60;
      const oy = m.cy + Math.cos(a) * m.ry * tight * settle + Math.sin(m.age * 1.9 + m.ph) * 6 - (1 - settle) * 40;
      const hx = nose.x + Math.sin(m.age * 2.6) * 6, hy = nose.y - 10 + Math.sin(m.age * 2.1) * 4;
      m.x = ox + (hx - ox) * m.vk; m.y = oy + (hy - oy) * m.vk;
    }
    this.motes = this.motes.filter((m) => m.age < m.life && m.gone < 1);

    // ---- autumn leaf: a single dry leaf gliding along the Dock now and then
    if (Props.autumn(month) && !this.leaf && this.ok('leaf')) {
      this.later('leaf', this.range(240, 540));
      const dir: 1 | -1 = this.rng() < 0.5 ? 1 : -1;
      this.leaf = { x: dir === 1 ? s.x - 20 : s.x + s.w + 20, y: floorY - 14, dir, age: 0, rot: 0, hit: null };
    }
    const lf = this.leaf;
    if (lf) {
      lf.age += dt;
      if (lf.hit) {
        lf.hit.t += dt;
        lf.hit.vy += 700 * dt;
        lf.x += lf.hit.vx * dt; lf.y += lf.hit.vy * dt;
        if (lf.y > floorY - 4) { lf.y = floorY - 4; lf.hit.vy = 0; lf.hit.vx *= 0.9; }
        lf.rot += lf.hit.vx * dt * 0.02;
        if (lf.hit.t > 3.5) this.leaf = null;
      } else {
        lf.x += lf.dir * 34 * dt;
        lf.y = floorY - 12 - Math.abs(Math.sin(lf.age * 1.7)) * 10;
        lf.rot = Math.sin(lf.age * 2.2) * 0.6;
        if (lf.x < s.x - 40 || lf.x > s.x + s.w + 40) this.leaf = null;
      }
    }

    // ---- winter: flakes drift onto her head while she loafs, and melt over two seconds
    if (Props.winter(month) && me.loafing && !(Props.twilight(clock) || w.fireflies) && this.ok('flake') && this.flakes.length < 4) {
      this.later('flake', this.range(2.5, 4));
      const dx = me.facing * 26 + this.range(-9, 9);
      this.flakes.push({ x: me.pos.x + dx, y: me.pos.y - 62 - 90, ph: this.rng() * TAU, landed: null, dx, dy: -60 - this.range(0, 4) });
    }
    for (const f of this.flakes) {
      if (f.landed !== null) { f.landed += dt; f.x = me.pos.x + f.dx; f.y = me.pos.y + f.dy; continue; }
      f.y += 38 * dt;
      f.x += Math.sin(this.t * 1.6 + f.ph) * 12 * dt;
      f.dx = f.x - me.pos.x;
      if (f.y >= me.pos.y - 60) { f.landed = 0; f.dy = -60 - this.range(0, 4); }
    }
    this.flakes = this.flakes.filter((f) => (f.landed === null ? me.loafing || f.y < me.pos.y - 90 : f.landed < 2));

    // ---- spring: a white butterfly settles near her nose while she sleeps
    const b = this.butterfly;
    if (!b && Props.spring(month) && me.sleeping && this.ok('butterfly') && this.rng() < dt / 80) {
      this.later('butterfly', this.range(900, 1800));
      const side: 1 | -1 = this.rng() < 0.5 ? 1 : -1;
      this.butterfly = { state: 'in', t: 0, x: me.pos.x + side * 320, y: me.pos.y - 150, side };
    }
    if (this.butterfly) {
      const bf = this.butterfly;
      bf.t += dt;
      const nose = { x: me.pos.x + me.facing * 48, y: me.pos.y - 30 };
      if (bf.state === 'in') {
        const k = clamp(bf.t / 3.2, 0, 1), e = k * k * (3 - 2 * k);
        bf.x = (me.pos.x + bf.side * 320) + (nose.x - (me.pos.x + bf.side * 320)) * e + Math.sin(bf.t * 7) * 10 * (1 - e);
        bf.y = (me.pos.y - 150) + (nose.y - (me.pos.y - 150)) * e + Math.sin(bf.t * 9) * 12 * (1 - e);
        if (k >= 1) { bf.state = 'perch'; bf.t = 0; }
      } else if (bf.state === 'perch') {
        bf.x = nose.x; bf.y = nose.y;
        if (bf.t > 6 || !me.sleeping && bf.t > 4.5) { bf.state = 'out'; bf.t = 0; }
      } else {
        bf.x += bf.side * 55 * dt; bf.y -= 48 * dt + Math.sin(bf.t * 8) * 0.6;
        if (bf.t > 3.5) this.butterfly = null;
      }
    }

    // ---- paper airplane: rare, glides in from one side and sinks gently through her part of the room
    if (!this.plane && this.ok('plane') && !w.fullscreenApp && !w.presenting && this.rng() < dt / 40) {
      this.later('plane', this.range(1200, 2400));
      const dir: 1 | -1 = this.rng() < 0.5 ? 1 : -1;
      const vx = dir * this.range(95, 120);
      const ground = me.surfaceY;                            // wherever she is standing, so it passes within her reach
      const yEnd = Math.max(s.y + 80, ground - this.range(190, 250));   // comes down through the height she can leap to
      const y0 = Math.max(s.y + 40, Math.min(yEnd - 60, ground - this.range(420, 520)));
      this.plane = { x: dir === 1 ? s.x - 30 : s.x + s.w + 30, y: y0, vx, vy: (yEnd - y0) / ((s.w + 60) / Math.abs(vx)), age: 0, batted: null, rot: 0 };
    }
    const p = this.plane;
    if (p) {
      p.age += dt;
      if (p.batted !== null) {
        // knocked: a short arc, then it drops like paper, swinging side to side, and settles on the floor
        p.batted += dt;
        const landed = p.y >= floorY - 4;
        if (!landed) {
          p.vy = Math.min(p.vy + 330 * dt, 120);             // gravity with a paper-like terminal speed
          p.vx *= Math.max(0, 1 - 1.4 * dt);
          p.x += (p.vx + Math.sin(p.batted * 5) * 55) * dt; p.y += p.vy * dt;
          p.rot = Math.sin(p.batted * 5) * 0.7 + p.vx * 0.004;
        } else {
          p.y = floorY - 4; p.rot *= 0.9; p.landedT = (p.landedT ?? 0) + dt;
          if (p.slide) { p.x += p.slide * dt; p.slide *= Math.max(0, 1 - 3.2 * dt); if (Math.abs(p.slide) < 2) p.slide = 0; p.rot += p.slide * dt * 0.01; }
        }
      } else {
        // a paper glider: nose dips and speeds up, flattens and climbs a little, slows, dips again, drifting down overall
        const ph = p.age * 1.7;
        const sink = p.sink ??= p.vy;
        p.vy = sink + Math.cos(ph) * 55;
        const speed = Math.abs(p.vx0 ??= p.vx) * (1 + 0.22 * Math.sin(ph));
        p.vx = Math.sign(p.vx0) * speed;
        p.rot = Math.atan2(p.vy, Math.abs(p.vx)) * 1.1 + Math.sin(ph * 0.5) * 0.06;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
      if (p.x < s.x - 80 || p.x > s.x + s.w + 80 || p.y > floorY + 40 || (p.landedT ?? 0) > 9 || p.age > 90) this.plane = null;
    }

    // ---- paper ball rolling along a surface
    if (this.ball) {
      const ba = this.ball;
      ba.age += dt;
      ba.vx *= Math.max(0, 1 - 0.9 * dt);
      ba.x += ba.vx * dt;
      if (ba.x < ba.lo || ba.x > ba.hi) { ba.x = clamp(ba.x, ba.lo, ba.hi); ba.vx *= -0.4; }
      ba.rot += (ba.vx * dt) / 7;
      if (ba.age > 3.6) this.ball = null;
    }

    // ---- trophy: ages out, and follows the surface it sits on
    if (this.trophy) {
      const tr = this.trophy;
      tr.age += dt;
      if (tr.surface === 'floor') tr.y = floorY;
      else {
        const win = w.windows.find((v) => v.id === tr.surface);
        if (!win) this.trophy = null;
        else { tr.y = win.y; tr.x = win.x + tr.dx; }
      }
      if (this.trophy && tr.age > 1800) this.trophy = null;
    }

    // ---- yarn trail behind the pointer
    if (w.laser) {
      if (this.t - this.trailAt > 0.04) {
        this.trailAt = this.t;
        this.trail.push({ x: w.cursor.x, y: w.cursor.y });
        if (this.trail.length > 9) this.trail.shift();
      }
    } else this.trail.length = 0;
  }

  // ---------------------------------------------------------------- queries

  leafNear(me: Me, reach = 300): Leaf | null {
    const lf = this.leaf;
    return lf && !lf.hit && Math.abs(lf.x - me.pos.x) < reach ? lf : null;
  }

  planeNear(me: Me): Plane | null {
    const p = this.plane;
    return p && p.batted === null && Math.abs(p.x - me.pos.x) < 1400 && p.y < me.pos.y ? p : null;
  }

  // ---------------------------------------------------------------- effects

  batLeaf(dir: 1 | -1) {
    if (this.leaf && !this.leaf.hit) this.leaf.hit = { vx: dir * 190, vy: -260, t: 0 };
  }
  batPlane(dir: 1 | -1) {
    if (this.plane && this.plane.batted === null) { this.plane.batted = 0; this.plane.vx = dir * 150; this.plane.vy = -130; }
  }
  /** her paw skids the fallen plane along the floor, and it stays a while longer */
  nudgePlane(dir: 1 | -1) {
    const p = this.plane;
    if (p && p.batted !== null && p.landedT !== undefined) { p.slide = dir * 150; p.landedT = 0; }
  }
  rollBall(x: number, y: number, dir: 1 | -1, lo: number, hi: number) {
    this.ball = { x, y, vx: dir * 230, age: 0, rot: 0, lo, hi };
  }
  placeTrophy(x: number, y: number, surface: Surface, winX: number) {
    this.trophy = { x, y, kind: Math.floor(this.rng() * 3), surface, age: 0, dx: x - winX };
  }
  clearTrophy() { this.trophy = null; }

  // ---------------------------------------------------------------- output

  out(w: World, me: Me, extra: { flow: boolean }): PropOut[] {
    const o: PropOut[] = [];
    for (const m of this.motes) {
      const fade = Math.min(1, m.age / 2.5, (m.life - m.age) / 2.5) * (1 - m.gone);
      o.push({ kind: 'mote', x: m.x, y: m.y, a: fade * (0.5 + 0.5 * Math.sin(m.age * 2.1 + m.ph) ** 2) * (1 - 0.25 * m.vk) + 0.25 * m.vk * fade, r: 0, s: 1.15 + 0.3 * m.z + 0.15 * Math.sin(m.age + m.ph), v: m.vk > 0.6 ? 1 : 0 });
    }
    if (this.leaf) o.push({ kind: 'leaf', x: this.leaf.x, y: this.leaf.y, a: this.leaf.hit ? Math.max(0, 1 - Math.max(0, this.leaf.hit.t - 2.5)) : 1, r: this.leaf.rot, s: 1 });
    for (const f of this.flakes) {
      const melt = f.landed === null ? 0 : f.landed / 2;
      o.push({ kind: 'flake', x: f.x, y: f.y, a: 1 - melt, r: 0, s: 1 - 0.6 * melt });
    }
    if (this.butterfly) {
      const bf = this.butterfly;
      const open = bf.state === 'perch' ? (Math.sin(bf.t * 2.2) > 0.3 ? 1 : 0) : Math.sin(bf.t * 22) > 0 ? 1 : 0;
      o.push({ kind: 'butterfly', x: bf.x, y: bf.y, a: 1, r: bf.state === 'perch' ? 0 : -bf.side * 0.3, s: 1, v: open });
    }
    if (this.plane) o.push({ kind: 'plane', x: this.plane.x, y: this.plane.y, a: this.plane.landedT ? Math.max(0, 1 - Math.max(0, this.plane.landedT - 6.5) / 2.5) : 1, r: this.plane.rot, s: this.plane.vx < 0 ? -1 : 1 });
    if (this.ball) o.push({ kind: 'ball', x: this.ball.x, y: this.ball.y - 7, a: this.ball.age > 3 ? Math.max(0, 1 - (this.ball.age - 3) / 0.6) : 1, r: this.ball.rot, s: 1 });
    if (this.trophy) o.push({ kind: 'trophy', x: this.trophy.x, y: this.trophy.y, a: 1, r: 0, s: 1, v: this.trophy.kind });
    if (extra.flow && me.loafing) {
      const q = (w.t % 6) / 6;
      o.push({ kind: 'sparkle', x: me.pos.x - me.facing * 58, y: me.pos.y - 64 - 16 * q, a: 0.7 * Math.sin(Math.PI * q), r: w.t * 0.8, s: 1 });
    }
    if (w.laser) this.trail.forEach((p, i) => o.push({ kind: 'yarn', x: p.x, y: p.y, a: (i + 1) / this.trail.length, r: 0, s: i === this.trail.length - 1 ? 1 : 0 }));
    return o;
  }
}

/** rects of floor that the windows keep dry (from a window's bottom edge down to the floor) */
export function dryZones(w: World, floorY: number): Rect[] {
  const z: Rect[] = [];
  for (const win of w.windows) {
    const y0 = win.y + win.h;
    if (floorY - y0 > 40) z.push({ x: win.x, y: y0, w: win.w, h: floorY - y0 });
  }
  return z;
}
