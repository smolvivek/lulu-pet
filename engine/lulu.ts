import type { Frame, Input, Pose, Surface, Vec, WinRect, World } from './types.ts';
import { mulberry32 } from './rng.ts';
import { beamXAt, schedule, sunbeam, zoomiesHour } from './clock.ts';

const SPEED = { walk: 42, trot: 120, run: 280, zoom: 430, pounce: 380 };
const GRAVITY = 1500;
const MIN_PERCH_W = 140;
const EDGE = 18;
const JUMP_TIME = 0.65;
const JUMP_ARC = 80;
const NOGO_PAD = 20;
/** how far from a screen/window edge she stays when choosing where to wander (no wall-bumping) */
const ROAM_MARGIN = 70;

interface Action {
  name: string;
  pose: Pose;
  dur: number;
  mood?: 'gentle' | 'playful';
  speed?: number;
  targetX?: number;
  jumpTo?: { x: number; y: number; surface: Surface };
  from?: Vec;
  endless?: boolean;
  /** keeps running through the idle table without being counted as an idle repeat */
  system?: boolean;
}

interface IdleDef {
  name: string;
  pose: Pose;
  dur?: [number, number];
  move?: 'walk' | 'trot';
  w: number;
  cd?: number;
  still?: boolean; // allowed while typing / reduce motion
}

const IDLE: IdleDef[] = [
  { name: 'sit', pose: 'sit', dur: [3, 7], w: 3, still: true },
  { name: 'loaf', pose: 'loaf', dur: [6, 14], w: 3, still: true },
  { name: 'blink', pose: 'blink', dur: [1.2, 1.6], w: 4, still: true },
  { name: 'tail', pose: 'tail', dur: [1.4, 2], w: 2 },
  { name: 'ear', pose: 'ear', dur: [0.8, 1.2], w: 2 },
  { name: 'groom', pose: 'groom', dur: [4, 7], w: 2 },
  { name: 'stretch', pose: 'stretch', dur: [2.6, 3.2], w: 1, cd: 60 },
  { name: 'yawn', pose: 'yawn', dur: [1.8, 2.4], w: 1, cd: 90 },
  { name: 'lie', pose: 'lie', dur: [6, 14], w: 1, still: true },
  { name: 'walk', pose: 'walk', move: 'walk', w: 2 },
  { name: 'trot', pose: 'trot', move: 'trot', w: 1, cd: 30 },
];

const INTERRUPTIBLE = new Set([
  'sit', 'loaf', 'blink', 'tail', 'ear', 'groom', 'walk', 'trot', 'lie', 'listen', 'watch', 'stretch', 'yawn', 'tv', 'nudge',
]);

