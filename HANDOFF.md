# Lulu v2 handoff

Spec: `v2.md` (root). Repo: ~/Desktop/lulu-DP, remote `smolvivek/lulu-pet` (main). Run `npm test` (43 pass), `npx tsc --noEmit -p .`, `npx vite build`.

## Layout (differs from the spec's section 9 paths)
- `engine/lulu.ts` pure behaviour engine (`step(world, input, dt) -> Frame`); `engine/clock.ts` schedule, sunbeam, phases; `engine/types.ts` World/Frame.
- `src/render.ts` sprite drawing; `src/atmosphere.ts` light, shadows, tint; `src/main.ts` loop, input, meow audio; `src/world-tauri.ts` real world; `src/world-fake.ts` browser harness (`npm run dev`, `#debug` hash shows state).
- `src-tauri/src/{main,sys,tv}.rs` native: `audio_playing` (pmset), `sys_info` (JXA: idle, key, window bounds). macOS only.

## Done
v1 sleep windows, wind-down, deep sleep, wake-on-poke, sunbeam seeking, shadows/tint, 14 fps settled, fullscreen hide, window riding, zoomies (basic), break buddy (50 min).
Nap delay shortened to 60 s idle (30 s at night) (`engine/lulu.ts`, decide()).
v2 batch 1 (commit 016572a): late-night vigil, morning greeting, petting (+4s/6s breath), slow-blink exchange, edge-tracking + head tilt, edge-peeking, focus-hop bridge (brace, jump tangent angle, land), window-close rescue + groom, narrow-ledge slow + sway, fullscreen-exit reveal. New Frame fields: tilt, peek, petting, balance, jumpAngle.

v2 batch 2 (uncommitted): zoomies (cubic 0.3 s ease-in, `skid` 18 px with forward tilt, 1.2 s `freeze` + ear, hop to a nearby window or second dash, ghost trail 12%/5% via `Frame.ghost`); carry damped pendulum (`Frame.swing`, pivot at the scruff, fall -> land -> tail on drop); ambush (45 s still pointer, `ambush` wiggle, `stalk`, pounce 55 px beside the cursor, trot off; cancelled if the pointer moves). Zoom/skid frames are exempt from the acceleration test on purpose.

v2 batch 3 (uncommitted): everything in the spec except audio.
- `engine/props.ts`: fireflies (18-21h, 1-4h), autumn leaf (bat), winter snow on her head, spring butterfly (sleeping), paper airplane (bat when in reach), paper ball (drag-over), trophy (hour away, every 3 days, click clears), flow sparkle, yarn trail. Frame carries `props`, `rain`, `dry`.
- Behaviours in `engine/lulu.ts`: yarn mode chase (hops between windows), rain shelter under a window, focus timer (loaf, then stand/stretch/tail), 20-20-20 (stretch, yawn, watch at window top-centre), low battery (yawn, sleep, 10 fps).
- Native: `src-tauri/src/native.rs` reads idle, windows, mouse button, battery with no helper process (macOS CoreGraphics; Windows via windows-sys, type-checked only). Window list polls every 250 ms so she rides a dragged window. Tray: yarn mode (Ctrl+Option+Y), rain, focus timer 25/50/stop, eye-rest toggle.
- Browser harness keys (npm run dev): l yarn, r rain, f focus, g focus done, e eye-rest, k low battery, d drag, n month, o trophy, y flow, w fake windows, a swap active window.

## Not done
- Audio (all of section 8): purr, thump, ducking, tray volume/silent/quiet hours, CC0 meow replacement (check CREDITS.md for CC BY-NC).
- Windows: system audio playing, typing detection (key idle), and a real run (only the native module was type-checked; the full build needs a Windows machine or CI).
- Modifier-key trigger for yarn mode (the tray item and Ctrl+Option+Y exist).
- Jumps over 520 px are refused, so on a tall screen she cannot hop from the floor to a high window.

## Caveats to check by eye
- Slow blink uses the `blink` pose (sit with closed eyes); during petting it may jump from loaf.
- Hop-away from cursor now only fires above 300 px/s (so petting works).
- Fullscreen reveal: she hangs ~100 px below the top for 3.5 s, then falls (no surface there).
- Edge-tracking walks while typing if the mouse is also moving (README says she stays still while typing).
- Greeting needs >=5 min idle then input, after 05:30, once per day; not on app launch.
- Nothing from batch 1 has been seen running in the real app, only unit-tested.

## Git
Local commits 9bb2e64 (v2.md) and 016572a (batch 1) and the handoff commit are NOT pushed. `stream-manager`, `uhf-site`, backups, Gemini images are in .gitignore.
