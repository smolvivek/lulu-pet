mod sys;

#[cfg(target_os = "macos")]
use tauri::ActivationPolicy;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// (`async` makes Tauri run these blocking probes on a worker thread, not the UI thread.)
/// True while any app is playing audio (Music, Spotify, a browser tab...). Reads the macOS power assertion
/// that `pmset` lists; no permission prompt. It cannot tell the track, genre or tempo.
#[tauri::command(async)]
fn audio_playing() -> bool {
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = std::process::Command::new("pmset").args(["-g", "assertions"]).output() {
            return sys::assertions_mean_audio(&String::from_utf8_lossy(&out.stdout));
        }
    }
    false
}

/// One JSON snapshot: input idle times and the app windows (macOS only; empty elsewhere).
#[tauri::command(async)]
fn sys_info() -> String {
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = std::process::Command::new("osascript").args(["-l", "JavaScript", "-e", sys::JXA]).output() {
            return sys::json_line(&String::from_utf8_lossy(&out.stdout), &String::from_utf8_lossy(&out.stderr));
        }
    }
    String::new()
}

fn toggle(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_visible().unwrap_or(true) {
            let _ = w.hide();
        } else {
            let _ = w.show();
        }
    }
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![audio_playing, sys_info])
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            // No Dock icon, no Cmd-Tab entry: Lulu lives in the menu bar.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(ActivationPolicy::Accessory);

            // Ctrl+Option+L (Ctrl+Alt+L on Windows) hides or shows her (handy when presenting). It avoids the
            // Cmd+Shift+L that Safari and Xcode use. If another app owns it, carry on without.
            let _ = app.global_shortcut().register(Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyL));
            let hint = if cfg!(target_os = "macos") { "Ctrl+Option+L" } else { "Ctrl+Alt+L" };

            let toggle_item = MenuItem::with_id(app, "toggle", format!("Hide / show Lulu   ({hint})"), true, None::<&str>)?;
            let login_on = app.autolaunch().is_enabled().unwrap_or(false);
            let login_item = CheckMenuItem::with_id(app, "login", "Launch at login", true, login_on, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Lulu", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let menu = Menu::with_items(app, &[&toggle_item, &login_item, &sep, &quit])?;
            let login_ref = login_item.clone();
            // macOS: a cat-head silhouette that the menu bar tints for light/dark. Elsewhere: the app icon.
            let silhouette = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?;
            let builder = TrayIconBuilder::new().tooltip("Lulu").menu(&menu);
            let builder = if cfg!(target_os = "macos") { builder.icon_templated(silhouette) } else { builder.icon(app.default_window_icon().unwrap().clone()) };
            builder
                .on_menu_event(move |app, ev| match ev.id().as_ref() {
                    "quit" => app.exit(0),
                    "toggle" => toggle(app),
                    "login" => {
                        let al = app.autolaunch();
                        let _ = if login_ref.is_checked().unwrap_or(false) { al.enable() } else { al.disable() };
                    }
                    _ => {}
                })
                .build(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Lulu");
}
