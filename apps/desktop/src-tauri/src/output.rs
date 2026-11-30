//! The slideshow output window: borderless and full screen on a chosen monitor.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use tauri::{
    utils::config::BackgroundThrottlingPolicy, webview::WebviewBuilder, AppHandle, Manager,
    Monitor, PhysicalPosition, PhysicalSize, Url, WebviewUrl, WebviewWindowBuilder,
};

pub const OUTPUT_LABEL: &str = "output";
/// WebView2's arguments for every webview of the app, so a page is never throttled while its
/// window is minimized or hidden: the coordinator's heartbeats to the other devices run on
/// timers, and a presenting computer's main window is often behind the slideshow. WebView2
/// needs every webview made with the same arguments, so `tauri.conf.json` gives the main
/// window these too; a test keeps the two alike. The first and the last are wry's defaults,
/// which it leaves out once arguments are given: the last lets the slideshow start sound itself.
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
--disable-background-timer-throttling --disable-renderer-backgrounding \
--disable-backgrounding-occluded-windows --autoplay-policy=no-user-gesture-required";

/// Has a page of the app carry on as if it were in view while another window covers it. With
/// one display the slideshow covers the main window, and WebKit then counts the main page as
/// hidden: its timers are held to once a second and its process is napped, whatever the
/// throttling policy says, so presenting from the keyboard or a remote lags. WebKit offers
/// this only outside its public interface, so it is asked for only where it is there. A
/// minimized window is still hidden. WebView2 is told the same by `BROWSER_ARGS`.
#[cfg(target_os = "macos")]
pub fn ignore_covering(webview: &tauri::Webview) {
    use objc2::runtime::AnyObject;
    use objc2::{msg_send, sel};

    let _ = webview.with_webview(|platform| {
        let view = platform.inner() as *const AnyObject;
        let Some(view) = (unsafe { view.as_ref() }) else {
            return;
        };
        let selector = sel!(_setWindowOcclusionDetectionEnabled:);
        let known: bool = unsafe { msg_send![view, respondsToSelector: selector] };
        if known {
            let _: () = unsafe { msg_send![view, _setWindowOcclusionDetectionEnabled: false] };
        }
    });
}

#[cfg(not(target_os = "macos"))]
pub fn ignore_covering(_webview: &tauri::Webview) {}

/// Has a page's repeating timers keep their time while its window is minimized. WebKit
/// counts a minimized window's page as hidden whatever `ignore_covering` asked, and holds a
/// hidden page's timers to once a second, more with time, whatever the throttling policy
/// says: the heartbeats to the other devices then come late. As with `ignore_covering`,
/// WebKit offers this only outside its public interface, so it is asked for only where it
/// is there. The interface keeps the page's process itself from being slowed (its
/// `steadyPace`).
#[cfg(target_os = "macos")]
pub fn steady_timers(webview: &tauri::Webview) {
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{msg_send, sel};

    let _ = webview.with_webview(|platform| {
        let view = platform.inner() as *const AnyObject;
        let Some(view) = (unsafe { view.as_ref() }) else {
            return;
        };
        // The view's configuration is a copy, but its preferences are the view's own.
        let configuration: Option<Retained<AnyObject>> = unsafe { msg_send![view, configuration] };
        let Some(configuration) = configuration else {
            return;
        };
        let preferences: Option<Retained<AnyObject>> =
            unsafe { msg_send![&*configuration, preferences] };
        let Some(preferences) = preferences else {
            return;
        };
        let throttling = sel!(_setHiddenPageDOMTimerThrottlingEnabled:);
        let known: bool = unsafe { msg_send![&*preferences, respondsToSelector: throttling] };
        if known {
            let _: () =
                unsafe { msg_send![&*preferences, _setHiddenPageDOMTimerThrottlingEnabled: false] };
        }
        let increasing = sel!(_setHiddenPageDOMTimerThrottlingAutoIncreases:);
        let known: bool = unsafe { msg_send![&*preferences, respondsToSelector: increasing] };
        if known {
            let _: () = unsafe {
                msg_send![&*preferences, _setHiddenPageDOMTimerThrottlingAutoIncreases: false]
            };
        }
    });
}

#[cfg(not(target_os = "macos"))]
pub fn steady_timers(_webview: &tauri::Webview) {}

