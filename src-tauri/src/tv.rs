//! Link to the TV dashboard in ../stream-manager, a local web app on 127.0.0.1:3456.
//! Everything here goes through `curl`: her webview is a different origin, which the dashboard refuses.

use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::Duration;
use tauri::{AppHandle, Manager};

const URL: &str = "http://127.0.0.1:3456";

/// Where the dashboard lives. Released builds won't find it, so they don't show the menu items.
fn dir() -> Option<PathBuf> {
    let path = std::env::var("LULU_TV_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../stream-manager")));
    path.join("package.json").exists().then_some(path)
}

pub fn available() -> bool {
    cfg!(target_os = "macos") && dir().is_some()
}

fn running() -> bool {
    let address = SocketAddr::from(([127, 0, 0, 1], 3456));
    TcpStream::connect_timeout(&address, Duration::from_millis(300)).is_ok()
}

fn curl(args: &[&str]) -> String {
    Command::new("curl")
        .arg("-s")
        .args(args)
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default()
}

/// Starts the dashboard if needed, passes it a command ("open", "tune" or "break"),
/// and opens a browser tab unless one is already listening.
pub fn send(command: &'static str) {
    std::thread::spawn(move || {
        let Some(dir) = dir() else { return };
        if !running() {
            // An interactive login shell, so npm is on the PATH even when Lulu was started at login.
            let started = Command::new("/bin/zsh")
                .args(["-ilc", "npm run dev"])
                .current_dir(dir)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn();
            if started.is_err() {
                return;
            }
            for _ in 0..80 {
                if running() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(500));
            }
        }
        let body = format!("{{\"command\":\"{command}\"}}");
        let reply = curl(&["-m", "30", "-H", "Content-Type: application/json", "-d", &body, &format!("{URL}/api/remote")]);
        if !reply.contains("\"open\":true") {
            let _ = Command::new("open").arg(URL).status();
        }
    });
}

fn buddy_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join("break-buddy"))
}

/// Off unless switched on from the menu. The setting is simply whether this file exists.
pub fn buddy_on(app: &AppHandle) -> bool {
    buddy_file(app).is_some_and(|file| file.exists())
}

pub fn set_buddy(app: &AppHandle, on: bool) {
    let Some(file) = buddy_file(app) else { return };
    if on {
        if let Some(parent) = file.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(file, "on");
    } else {
        let _ = std::fs::remove_file(file);
    }
}

#[derive(serde::Serialize)]
pub struct TvState {
    buddy: bool,
    watching: bool,
}

#[tauri::command(async)]
pub fn tv_state(app: AppHandle) -> TvState {
    let watching = available() && running() && curl(&["-m", "2", &format!("{URL}/api/now")]).contains("\"playing\":{");
    TvState { buddy: available() && buddy_on(&app), watching }
}

/// She asked for a break and was clicked.
#[tauri::command(async)]
pub fn tv_break() {
    if available() {
        send("break");
    }
}
