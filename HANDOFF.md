# Lulu v2 handoff

Spec: `v2.md` (root, with an Amendments section at the end for what changed while building). Repo: ~/Desktop/lulu-DP, remote `smolvivek/lulu-pet` (main). Checks: `npm test` (83 pass), `npx tsc --noEmit`, `npm run build`, and `cargo test` in `src-tauri` (7 pass).

## Layout
- `engine/lulu.ts` pure behaviour engine (`step(world, input, dt) -> Frame`); `engine/props.ts` the small things in her world (fireflies, plane, leaf, snow, butterfly, ball, trophy, yarn); `engine/clock.ts` schedule, sunbeam, phases; `engine/types.ts` World/Input/Frame.
- `src/render.ts` sprites; `src/props-draw.ts` props; `src/atmosphere.ts` light and tint; `src/main.ts` loop, input, meow audio, the cross-display handshake; `src/world-tauri.ts` the real world; `src/world-fake.ts` browser harness (`npm run dev`, `#debug`).
- `src/displays.ts` display geometry (neighbours, which display a point is on); `src/displayhost.ts` moving the overlay between displays, with platform calls injected so `src/displayhost.test.ts` can run it against fake mac/win desktops.
- `src-tauri/src/`: `main.rs` tray and menu; `native.rs` idle, windows, mouse, battery (macOS CoreGraphics, Windows windows-sys); `update.rs` self-updater; `sys.rs`, `tv.rs`.

## Releasing
1. Raise the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` (the same, higher than the last release).
2. Commit, push, then push a tag like `v2.0.1`. GitHub builds Mac (both chips) and Windows installers, signed update files and `latest.json` into a draft release.
3. Publish the draft. Installed copies (2.0.0 and later) find it within ~6 hours and install it after 5 minutes of idle.
- The update-signing private key is the GitHub secret `TAURI_SIGNING_PRIVATE_KEY` (copy at `~/.tauri/lulu-updater.key`, backed up in a password manager). If it is lost, installed copies can never update again. The public key is in `tauri.conf.json`.

## Shipped in 2.0.0
Everything in v2.md plus the amendments: fireflies tied to closed eyes, plane intercept and paw, more walking, calm music, rarer stretches/yawns, multi-display, self-updating.

## Not verified on real hardware
- Multi-display: tested only against simulated displays (mixed scale, mac and Windows models). First real report may need a patch; mixed-DPI Windows is the most likely spot.
- The update flow end to end (needs a published 2.0.0 and a later release). On Windows the installer closes Lulu and may not reopen her.
- Windows in general: no system audio, typing detection or window perching yet.

## Not done
- Audio layer (v2.md section 8): purr, thump, ducking, volume/quiet hours, CC0 meow replacement (check CREDITS.md).
- Dragging her across displays by hand; displays stacked above or below.
- Reacting to the genre of music.