/// Tells macOS the app is at work for its user while the slideshow is open, so the app is
/// not napped once none of its windows is in view: with one display, moving to another
/// desktop takes them all away, and the napped app would be slow to pass on what a remote
/// asks for. The computer may still go to sleep when idle.
#[cfg(target_os = "macos")]
fn set_presenting(on: bool) {
    use objc2::rc::Retained;
    use objc2::runtime::{NSObjectProtocol, ProtocolObject};
    use objc2_foundation::{NSActivityOptions, NSProcessInfo, NSString};
    use std::sync::Mutex;

    /// What the system gave for the activity, to hand back when it ends.
    struct Activity(Retained<ProtocolObject<dyn NSObjectProtocol>>);
    // The system's activities may be begun and ended from any thread.
    unsafe impl Send for Activity {}

    static ACTIVITY: Mutex<Option<Activity>> = Mutex::new(None);

    let Ok(mut activity) = ACTIVITY.lock() else {
        return;
    };
    if on && activity.is_none() {
        let reason = NSString::from_str("Worship Q is showing a slideshow");
        *activity = Some(Activity(
            NSProcessInfo::processInfo().beginActivityWithOptions_reason(
                NSActivityOptions::UserInitiatedAllowingIdleSystemSleep,
                &reason,
            ),
        ));
    } else if !on {
        if let Some(Activity(token)) = activity.take() {
            unsafe { NSProcessInfo::processInfo().endActivity(&token) };
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn set_presenting(_on: bool) {}

// The output is looked up as a window, never as a webview window: once it hosts the website's
// webview as well, the system no longer counts it as one, and it would seem to be closed.
/// The webview over the slideshow that shows a presented website.
const WEBSITE_LABEL: &str = "output-website";
/// Tells the interface the operator asked to close the slideshow from its own window.
pub const CLOSE_REQUEST_EVENT: &str = "output-close-request";
/// The share of its screen the slideshow takes when it is first put in a window.
const WINDOWED_SHARE: f64 = 0.6;
/// True while the output is a window the operator can drag, instead of covering a screen.
static WINDOWED: AtomicBool = AtomicBool::new(false);

/// How the interface identifies a monitor: by more than its index, which can change.
#[derive(Deserialize, Serialize)]
pub struct MonitorIdentity {
    name: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn find_monitor(monitors: Vec<Monitor>, wanted: &MonitorIdentity) -> Option<Monitor> {
    let name = |m: &Monitor| m.name().map(|n| n == &wanted.name).unwrap_or(false);
    let position =
        |m: &Monitor| m.position().x == wanted.x as i32 && m.position().y == wanted.y as i32;
    let size = |m: &Monitor| {
        m.size().width == wanted.width as u32 && m.size().height == wanted.height as u32
    };
    let rules: [&dyn Fn(&Monitor) -> bool; 3] = [
        &|m| name(m) && position(m) && size(m),
        &|m| name(m) && size(m),
        &|m| position(m) && size(m),
    ];
    for rule in rules {
        if let Some(index) = monitors.iter().position(rule) {
            return monitors.into_iter().nth(index);
        }
    }
    None
}

/// The names the system shows for the connected displays, keyed by the monitor name the
/// interface knows. Empty where the system offers nothing better than that name.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn monitor_labels() -> HashMap<String, String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::NSScreen;
    use objc2_foundation::{ns_string, NSNumber};

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGDisplayModelNumber(display: u32) -> u32;
    }

    let mut labels = HashMap::new();
    // Commands that are not async run on the main thread, where screens may be read.
    let Some(mtm) = MainThreadMarker::new() else {
        return labels;
    };
    for screen in NSScreen::screens(mtm) {
        let description = screen.deviceDescription();
        let Some(number) = description.objectForKey(ns_string!("NSScreenNumber")) else {
            continue;
        };
        let Ok(number) = number.downcast::<NSNumber>() else {
            continue;
        };
        // Monitors are named after their model number, as the windowing library does.
        let model = unsafe { CGDisplayModelNumber(number.unsignedIntValue()) };
        labels.insert(
            format!("Monitor #{model}"),
            screen.localizedName().to_string(),
        );
    }
    labels
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn monitor_labels() -> HashMap<String, String> {
    HashMap::new()
}

/// Puts the output window above the menu bar and Dock so a borderless window covers its
/// screen, or back among ordinary windows. macOS full screen is avoided: it moves the window
/// to its own Space, and a window closed during that transition can be left on screen with
/// no way to dismiss it.
#[cfg(target_os = "macos")]
fn set_covering(window: &tauri::Window, covering: bool) -> Result<(), String> {
    use objc2_app_kit::{NSMainMenuWindowLevel, NSNormalWindowLevel, NSWindow};

    let target = window.clone();
    window
        .run_on_main_thread(move || {
            if let Ok(pointer) = target.ns_window() {
                let ns_window = unsafe { &*(pointer as *const NSWindow) };
                ns_window.setLevel(if covering {
                    NSMainMenuWindowLevel + 1
                } else {
                    NSNormalWindowLevel
                });
            }
        })
        .map_err(|e| e.to_string())
}

/// Where the output sits on a monitor: covering it, or centred in a part of it when windowed.
fn frame(monitor: &Monitor, windowed: bool) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
    let (origin, screen) = (monitor.position(), monitor.size());
    if !windowed {
        return (*origin, *screen);
    }
    let width = (screen.width as f64 * WINDOWED_SHARE) as u32;
    let height = (screen.height as f64 * WINDOWED_SHARE) as u32;
    let x = origin.x + ((screen.width - width) / 2) as i32;
    let y = origin.y + ((screen.height - height) / 2) as i32;
    (
        PhysicalPosition::new(x, y),
        PhysicalSize::new(width, height),
    )
}

/// Makes the output cover the monitor, or sit on it as a window the operator can drag to any
/// screen. Either way it has no title bar: a windowed output is dragged by its picture.
fn place(window: &tauri::Window, monitor: &Monitor, windowed: bool) -> Result<(), String> {
    let (position, size) = frame(monitor, windowed);
    #[cfg(not(target_os = "macos"))]
    window.set_fullscreen(false).map_err(|e| e.to_string())?;
    window.set_shadow(windowed).map_err(|e| e.to_string())?;
    window.set_size(size).map_err(|e| e.to_string())?;
    window.set_position(position).map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "macos"))]
    window
        .set_fullscreen(!windowed)
        .map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    set_covering(window, !windowed)?;
    WINDOWED.store(windowed, Ordering::Relaxed);
    Ok(())
}

