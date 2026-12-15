//! Quiet self-updating. Lulu checks GitHub for a newer release shortly after she starts and then every few hours,
//! downloads it in the background, and installs it when the person has been away from the computer for a few
//! minutes (or straight away if they click the menu item). Nothing pops up and nothing needs to be downloaded by hand.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{menu::MenuItem, AppHandle, Manager, Wry};
use tauri_plugin_updater::{Update, UpdaterExt};

/// Install when the person has been idle this long, so she never restarts in the middle of their work.
const IDLE_BEFORE_INSTALL: f64 = 300.0;
const FIRST_CHECK: Duration = Duration::from_secs(45);
const EVERY: Duration = Duration::from_secs(6 * 3600);

#[derive(Clone, Debug, PartialEq)]
pub enum State {
    Idle,
    Checking,
    UpToDate,
    Downloading(String),
    Ready(String),
    Failed,
}

pub fn label(s: &State, current: &str) -> String {
    match s {
        State::Idle => format!("Check for updates   (Lulu {current})"),
        State::Checking => "Checking for updates...".into(),
        State::UpToDate => format!("Lulu is up to date   ({current})"),
        State::Downloading(v) => format!("Downloading Lulu {v}..."),
        State::Ready(v) => format!("Restart to update to Lulu {v}"),
        State::Failed => "Could not check for updates, try again".into(),
    }
}

pub struct Shared {
    state: Mutex<State>,
    ready: Mutex<Option<(Update, Vec<u8>)>>,
    item: Mutex<Option<MenuItem<Wry>>>,
}

impl Default for Shared {
    fn default() -> Self {
        Shared { state: Mutex::new(State::Idle), ready: Mutex::new(None), item: Mutex::new(None) }
    }
}

fn set(app: &AppHandle, s: State) {
    let sh = app.state::<Shared>();
    let current = app.package_info().version.to_string();
    if let Some(item) = sh.item.lock().unwrap().as_ref() {
        let _ = item.set_text(label(&s, &current));
    }
    *sh.state.lock().unwrap() = s;
}

/// Checks, and downloads if there is something newer. Quiet on failure (no network is normal).
async fn check(app: &AppHandle) {
    {
        let sh = app.state::<Shared>();
        if sh.ready.lock().unwrap().is_some() { return; }
    }
    set(app, State::Checking);
    let updater = match app.updater() { Ok(u) => u, Err(_) => return set(app, State::Failed) };
    match updater.check().await {
        Ok(Some(update)) => {
            let v = update.version.clone();
            set(app, State::Downloading(v.clone()));
            match update.download(|_, _| {}, || {}).await {
                Ok(bytes) => {
                    *app.state::<Shared>().ready.lock().unwrap() = Some((update, bytes));
                    set(app, State::Ready(v));
                }
                Err(_) => set(app, State::Failed),
            }
        }
        Ok(None) => set(app, State::UpToDate),
        Err(_) => set(app, State::Failed),
    }
}

/// Installs the downloaded update and restarts (on Windows the installer closes her itself).
fn install_now(app: &AppHandle) {
    let taken = app.state::<Shared>().ready.lock().unwrap().take();
    if let Some((update, bytes)) = taken {
        if update.install(bytes).is_ok() {
            app.restart();
        }
    }
}

/// Called once from setup with the menu item that shows the state.
pub fn start(app: &AppHandle, item: MenuItem<Wry>) {
    app.manage(Shared::default());
    *app.state::<Shared>().item.lock().unwrap() = Some(item);
    set(app, State::Idle);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio_sleep(FIRST_CHECK).await;
        loop {
            check(&app).await;
            // Wait for the next check, installing as soon as the person steps away.
            let mut waited = Duration::ZERO;
            while waited < EVERY {
                tokio_sleep(Duration::from_secs(30)).await;
                waited += Duration::from_secs(30);
                let ready = app.state::<Shared>().ready.lock().unwrap().is_some();
                let idle = crate::native::snapshot()["idle"].as_f64().unwrap_or(0.0);
                if ready && idle >= IDLE_BEFORE_INSTALL { install_now(&app); }
            }
        }
    });
}

/// The menu item was clicked: install if one is ready, otherwise look now.
pub fn clicked(app: &AppHandle) {
    let ready = app.state::<Shared>().ready.lock().unwrap().is_some();
    if ready { install_now(app); return; }
    let app = app.clone();
    tauri::async_runtime::spawn(async move { check(&app).await; });
}

async fn tokio_sleep(d: Duration) {
    tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await.ok();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_say_what_is_happening() {
        assert_eq!(label(&State::Idle, "2.0.0"), "Check for updates   (Lulu 2.0.0)");
        assert_eq!(label(&State::Ready("2.0.1".into()), "2.0.0"), "Restart to update to Lulu 2.0.1");
        assert!(label(&State::UpToDate, "2.0.0").contains("up to date"));
        assert!(label(&State::Failed, "2.0.0").contains("try again"));
    }
}
