//! Native snapshots with no helper process and no permission prompt: input idle time, the visible app windows
//! (bounds and owner only, never titles), the mouse button, and the battery.
//! macOS reads CoreGraphics directly; Windows uses the Win32 equivalents. Anywhere else these report nothing.

#[allow(unused_imports)]
use serde_json::json;

/// Parse `pmset -g batt` output into (percent, plugged in). None when this Mac has no battery.
#[allow(dead_code)]
pub fn parse_batt(text: &str) -> Option<(u8, bool)> {
    let ac = text.contains("'AC Power'");
    let line = text.lines().find(|l| l.contains("InternalBattery") || (l.contains('%') && l.contains("present")))?;
    let pct: u8 = line.split('%').next()?.rsplit(|c: char| !c.is_ascii_digit()).next()?.parse().ok()?;
    Some((pct, ac))
}

#[cfg(target_os = "macos")]
mod mac {
    use core_foundation::array::CFArray;
    use core_foundation::base::{CFType, TCFType};
    use core_foundation::dictionary::CFDictionary;
    use core_foundation::number::CFNumber;
    use core_foundation::string::CFString;
    use serde_json::{json, Value};

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> core_foundation::array::CFArrayRef;
        fn CGEventSourceSecondsSinceLastEventType(state: i32, event_type: u32) -> f64;
        fn CGEventSourceButtonState(state: i32, button: u32) -> bool;
    }

    const HID_STATE: i32 = 1; // kCGEventSourceStateHIDSystemState
    const ANY_INPUT: u32 = 0xFFFF_FFFF; // kCGAnyInputEventType
    const KEY_DOWN: u32 = 10;

    pub fn mouse_down() -> bool {
        unsafe { CGEventSourceButtonState(HID_STATE, 0) }
    }

    fn num(d: &CFDictionary<CFString, CFType>, key: &str) -> Option<f64> {
        d.find(CFString::new(key)).and_then(|v| v.downcast::<CFNumber>()).and_then(|n| n.to_f64())
    }

    pub fn snapshot() -> Value {
        let idle = unsafe { CGEventSourceSecondsSinceLastEventType(HID_STATE, ANY_INPUT) };
        let key = unsafe { CGEventSourceSecondsSinceLastEventType(HID_STATE, KEY_DOWN) };
        let mut windows = Vec::new();
        unsafe {
            // on-screen windows only (1), without desktop elements (16)
            let raw = CGWindowListCopyWindowInfo(1 | 16, 0);
            if !raw.is_null() {
                let arr: CFArray<CFType> = CFArray::wrap_under_create_rule(raw);
                for item in arr.iter() {
                    let d: CFDictionary<CFString, CFType> = CFDictionary::wrap_under_get_rule(item.as_CFTypeRef() as _);
                    if num(&d, "kCGWindowLayer") != Some(0.0) { continue; }
                    let owner = d.find(CFString::new("kCGWindowOwnerName")).and_then(|v| v.downcast::<CFString>()).map(|s| s.to_string()).unwrap_or_default();
                    let Some(b) = d.find(CFString::new("kCGWindowBounds")).and_then(|v| v.downcast::<CFDictionary>()) else { continue };
                    let b: CFDictionary<CFString, CFType> = CFDictionary::wrap_under_get_rule(b.as_concrete_TypeRef() as _);
                    let (Some(x), Some(y), Some(w), Some(h)) = (num(&b, "X"), num(&b, "Y"), num(&b, "Width"), num(&b, "Height")) else { continue };
                    windows.push(json!({
                        "id": num(&d, "kCGWindowNumber").unwrap_or(0.0) as i64, "owner": owner,
                        "x": x, "y": y, "w": w, "h": h, "alpha": num(&d, "kCGWindowAlpha").unwrap_or(1.0),
                    }));
                }
            }
        }
        json!({ "idle": idle, "key": key, "windows": windows })
    }
}

