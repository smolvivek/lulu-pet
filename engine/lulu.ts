import type { Frame, Input, Pose, Surface, Vec, WinRect, World } from './types.ts';
import { mulberry32 } from './rng.ts';
import { beamXAt, schedule, sunbeam, zoomiesHour } from './clock.ts';
import { Props, dryZones, type Me } from './props.ts';

const SKID_PX = 18;
const SPEED = { walk: 64, trot: 135, run: 280, zoom: 430, pounce: 380 };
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
  /** a jump that carries zoomies speed: leaves afterimages */
  ghost?: boolean;
  /** keep facing this x while the action runs (watching something) */
  faceX?: number;
  /** run once, `at` seconds into the action */
  fire?: { at: number; fn: () => void; done?: boolean };
  /** braking to a stop before it ends: its target is no longer re-aimed */
  ending?: boolean;
  /** run when the action finishes on its own */
  onEnd?: () => void;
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
  { name: 'sit', pose: 'sit', dur: [2, 5], w: 2, still: true },
  { name: 'loaf', pose: 'loaf', dur: [5, 10], w: 1.5, still: true },
  { name: 'blink', pose: 'blink', dur: [1.2, 1.6], w: 2, still: true },
  { name: 'tail', pose: 'tail', dur: [1.4, 2], w: 2 },
  { name: 'ear', pose: 'ear', dur: [0.8, 1.2], w: 2 },
  { name: 'groom', pose: 'groom', dur: [4, 7], w: 2 },
  { name: 'stretch', pose: 'stretch', dur: [2.6, 3.2], w: 1, cd: 60 },
  { name: 'yawn', pose: 'yawn', dur: [1.8, 2.4], w: 1, cd: 90 },
  { name: 'lie', pose: 'lie', dur: [6, 14], w: 1, still: true },
  { name: 'walk', pose: 'walk', move: 'walk', w: 14 },
  { name: 'trot', pose: 'trot', move: 'trot', w: 4, cd: 8 },
];

const INTERRUPTIBLE = new Set([
  'sit', 'loaf', 'blink', 'tail', 'ear', 'groom', 'walk', 'trot', 'lie', 'listen', 'watch', 'stretch', 'yawn', 'tv', 'nudge',
  'vigil', 'slowblink', 'peek', 'track', 'ambush', 'stalk', 'focus', 'shelter', 'planewatch', 'planefall', 'planesniff', 'planepaw', 'dotwatch',
]);

