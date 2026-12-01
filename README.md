<p align="center"><img src="src-tauri/icons/128x128@2x.png" alt="Lulu" width="128"></p>

# Lulu — a desktop cat

A small white cat with a striped tail who lives on the bottom edge of your screen (on top of the Dock). She sits, grooms, naps, wanders, notices when you play music, falls asleep when you leave, and meows if you click her. Pick her up and drop her, or double-click to throw her a ball. She never asks for anything.

## Install (friends)
Download the latest build from the Releases page.
- **macOS:** open the `.dmg`, drag Lulu to Applications. The app is not signed by Apple, so the first launch is blocked: right-click Lulu → **Open** → **Open**. (If macOS says it is "damaged", run `xattr -cr /Applications/Lulu.app` in Terminal.) Lulu has no Dock icon: use the cat icon in the menu bar to hide/show or quit her, or press **Ctrl+Option+L** to hide/show.
- **Windows:** run the `.msi` installer. If SmartScreen warns, click **More info → Run anyway**. Music reactions are macOS-only for now.

She needs no special permissions.

## Develop
- `engine/` pure behaviour engine (no DOM). `npm test` runs its tests, including movement-quality checks (eased speed, no wall-bumping).
- `src/` canvas renderer + worlds. In a browser (`npm run dev`, open http://localhost:1420/#debug) it runs on a fake world: move the mouse, `m` toggles music, `h` toggles night, double-click throws a ball, drag her to pick her up.
- `src-tauri/` Tauri 2 shell: transparent always-on-top click-through overlay, menu-bar icon.
- `bash setup-mac.command` installs Xcode CLT, Rust, npm deps and icons; then `npm run tauri dev`.
- Releases: push a tag like `v0.1.2`; `.github/workflows/release.yml` builds macOS (Apple Silicon + Intel) and Windows into a release.

## Status
Done: behaviour engine with eased, natural movement; Gemini-drawn art for every pose (walk, sit, groom, loaf, sleep, crouch, pounce, jump, fall, land, carried, stretch, yawn, listen); real meows (drop more into `src/audio/meow-*.wav`); music detection (any app playing audio, macOS); perching on and following app windows (macOS); true idle/typing detection (macOS); fullscreen-app hiding; Ctrl+Option+L (Ctrl+Alt+L on Windows) hide/show; launch at login (menu-bar item); click-through; low CPU.
Not done: genre-aware music reactions (planned via Last.fm), music reactions and window perching on Windows, art that differs per facing direction (left is a mirror, so her shoulder patch swaps sides).
macOS snapshots (windows, idle, audio) use `osascript`/`pmset` with no permission prompts; the Rust parsing is unit-tested (`cargo test` in `src-tauri`), the macOS calls themselves are only exercised on a Mac.
See `CREDITS.md`.
