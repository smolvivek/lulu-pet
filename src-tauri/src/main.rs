mod sys;
mod tv;

#[cfg(target_os = "macos")]
use tauri::ActivationPolicy;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager,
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

/// "See her at...": jump her day to a chosen time so anyone can watch each behaviour without waiting for the hour.
/// (label, hours as a decimal, or "live" for the real clock)
const TIMES: [(&str, &str); 7] = [
    ("Right now (real clock)", "live"),
    ("Dawn, 5:45", "5.75"),
    ("Morning nap, 9:30", "9.5"),
    ("Sunbeam afternoon, 1:25", "13.42"),
    ("Golden hour, 4:50", "16.83"),
    ("Evening zoomies, 7:00", "19"),
    ("Night sleep, 10:30", "22.5"),
];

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
        .invoke_handler(tauri::generate_handler![audio_playing, sys_info, tv::tv_state, tv::tv_break])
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
            let time_items: Vec<CheckMenuItem<_>> = TIMES
                .iter()
                .map(|(label, value)| CheckMenuItem::with_id(app, format!("clock:{value}"), *label, true, *value == "live", None::<&str>))
                .collect::<Result<_, _>>()?;
            let time_refs: Vec<&dyn tauri::menu::IsMenuItem<_>> = time_items.iter().map(|i| i as &dyn tauri::menu::IsMenuItem<_>).collect();
            let times_menu = Submenu::with_items(app, "See her at...", true, &time_refs)?;
            let menu = Menu::with_items(app, &[&toggle_item, &times_menu, &login_item, &sep, &quit])?;
            // Only when the TV dashboard is on this computer.
            let buddy_item = CheckMenuItem::with_id(app, "tv_buddy", "Break buddy (suggest a break)", true, tv::buddy_on(app.handle()), None::<&str>)?;
            if tv::available() {
                let open = MenuItem::with_id(app, "tv_open", "Watch TV", true, None::<&str>)?;
                let surf = MenuItem::with_id(app, "tv_surf", "Channel surf", true, None::<&str>)?;
                menu.prepend_items(&[&open, &surf, &buddy_item, &PredefinedMenuItem::separator(app)?])?;
            }
            let buddy_ref = buddy_item.clone();
            let login_ref = login_item.clone();
            let time_items_ref = time_items.clone();
            // macOS: a cat-head silhouette that the menu bar tints for light/dark. Elsewhere: the app icon.
            let silhouette = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?;
            let builder = TrayIconBuilder::new().tooltip("Lulu").menu(&menu);
            let builder = if cfg!(target_os = "macos") { builder.icon_templated(silhouette) } else { builder.icon(app.default_window_icon().unwrap().clone()) };
            builder
                .on_menu_event(move |app, ev| match ev.id().as_ref() {
                    "quit" => app.exit(0),
                    "toggle" => toggle(app),
                    "tv_open" => tv::send("open"),
                    "tv_surf" => tv::send("tune"),
                    "tv_buddy" => tv::set_buddy(app, buddy_ref.is_checked().unwrap_or(false)),
                    id if id.starts_with("clock:") => {
                        for item in &time_items_ref {
                            let _ = item.set_checked(item.id().as_ref() == id);
                        }
                        let _ = app.emit("lulu-clock", id.trim_start_matches("clock:"));
                    }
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