#[cfg(windows)]
mod win {
    use serde_json::{json, Value};
    use std::sync::atomic::{AtomicBool, Ordering};
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, GetLastInputInfo, LASTINPUTINFO, VK_LBUTTON};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindow, GetWindowLongW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, GW_OWNER, GWL_EXSTYLE, WS_EX_TOOLWINDOW,
    };

    pub fn mouse_down() -> bool {
        unsafe { (GetAsyncKeyState(VK_LBUTTON as i32) as u16 & 0x8000) != 0 }
    }

    /// (percent, plugged in), or None on a desktop PC.
    pub fn battery() -> Option<(u8, bool)> {
        unsafe {
            let mut s: SYSTEM_POWER_STATUS = std::mem::zeroed();
            if GetSystemPowerStatus(&mut s) == 0 || s.BatteryFlag == 128 || s.BatteryLifePercent > 100 { return None; }
            Some((s.BatteryLifePercent, s.ACLineStatus == 1))
        }
    }

    static SELF_ONLY: AtomicBool = AtomicBool::new(false);
    struct Acc { wins: Vec<Value>, pid: u32 }

    unsafe extern "system" fn each(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let acc = &mut *(lparam as *mut Acc);
        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 || !GetWindow(hwnd, GW_OWNER).is_null() { return 1; }
        if (GetWindowLongW(hwnd, GWL_EXSTYLE) as u32) & WS_EX_TOOLWINDOW != 0 { return 1; }
        let mut cloaked: u32 = 0;
        DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED as u32, &mut cloaked as *mut _ as *mut _, 4);
        if cloaked != 0 { return 1; }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == acc.pid { return 1; }
        let mut r: RECT = std::mem::zeroed();
        if DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS as u32, &mut r as *mut _ as *mut _, std::mem::size_of::<RECT>() as u32) != 0 { return 1; }
        acc.wins.push(json!({ "id": hwnd as usize as i64, "owner": "", "x": r.left, "y": r.top, "w": r.right - r.left, "h": r.bottom - r.top, "alpha": 1.0 }));
        1
    }

    /// Window rectangles are in physical pixels; the page divides by the display scale.
    pub fn snapshot() -> Value {
        let _ = SELF_ONLY.load(Ordering::Relaxed);
        let idle = unsafe {
            let mut li = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
            if GetLastInputInfo(&mut li) != 0 { GetTickCount().wrapping_sub(li.dwTime) as f64 / 1000.0 } else { 0.0 }
        };
        let mut acc = Acc { wins: Vec::new(), pid: unsafe { GetCurrentProcessId() } };
        unsafe { EnumWindows(Some(each), &mut acc as *mut _ as LPARAM); }
        // Windows has no cheap key-only idle time, so typing is not detected there.
        json!({ "idle": idle, "key": 99.0, "windows": acc.wins, "physical": true })
    }
}

/// One JSON snapshot: `{ idle, key, windows: [{ id, owner, x, y, w, h, alpha }] }`.
#[cfg(target_os = "macos")]
pub fn snapshot() -> serde_json::Value { mac::snapshot() }
#[cfg(windows)]
pub fn snapshot() -> serde_json::Value { win::snapshot() }
#[cfg(not(any(target_os = "macos", windows)))]
pub fn snapshot() -> serde_json::Value { json!({}) }

/// Is the primary mouse button held down right now?
#[cfg(target_os = "macos")]
pub fn mouse_down() -> bool { mac::mouse_down() }
#[cfg(windows)]
pub fn mouse_down() -> bool { win::mouse_down() }
#[cfg(not(any(target_os = "macos", windows)))]
pub fn mouse_down() -> bool { false }

/// (percent, plugged in) for a laptop battery; None on a desktop or when it cannot be read.
#[cfg(target_os = "macos")]
pub fn battery() -> Option<(u8, bool)> {
    let out = std::process::Command::new("pmset").args(["-g", "batt"]).output().ok()?;
    parse_batt(&String::from_utf8_lossy(&out.stdout))
}
#[cfg(windows)]
pub fn battery() -> Option<(u8, bool)> { win::battery() }
#[cfg(not(any(target_os = "macos", windows)))]
pub fn battery() -> Option<(u8, bool)> { None }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn battery_on_battery_and_on_charger() {
        let on_batt = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=4653155)\t18%; discharging; 1:12 remaining present: true\n";
        assert_eq!(parse_batt(on_batt), Some((18, false)));
        let plugged = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=4653155)\t100%; charged; 0:00 remaining present: true\n";
        assert_eq!(parse_batt(plugged), Some((100, true)));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn snapshot_has_idle_and_windows() {
        let v = snapshot();
        assert!(v["idle"].as_f64().is_some_and(|i| i >= 0.0), "{v}");
        assert!(v["key"].as_f64().is_some());
        let wins = v["windows"].as_array().expect("windows array");
        for w in wins { assert!(w["w"].as_f64().is_some() && w["x"].as_f64().is_some() && w["owner"].is_string(), "{w}"); }
        eprintln!("{} windows, idle {:.1}s", wins.len(), v["idle"].as_f64().unwrap());
        let _ = mouse_down();
    }

    #[test]
    fn desktop_without_battery_reports_nothing() {
        assert_eq!(parse_batt("Now drawing from 'AC Power'\n"), None);
        assert_eq!(parse_batt(""), None);
    }
}