export interface LuluOptions {
  seed?: number;
  /** x to spawn at; defaults to 70% across the screen */
  spawnX?: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class Lulu {
  private rng: () => number;
  private opts: LuluOptions;
  private w!: World;
  private inited = false;
  private pos: Vec = { x: 0, y: 0 };
  private vy = 0;
  private facing: 1 | -1 = 1;
  private on: Surface | null = null;
  private action: Action = { name: 'fall', pose: 'fall', dur: Infinity, endless: true, system: true };
  private actionT = 0;
  private done = false;
  private queue: Action[] = [];
  private cd: Record<string, number> = {};
  private lastIdle = '';
  private meow = false;
  private hidden = false;
  private prevRects = new Map<number, { x: number; y: number }>();
  private prevMusic: 'stopped' | 'playing' = 'stopped';
  private prevTrack: number | null = null;
  private prevTv = false;
  private prevNudge = false;
  private nearT = 0;
  private ball: Vec | null = null;
  private lastT = 0;
  /** current ground speed (px/s, >=0) and the direction she is actually travelling */
  private v = 0;
  private vdir: 1 | -1 = 1;
  /** the wind-down chain (groom, yawn, loaf, lie) has been played for the coming sleep window */
  private settled = false;
  /** she was lifted out of deep sleep: wake groggily once she is back on her feet */
  private groggy = false;
  private prevActive: number | null = null;
  /** seconds the sunbeam has been away from where she is dozing */
  private beamAwayT = 0;

  constructor(opts: LuluOptions = {}) {
    this.opts = opts;
    this.rng = mulberry32(opts.seed ?? 1);
  }

  step(w: World, input: Input, dt: number): Frame {
    this.w = w;
    this.meow = false;
    if (!this.inited) this.init(w);

    if (w.presenting || w.fullscreenApp) {
      this.hidden = true;
      this.prevMusic = w.music;
      return this.frame();
    }
    this.hidden = false;

    this.handleInput(input);
    this.watchMusic();
    this.watchTv();
    this.watchBreak();

    if (this.action.name === 'carried') {
      this.pos = { x: w.cursor.x, y: w.cursor.y + 62 }; // scruff of the neck at the cursor
      this.on = null;
      this.vy = 0;
      this.actionT += dt;
      this.clampToScreen();
      this.lastT = w.t;
      return this.frame();
    }

    this.ride();
    this.airborne(dt);
    this.hopAwayCheck(dt);
    this.sleepCycle(dt);
    this.actionT += dt;
    this.runAction(dt);
    if (this.done || (!this.action.endless && this.actionT >= this.action.dur)) {
      this.beginAction(this.nextAction());
    }
    this.clampToScreen();
    this.rememberRects();
    this.lastT = w.t;
    return this.frame();
  }

  // ---------------------------------------------------------------- setup

  private init(w: World) {
    this.inited = true;
    const s = w.screen;
    this.pos = { x: this.opts.spawnX ?? s.x + s.w * 0.7, y: s.y + 20 };
    this.on = null;
    this.prevMusic = w.music;
    this.prevTrack = w.trackChangedAt;
    this.rememberRects();
    // arrival: drop in, look around, pick a spot
    this.queue = [
      this.mk('ear', 'ear', 1),
      this.mk('blink', 'blink', 1.3),
      this.mk('sit', 'sit', 3),
    ];
  }

  private mk(name: string, pose: Pose, dur: number, extra: Partial<Action> = {}): Action {
    return { name, pose, dur, ...extra };
  }

  private rememberRects() {
    this.prevRects.clear();
    for (const win of this.w.windows) this.prevRects.set(win.id, { x: win.x, y: win.y });
  }

  // ---------------------------------------------------------------- geometry

  private floorY() {
    return this.w.screen.y + this.w.screen.h;
  }

  private perchable(win: WinRect): boolean {
    const s = this.w.screen;
    return win.w >= MIN_PERCH_W && win.y >= s.y + 60 && win.y <= this.floorY() - 80;
  }

  private span(): [number, number] {
    const s = this.w.screen;
    const full: [number, number] = [s.x + EDGE, s.x + s.w - EDGE];
    if (typeof this.on !== 'number') return full;
    const win = this.w.windows.find((v) => v.id === this.on);
    if (!win) return full;
    return [Math.max(full[0], win.x + EDGE), Math.min(full[1], win.x + win.w - EDGE)];
  }

  /** where she is happy to wander: the span minus a margin from the edges */
  private roam(): [number, number] {
    const [lo, hi] = this.span();
    const m = Math.min(ROAM_MARGIN, (hi - lo) / 4);
    return [lo + m, hi - m];
  }

  private inNoGo(x: number): boolean {
    const y = this.pos.y - 4;
    return this.w.noGo.some(
      (r) => x >= r.x - NOGO_PAD && x <= r.x + r.w + NOGO_PAD && y >= r.y - NOGO_PAD && y <= r.y + r.h + NOGO_PAD,
    );
  }

  private clampToScreen() {
    const s = this.w.screen;
    this.pos.x = clamp(this.pos.x, s.x, s.x + s.w);
    this.pos.y = clamp(this.pos.y, s.y, this.floorY());
  }

  // ---------------------------------------------------------------- input

  private handleInput(input: Input) {
    if (input.ball !== undefined) this.ball = input.ball;
    // A press and release that land in the same frame are a tap, not a pick-up (else she would stay stuck to the cursor).
    if (input.pickUp && !input.drop) {
      if (this.action.name === 'sleep') this.groggy = true;
      this.startNow({ name: 'carried', pose: 'carried', dur: Infinity, endless: true, system: true });
    } else if (input.drop && this.action.name === 'carried') {
      this.on = null;
      this.vy = 0;
      this.startNow({ name: 'fall', pose: 'fall', dur: Infinity, endless: true, system: true });
    }
    if (input.click && this.action.name !== 'carried') {
      this.meow = true;
      if (this.action.name === 'sleep') {
        this.meow = false; // she is asleep: no cheerful meow, only a grumpy wake-up
        this.pokeAwake();
      } else if (this.action.name === 'nap' || this.action.name === 'sunnap') {
        this.wakeNap();
      } else if (INTERRUPTIBLE.has(this.action.name)) {
        this.startNow(this.mk('ear', 'ear', 0.7, { system: true }));
      }
    }
  }

  private startNow(a: Action) {
    this.beginAction(a);
  }

  private watchMusic() {
    const w = this.w;
    const asleep = this.action.name === 'sleep' || this.action.name === 'nap' || this.action.name === 'sunnap';
    if (!asleep && this.action.name !== 'carried') {
      if (this.prevMusic === 'stopped' && w.music === 'playing') {
        this.queue = [this.mk('listen', 'listen', 8 + this.rng() * 6)];
        if (INTERRUPTIBLE.has(this.action.name)) this.startNow(this.mk('ear', 'ear', 1, { system: true }));
      } else if (this.prevMusic === 'playing' && w.music === 'stopped') {
        this.queue = [this.mk('sit', 'sit', 2.5)];
        if (INTERRUPTIBLE.has(this.action.name)) this.startNow(this.mk('yawn', 'yawn', 2, { system: true }));
      } else if (w.music === 'playing' && w.trackChangedAt !== this.prevTrack) {
        this.queue.unshift(this.mk('blink', 'blink', 1.2));
        if (INTERRUPTIBLE.has(this.action.name)) this.startNow(this.mk('ear', 'ear', 0.9, { system: true }));
      }
    }
    this.prevMusic = w.music;
    this.prevTrack = w.trackChangedAt;
  }

  // ---------------------------------------------------------------- TV

  /** The TV came on: she turns round to watch. It went off: a stretch, show's over. */
  private watchTv() {
    const on = !!this.w.watchingTv;
    if (on !== this.prevTv && INTERRUPTIBLE.has(this.action.name)) {
      this.queue = on ? [this.mk('tv', 'watch', this.range(12, 20))] : [];
      this.startNow(on ? this.mk('ear', 'ear', 1, { system: true }) : this.mk('stretch', 'stretch', 2.6, { system: true }));
    }
    this.prevTv = on;
  }

  /** Break buddy: trot over to the cursor, say so once, then wait there. A click is handled by the app. */
  private watchBreak() {
    const due = !!this.w.breakNudge;
    if (due && !this.prevNudge) {
      // Not while she is mid-air or being held; try again next frame.
      if (this.action.name === 'sleep') return; // deep sleep ignores passive events; she comes when she wakes
      if (!INTERRUPTIBLE.has(this.action.name) && this.action.name !== 'nap' && this.action.name !== 'sunnap') return;
      const [lo, hi] = this.span();
      const side = this.pos.x < this.w.cursor.x ? -1 : 1;
      this.meow = true;
      this.queue = [this.mk('nudge', 'sit', 6)];
      this.startNow(this.mk('come', 'trot', 12, { speed: SPEED.trot, targetX: clamp(this.w.cursor.x + side * 60, lo, hi), system: true }));
    }
    this.prevNudge = due;
  }

  // ---------------------------------------------------------------- physics

  private ride() {
    if (typeof this.on === 'number') {
      const win = this.w.windows.find((v) => v.id === this.on);
      const prev = this.prevRects.get(this.on as number);
      if (!win || this.pos.x < win.x - 1 || this.pos.x > win.x + win.w + 1) {
        this.on = null;
        this.vy = 0;
        if (this.action.name !== 'jump') {
          this.startNow({ name: 'fall', pose: 'fall', dur: Infinity, endless: true, system: true });
        }
      } else {
        if (prev) this.pos.x += win.x - prev.x;
        this.pos.y = win.y;
        const [lo, hi] = this.span();
        this.pos.x = clamp(this.pos.x, lo, hi);
      }
    } else if (this.on === 'floor') {
      this.pos.y = this.floorY();
    }
  }

  private airborne(dt: number) {
    if (this.on !== null || this.action.name === 'jump') return;
    if (this.action.name !== 'fall') {
      this.startNow({ name: 'fall', pose: 'fall', dur: Infinity, endless: true, system: true });
    }
    const prevY = this.pos.y;
    this.vy += GRAVITY * dt;
    this.pos.y += this.vy * dt;
    let best: { y: number; s: Surface } | null = null;
    for (const win of this.w.windows) {
      if (
        this.perchable(win) &&
        this.pos.x >= win.x + EDGE && this.pos.x <= win.x + win.w - EDGE &&
        prevY <= win.y + 0.5 && this.pos.y >= win.y
      ) {
        if (!best || win.y < best.y) best = { y: win.y, s: win.id };
      }
    }
    if (!best && this.pos.y >= this.floorY()) best = { y: this.floorY(), s: 'floor' };
    if (best) {
      this.pos.y = best.y;
      this.on = best.s;
      this.vy = 0;
      this.beginAction(this.mk('land', 'land', 0.4, { system: true }));
    }
  }

  // ---------------------------------------------------------------- behaviours

  private hopAwayCheck(dt: number) {
    const w = this.w;
    const near = Math.hypot(w.cursor.x - this.pos.x, w.cursor.y - (this.pos.y - 30)) < 70;
    this.nearT = near && w.cursorIdleSec < 0.4 ? this.nearT + dt : 0;
    // While she is asking you to take a break she stays put, so you can click her.
    if (!w.breakNudge && this.nearT > 1.2 && INTERRUPTIBLE.has(this.action.name) && this.cdOk('hop') && this.on !== null) {
      this.cd.hop = w.t + 8;
      this.nearT = 0;
      const [lo, hi] = this.roam();
      const dir = this.pos.x >= w.cursor.x ? 1 : -1;
      let tx = clamp(this.pos.x + dir * 220, lo, hi);
      if (Math.abs(tx - this.pos.x) < 60) tx = clamp(this.pos.x - dir * 220, lo, hi);
      this.queue = [];
      this.startNow(this.mk('hop', 'trot', 10, { speed: SPEED.trot, targetX: tx, system: true }));
    }
  }

  // ---------------------------------------------------------------- sleep and light

  private clock(): number {
    return (this.w.clock ?? this.w.hour) % 24;
  }

  private beam() {
    return sunbeam(this.clock(), this.w.screen);
  }

  /** x of the sunbeam on the surface she is standing on, if she could walk there. */
  private beamSpot(): number | null {
    const b = this.beam();
    if (!b.active || b.strength < 0.35 || this.on === null) return null;
    const [rlo, rhi] = this.roam();
    const x = beamXAt(b, this.pos.y, this.floorY());
    return x >= rlo && x <= rhi ? x : null;
  }

  private inBeam(): boolean {
    const spot = this.beamSpot();
    const b = this.beam();
    return spot !== null && Math.abs(this.pos.x - spot) < b.width * 0.45;
  }

  /** Per-frame sleep bookkeeping: schedule changes, who wakes whom. */
  private sleepCycle(dt: number) {
    const w = this.w;
    const sched = schedule(this.clock());
    if (!sched.inWindow && !sched.windDown) this.settled = false;
    const act = this.action.name;

    // A window opened while she was dozing lightly: she drifts into proper sleep.
    if (sched.inWindow && (act === 'nap' || act === 'sunnap')) {
      this.queue = [];
      this.startNow({ name: 'sleep', pose: 'sleep', dur: Infinity, endless: true, system: true });
      this.settled = true;
    }
    // The window closed: she wakes of her own accord.
    if (!sched.inWindow && act === 'sleep') {
      this.queue = [this.mk('yawn', 'yawn', 1.8)];
      this.startNow(this.mk('stretch', 'stretch', 2.6, { system: true }));
    }

    // Light nap: wakes at once for the cursor, the keyboard or a change of window.
    const focusChanged = w.activeWindow !== this.prevActive;
    this.prevActive = w.activeWindow;
    if (act === 'nap') {
      const close = Math.hypot(w.cursor.x - this.pos.x, w.cursor.y - (this.pos.y - 30)) < 80;
      if (w.userIdleSec < 2 || w.typing || close || focusChanged) this.wakeNap();
    }
    // Sunbeam doze: content with typing nearby, but she gets up for the cursor, and when the light moves on.
    if (act === 'sunnap') {
      const close = Math.hypot(w.cursor.x - this.pos.x, w.cursor.y - (this.pos.y - 30)) < 80 && w.cursorIdleSec < 0.5;
      const b = this.beam();
      const spot = this.beamSpot();
      const away = !b.active || spot === null || Math.abs(this.pos.x - spot) > b.width * 0.55;
      this.beamAwayT = away ? this.beamAwayT + dt : 0;
      if (close) this.wakeNap();
      else if (this.beamAwayT > 25) {
        this.beamAwayT = 0;
        this.queue = [];
        this.wakeNap();
      }
    }
  }

  /** ear twitch, stand, stretch. */
  private wakeNap() {
    this.queue = [this.mk('stand', 'stand', 0.7), this.mk('stretch', 'stretch', 2.6)];
    this.startNow(this.mk('ear', 'ear', 0.7, { system: true }));
  }

  /** Woken from deep sleep by a click or a lift: groggy, a little annoyed, and soon back to sleep. */
  private pokeAwake() {
    this.groggy = false;
    this.settled = true;
    this.queue = [
      this.mk('blink', 'blink', 1.4),
      this.mk('yawn', 'yawn', 2),
      this.mk('stretch', 'stretch', 2.6),
      this.mk('tail', 'tail', 1.6),
      this.mk('sit', 'sit', this.range(10, 15)),
    ];
    this.startNow(this.mk('ear', 'ear', 0.8, { system: true }));
  }

  /** Where she goes before a sleep: the sunbeam if there is one, else the nearer quiet end of her ledge. */
  private restingSpot(): number | null {
    const sun = this.beamSpot();
    if (sun !== null) return sun;
    const [rlo, rhi] = this.roam();
    const x = this.pos.x - rlo < rhi - this.pos.x ? rlo : rhi;
    return !this.inNoGo(x) && Math.abs(x - this.pos.x) > 80 ? x : null;
  }

  /** Wind-down before a window, and settling inside one. Returns null when it is not sleep time. */
  private sleepy(): Action | null {
    const sched = schedule(this.clock());
    if (!sched.inWindow && !sched.windDown) return null;
    const bed = (): Action[] => sched.inWindow
      ? [{ name: 'sleep', pose: 'sleep', dur: Infinity, endless: true }]
      : [];
    if (this.settled) {
      // Already played the routine (or just been poked awake): go straight back down.
      if (sched.inWindow) {
        this.queue = bed();
        return this.mk('loaf', 'loaf', this.range(3, 5));
      }
      return null; // wound down, waiting for the window: ordinary quiet idling, see decide()
    }
    this.settled = true;
    const spot = this.restingSpot();
    this.queue = [
      this.mk('groom', 'groom', this.range(4, 6)),
      this.mk('yawn', 'yawn', 2),
      this.mk('loaf', 'loaf', this.range(5, 8)),
      this.mk('lie', 'lie', this.range(4, 6)),
      ...bed(),
    ];
    if (spot !== null) {
      return this.mk('settle', 'walk', 25, { speed: SPEED.walk, targetX: spot, system: true });
    }
    return this.queue.shift()!;
  }

  private cdOk(name: string) {
    return (this.cd[name] ?? 0) <= this.w.t;
  }

  private range(a: number, b: number) {
    return a + this.rng() * (b - a);
  }

  private beginAction(a: Action) {
    if (a.targetX === undefined || !a.speed) this.v = 0;
    this.action = a;
    this.actionT = 0;
    this.done = false;
    if (a.jumpTo) {
      a.from = { ...this.pos };
      this.facing = a.jumpTo.x >= this.pos.x ? 1 : -1;
      this.on = null;
      this.vy = 0;
    }
    if (a.targetX !== undefined && Math.abs(a.targetX - this.pos.x) > 1) {
      this.facing = a.targetX >= this.pos.x ? 1 : -1;
    }
  }

  /** walking/trotting/running follows her real speed, so she visibly speeds up and slows down */
  private gaitPose(): Pose {
    const p = this.action.pose;
    if (p !== 'walk' && p !== 'trot' && p !== 'run') return p;
    if (this.v < 6) return 'stand';
    return this.v < 75 ? 'walk' : this.v < 210 ? 'trot' : 'run';
  }

  private frame(): Frame {
    return {
      pos: { ...this.pos },
      facing: this.facing,
      pose: this.gaitPose(),
      poseTime: this.actionT,
      action: this.action.name,
      mood: this.action.mood ?? 'gentle',
      meow: this.meow,
      visible: !this.hidden,
      standingOn: this.on,
      warm: this.warmth(),
      groundY: this.groundBelow(),
    };
  }

  private warmth(): number {
    if (this.hidden || !this.inited) return 0;
    const b = this.beam();
    if (!b.active) return 0;
    const d = Math.abs(this.pos.x - beamXAt(b, this.pos.y, this.floorY()));
    return b.strength * Math.max(0, 1 - d / (b.width * 0.6));
  }

  /** y of whatever she would land on if she dropped now (her own y when she is standing). */
  private groundBelow(): number {
    if (this.on !== null) return this.pos.y;
    if (this.action.jumpTo) return this.action.jumpTo.y;
    let y = this.floorY();
    for (const win of this.w.windows) {
      if (this.perchable(win) && this.pos.x >= win.x + EDGE && this.pos.x <= win.x + win.w - EDGE && win.y >= this.pos.y - 1 && win.y < y) y = win.y;
    }
    return y;
  }

  private nextAction(): Action {
    const q = this.queue.shift();
    if (q) {
      if (IDLE.some((d) => d.name === q.name)) this.lastIdle = q.name;
      return q;
    }
    return this.decide();
  }

  private runAction(dt: number) {
    const a = this.action;
    if (a.jumpTo && a.from) {
      const k = clamp(this.actionT / JUMP_TIME, 0, 1);
      this.pos.x = a.from.x + (a.jumpTo.x - a.from.x) * k;
      const baseY = a.from.y + (a.jumpTo.y - a.from.y) * k;
      this.pos.y = baseY - 4 * JUMP_ARC * k * (1 - k);
      if (k >= 1) {
        this.pos.x = a.jumpTo.x;
        this.pos.y = a.jumpTo.y;
        this.on = a.jumpTo.surface;
        this.vy = 0;
        this.beginAction(this.mk('land', 'land', 0.4, { system: true }));
      }
      return;
    }
    if (a.targetX !== undefined && a.speed) {
      const [lo, hi] = this.span();
      const target = clamp(a.targetX, lo, hi);
      const dx = target - this.pos.x;
      const dist = Math.abs(dx);
      const want: 1 | -1 = dx >= 0 ? 1 : -1;
      // Ease in and out: a cat gathers speed, and she brakes before the spot rather than stopping dead.
      const accel = a.speed / 0.45, brake = a.speed / 0.55;
      let vGoal = Math.min(a.speed, Math.max(Math.sqrt(2 * 0.55 * brake * dist), 10));
      if (want !== this.vdir && this.v > 15) vGoal = 0;          // turning around: slow down first
      else { this.vdir = want; this.facing = want; }
      this.v = this.v < vGoal ? Math.min(vGoal, this.v + accel * dt) : Math.max(vGoal, this.v - brake * dt);
      const step = this.v * dt;
      if (dist <= Math.max(step, 1.5)) {
        this.pos.x = target;
        this.v = 0;
        this.done = true;
      } else {
        this.pos.x += this.vdir * step;
      }
      if (a.name === 'pounce') {
        // a leap, not a slide
        a.from ??= { ...this.pos };
        const total = Math.max(1, Math.abs(target - a.from.x));
        const k = clamp(1 - Math.abs(target - this.pos.x) / total, 0, 1);
        this.pos.y -= 46 * Math.sin(Math.PI * k);
      }
    }
  }

  /** Walk out of a no-go zone if she ended up resting inside one. */
  private escapeNoGo(): Action | null {
    if (!this.inNoGo(this.pos.x)) return null;
    const [lo, hi] = this.span();
    for (let off = 60; off <= 600; off += 40) {
      for (const dir of [1, -1]) {
        const tx = this.pos.x + dir * off;
        if (tx >= lo && tx <= hi && !this.inNoGo(tx)) {
          this.lastIdle = 'walk';
          return this.mk('walk', 'walk', 20, { speed: SPEED.walk, targetX: tx });
        }
      }
    }
    return null;
  }

  private pickWeighted<T extends { w: number }>(items: T[]): T {
    const total = items.reduce((n, i) => n + i.w, 0);
    let r = this.rng() * total;
    for (const i of items) {
      r -= i.w;
      if (r <= 0) return i;
    }
    return items[items.length - 1]!;
  }

  private decide(): Action {
    const w = this.w;
    const now = w.t;
    const still = w.typing || w.reduceMotion;
    const night = w.hour >= 23 || w.hour < 6;
    const [lo, hi] = this.span();
    const [rlo, rhi] = this.roam();

    if (this.groggy) {
      this.groggy = false;
      this.pokeAwake();
      return this.queue.shift()!;
    }

    const out = this.escapeNoGo();
    if (out) return out;

    // Sleep time, or the ten minutes before it.
    const sleepy = this.sleepy();
    if (sleepy) return sleepy;
    const windingDown = schedule(this.clock()).windDown;

    // The user has gone away: a light nap (loaf or lie) until they are back.
    if (w.userIdleSec >= (night ? 30 : 60)) {
      this.queue = [{ name: 'nap', pose: this.rng() < 0.6 ? 'loaf' : 'lie', dur: Infinity, endless: true }];
      return this.mk('yawn', 'yawn', 1.8);
    }

    if (w.breakNudge) return this.mk('nudge', 'sit', 6);

    // Warmth: the sunbeam is on her ledge, so she goes and sits in it, grooms, and dozes.
    const spot = this.beamSpot();
    if (!windingDown && !still && spot !== null && !this.inBeam() && this.cdOk('warm')) {
      this.cd.warm = now + 20;
      this.queue = [
        this.mk('sit', 'sit', 1.5),
        this.mk('groom', 'groom', this.range(4, 6)),
        this.mk('loaf', 'loaf', this.range(4, 6)),
        { name: 'sunnap', pose: 'loaf', dur: Infinity, endless: true },
      ];
      return this.mk('seek', 'walk', 40, { speed: SPEED.walk * 1.2, targetX: spot });
    }
    if (!windingDown && spot !== null && this.inBeam() && !still && this.cdOk('sunbathe') && w.userIdleSec > 20) {
      this.cd.sunbathe = now + 60;
      this.queue = [this.mk('groom', 'groom', 4), { name: 'sunnap', pose: 'loaf', dur: Infinity, endless: true }];
      return this.mk('loaf', 'loaf', 3);
    }

    // Play: a tossed ball.
    if (this.ball && this.on === 'floor' && !still) {
      const b = this.ball;
      this.ball = null;
      this.queue = [this.mk('sit', 'sit', 2)];
      return this.mk('chase', 'run', 10, { speed: SPEED.run, targetX: clamp(b.x, lo, hi), mood: 'playful' });
    }

    // Play: the cursor has been idle for a while. Watch, crouch, pounce, pretend nothing happened.
    if (!still && !windingDown && w.cursorIdleSec >= 25 && this.cdOk('pounce') && this.on !== null) {
      this.cd.pounce = now + 90;
      this.queue = [
        this.mk('crouch', 'crouch', 0.7, { mood: 'playful' }),
        this.mk('pounce', 'pounce', 6, { speed: SPEED.pounce, targetX: clamp(w.cursor.x, lo, hi), mood: 'playful' }),
        this.mk('groom', 'groom', 3.5),
      ];
      return this.mk('watch', 'watch', 3, { mood: 'playful' });
    }

    // Follow the user's working window, like a cat following you around the house.
    if (!still && !windingDown && w.activeWindow !== null && w.activeWindow !== this.on && this.cdOk('follow') && this.rng() < 0.5) {
      const win = w.windows.find((v) => v.id === w.activeWindow);
      if (win && this.perchable(win)) {
        this.cd.follow = now + 45;
        const rise = this.pos.y - win.y;
        const toX = clamp(this.pos.x, win.x + EDGE + 10, win.x + win.w - EDGE - 10);
        if (rise <= 520) {
          const jump = this.mk('jump', 'jump', JUMP_TIME, {
            jumpTo: { x: toX, y: win.y, surface: win.id }, mood: 'playful', system: true,
          });
          const gap = toX - this.pos.x;
          if (Math.abs(gap) > 420) {
            this.queue = [jump];
            const stop = toX - Math.sign(gap) * 300;
            return this.mk('approach', 'trot', 12, { speed: SPEED.trot, targetX: clamp(stop, lo, hi) });
          }
          return jump;
        }
      }
    }

    // Rare: zoomies. Short bursts with a stop-and-stare between, never wall to wall.
    if (!still && !windingDown && zoomiesHour(this.clock()) && this.on !== null && rhi - rlo > 400 && this.cdOk('zoom') && this.rng() < 0.05) {
      this.cd.zoom = now + 180;
      const dir1 = this.pos.x - rlo > rhi - this.pos.x ? -1 : 1;
      const t1 = clamp(this.pos.x + dir1 * this.range(280, 520), rlo, rhi);
      const t2 = clamp(t1 - dir1 * this.range(200, 420), rlo, rhi);
      this.queue = [
        this.mk('stare', 'sit', this.range(0.7, 1.3), { mood: 'playful' }),
        this.mk('zoom', 'run', 10, { speed: SPEED.zoom * 0.8, targetX: t2, mood: 'playful' }),
        this.mk('sit', 'sit', this.range(2, 3.5)),
        this.mk('groom', 'groom', 4),
      ];
      return this.mk('zoom', 'run', 10, { speed: SPEED.zoom * 0.8, targetX: t1, mood: 'playful' });
    }

    // Movie night: mostly sits and watches along.
    if (w.watchingTv && !w.typing && this.rng() < 0.7) {
      return this.mk('tv', this.rng() < 0.7 ? 'watch' : 'loaf', this.range(12, 20));
    }

    // Listening, not dancing: stillness with ears turned.
    if (w.music === 'playing' && !w.typing && !w.reduceMotion && this.rng() < 0.45) {
      return this.mk('listen', 'listen', this.range(8, 14));
    }

    // Ordinary idling.
    const pool = IDLE.filter(
      (d) => d.name !== this.lastIdle && (this.cd[d.name] ?? 0) <= now && (!(still || windingDown) || d.still),
    ).map((d) => ({ d, w: d.w * (night && (d.name === 'lie' || d.name === 'loaf') ? 2 : 1) }));
    const pick = this.pickWeighted(pool).d;
    this.lastIdle = pick.name;
    if (pick.cd) this.cd[pick.name] = now + pick.cd;

    if (pick.move) {
      const dist = pick.move === 'walk' ? this.range(80, 300) : this.range(150, 420);
      for (let i = 0; i < 6; i++) {
        const dir = this.rng() < 0.5 ? -1 : 1;
        const tx = clamp(this.pos.x + dir * dist, rlo, rhi);
        if (Math.abs(tx - this.pos.x) > 40 && !this.inNoGo(tx)) {
          return this.mk(pick.name, pick.pose, 30, {
            speed: (pick.move === 'walk' ? SPEED.walk : SPEED.trot) * this.range(0.85, 1.15),
            targetX: tx,
            mood: pick.move === 'trot' ? 'playful' : 'gentle',
          });
        }
      }
      this.lastIdle = 'sit';
      return this.mk('sit', 'sit', this.range(3, 7));
    }
    const [a, b] = pick.dur ?? [3, 6];
    return this.mk(pick.name, pick.pose, this.range(a, b));
  }
}