/// Opens the output on the given monitor, or moves it there if it is already open.
#[tauri::command]
pub async fn open_output(
    app: AppHandle,
    monitor: MonitorIdentity,
    windowed: bool,
) -> Result<(), String> {
    let main = app
        .get_webview_window("main")
        .ok_or_else(|| "main window missing".to_string())?;
    let monitors = main.available_monitors().map_err(|e| e.to_string())?;
    let target = find_monitor(monitors, &monitor).ok_or_else(|| "monitor-not-found".to_string())?;

    let window = match app.get_window(OUTPUT_LABEL) {
        Some(existing) => existing,
        None => {
            let (position, size) = frame(&target, windowed);
            let scale = target.scale_factor();
            let built =
                WebviewWindowBuilder::new(&app, OUTPUT_LABEL, WebviewUrl::App("index.html".into()))
                    .title("Worship Q — Slideshow")
                    .decorations(false)
                    .shadow(windowed)
                    .skip_taskbar(true)
                    .focused(false)
                    .additional_browser_args(BROWSER_ARGS)
                    .background_throttling(BackgroundThrottlingPolicy::Disabled)
                    .position(position.x as f64 / scale, position.y as f64 / scale)
                    .inner_size(size.width as f64 / scale, size.height as f64 / scale)
                    .build()
                    .map_err(|e| e.to_string())?;
            // A windowed slideshow can itself be covered, by the main window.
            ignore_covering(built.as_ref());
            steady_timers(built.as_ref());
            // Its page gets the keys whenever its window has the keyboard, even before a click,
            // as the main window's does (`run`). This does not take it from the main window.
            #[cfg(target_os = "macos")]
            let _ = built.as_ref().set_focus();
            set_presenting(true);
            built.as_ref().window()
        }
    };
    place(&window, &target, windowed)?;
    // Keep the keyboard with the operator.
    let _ = main.set_focus();
    Ok(())
}

#[tauri::command]
pub async fn close_output(app: AppHandle) -> Result<(), String> {
    if let Some(website) = app.get_webview(WEBSITE_LABEL) {
        let _ = website.close();
    }
    if let Some(window) = app.get_window(OUTPUT_LABEL) {
        // Hidden first, so nothing is left on screen should the system be slow to let go of it.
        let _ = window.hide();
        window.destroy().map_err(|e| e.to_string())?;
    }
    set_presenting(false);
    Ok(())
}

/// Turns the full-screen output into a window on the screen it is on.
#[tauri::command]
pub async fn window_output(app: AppHandle) -> Result<(), String> {
    let Some(window) = app.get_window(OUTPUT_LABEL) else {
        return Ok(());
    };
    match window.current_monitor().map_err(|e| e.to_string())? {
        Some(monitor) => place(&window, &monitor, true),
        None => Ok(()),
    }
}

/// The monitor the output window is on right now, wherever the operator dragged it.
#[tauri::command]
pub fn output_monitor(app: AppHandle) -> Option<MonitorIdentity> {
    let monitor = app.get_window(OUTPUT_LABEL)?.current_monitor().ok()??;
    Some(MonitorIdentity {
        name: monitor.name().cloned().unwrap_or_default(),
        x: monitor.position().x as f64,
        y: monitor.position().y as f64,
        width: monitor.size().width as f64,
        height: monitor.size().height as f64,
    })
}

