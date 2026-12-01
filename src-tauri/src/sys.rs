//! macOS system snapshot helpers. Nothing here needs a permission prompt.

/// One JXA (JavaScript for Automation) script that prints a single JSON object:
/// seconds since any input / since a key press, and the on-screen app windows front-to-back
/// (bounds and owner only; window *titles* would need Screen Recording, so we never read them).
#[allow(dead_code)]
pub const JXA: &str = r#"
ObjC.import('CoreGraphics');
function secs(t) { return $.CGEventSourceSecondsSinceLastEventType(1, t); }
var any = secs(4294967295), key = secs(10);
var arr = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0)));
var wins = arr.filter(function (w) { return w.kCGWindowLayer === 0; }).map(function (w) {
  var b = w.kCGWindowBounds;
  return { id: w.kCGWindowNumber, owner: w.kCGWindowOwnerName || '', x: b.X, y: b.Y, w: b.Width, h: b.Height, alpha: w.kCGWindowAlpha };
});
JSON.stringify({ idle: any, key: key, windows: wins });
"#;

/// Does `pmset -g assertions` output show that something is playing audio?
/// macOS keeps a "playing audio" power assertion while sound is going out (coreaudiod, or a browser tab).
#[allow(dead_code)]
pub fn assertions_mean_audio(text: &str) -> bool {
    text.to_lowercase().lines().any(|l| {
        l.contains("pid ") && (l.contains("playing audio") || l.contains("audio.context") || l.contains("output.context"))
    })
}

/// Pick the JSON line out of osascript's output (it may land on stdout or stderr).
#[allow(dead_code)]
pub fn json_line(stdout: &str, stderr: &str) -> String {
    stdout.lines().chain(stderr.lines()).rev().map(str::trim).find(|l| l.starts_with('{')).unwrap_or("").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn audio_detected_from_coreaudiod_and_browsers() {
        let playing = "Assertion status system-wide:\n   PreventUserIdleSystemSleep    1\nListed by owning process:\n   pid 346(coreaudiod): [0x0001] 00:00:12 PreventUserIdleSystemSleep named: \"com.apple.audio.context0.AppleUSBAudioEngine:output.context.preventuseridlesleep\"\n";
        assert!(assertions_mean_audio(playing));
        let chrome = "   pid 520(Brave Browser): [0x0002] 00:00:10 NoIdleSleepAssertion named: \"Playing audio\"\n";
        assert!(assertions_mean_audio(chrome));
    }

    #[test]
    fn silence_and_other_assertions_do_not_count() {
        let quiet = "Assertion status system-wide:\n   PreventUserIdleSystemSleep    1\nListed by owning process:\n   pid 112(powerd): [0x0003] 00:40:00 PreventUserIdleDisplaySleep named: \"Powerd - Prevent sleep while display is on\"\n   pid 90(caffeinate): [0x0004] 00:01:00 PreventUserIdleSystemSleep named: \"caffeinate command-line tool\"\n";
        assert!(!assertions_mean_audio(quiet));
        assert!(!assertions_mean_audio(""));
    }

    #[test]
    fn json_line_is_found_on_either_stream() {
        assert_eq!(json_line("{\"idle\":1}\n", ""), "{\"idle\":1}");
        assert_eq!(json_line("", "noise\n{\"idle\":2}"), "{\"idle\":2}");
        assert_eq!(json_line("nothing", "also nothing"), "");
    }
}
