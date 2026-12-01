<p align="center"><img src="src-tauri/icons/128x128@2x.png" alt="Lulu" width="128"></p>

<h1 align="center">Lulu, on your desktop</h1>

<p align="center">A small white cat who lives on your screen.<br>She naps, wanders, listens when you play music, and never asks for anything.</p>

<p align="center">
  <a href="https://lulu-fm.vercel.app/desktop.html"><b>Download for Mac or Windows</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/smolvivek/lulu-pet/releases/latest">All downloads</a>
  &nbsp;·&nbsp;
  <a href="https://lulu-fm.vercel.app">Lulu-fm</a>
</p>

<p align="center">
  <img src="public/sprites/poses/sit.png" height="110" alt="">
  <img src="public/sprites/poses/groom.png" height="110" alt="">
  <img src="public/sprites/poses/listen.png" height="110" alt="">
  <img src="public/sprites/poses/loaf.png" height="80" alt="">
  <img src="public/sprites/poses/sleep.png" height="80" alt="">
</p>

---

## What she does

Lulu is a companion, not an assistant. There is nothing to feed, nothing to tidy and nothing to answer. She lives on your screen like a cat on a windowsill.

- **Lives on your screen.** She sits on the edge of your Dock and on the top edge of your windows. She sits, grooms, loafs, stretches, yawns, flicks her tail and wanders around, in no hurry.
- **Listens to your music** (Mac). Play something in any app, such as Music, Spotify or a browser tab, and her ears turn and she sways along. She cannot tell which song it is, only that something is playing.
- **Follows your work** (Mac). When you switch windows she may hop onto the new one and ride along if you drag it. She stays still while you type.
- **Sleeps when you leave.** Step away for a couple of minutes (one minute late at night) and she curls up. Come back and she wakes with a stretch and a yawn.
- **Plays if you want.** Click her and she meows. Drag her up by the scruff and drop her. Double-click and she chases a ball. Leave the cursor alone for a while and she may stalk it and pounce.
- **Stays out of the way.** Clicks pass straight through her to your apps, except when you click Lulu herself. She hides when an app goes fullscreen and uses very little power.

## Install

Download from **https://lulu-fm.vercel.app/desktop.html** (it picks the right file for your computer) or from the [Releases page](https://github.com/smolvivek/lulu-pet/releases/latest).

**Mac**
1. Download the `.dmg` (Apple Silicon for M1 and newer, Intel for older Macs) and open it.
2. Drag **Lulu** into **Applications**.
3. Open Lulu. macOS will say it cannot verify the app, because it is not signed by Apple yet. This is expected, and it is needed only once:
   - **macOS 15 and newer:** click **Done**, open **System Settings → Privacy & Security**, scroll down to the line about Lulu, click **Open Anyway**, then confirm.
   - **Older macOS:** right-click Lulu in Applications, choose **Open**, then **Open** again.
4. If it says Lulu is **"damaged"** instead, the download kept a quarantine flag. Open Terminal, run `xattr -cr /Applications/Lulu.app`, and open her again.
5. She appears on your screen and a small cat icon appears in the menu bar. There is no Dock icon.

**Windows**
1. Download the `.msi` and double-click it.
2. If SmartScreen warns, click **More info**, then **Run anyway**.
3. Lulu starts and her icon sits in the system tray. On Windows she does not yet react to music or sit on windows.

## Controls

| | |
|---|---|
| Click her | She meows |
| Drag her | Pick her up and put her down somewhere else |
| Double-click her | Throws a ball for her to chase |
| Hide or show | `Ctrl+Option+L` on Mac, `Ctrl+Alt+L` on Windows, or the cat icon in the menu bar or tray |
| Start with your computer | Tick **Launch at login** in the cat icon's menu |
| Quit | Cat icon in the menu bar or tray, then **Quit Lulu** |

## Privacy

Lulu asks for no permissions and never connects to the internet. To behave naturally on a Mac she checks three things a few times a second or less: whether any sound is playing (`pmset`), how long since you last touched the keyboard or mouse, and where your windows are. She never reads window titles or contents and never records anything. The code that does this is in `src-tauri/src/sys.rs`.

## Credits

Made by [Vivek Mangipudi](https://vivekmangipudi.vercel.app/) for [Lulu-fm](https://lulu-fm.vercel.app). Lulu is a real cat. Artwork was generated with Google Gemini from reference art. Meow sources and licences are in [CREDITS.md](CREDITS.md).

---

## For developers

- `engine/` is the pure behaviour engine (no DOM); `npm test` runs its tests, including checks that her movement is eased and never bumps the screen edge.
- `src/` is the canvas renderer and the two "worlds": a fake one for the browser and the real one for the app (`npm run dev`, then open http://localhost:1420/#debug; move the mouse, `m` toggles music, `h` toggles night).
- `src-tauri/` is the Tauri 2 shell: a transparent, always-on-top, click-through overlay with a menu-bar icon.
- `bash setup-mac.command` installs Xcode command line tools, Rust and npm packages. Then `npm run tauri dev` runs her on your desktop (the first build takes several minutes).
- Releases: creating a release with a tag like `v0.1.2` makes `.github/workflows/release.yml` build the macOS (Apple Silicon and Intel) and Windows installers and attach them to it.

Not done yet: reacting to the genre of the music (planned, via Last.fm), music reactions and window perching on Windows, and per-direction art (facing left is a mirror, so her shoulder patch swaps sides).