/// How the output is shown: `fullscreen`, `windowed`, or nothing when it is closed.
#[tauri::command]
pub fn output_mode(app: AppHandle) -> Option<&'static str> {
    app.get_window(OUTPUT_LABEL)?;
    Some(if WINDOWED.load(Ordering::Relaxed) {
        "windowed"
    } else {
        "fullscreen"
    })
}

/// Lets the operator move a windowed output by dragging anywhere on it. An output covering
/// a screen stays where it is.
#[tauri::command]
pub fn drag_output(app: AppHandle) -> Result<(), String> {
    match app.get_window(OUTPUT_LABEL) {
        Some(window) if WINDOWED.load(Ordering::Relaxed) => {
            window.start_dragging().map_err(|e| e.to_string())
        }
        _ => Ok(()),
    }
}

/// Shows a web page over the whole slideshow, or takes it away when there is no address.
/// The page has a webview of its own rather than a frame in the slideshow's page, which many
/// sites refuse. It is closed rather than hidden, so its video and sound stop with it.
/// `embed` is the address of a YouTube link's video alone: the app's own page for that video
/// is shown instead of YouTube's page, where the app can serve it.
#[tauri::command]
pub async fn output_website(
    app: AppHandle,
    url: Option<String>,
    embed: Option<String>,
) -> Result<(), String> {
    let existing = app.get_webview(WEBSITE_LABEL);
    let Some(url) = url else {
        if let Some(webview) = existing {
            webview.close().map_err(|e| e.to_string())?;
        }
        return Ok(());
    };
    let video = embed.and_then(|embed| {
        crate::overlay::youtube_page(&app.state::<crate::overlay::Overlay>(), &embed)
    });
    let url = Url::parse(&video.unwrap_or(url)).map_err(|e| e.to_string())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("not-a-website".into());
    }
    if let Some(webview) = existing {
        if webview.url().map(|current| current == url).unwrap_or(false) {
            return Ok(());
        }
        return webview.navigate(url).map_err(|e| e.to_string());
    }
    let Some(window) = app.get_window(OUTPUT_LABEL) else {
        return Ok(());
    };
    let size = window.inner_size().map_err(|e| e.to_string())?;
    window
        .add_child(
            WebviewBuilder::new(WEBSITE_LABEL, WebviewUrl::External(url))
                .focused(false)
                .additional_browser_args(BROWSER_ARGS)
                .background_throttling(BackgroundThrottlingPolicy::Disabled)
                .auto_resize(),
            PhysicalPosition::new(0, 0),
            size,
        )
        .map_err(|e| e.to_string())?;
    // Keep the keyboard with the operator.
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.set_focus();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gives_the_main_window_the_same_browser_arguments() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let main = &config["app"]["windows"][0];
        assert_eq!(main["additionalBrowserArgs"], BROWSER_ARGS);
        assert_eq!(main["backgroundThrottling"], "disabled");
    }
}

/// Applies the audio output chosen in Settings to the slideshow's video sound (media uploads
/// plan, U24). The call runs as the webview's own script, which macOS counts as a user
/// gesture, so `setSinkId` works in a window that never gets a click (spike M0.3); on Windows
/// the same path is harmless. An empty id is the system default.
#[tauri::command]
pub fn output_audio_sink(app: AppHandle, sink_id: String) -> Result<(), String> {
    let webview = app
        .get_webview(OUTPUT_LABEL)
        .ok_or_else(|| "output-closed".to_string())?;
    let id = serde_json::to_string(&sink_id).map_err(|e| e.to_string())?;
    webview
        .eval(format!(
            "window.__worshipQSink && window.__worshipQSink({id})"
        ))
        .map_err(|e| e.to_string())
}

/// Moves **Listen**'s element in the main window to the Monitor device (live audio plan
/// A11, L6). As for the slideshow, the call runs as the webview's own script, which macOS
/// counts as a gesture, so it works after the press's own gesture lapsed and when the device
/// is changed from Settings while listening. An empty id is the system default.
#[tauri::command]
pub fn monitor_audio_sink(app: AppHandle, sink_id: String) -> Result<(), String> {
    let webview = app
        .get_webview("main")
        .ok_or_else(|| "main-closed".to_string())?;
    let id = serde_json::to_string(&sink_id).map_err(|e| e.to_string())?;
    webview
        .eval(format!(
            "window.__worshipQMonitor && window.__worshipQMonitor({id})"
        ))
        .map_err(|e| e.to_string())
}
