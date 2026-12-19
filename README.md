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
  <img src="public/sprites/v2/a2.png" height="130" alt="">
  <img src="public/sprites/v2/d4.png" height="130" alt="">
  <img src="public/sprites/v2/c5.png" height="130" alt="">
  <img src="public/sprites/v2/a3.png" height="95" alt="">
  <img src="public/sprites/v2/d2.png" height="95" alt="">
</p>

---

## What she does

Lulu is a companion, not an assistant. There is nothing to feed, nothing to tidy and nothing to answer. She lives on your screen like a cat on a windowsill.

- **Lives on your screen.** She sits on the edge of your Dock and on the top edge of your windows. She sits, grooms, loafs, stretches, yawns, flicks her tail and wanders around, in no hurry.
- **Listens to your music** (Mac). Play something in any app, such as Music, Spotify or a browser tab, and her ears turn and she settles down to listen, lying or loafing quietly. She cannot tell which song it is, only that something is playing.
- **Follows your work** (Mac). When you switch windows she may hop onto the new one and ride along if you drag it. She stays still while you type.
- **Sleeps when you leave.** Step away for a minute (half a minute late at night) and she curls up. Come back and she wakes with a stretch and a yawn.
- **Plays if you want.** Click her and she meows. Drag her up by the scruff and drop her. Double-click and she chases a ball. Leave the cursor alone for a while and she may stalk it and pounce.
- **Notices small things.** Fireflies drift around her only while she is asleep with her eyes closed, and vanish the moment she wakes. A paper plane gliding past gets chased down and pawed. She walks about a lot, at any hour of the day.
- **Follows you across displays.** With two or more screens side by side, she walks off the edge and steps in from the far side of the next one, when you've been working over there or when she fancies a stroll. Displays stacked above or below are skipped.
- **Stays out of the way.** Clicks pass straight through her to your apps, except when you click Lulu herself. She hides when an app goes fullscreen and uses very little power.

## Install

Download from **https://lulu-fm.vercel.app/desktop.html** (it picks the right file for your computer) or from the [Releases page](https://github.com/smolvivek/lulu-pet/releases/latest).

**Mac**
1. Download the `.dmg` (Apple Silicon for M1 and newer, Intel for older Macs) and open it.
2. Drag **Lulu** into **Applications**.
3. Open Lulu. macOS says it cannot verify the app, because it is not signed by Apple yet. That is expected, and you only do this once:
   - **macOS 15 and newer:** click **Done**, open **System Settings → Privacy & Security**, scroll down to the line about Lulu, click **Open Anyway**, then confirm.
   - **Older macOS:** right-click Lulu in Applications, choose **Open**, then **Open** again.
4. If macOS says Lulu is "damaged", run `xattr -cr /Applications/Lulu.app` in Terminal, then open her again.
5. She appears on your screen and a small cat icon appears in the menu bar. There is no Dock icon.

**Windows**
1. Download the `.msi` and double-click it.
2. If SmartScreen warns, click **More info**, then **Run anyway**.
3. Lulu starts and her icon sits in the system tray. She updates herself from now on. On Windows she does not yet react to music or sit on windows.

**iPad, iPhone and any other browser**

The desktop app cannot run on iPadOS (Apple does not allow an app to float over other apps), so on a tablet or phone Lulu lives in a small room of her own, as a web app. Nothing to download and no account needed.

1. Open **https://lulu-fm.vercel.app/cat/** in Safari.
2. Tap the **Share** button, then **Add to Home Screen**, then **Add**.
3. Open Lulu from your Home Screen. She runs full screen with no browser bars.

Touch: tap her to hear a meow, drag to pick her up and put her down, double-tap anywhere to throw a ball. The wall colour follows your local time of day. She does not hear your music or see your other apps in this version. That is only possible on the Mac and Windows apps.

For developers: `npm run build:web` writes the web app to `dist-web/` (relative paths, so it can be hosted in any folder). It is the same engine as the desktop app, with `src/world-fake.ts` standing in for the operating system and `src/scene.ts` drawing the room.

## Controls

| | |
|---|---|
| Click her | She meows |
| Drag her | Pick her up and put her down somewhere else |
| Double-click her | Throws a ball for her to chase |
| See her at... | Cat icon menu: jump her day to dawn, a morning nap, the sunbeam afternoon, evening or night, to watch each behaviour without waiting for the hour |
| Hide or show | `Ctrl+Option+L` on Mac, `Ctrl+Alt+L` on Windows, or the cat icon in the menu bar or tray |
| Start with your computer | Tick **Launch at login** in the cat icon's menu |
| Quit | Cat icon in the menu bar or tray, then **Quit Lulu** |

## Privacy

Lulu asks for no permissions. The only time she uses the internet is to check GitHub for a newer version of herself (about every 6 hours); nothing about you or your computer is sent. To behave naturally on a Mac she checks three things a few times a second or less: whether any sound is playing (`pmset`), how long since you last touched the keyboard or mouse, and where your windows are. She never reads window titles or contents and never records anything. The code that does this is in `src-tauri/src/sys.rs`.

## Credits

Made by [Vivek Mangipudi](https://vivekmangipudi.vercel.app/) for [Lulu-fm](https://lulu-fm.vercel.app). Lulu is a real cat. Artwork was generated with Google Gemini from reference art. Meow sources and licences are in [CREDITS.md](CREDITS.md).

---

## For developers

- `engine/` is the pure behaviour engine (no DOM); `npm test` runs its tests, including checks that her movement is eased and never bumps the screen edge.
- `src/` is the canvas renderer and the two "worlds": a fake one for the browser and the real one for the app (`npm run dev`, then open http://localhost:1420/#debug; move the mouse, `m` toggles music, `h` toggles night).
- `src-tauri/` is the Tauri 2 shell: a transparent, always-on-top, click-through overlay with a menu-bar icon.
- `bash setup-mac.command` installs Xcode command line tools, Rust and npm packages. Then `npm run tauri dev` runs her on your desktop (the first build takes several minutes).
- Releases: pushing a tag like `v2.0.1` makes `.github/workflows/release.yml` build the macOS (Apple Silicon and Intel) and Windows installers and attach them, with the signed update files and `latest.json`, to a draft release. Publishing the draft is what rolls the update out. Keep the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` the same, and higher than the last release.
- Updates: from 2.0.0 on, Lulu checks that `latest.json` shortly after starting and every 6 hours, downloads a newer version quietly, and installs it once the person has been away for 5 minutes (or when they click the menu item). The update-signing private key is the `TAURI_SIGNING_PRIVATE_KEY` GitHub secret, with a copy at `~/.tauri/lulu-updater.key`. If it is lost, installed copies can never be updated again, so keep a backup.

Not done yet: reacting to the genre of the music (planned, via Last.fm), music reactions and window perching on Windows, and per-direction art (facing left is a mirror, so her shoulder patch swaps sides).