const NARROW_LEDGE = 250;
const HOP_REACH = 180;
const VIGIL_FROM = 1.5, VIGIL_TO = 4.5;
const GREET_AFTER = 5.5;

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
  // v2: greeting, petting, slow blinks, edge-tracking
  private prevClock = -1;
  private prevIdle = 0;
  private greeted = false;
  private cursorPrev: Vec | null = null;
  private cursorSpeed = 0;
  private cursorVx = 0;
  private petRev = 0;
  private petDir = 0;
  private petX = 0;
  private petLast = -99;
  private petUntil = -99;
  private petSeg = 0;
  private petPose: Pose = 'loaf';
  private trackT = 0;
  private tilt = 0;
  /** she has walked off an edge toward the next display and waits (hidden) for the host to move the overlay there */
  private crossWait: { side: 1 | -1; t: number } | null = null;
  /** which side the pointer is off-screen on, and for how long (the user is working on the next display) */
  private offSide: 1 | -1 | 0 = 0;
  private offT = 0;
  private prevFocus: number | null | undefined = undefined;
  /** hidden behind a fullscreen app, waiting at the top of the screen for it to end */
  private waiting = false;
  // v2 batch 2: carry pendulum and the zoomies skid
  private props: Props;
  private prevPomo: World['focus'] | undefined = undefined;
  private prevLaser = false;
  private dragT = 0;
  private prevIdle2 = 0;
  private bflyDone = false;
  private swing = 0;
  private swingV = 0;
  private skidV = 0;
  private skidDir: 1 | -1 = 1;

  constructor(opts: LuluOptions = {}) {
    this.opts = opts;
    this.rng = mulberry32(opts.seed ?? 1);
    this.props = new Props(mulberry32((opts.seed ?? 1) ^ 0x5bd1e995));
  }

  step(w: World, input: Input, dt: number): Frame {
    this.w = w;
    this.meow = false;
    if (!this.inited) this.init(w);

    if (w.presenting || w.fullscreenApp) {
      this.hidden = true;
      this.prevMusic = w.music;
      // Fullscreen: she goes to wait at the top-centre of the screen, ready for when the app lets go.
      if (w.fullscreenApp && !this.waiting) {
        this.waiting = true;
        const s = w.screen;
        this.pos = { x: s.x + s.w / 2, y: s.y + 100 };
        this.on = null;
        this.vy = 0;
        this.queue = [];
        this.facing = 1;
        this.action = this.mk('reveal', 'sit', Infinity, { endless: true, system: true });
        this.actionT = 0;
      }
      return this.frame();
    }
    this.hidden = false;
    if (this.waiting) {
      this.waiting = false;
      this.action = this.mk('reveal', 'watch', 3.5, { system: true });
      this.actionT = 0;
    }

    this.handleInput(input);
    if (this.crossWait) {
      // Off the edge, waiting for the host to bring the overlay to the next display. Never wait for long.
      if (w.t - this.crossWait.t > 4) this.endCross(null);
      else { this.lastT = w.t; return this.frame(); }
    }
    this.watchMusic();
    this.watchTv();
    this.watchBreak();
    this.watchGreeting();
    this.watchCursor(dt);
    this.watchFocusHop();
    this.watchPrey();
    this.watchWellbeing();
    this.watchLaser();
    this.watchDrag(dt);
    this.watchReturn();
    this.watchProps();
    this.props.step(w, dt, this.me(), this.floorY(), this.clock());

    if (this.action.name === 'carried') {
      this.pos = { x: w.cursor.x, y: w.cursor.y + 90 }; // scruff of the neck at the cursor
      this.pendulum(this.cursorVx, dt);
      this.on = null;
      this.vy = 0;
      this.actionT += dt;
      this.clampToScreen();
      this.lastT = w.t;
      return this.frame();
    }

    if (this.swing !== 0) { this.swing += (0 - this.swing) * Math.min(1, dt * 5); if (Math.abs(this.swing) < 1e-3) this.swing = 0; this.swingV = 0; }
    this.ride();
    this.airborne(dt);
    this.hopAwayCheck(dt);
    this.sleepCycle(dt);
    this.actionT += dt;
    this.runAction(dt);
    if ((this.done && this.action.name !== 'planefall') || (!this.action.endless && this.actionT >= this.action.dur && !this.braking(this.action))) {
      this.action.onEnd?.();
      this.beginAction(this.nextAction());
    }
    this.clampToScreen();
    this.rememberRects();
    this.trackHead(dt);
    this.lastT = w.t;
    return this.frame();
  }

  /** She is mid-stride in an action that is about to end: ask her to brake to a stop first (true while she still is moving). */
  private braking(a: Action): boolean {
    if (a.name !== 'planewatch' || this.v <= 12 || a.targetX === undefined) return false;
    a.ending = true;
    const brake = (a.speed ?? SPEED.walk) / 0.55;
    a.targetX = this.pos.x + this.vdir * Math.max(8, (this.v * this.v) / (2 * brake) * 1.6);   // a little way on, so she eases down instead of stopping dead
    return true;
  }

  /** She has reached the screen edge on the way to the next display: step out of sight and ask the host to move the overlay. */
  private requestCross(side: 1 | -1) {
    const [lo, hi] = this.span();
    if (Math.abs(this.pos.x - (side > 0 ? hi : lo)) > 70) return;       // never got to the edge: stay
    this.crossWait = { side, t: this.w.t };
    this.cd.cross = this.w.t + 150;
  }

  /** The overlay is on the next display (`from` is the edge she steps in from) or the move failed (null). */
  private endCross(from: 1 | -1 | null) {
    this.crossWait = null;
    this.queue = [];
    this.v = 0;
    if (from === null) { this.startNow(this.mk('sit', 'sit', 3, { system: true })); return; }
    const s = this.w.screen;
    this.pos = { x: from < 0 ? s.x + EDGE + 2 : s.x + s.w - EDGE - 2, y: this.floorY() };
    this.on = 'floor'; this.vy = 0; this.facing = from < 0 ? 1 : -1; this.vdir = this.facing;
    this.cd.cross = this.w.t + 150;
    this.queue = [this.mk('ear', 'ear', 1), this.mk('sit', 'sit', this.range(2, 4))];
    this.startNow(this.mk('enter', 'walk', 12, { speed: SPEED.walk * 1.3, targetX: this.pos.x + this.facing * this.range(130, 260), system: true }));
  }

  /** Walk off an edge onto the next display: when the pointer has been over there a while, and now and then on a whim. */
  private crossing(): Action | null {
    const w = this.w, nb = w.neighbors;
    if (!nb || (!nb.left && !nb.right) || this.on === null || !this.cdOk('cross')) return null;
    let side: 1 | -1 | 0 = 0;
    if (this.offT >= 25 && w.userIdleSec < 90 && (this.offSide < 0 ? nb.left : nb.right)) side = this.offSide;
    else if (this.rng() < 0.04) side = nb.left && nb.right ? (this.rng() < 0.5 ? -1 : 1) : nb.left ? -1 : 1;
    if (side === 0) return null;
    const floor = this.floorY();
    if (this.on !== 'floor') {
      const hop = this.hopTo('floor', floor, clamp(this.pos.x, this.w.screen.x + EDGE + 10, this.w.screen.x + this.w.screen.w - EDGE - 10), []);
      return hop;                                                       // down to the floor first; the next decision carries on
    }
    this.cd.cross = w.t + 150;
    const [lo, hi] = this.span();
    return this.mk('cross', 'walk', 60, { speed: SPEED.walk * 1.8, targetX: side > 0 ? hi : lo, system: true, onEnd: () => this.requestCross(side as 1 | -1) });
  }

  /** Edge-tracking bookkeeping and the head tilt toward the pointer (a deadzone, and eased, so nothing jitters). */
  private trackHead(dt: number) {
    const w = this.w;
    const sc = w.screen;
    const side: 1 | -1 | 0 = w.cursor.x < sc.x ? -1 : w.cursor.x > sc.x + sc.w ? 1 : 0;
    this.offT = side !== 0 && side === this.offSide ? this.offT + dt : 0;
    this.offSide = side;
    const onActive = typeof this.on === 'number' && this.on === w.activeWindow;
    const off = Math.abs(w.cursor.x - this.pos.x) > 140 && w.cursorIdleSec < 3;
    this.trackT = onActive && off ? this.trackT + dt : 0;
    const p = this.action.pose;
    const dx = w.cursor.x - this.pos.x;
    const want = typeof this.on === 'number' && (p === 'sit' || p === 'watch') && Math.abs(dx) > 60 && Math.abs(dx) < 1200
      ? Math.sign(dx) * 0.07 : 0;
    let target = want;
    const pl = this.props.plane;
    const n = this.action.name;
    // Watching something in the air: the side-on stand drawing, chin lifted toward it (the 'watch' drawing
    // looks straight out of the screen, which reads as staring at the user).
    let eye: { x: number; y: number } | null = null;
    if (pl && (n === 'planewatch' || n === 'planefall')) eye = pl;
    if (eye) {
      const el = Math.atan2(this.pos.y - 40 - eye.y, Math.max(60, Math.abs(eye.x - this.pos.x)));
      target = -this.facing * clamp(el * 0.45, -0.05, 0.3);
    }
    this.tilt += (target - this.tilt) * Math.min(1, dt * (target === want ? 2.5 : 5));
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
    if (this.crossWait && (input.arrive || input.crossFail)) this.endCross(input.crossFail ? null : input.arrive ?? null);
    // A press and release that land in the same frame are a tap, not a pick-up (else she would stay stuck to the cursor).
    if (input.pickUp && !input.drop) {
      if (this.action.name === 'sleep') this.groggy = true;
      this.startNow({ name: 'carried', pose: 'carried', dur: Infinity, endless: true, system: true });
    } else if (input.drop && this.action.name === 'carried') {
      this.on = null;
      this.vy = 0;
      this.queue = [this.mk('tail', 'tail', 1.6)];            // dropped: fall, land, an annoyed tail flick
      this.startNow({ name: 'fall', pose: 'fall', dur: Infinity, endless: true, system: true });
    }
    if (input.trophy && this.props.trophy) {
      this.props.clearTrophy();
      this.meow = true;                                         // a happy chirp
      if (INTERRUPTIBLE.has(this.action.name)) this.startNow(this.mk('tail', 'tail', 1.4, { system: true }));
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

  /** Damped pendulum about the scruff: it swings away from the direction of travel and settles when she is held still. */
  private pendulum(vx: number, dt: number) {
    const target = clamp(-vx / 2200, -0.5, 0.5);
    const K = 70, C = 9;                                    // stiffness and damping: a lively but quickly settling swing
    const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.swingV += (K * (target - this.swing) - C * this.swingV) * h;
      this.swing = clamp(this.swing + this.swingV * h, -0.7, 0.7);
    }
  }

  /** The pointer moved: the stalk is off. She sits as if nothing happened. */
  private watchPrey() {
    const n = this.action.name;
    if ((n === 'ambush' || n === 'stalk') && (this.w.cursorIdleSec < 1.5 || this.w.typing)) {
      this.queue = [this.mk('groom', 'groom', 3)];
      this.startNow(this.mk('sit', 'sit', 1));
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

  // ---------------------------------------------------------------- v2: day, cursor, focus

  private awake(): boolean {
    return INTERRUPTIBLE.has(this.action.name) || this.action.name === 'nap' || this.action.name === 'sunnap';
  }

  /** The first input of the day, after a long absence: she trots over, stretches, says a silent hello, flicks her tail. */
  private watchGreeting() {
    const w = this.w, c = this.clock();
    if ((this.prevClock >= 0 && c < this.prevClock - 6) || c < GREET_AFTER) this.greeted = false;
    this.prevClock = c;
    const back = this.prevIdle >= 300 && w.userIdleSec < 2;
    this.prevIdle = w.userIdleSec;
    if (!back || this.greeted || c < GREET_AFTER) return;
    this.greeted = true;
    if (!this.awake() || this.on === null || w.breakNudge) return;
    const [lo, hi] = this.span();
    const side = this.pos.x < w.cursor.x ? -1 : 1;
    this.queue = [this.mk('stretch', 'stretch', 2.6), this.mk('mew', 'yawn', 1.4), this.mk('tail', 'tail', 1.6)];
    this.startNow(this.mk('greet', 'trot', 12, { speed: SPEED.trot, targetX: clamp(w.cursor.x + side * 80, lo, hi), system: true }));
  }

  /** Cursor speed, petting (slow strokes over her), and the slow-blink exchange. */
  private watchCursor(dt: number) {
    const w = this.w, c = w.cursor;
    const prev = this.cursorPrev;
    this.cursorPrev = { x: c.x, y: c.y };
    this.cursorVx = prev && dt > 0 ? (c.x - prev.x) / dt : 0;
    this.cursorSpeed = prev && dt > 0 ? Math.hypot(c.x - prev.x, c.y - prev.y) / dt : 0;
    const name = this.action.name;
    if (this.on === null || name === 'carried' || name === 'sleep' || name === 'reveal') { this.petRev = 0; this.petDir = 0; return; }

    // Petting: slow back-and-forth over her body.
    const inBox = Math.abs(c.x - this.pos.x) < 80 && c.y > this.pos.y - 122 && c.y < this.pos.y + 8;
    if (!inBox) { this.petRev = 0; this.petDir = 0; }
    else if (this.cursorSpeed < 450) {
      if (w.t - this.petLast > 1.6 && w.t > this.petUntil) { this.petRev = 0; this.petDir = 0; }
      const dx = c.x - this.petX;
      if (Math.abs(dx) > 6) {
        const d = dx > 0 ? 1 : -1;
        if (this.petDir !== 0 && d !== this.petDir) { this.petRev++; this.petLast = w.t; }
        else if (this.petDir === 0) this.petLast = w.t;
        this.petDir = d;
        this.petX = c.x;
      }
      if (this.petRev >= 3) {
        const starting = w.t > this.petUntil;
        this.petUntil = w.t + 3.2;
        if (starting && (INTERRUPTIBLE.has(name) || name === 'nap' || name === 'sunnap')) {
          this.petSeg = 0;
          this.petPose = this.rng() < 0.6 ? 'loaf' : 'lie';
          this.queue = [];
          this.startNow(this.mk('pet', this.petPose, this.range(2.5, 4), { system: true }));
        }
      }
    }

    // Slow-blink exchange: the cursor rests near her for five seconds while she sits or watches.
    if ((this.action.pose === 'sit' || this.action.pose === 'watch') && INTERRUPTIBLE.has(name) && name !== 'slowblink'
      && w.cursorIdleSec >= 5 && w.t > this.petUntil && this.cdOk('slowblink')
      && Math.hypot(c.x - this.pos.x, c.y - (this.pos.y - 43)) < 185) {
      this.cd.slowblink = w.t + 60;
      this.facing = c.x >= this.pos.x ? 1 : -1;
      this.queue = [this.mk('loaf', 'loaf', this.range(5, 9))];
      this.startNow(this.mk('slowblink', 'blink', 2.4, { system: true }));
    }
  }

  /** Focus moved to a window just a short hop away: brace, jump, land. */
  private watchFocusHop() {
    const w = this.w, f = w.activeWindow;
    if (this.prevFocus === undefined) { this.prevFocus = f; return; }
    if (f === this.prevFocus) return;
    this.prevFocus = f;
    if (f === null || f === this.on || this.on === null) return;
    if (!INTERRUPTIBLE.has(this.action.name) || w.reduceMotion || w.typing) return;
    const sched = this.sched();
    if (sched.inWindow || sched.windDown) return;
    const win = w.windows.find((v) => v.id === f);
    if (!win || !this.perchable(win)) return;
    const toX = clamp(this.pos.x, win.x + EDGE + 10, win.x + win.w - EDGE - 10);
    const dist = Math.hypot(toX - this.pos.x, win.y - this.pos.y);
    if (dist > HOP_REACH) return;
    this.queue = [this.mk('jump', 'jump', JUMP_TIME, { jumpTo: { x: toX, y: win.y, surface: win.id }, mood: 'playful', system: true })];
    this.startNow(this.mk('brace', 'crouch', 0.25, { system: true }));
  }

  /** Late-night company: she keeps the user's window corner, watching, with slow blinks. */
  private vigil(): Action | null {
    const w = this.w, c = this.clock();
    if (c < VIGIL_FROM || c >= VIGIL_TO) return null;
    if (!(w.typing || w.userIdleSec < 20) || w.activeWindow === null) return null;
    const win = w.windows.find((v) => v.id === w.activeWindow);
    if (!win || !this.perchable(win) || this.on === null) return null;
    const [lo, hi] = this.span();
    if (this.on !== win.id) {
      if (this.pos.y - win.y > 520) return null;
      const toX = clamp(this.pos.x, win.x + EDGE + 10, win.x + win.w - EDGE - 10);
      const jump = this.mk('jump', 'jump', JUMP_TIME, { jumpTo: { x: toX, y: win.y, surface: win.id }, system: true });
      const gap = toX - this.pos.x;
      if (Math.abs(gap) > 420) {
        this.queue = [this.mk('brace', 'crouch', 0.25, { system: true }), jump];
        return this.mk('approach', 'walk', 20, { speed: SPEED.walk * 2, targetX: clamp(toX - Math.sign(gap) * 300, lo, hi) });
      }
      this.queue = [jump];
      return this.mk('brace', 'crouch', 0.25, { system: true });
    }
    const cx = this.pos.x - win.x < win.x + win.w - this.pos.x ? win.x + EDGE + 16 : win.x + win.w - EDGE - 16;
    if (Math.abs(this.pos.x - cx) > 24) return this.mk('vigil-walk', 'walk', 40, { speed: SPEED.walk, targetX: cx });
    this.facing = w.cursor.x >= this.pos.x ? 1 : -1;
    if (this.rng() < 0.6) this.queue = [this.mk('slowblink', 'blink', 2.4)];
    return this.mk('vigil', this.rng() < 0.6 ? 'watch' : 'loaf', this.range(8, 16));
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
          // Her window closed or went away under her: "I meant to do that" once she has landed.
          this.queue = win ? [] : [this.mk('groom', 'groom', 3.5)];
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
    if (this.on !== null || this.action.name === 'jump' || this.action.name === 'reveal') return;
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
    const near = Math.hypot(w.cursor.x - this.pos.x, w.cursor.y - (this.pos.y - 43)) < 100;
    this.nearT = near && w.cursorIdleSec < 0.4 && this.cursorSpeed > 300 ? this.nearT + dt : 0;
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
    const sched = this.sched();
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
      const close = Math.hypot(w.cursor.x - this.pos.x, w.cursor.y - (this.pos.y - 43)) < 115;
      if (w.userIdleSec < 2 || w.typing || close || focusChanged) this.wakeNap();
    }
    // Sunbeam doze: content with typing nearby, but she gets up for the cursor, and when the light moves on.
    if (act === 'sunnap') {
      const close = Math.hypot(w.cursor.x - this.pos.x, w.cursor.y - (this.pos.y - 43)) < 115 && w.cursorIdleSec < 0.5;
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
    const sched = this.sched();
    if (!sched.inWindow && !sched.windDown) return null;
    const bed = (): Action[] => sched.inWindow
      ? [{ name: 'sleep', pose: 'sleep', dur: Infinity, endless: true }]
      : [];
    if (this.w.lowBattery && !this.settled) {
      // Battery low: no routine, just a yawn and down she goes.
      this.settled = true;
      this.queue = bed();
      return this.mk('yawn', 'yawn', 2.2);
    }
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

  // ---------------------------------------------------------------- v2 batch 3: wellbeing, yarn, props

  /** the sleep schedule, with a low battery counting as bedtime whatever the hour */
  private sched() {
    const s = schedule(this.clock());
    return this.w.lowBattery ? { inWindow: true, windDown: false } : s;
  }

  private me(): Me {
    const a = this.action;
    return {
      pos: this.pos, facing: this.facing, surfaceY: this.pos.y,
      loafing: a.pose === 'loaf' && this.on !== null && a.name !== 'carried',
      sleeping: a.name === 'sleep' || a.name === 'nap',
      eyesClosed: a.pose === 'sleep' && this.on !== null && a.name !== 'carried',
    };
  }

  /** Spring to a surface (a window top or the floor) and then carry on with `then`. Null when it is too far to jump. */
  private hopTo(surface: Surface, y: number, toX: number, then: Action[]): Action | null {
    if (this.pos.y - y > 520) return null;
    const [lo, hi] = this.span();
    const jump = this.mk('jump', 'jump', JUMP_TIME, { jumpTo: { x: toX, y, surface }, mood: 'playful', system: true });
    const gap = toX - this.pos.x;
    if (Math.abs(gap) > 420) {
      this.queue = [this.mk('brace', 'crouch', 0.25, { system: true }), jump, ...then];
      return this.mk('approach', 'trot', 12, { speed: SPEED.trot, targetX: clamp(toX - Math.sign(gap) * 300, lo, hi), system: true });
    }
    this.queue = [jump, ...then];
    return this.mk('brace', 'crouch', 0.25, { system: true });
  }

  private canAct(): boolean {
    const n = this.action.name;
    return (INTERRUPTIBLE.has(n) || n === 'nap' || n === 'sunnap') && !this.sched().inWindow && !this.sched().windDown;
  }

  /** The focus timer, and the 20-20-20 mirror. */
  private watchWellbeing() {
    const w = this.w, now = w.t;
    if (this.prevPomo !== w.focus) {
      const was = this.prevPomo;
      this.prevPomo = w.focus;
      if (w.focus === 'running' && this.canAct()) { this.queue = []; this.startNow(this.mk('ear', 'ear', 0.5, { system: true })); }
      if (w.focus === 'done' && was === 'running' && (this.canAct() || this.action.name === 'focus')) {
        // the timer is up: she stands, stretches, flicks her tail
        this.queue = [this.mk('stretch', 'stretch', 2.8, { system: true }), this.mk('tail', 'tail', 1.6, { system: true }), this.mk('sit', 'sit', 3)];
        this.startNow(this.mk('stand', 'stand', 0.8, { system: true }));
      }
    }
    // 45 minutes of unbroken work: she walks to the top-centre of the window, stretches, yawns, and looks at you.
    if (w.eyeRest && this.cdOk('eye') && this.canAct() && !w.breakNudge && this.on !== null && w.focus !== 'running') {
      const win = w.activeWindow !== null ? w.windows.find((v) => v.id === w.activeWindow) : undefined;
      if (!win || !this.perchable(win)) return;
      this.cd.eye = now + 900;
      const cx = clamp(win.x + win.w / 2, win.x + EDGE + 10, win.x + win.w - EDGE - 10);
      const chain = [
        this.mk('eyerest', 'stretch', 2.8, { system: true }),
        this.mk('eyeyawn', 'yawn', 2.2, { system: true }),
        this.mk('eyewatch', 'watch', 8, { system: true }),
      ];
      if (this.on === win.id) {
        if (Math.abs(cx - this.pos.x) > 25) {
          this.queue = chain;
          this.startNow(this.mk('eyewalk', 'walk', 40, { speed: SPEED.walk, targetX: cx, system: true }));
        } else { this.queue = chain.slice(1); this.startNow(chain[0]!); }
      } else {
        const first = this.hopTo(win.id, win.y, cx, chain);
        if (first) this.startNow(first);
      }
    }
  }

  /** Yarn mode starts: she perks up and the chase is on. */
  private watchLaser() {
    const on = !!this.w.laser;
    if (on && !this.prevLaser && this.canAct()) { this.queue = []; this.startNow(this.mk('ear', 'ear', 0.4, { system: true })); }
    this.prevLaser = on;
  }

  /** Where the dot is, as a surface she can stand on: the one that puts it about a cat's height above her feet. */
  private dotSurface(): { s: Surface; y: number } {
    const c = this.w.cursor;
    let best: { s: Surface; y: number } = { s: 'floor', y: this.floorY() };
    const score = (s: Surface, y: number) => Math.abs(c.y - 70 - y) - (s === this.on ? 40 : 0);
    let bs = score('floor', best.y);
    for (const win of this.w.windows) {
      if (!this.perchable(win) || c.x < win.x + EDGE || c.x > win.x + win.w - EDGE) continue;
      const sc = score(win.id, win.y);
      if (sc < bs) { bs = sc; best = { s: win.id, y: win.y }; }
    }
    return best;
  }

  private chaseDot(): Action | null {
    const w = this.w, c = w.cursor, now = w.t;
    const tgt = this.dotSurface();
    if (tgt.s !== this.on) {
      const toX = tgt.s === 'floor' ? clamp(c.x, w.screen.x + EDGE, w.screen.x + w.screen.w - EDGE)
        : (() => { const win = w.windows.find((v) => v.id === tgt.s)!; return clamp(c.x, win.x + EDGE + 10, win.x + win.w - EDGE - 10); })();
      const first = this.hopTo(tgt.s, tgt.y, toX, []);
      if (first) return first;
    }
    const [lo, hi] = this.span();
    const dx = c.x - this.pos.x;
    if (Math.abs(dx) < 120) {
      if (this.cdOk('dot')) {
        this.cd.dot = now + 2.2;
        const dir: 1 | -1 = dx >= 0 ? 1 : -1;
        this.queue = [
          this.mk('pounce', 'pounce', 3, { speed: SPEED.pounce, targetX: clamp(c.x, lo, hi), mood: 'playful' }),
          this.mk('sit', 'sit', 0.35, { mood: 'playful' }),
        ];
        return this.mk('dotstalk', 'crouch', 0.4, { mood: 'playful', faceX: this.pos.x + dir * 10 });
      }
      return this.mk('dotwatch', 'stand', 0.4, { mood: 'playful', faceX: c.x });
    }
    return this.mk('chase', 'run', 0.7, { speed: SPEED.run * 0.9, targetX: clamp(c.x, lo, hi), mood: 'playful' });
  }

  /** Something dragged over her (not dropped): she bats it, and a little paper ball rolls away. */
  private watchDrag(dt: number) {
    const w = this.w;
    const over = !!w.dragging && Math.abs(w.cursor.x - this.pos.x) < 120 && w.cursor.y > this.pos.y - 150 && w.cursor.y < this.pos.y + 30;
    this.dragT = over ? this.dragT + dt : 0;
    if (this.dragT > 0.5 && this.cdOk('ball') && this.on !== null && this.canAct()) {
      this.cd.ball = w.t + 20;
      this.dragT = 0;
      const dir: 1 | -1 = w.cursor.x >= this.pos.x ? 1 : -1;
      this.facing = dir;
      const [lo, hi] = this.span();
      const x = this.pos.x + dir * 36, y = this.pos.y;
      this.queue = [this.mk('ballwatch', 'stand', 2.6, { system: true })];
      this.startNow(this.mk('ballbat', 'pounce', 0.5, { system: true, mood: 'playful', fire: { at: 0.2, fn: () => this.props.rollBall(x, y, dir, lo, hi) } }));
    }
  }

  /** Back after an hour or more away: now and then she has left you something on the ledge. */
  private watchReturn() {
    const w = this.w;
    const back = this.prevIdle2 >= 3600 && w.userIdleSec < 2;
    this.prevIdle2 = w.userIdleSec;
    if (!back || !w.trophyOk || this.props.trophy || this.on === null || this.action.name === 'sleep') return;
    const [lo, hi] = this.span();
    const x = clamp(this.pos.x + this.facing * 78, lo, hi);
    const winX = typeof this.on === 'number' ? (w.windows.find((v) => v.id === this.on)?.x ?? 0) : 0;
    this.props.placeTrophy(x, this.pos.y, this.on, winX);
    const after = [this.mk('proud', 'sit', 3.6, { system: true, faceX: x }), this.mk('tail', 'tail', 1.8, { system: true })];
    if (this.action.name === 'nap' || this.action.name === 'sunnap') { this.wakeNap(); this.queue.push(...after); }
    else if (this.action.name === 'greet') this.queue.push(...after);   // after the morning hello
    else if (INTERRUPTIBLE.has(this.action.name)) { this.queue = after; this.startNow(this.mk('ear', 'ear', 0.6, { system: true })); }
  }

  /** The airplane catches her eye; a butterfly lands on a sleeping nose. */
  private watchProps() {
    const w = this.w, now = w.t, a = this.action;
    const me = this.me();
    // airplane
    const pl = this.props.plane;
    if (pl && pl.batted === null && !w.laser && w.t >= this.petUntil && Math.hypot(w.cursor.x - this.pos.x, w.cursor.y - this.pos.y) > 260 && this.v < 8 && this.on !== null && this.canAct() && a.name !== 'planewatch' && a.name !== 'bat' && a.name !== 'planefall' && this.queue.length === 0
      && this.cdOk('planewatch') && this.props.planeNear(me)) {
      this.cd.planewatch = now + 40;
      this.queue = [];
      this.startNow(this.mk('planewatch', 'stand', 22, { system: true }));
    }
    if (a.name === 'planewatch') {
      if (!pl || pl.batted !== null || w.laser) { if (this.braking(a)) return; this.queue = []; this.startNow(this.mk('tail', 'tail', 1.4, { system: true })); }
      else {
        if (Math.hypot(w.cursor.x - this.pos.x, w.cursor.y - this.pos.y) < 200 && w.cursorIdleSec < 2) {
          if (this.braking(a)) return;
          this.queue = []; this.startNow(this.mk('ear', 'ear', 0.6, { system: true }));        // a hand is nearby: that wins
          return;
        }
        if (a.ending) return;
        this.facing = pl.x >= this.pos.x ? 1 : -1;
        // She gets under the glide path: where it will cross the height she can leap to, trotting if it is far off.
        const sc = w.screen;
        const [plo, phi] = this.span();
        const tHit = pl.vy > 8 ? clamp((this.pos.y - 190 - pl.y) / pl.vy, 0, 8) : 3;
        const aim = clamp(pl.x + pl.vx * tHit, Math.max(plo, sc.x + 60), Math.min(phi, sc.x + sc.w - 60));
        const aimGap = aim - this.pos.x;
        if (!w.typing && !w.reduceMotion) {
          a.pose = 'walk';
          a.speed = Math.abs(aimGap) > 420 || (a.speed ?? 0) > SPEED.trot - 1 && Math.abs(aimGap) > 200 ? SPEED.trot : SPEED.walk * 1.4;
          if (a.targetX === undefined || Math.abs(aim - a.targetX) > 40) a.targetX = aim;     // only re-aim for a real change, so she does not dither
        } else { a.pose = 'stand'; a.speed = undefined; a.targetX = undefined; }
        if (pl.y >= this.pos.y - 240 && Math.abs(pl.x - this.pos.x) < 150 && this.cdOk('bat')) {
          this.cd.bat = now + 60;
          this.queue = [this.mk('land', 'land', 0.4, { system: true }), this.mk('planefall', 'stand', 5, { system: true }), this.mk('planesniff', 'crouch', 1.1, { system: true, mood: 'playful' }), this.planePaw(), this.mk('tail', 'tail', 1.6, { system: true }), this.mk('sit', 'sit', 2.5)];
          this.startNow(this.mk('bat', 'jump', 0.7, { system: true, mood: 'playful', fire: { at: 0.32, fn: () => this.props.batPlane(this.facing) } }));
        }
      }
    }
    // she follows the knocked plane down with her eyes
    if (a.name === 'planefall') {
      if (!pl) { /* it has faded */ }
      else {
        // she runs to where it is coming down, and stops beside it
        const [flo, fhi] = this.span();
        const gap = pl.x - this.pos.x;
        if (!w.typing && !w.reduceMotion) { a.pose = 'run'; a.speed = SPEED.run * 0.8; a.targetX = clamp(pl.x - (gap >= 0 ? 1 : -1) * 30, Math.max(flo, this.w.screen.x + 60), Math.min(fhi, this.w.screen.x + this.w.screen.w - 60)); }   // eases to a stop beside it
        else { a.pose = 'stand'; a.speed = undefined; a.targetX = undefined; this.facing = gap >= 0 ? 1 : -1; }
      }
    }
    // butterfly on her nose: ear twitch, blink, watch, then back to sleep
    const bf = this.props.butterfly;
    if (!bf) this.bflyDone = false;
    else if (bf.state === 'perch' && bf.t > 1.2 && !this.bflyDone && (a.name === 'sleep' || a.name === 'nap')) {
      this.bflyDone = true;
      const resume = this.action;
      this.queue = [this.mk('bflyblink', 'blink', 1.4, { system: true }), this.mk('bflywatch', 'watch', 3.5, { system: true }), resume];
      this.startNow(this.mk('ear', 'ear', 0.7, { system: true }));
    }
  }

  /** A last pounce on the fallen plane: a paw sends it skidding a little way across the floor. */
  private planePaw(): Action {
    const paw: Action = this.mk('planepaw', 'pounce', 1.1, { system: true, mood: 'playful', onEnd: () => this.props.nudgePlane(this.facing) });
    paw.fire = { at: 0.02, fn: () => {
      const pp = this.props.plane;
      if (!pp) return;
      this.facing = pp.x >= this.pos.x ? 1 : -1;
      paw.speed = SPEED.pounce * 0.4;
      paw.targetX = clamp(pp.x - this.facing * 28, this.w.screen.x + 60, this.w.screen.x + this.w.screen.w - 60);
    } };
    return paw;
  }

  /** A dry spot: the floor under a window that hangs well above it. Null when there is none. */
  private shelter(): Action | null {
    const w = this.w, floor = this.floorY();
    let best: { x: number; d: number } | null = null;
    for (const win of w.windows) {
      const gap = floor - (win.y + win.h);
      if (gap < 75 || win.w < 160) continue;
      const lo = win.x + 50, hi = win.x + win.w - 50;
      const x = clamp(this.pos.x, lo, hi);
      const d = Math.abs(x - this.pos.x) + (this.on === 'floor' ? 0 : 300);
      if (!this.inNoGo(x) && (!best || d < best.d)) best = { x, d };
    }
    if (!best) return null;
    if (this.on !== 'floor') return this.hopTo('floor', floor, best.x, [this.mk('shelter', 'loaf', this.range(14, 24))]);
    if (Math.abs(best.x - this.pos.x) > 20) {
      this.queue = [this.mk('shelter', 'loaf', this.range(14, 24))];
      return this.mk('seekshelter', 'walk', 30, { speed: SPEED.walk * 1.4, targetX: best.x });
    }
    return this.mk('shelter', 'loaf', this.range(14, 24));
  }

  private cdOk(name: string) {
    return (this.cd[name] ?? 0) <= this.w.t;
  }

  private range(a: number, b: number) {
    return a + this.rng() * (b - a);
  }

  /** Stretches and yawns are rare, whatever scripted chain asks for them: one every ~2 minutes, else a slow blink. */
  private limberUntil = -1;
  private beginAction(a: Action) {
    if (a.pose === 'stretch' || a.pose === 'yawn') {
      if (this.w.t < this.limberUntil) { a.pose = 'blink'; a.dur = Math.min(a.dur, 1.4); }
      else this.limberUntil = this.w.t + this.range(110, 160);
    }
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
    return this.v < 95 ? 'walk' : this.v < 215 ? 'trot' : 'run';
  }

  private narrow(): boolean {
    if (typeof this.on !== 'number') return false;
    const win = this.w.windows.find((v) => v.id === this.on);
    return !!win && win.w < NARROW_LEDGE;
  }

  private jumpAngle(): number {
    const a = this.action;
    if (!a.jumpTo || !a.from) return 0;
    const k = clamp(this.actionT / JUMP_TIME, 0, 1);
    const vx = Math.abs(a.jumpTo.x - a.from.x) / JUMP_TIME;
    const vy = (a.jumpTo.y - a.from.y) / JUMP_TIME - (4 * JUMP_ARC * (1 - 2 * k)) / JUMP_TIME;
    return clamp(Math.atan2(vy, Math.max(vx, 60)), -0.7, 0.7);
  }

  private frame(): Frame {
    const a = this.action;
    const peek = a.name === 'peek' ? clamp(Math.min(this.actionT / 0.6, (a.dur - this.actionT) / 0.6), 0, 1) : 0;
    return {
      tilt: this.tilt,
      peek,
      petting: a.name.startsWith('pet'),
      balance: this.narrow() && this.v > 6,
      jumpAngle: this.jumpAngle(),
      swing: this.action.name === 'carried' || this.action.name === 'fall' ? this.swing : 0,
      props: this.props.out(this.w, this.me(), { flow: !!this.w.flow }),
      rain: !!this.w.rain,
      dry: this.w.rain ? dryZones(this.w, this.floorY()) : [],
      ghost: this.action.name === 'zoom' ? this.v > 300 : !!this.action.ghost && !!this.action.jumpTo,
      pos: { ...this.pos },
      facing: this.facing,
      pose: this.gaitPose(),
      poseTime: this.actionT,
      action: this.action.name,
      mood: this.action.mood ?? 'gentle',
      meow: this.meow,
      visible: !this.hidden && !this.crossWait,
      cross: this.crossWait?.side ?? 0,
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
    const e = Math.min(1, Math.max(0, (b.width * 0.5 - d) / (b.width * 0.25)));   // full sun in the middle, feathered at the sides
    return b.strength * e * e * (3 - 2 * e);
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
    if (a.faceX !== undefined) this.facing = a.faceX >= this.pos.x ? 1 : -1;
    if (a.fire && !a.fire.done && this.actionT >= a.fire.at) { a.fire.done = true; a.fire.fn(); }
    if (a.name === 'bat' || a.name === 'ballbat') {
      // a leap in place: up and back down onto the same ledge
      const k = clamp(this.actionT / a.dur, 0, 1);
      this.pos.y -= (a.name === 'bat' ? 95 : 24) * 4 * k * (1 - k);
      return;
    }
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
    if (a.name === 'skid') {
      // slam on the brakes: a short slide, tilted forward, easing out
      if (!a.from) { a.from = { ...this.pos }; a.dur = clamp((2 * SKID_PX) / Math.max(this.skidV, 100), 0.12, 0.3); }
      const k = clamp(this.actionT / a.dur, 0, 1);
      this.pos.x = a.from.x + this.skidDir * SKID_PX * (1 - (1 - k) * (1 - k));
      this.v = 0;
      return;
    }
    if (a.targetX !== undefined && a.speed) {
      const [lo, hi] = this.span();
      const target = clamp(a.targetX, lo, hi);
      const dx = target - this.pos.x;
      const dist = Math.abs(dx);
      const want: 1 | -1 = dx >= 0 ? 1 : -1;
      // Ease in and out: a cat gathers speed, and she brakes before the spot rather than stopping dead.
      const spd = a.speed * (this.narrow() ? 0.75 : 1);   // a narrow ledge: careful steps
      const accel = spd / 0.45, brake = spd / 0.55;
      const zoom = a.name === 'zoom';
      let vGoal = Math.min(spd, Math.max(Math.sqrt(2 * 0.55 * brake * dist), 10));
      if (zoom) vGoal = Math.min(spd, Math.max(170, Math.sqrt(2 * 1200 * Math.max(0, dist - SKID_PX))));
      if (want !== this.vdir && this.v > 15) vGoal = 0;          // turning around: slow down first
      else { this.vdir = want; this.facing = want; }
      if (zoom) {
        // cubic ease-in over 0.3 s, then a hard brake into the skid
        const ramp = Math.pow(clamp(this.actionT / 0.3, 0, 1), 3);
        this.v = this.v > vGoal ? Math.max(vGoal, this.v - 1200 * dt) : Math.min(vGoal, Math.max(spd * ramp, this.v));
      } else this.v = this.v < vGoal ? Math.min(vGoal, this.v + accel * dt) : Math.max(vGoal, this.v - brake * dt);
      const step = this.v * dt;
      if (zoom && dist <= SKID_PX + step) {
        this.skidV = this.v; this.skidDir = this.vdir;          // hand the speed to the skid that follows
        this.v = 0;
        this.done = true;
      } else if (dist <= 1.5 || (dist <= step && this.v <= 60)) {      // arrived (a target that jumps in under a fast stride is passed, then eased back to)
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

  /** A neighbouring window she can spring to from x, if there is one in reach. */
  private zoomHop(x: number): Action | null {
    let best: { win: WinRect; toX: number; d: number } | null = null;
    for (const win of this.w.windows) {
      if (win.id === this.on || !this.perchable(win)) continue;
      const toX = clamp(x, win.x + EDGE + 10, win.x + win.w - EDGE - 10);
      const d = Math.abs(toX - x), rise = this.pos.y - win.y;
      if (d <= 260 && rise <= 400 && rise >= -400 && (!best || d < best.d)) best = { win, toX, d };
    }
    if (!best) return null;
    return this.mk('jump', 'jump', JUMP_TIME, { jumpTo: { x: best.toX, y: best.win.y, surface: best.win.id }, mood: 'playful', system: true, ghost: true });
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
    const windingDown = this.sched().windDown;

    // Being stroked: loaf or lie, with slow blinks and ear twitches, for as long as the strokes go on.
    if (w.t < this.petUntil && this.on !== null) {
      const n = ++this.petSeg;
      if (n % 3 === 1) return this.mk('pet-blink', 'blink', 2.2);
      if (n % 3 === 2 && this.rng() < 0.6) return this.mk('pet-ear', 'ear', 0.8);
      return this.mk('pet', this.petPose, this.range(2.5, 4));
    }

    // Late night, and the user is still at it: she keeps them company.
    const company = this.vigil();
    if (company) return company;

    // Yarn mode: the pointer is a dot, and she is after it.
    if (w.laser && !windingDown) { const c = this.chaseDot(); if (c) return c; }

    // Focus timer: she keeps calm company on the working window.
    if (w.focus === 'running' && !windingDown) {
      const win = w.activeWindow !== null ? w.windows.find((v) => v.id === w.activeWindow) : undefined;
      if (win && this.perchable(win) && this.on !== win.id) {
        const hop = this.hopTo(win.id, win.y, clamp(this.pos.x, win.x + EDGE + 10, win.x + win.w - EDGE - 10), []);
        if (hop) return hop;
      }
      return this.mk('focus', 'loaf', this.range(14, 24));
    }

    // Rain: she tucks in under a window's lower edge, where it is dry.
    if (w.rain && !windingDown && !still) {
      const shelter = this.shelter();
      if (shelter) return shelter;
    }

    // The user has gone away: a light nap (loaf or lie) until they are back.
    if (w.userIdleSec >= 60) {
      // If there is warm light on her ledge she takes her nap in it.
      const sun = !windingDown ? this.beamSpot() : null;
      if (sun !== null) {
        const sunnap: Action = { name: 'sunnap', pose: 'sleep', dur: Infinity, endless: true };
        if (this.inBeam()) { this.queue = [this.mk('loaf', 'loaf', 2), sunnap]; return this.mk('yawn', 'yawn', 1.8); }
        this.queue = [this.mk('sit', 'sit', 1.2), this.mk('loaf', 'loaf', 2), sunnap];
        return this.mk('seek', 'walk', 40, { speed: SPEED.walk * 1.2, targetX: sun });
      }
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
        { name: 'sunnap', pose: 'sleep', dur: Infinity, endless: true },
      ];
      return this.mk('seek', 'walk', 40, { speed: SPEED.walk * 1.2, targetX: spot });
    }
    if (!windingDown && spot !== null && this.inBeam() && !still && this.cdOk('sunbathe') && w.userIdleSec > 20) {
      this.cd.sunbathe = now + 60;
      this.queue = [this.mk('groom', 'groom', 4), { name: 'sunnap', pose: 'sleep', dur: Infinity, endless: true }];
      return this.mk('loaf', 'loaf', 3);
    }

    // Play: a tossed ball.
    if (this.ball && this.on === 'floor' && !still) {
      const b = this.ball;
      this.ball = null;
      this.queue = [this.mk('sit', 'sit', 2)];
      return this.mk('chase', 'run', 10, { speed: SPEED.run, targetX: clamp(b.x, lo, hi), mood: 'playful' });
    }

    // Play: the pointer has not moved for 45 s. She watches, crouches with a wiggle, stalks closer, pounces beside it, trots off.
    if (!still && !windingDown && w.cursorIdleSec >= 45 && this.cdOk('pounce') && this.on !== null) {
      this.cd.pounce = now + 180;
      const dir: 1 | -1 = w.cursor.x >= this.pos.x ? 1 : -1;
      const dist = Math.abs(w.cursor.x - this.pos.x);
      const stalkTo = clamp(this.pos.x + dir * clamp(dist - 230, 0, 520), lo, hi);
      const away = clamp(w.cursor.x - dir * this.range(260, 420), rlo, rhi);
      this.queue = [this.mk('ambush', 'crouch', 1.4, { mood: 'playful' })];
      if (Math.abs(stalkTo - this.pos.x) > 20) this.queue.push(this.mk('stalk', 'walk', 12, { speed: SPEED.walk, targetX: stalkTo, mood: 'playful' }), this.mk('ambush', 'crouch', 0.9, { mood: 'playful' }));
      this.queue.push(
        this.mk('pounce', 'pounce', 6, { speed: SPEED.pounce, targetX: clamp(w.cursor.x - dir * 80, lo, hi), mood: 'playful' }),
        this.mk('sit', 'sit', 0.8, { mood: 'playful' }),
        this.mk('trot', 'trot', 10, { speed: SPEED.trot, targetX: away }),
        this.mk('groom', 'groom', 3.5),
      );
      return this.mk('watch', 'watch', 3, { mood: 'playful' });
    }

    // Edge-tracking: perched on the working window, she drifts along the ledge to stay near the pointer.
    if (typeof this.on === 'number' && this.on === w.activeWindow && !w.reduceMotion && !windingDown
      && this.trackT >= 1.5 && this.cdOk('track')) {
      const tx = clamp(w.cursor.x, rlo, rhi);
      if (Math.abs(tx - this.pos.x) > 80 && !this.inNoGo(tx)) {
        this.cd.track = now + 5;
        const pose: Pose = this.rng() < 0.6 ? 'sit' : 'watch';
        this.queue = [this.mk(pose, pose, this.range(3, 6))];
        return this.mk('track', 'walk', 30, { speed: SPEED.walk * 0.8, targetX: tx });
      }
    }

    // Edge-peeking: sink below the window's top edge, so only ears and eyes show.
    if (typeof this.on === 'number' && !windingDown && this.cdOk('peek') && this.rng() < 0.15) {
      this.cd.peek = now + 50;
      return this.mk('peek', this.rng() < 0.7 ? 'watch' : 'crouch', this.range(4, 7));
    }

    // More than one display: she follows the user across, or strolls over by herself.
    if (!still && !windingDown) { const x = this.crossing(); if (x) return x; }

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
            this.queue = [this.mk('brace', 'crouch', 0.25, { system: true }), jump];
            const stop = toX - Math.sign(gap) * 300;
            return this.mk('approach', 'trot', 12, { speed: SPEED.trot, targetX: clamp(stop, lo, hi) });
          }
          this.queue = [jump];
          return this.mk('brace', 'crouch', 0.25, { system: true });
        }
      }
    }

    // Rare: zoomies. A burst along the ledge, a skid, a frozen stare, then a leap to the next window (or one more dash).
    if (!still && !windingDown && this.on !== null && rhi - rlo > 400 && this.cdOk('zoom') && this.rng() < (zoomiesHour(this.clock()) ? 0.1 : 0.04)) {
      this.cd.zoom = now + 180;
      const dir1 = this.pos.x - rlo > rhi - this.pos.x ? -1 : 1;
      const t1 = clamp(this.pos.x + dir1 * this.range(280, 520), rlo, rhi);
      const skid = () => this.mk('skid', 'crouch', 0.2, { mood: 'playful', system: true });
      const freeze = [this.mk('freeze', 'watch', 0.7, { mood: 'playful' }), this.mk('ear', 'ear', 0.5, { mood: 'playful' })];
      const hop = this.zoomHop(t1);
      if (hop) {
        this.queue = [skid(), ...freeze, this.mk('brace', 'crouch', 0.25, { system: true }), hop, this.mk('sit', 'sit', this.range(2, 3.5)), this.mk('groom', 'groom', 4)];
      } else {
        const t2 = clamp(t1 - dir1 * this.range(200, 420), rlo, rhi);
        this.queue = [skid(), ...freeze, this.mk('zoom', 'run', 10, { speed: SPEED.zoom * 0.8, targetX: t2, mood: 'playful' }), skid(),
          this.mk('sit', 'sit', this.range(2, 3.5)), this.mk('groom', 'groom', 4)];
      }
      return this.mk('zoom', 'run', 10, { speed: SPEED.zoom * 0.8, targetX: t1, mood: 'playful' });
    }

    // An autumn leaf on the Dock: she stalks it and bats it.
    if (!still && !windingDown && this.on === 'floor' && this.cdOk('leaf')) {
      const lf = this.props.leafNear(this.me());
      if (lf) {
        this.cd.leaf = now + 90;
        const dir: 1 | -1 = lf.x >= this.pos.x ? 1 : -1;
        const ahead = lf.x + lf.dir * 34 * 1.2;
        this.queue = [
          this.mk('pounce', 'pounce', 3, { speed: SPEED.pounce * 0.7, targetX: clamp(ahead - dir * 30, lo, hi), mood: 'playful', onEnd: () => this.props.batLeaf(this.facing) }),
          this.mk('sit', 'sit', 1.2),
          this.mk('groom', 'groom', 3),
        ];
        return this.mk('leafstalk', 'crouch', 0.9, { mood: 'playful', faceX: lf.x });
      }
    }

    // Movie night: mostly sits and watches along.
    if (w.watchingTv && !w.typing && this.rng() < 0.7) {
      return this.mk('tv', this.rng() < 0.7 ? 'watch' : 'loaf', this.range(12, 20));
    }

    // Listening, not dancing: stillness with ears turned.
    // With music on she chills: mostly lying or loafing still, with slow blinks and the odd ear turn. No bobbing.
    if (w.music === 'playing' && !w.typing && !w.reduceMotion && this.rng() < 0.5) {
      const r = this.rng();
      if (r < 0.35) return this.mk('listen', 'listen', this.range(8, 14));
      if (r < 0.75) { this.queue = [this.mk('slowblink', 'blink', 2.4)]; return this.mk('chill', 'lie', this.range(8, 14)); }
      this.queue = [this.mk('ear', 'ear', 0.9)];
      return this.mk('chill', 'loaf', this.range(8, 14));
    }

    // Ordinary idling.
    const handNear = Math.hypot(w.cursor.x - this.pos.x, w.cursor.y - (this.pos.y - 43)) < 170 && w.cursorIdleSec < 6;
    const pool = IDLE.filter(
      (d) => d.name !== this.lastIdle && (this.cd[d.name] ?? 0) <= now && (!(still || windingDown) || d.still)
      && !(d.move && handNear),   // a hand resting on her: she stays for it instead of wandering off
    ).map((d) => ({ d, w: d.w * (d.move ? 1 : 0.55) }));   // she is a walker: the still things are chosen about half as often, at any hour
    const pick = this.pickWeighted(pool).d;
    this.lastIdle = pick.name;
    if (pick.cd) this.cd[pick.name] = now + pick.cd;

    if (pick.move) {
      const leg = (from: number, kind: 'walk' | 'trot', prefer: 1 | -1 | 0): { tx: number; act: Action } | null => {
        const dist = kind === 'walk' ? this.range(220, 560) : this.range(260, 620);
        for (let i = 0; i < 6; i++) {
          const dir: 1 | -1 = prefer && i < 3 ? prefer : this.rng() < 0.5 ? -1 : 1;
          const tx = clamp(from + dir * dist, rlo, rhi);
          if (Math.abs(tx - from) > 40 && !this.inNoGo(tx)) {
            return { tx, act: this.mk(kind, kind, 30, { speed: (kind === 'walk' ? SPEED.walk : SPEED.trot) * this.range(0.9, 1.2), targetX: tx, mood: kind === 'trot' ? 'playful' : 'gentle' }) };
          }
        }
        return null;
      };
      const first = leg(this.pos.x, pick.move, 0);
      if (first) {
        // She rarely walks just once: more often than not she carries on across the ledge, then turns back.
        const tail: Action[] = [];
        let at = first.tx, dir: 1 | -1 = first.tx >= this.pos.x ? 1 : -1;
        for (let n = 0; n < 2 && !still && this.rng() < (n === 0 ? 0.6 : 0.35); n++) {
          const nx = leg(at, 'walk', this.rng() < 0.55 ? dir : (-dir as 1 | -1));
          if (!nx) break;
          tail.push(nx.act); dir = nx.tx >= at ? 1 : -1; at = nx.tx;
        }
        this.queue = tail;
        return first.act;
      }
      this.lastIdle = 'sit';
      return this.mk('sit', 'sit', this.range(2, 4));
    }
    const [a, b] = pick.dur ?? [3, 6];
    return this.mk(pick.name, pick.pose, this.range(a, b));
  }
}
