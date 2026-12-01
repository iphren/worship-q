//! Passing the keyboard from the main window to its page, on Windows (Windows keyboard task
//! breakdown).
//!
//! With Tauri's `unstable` feature the main page is a child webview. Windows can give the
//! keyboard to the window itself, as after it is restored from minimized, and keys then do
//! nothing until a click in the page. wry passes the keyboard on whenever the window gets it
//! (`WM_SETFOCUS`), but only to a webview that fills its window. This is the same rule for
//! the main window.
//!
//! Tauri's record of the focus can be out of date, so Windows is asked what has the keyboard.
//! It only moves from the window to its own page, never from another window or app, and the
//! window is not brought to the front.
//!
//! Whether to pass it on is decided by `passes_to_page`, on every platform, so it is tested
//! everywhere; the rest is Windows only.

#[cfg(target_os = "windows")]
pub use system::pass_to_page;

/// What has the keyboard, of the windows on the main thread.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Holder {
    /// The main window itself, not its page.
    Window,
    /// The main page, or another window.
    Other,
    Nothing,
}

/// What Windows says when the main window has been given the keyboard.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Facts {
    in_front: bool,
    minimized: bool,
    holder: Holder,
}

/// Whether to pass the keyboard to the main page: only when the main window is in front, is
/// not minimized and has the keyboard itself. If it is minimized, the next message that it
/// has the keyboard asks again.
fn passes_to_page(facts: Facts) -> bool {
    facts.in_front && !facts.minimized && facts.holder == Holder::Window
}

#[cfg(target_os = "windows")]
mod system {
    use super::{passes_to_page, Facts, Holder};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Input::KeyboardAndMouse::GetFocus;
    use windows::Win32::UI::Shell::{
        DefSubclassProc, GetWindowSubclass, RemoveWindowSubclass, SetWindowSubclass,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, IsIconic, WM_NCDESTROY, WM_SETFOCUS,
    };

    /// Tells this subclass from others; its procedure is its own, so any number will do.
    const SUBCLASS_ID: usize = 1;

    /// Has the main page given the keyboard whenever its window is given it. Call on the main
    /// thread, as a window can be subclassed only from its own. Calling it again does nothing.
    pub fn pass_to_page(window: &tauri::WebviewWindow) {
        let Ok(hwnd) = window.hwnd() else {
            return;
        };
        let watched = unsafe { GetWindowSubclass(hwnd, Some(on_message), SUBCLASS_ID, None) };
        if watched.as_bool() {
            return;
        }
        // Handed to the subclass, which lets go of it with the window.
        let page = Box::into_raw(Box::new(window.as_ref().clone()));
        let added =
            unsafe { SetWindowSubclass(hwnd, Some(on_message), SUBCLASS_ID, page as usize) };
        if !added.as_bool() {
            drop(unsafe { Box::from_raw(page) });
        }
    }

    unsafe extern "system" fn on_message(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        data: usize,
    ) -> LRESULT {
        let page = data as *mut tauri::Webview;
        match message {
            WM_SETFOCUS => look_later((*page).clone()),
            WM_NCDESTROY => {
                let _ = RemoveWindowSubclass(hwnd, Some(on_message), SUBCLASS_ID);
                drop(Box::from_raw(page));
            }
            _ => {}
        }
        // Last, as the window, and `page` with it, may be gone afterwards.
        DefSubclassProc(hwnd, message, wparam, lparam)
    }

    /// Looks from the event loop, after the message being handled. Asked for from another
    /// thread, because `run_on_main_thread` runs at once on the main one: Tauri would then be
    /// called in the middle of the message. This is not a wait for a set time.
    fn look_later(page: tauri::Webview) {
        #[cfg(debug_assertions)]
        let given = std::time::Instant::now();
        tauri::async_runtime::spawn(async move {
            let target = page.clone();
            let _ = page.run_on_main_thread(move || {
                let Some(facts) = facts(&target) else {
                    return;
                };
                let pass = passes_to_page(facts);
                #[cfg(debug_assertions)]
                let pass = dev::report(given, facts, pass);
                if pass {
                    // The webview, not the window, so nothing is brought to the front.
                    let _ = target.set_focus();
                }
            });
        });
    }

    /// On the main thread, as `GetFocus` answers only for the windows of the thread it is on.
    fn facts(page: &tauri::Webview) -> Option<Facts> {
        let hwnd = page.window().hwnd().ok()?;
        let (foreground, focused) = unsafe { (GetForegroundWindow(), GetFocus()) };
        Some(Facts {
            in_front: foreground == hwnd,
            minimized: unsafe { IsIconic(hwnd) }.as_bool(),
            holder: if focused == hwnd {
                Holder::Window
            } else if focused.is_invalid() {
                Holder::Nothing
            } else {
                Holder::Other
            },
        })
    }

    /// For trying the rule by hand in development builds. Released builds have none of it.
    #[cfg(debug_assertions)]
    mod dev {
        use super::Facts;
        use std::time::{Instant, SystemTime, UNIX_EPOCH};

        /// Set to `off` to compare the same build without the rule. It still looks and
        /// prints, so both ways can be compared.
        const SWITCH_ENV: &str = "WORSHIP_Q_PASS_KEYBOARD";

        /// Prints the decision, with no keys or text, and returns it, or false when the rule
        /// is switched off. The time is when it looked, in UTC; the message that the window
        /// has the keyboard (`WM_SETFOCUS`) came that many milliseconds before.
        pub fn report(given: Instant, facts: Facts, pass: bool) -> bool {
            let off = std::env::var(SWITCH_ENV).as_deref() == Ok("off");
            let ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_or(0, |time| time.as_millis() % 86_400_000);
            eprintln!(
                "[keyboard] {:02}:{:02}:{:02}.{:03} UTC, {} ms after WM_SETFOCUS: \
                 in front {}, minimized {}, held by {:?}: {}",
                ms / 3_600_000,
                ms / 60_000 % 60,
                ms / 1000 % 60,
                ms % 1000,
                given.elapsed().as_millis(),
                facts.in_front,
                facts.minimized,
                facts.holder,
                match (pass, off) {
                    (true, false) => "passed to the page",
                    (true, true) => "would be passed to the page, but the rule is off",
                    (false, _) => "left alone",
                }
            );
            pass && !off
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passes_only_when_in_front_not_minimized_and_held_by_the_window() {
        for in_front in [true, false] {
            for minimized in [true, false] {
                for holder in [Holder::Window, Holder::Other, Holder::Nothing] {
                    let facts = Facts {
                        in_front,
                        minimized,
                        holder,
                    };
                    let only = Facts {
                        in_front: true,
                        minimized: false,
                        holder: Holder::Window,
                    };
                    assert_eq!(passes_to_page(facts), facts == only, "{facts:?}");
                }
            }
        }
    }
}
