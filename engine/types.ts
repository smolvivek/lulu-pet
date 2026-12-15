// Lulu behaviour engine: shared types.
// The engine is pure: it takes a snapshot of the world and returns what Lulu is doing.
// All coordinates are logical pixels, y grows downward, and Lulu's position is her feet.

import type { PropOut } from './props.ts';

export interface Vec { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
export interface WinRect extends Rect { id: number }

export interface World {
  /** seconds, monotonically increasing */
  t: number;
  /** usable screen area (below the menu bar, above the Dock) */
  screen: Rect;
  /** visible window frames, front to back */
  windows: WinRect[];
  /** the window the user is working in, if known */
  activeWindow: number | null;
  /** zones she should never rest in (window buttons, caret, menu clock) */
  noGo: Rect[];
  cursor: Vec;
  cursorIdleSec: number;
  /** seconds with no input at all */
  userIdleSec: number;
  typing: boolean;
  /** local hour 0-23 */
  hour: number;
  /** local time as fractional hours (14.5 = 2:30 pm); falls back to `hour` when absent */
  clock?: number;
  music: 'stopped' | 'playing';
  /** world time of the last track change, or null */
  trackChangedAt: number | null;
  reduceMotion: boolean;
  /** user toggled Presenting */
  presenting: boolean;
  fullscreenApp: boolean;
  /** something is playing on the TV dashboard (stream-manager) */
  watchingTv?: boolean;
  /** break buddy: the user has been working a long while and she has come to say so */
  breakNudge?: boolean;
  /** month 0-11 (seasonal props); defaults to the machine's month */
  month?: number;
  /** battery under 20% and unplugged: she curls up to sleep whatever the hour */
  lowBattery?: boolean;
  /** yarn mode: the pointer is a warm dot she chases */
  laser?: boolean;
  /** rainy-day mood */
  rain?: boolean;
  /** fireflies at any hour (a tray switch); otherwise only from dusk to the small hours */
  fireflies?: boolean;
  /** pomodoro: running, or just finished (for a few seconds) */
  focus?: 'running' | 'done' | null;
  /** 45 minutes of continuous input: time for the 20-20-20 mirror */
  eyeRest?: boolean;
  /** 30+ minutes of steady, unbroken work */
  flow?: boolean;
  /** the mouse button is down on something that is not her (a file or a text selection being dragged) */
  dragging?: boolean;
  /** another display sits flush against this one's left / right side: she may walk off that edge onto it */
  neighbors?: { left: boolean; right: boolean };
  /** it has been a few days since she last left a trophy */
  trophyOk?: boolean;
}

export interface Input {
  click?: boolean;
  pickUp?: boolean;
  drop?: boolean;
  ball?: Vec | null;
  /** the trophy on the floor was clicked */
  trophy?: boolean;
  /** the host has moved her onto the next display; she steps in from this side (-1 left edge, 1 right edge) */
  arrive?: 1 | -1;
  /** the host could not move her to the next display */
  crossFail?: boolean;
}

export type Pose =
  | 'stand' | 'sit' | 'loaf' | 'lie' | 'sleep' | 'walk' | 'trot' | 'run'
  | 'groom' | 'stretch' | 'yawn' | 'blink' | 'tail' | 'ear' | 'watch'
  | 'crouch' | 'pounce' | 'jump' | 'fall' | 'land' | 'carried' | 'listen';

export type Surface = number | 'floor';

export interface Frame {
  /** feet position */
  pos: Vec;
  facing: 1 | -1;
  pose: Pose;
  /** seconds spent in the current action, for picking animation frames */
  poseTime: number;
  /** name of the current action (finer than pose) */
  action: string;
  mood: 'gentle' | 'playful';
  /** true for exactly one frame when she should meow */
  meow: boolean;
  visible: boolean;
  standingOn: Surface | null;
  /** 0..1: how much of the afternoon sunbeam she is sitting in (drives the amber rim light) */
  warm: number;
  /** y of the surface below her, for her shadow (equals pos.y when she is standing) */
  groundY: number;
  /** -1 / 1 while she has walked off the left / right edge and waits for the host to move the overlay to the next display, else 0 */
  cross: 0 | 1 | -1;
  /** radians, clockwise on screen: head tilt toward the pointer while she perches on a window */
  tilt: number;
  /** 0..1: how far she has dropped below the window's top edge, so only her ears and eyes show */
  peek: number;
  /** being stroked by the cursor: the renderer slows her breathing and the sound layer may purr */
  petting: boolean;
  /** walking a narrow ledge: the renderer adds a little balancing sway */
  balance: boolean;
  /** radians, along the jump's velocity tangent (0 when not jumping) */
  jumpAngle: number;
  /** radians: pendulum angle of the carried cat about the scruff (0 when not carried) */
  swing: number;
  /** at peak zoomies speed: the renderer leaves faint afterimages behind her */
  ghost: boolean;
  /** little things in her world: fireflies, leaf, snow, butterfly, airplane, paper ball, trophy, sparkle, yarn */
  props: PropOut[];
  /** rainy-day mood is on: the renderer draws rain behind her */
  rain: boolean;
  /** floor areas kept dry by a window overhead (no rain there) */
  dry: Rect[];
}
