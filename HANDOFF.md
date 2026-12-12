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

## Unstarted (from v2.md)
- Zoomies: cubic ease/skid, freeze beat then jump, ghost trail (12%/5%).
- Carry: damped pendulum from mouse velocity (currently fixed sway), fall-land-tail on release.
- Playful ambush: spec is 45 s still cursor, haunch wiggle, stalk with walk, pounce, trot off (current: 25 s, crouch, pounce).
- Laser/yarn mode (tray toggle), paper airplane.
- Atmosphere props: fireflies/motes, autumn leaf, winter snow on head, spring butterfly, rain mode (tray toggle).
- Wellbeing: 20-20-20 mirror in spec form (45 min, walk to window top-centre, stretch+yawn, watch; current break buddy is 50 min and trots to cursor), Pomodoro 25/50 tray timer, flow sparkle, low-battery sleep + 10 fps, drag-over paper ball, cat trophy.
- Audio: Web Audio purr + paw thump, ducking/auto-mute, tray master volume / silent / quiet hours, replace meow clips with CC0 (check CREDITS.md; remove any CC BY-NC).
- Rust: battery, Windows window bounds/idle/audio/fullscreen, live window drag deltas, tray controls.

## Caveats to check by eye
- Slow blink uses the `blink` pose (sit with closed eyes); during petting it may jump from loaf.
- Hop-away from cursor now only fires above 300 px/s (so petting works).
- Fullscreen reveal: she hangs ~100 px below the top for 3.5 s, then falls (no surface there).
- Edge-tracking walks while typing if the mouse is also moving (README says she stays still while typing).
- Greeting needs >=5 min idle then input, after 05:30, once per day; not on app launch.
- Nothing from batch 1 has been seen running in the real app, only unit-tested.

## Git
Local commits 9bb2e64 (v2.md) and 016572a (batch 1) and the handoff commit are NOT pushed. `stream-manager`, `uhf-site`, backups, Gemini images are in .gitignore.
