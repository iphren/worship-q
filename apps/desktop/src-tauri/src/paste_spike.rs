//! THROWAWAY: the M0 spike of docs/media-paste-task-breakdown.md. Never merged.
//!
//! Reports what is on the clipboard without its text or image contents. A path is shown in
//! full only when it is in a test folder (`FIXTURES`); any other is hidden.

use serde::Serialize;
use std::io::Write;
use tauri::{AppHandle, Manager, WebviewWindow};

const FIXTURES: &str = "worship-q-paste-fixtures";

#[derive(Serialize, Default, Debug)]
pub struct Report {
    main_thread: bool,
    ms: f64,
    /// macOS: 0 default, 1 ask, 2 always allow, 3 always deny; before and after reading.
    access: Option<(isize, isize)>,
    sequence: i64,
    formats: Vec<String>,
    paths: Vec<String>,
    /// Format, byte length and what its header says; never the pixels.
    images: Vec<String>,
    error: Option<String>,
}

fn shown(path: &str) -> String {
    if path.contains(FIXTURES) {
        path.to_owned()
    } else {
        format!("<hidden, {} characters>", path.chars().count())
    }
}

fn png_size(bytes: &[u8]) -> String {
    if bytes.len() < 26 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" {
        return "no PNG header".into();
    }
    let n = |at: usize| u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap());
    format!("{}x{} colour type {}", n(16), n(20), bytes[25])
}

fn main_only(window: &WebviewWindow) -> Result<(), String> {
    (window.label() == "main")
        .then_some(())
        .ok_or_else(|| "main window only".into())
}

/// Appends one line to `paste-spike.log` in the app's data folder.
#[tauri::command(async)]
pub fn spike_log(app: AppHandle, window: WebviewWindow, line: String) -> Result<String, String> {
    main_only(&window)?;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let path = dir.join("paste-spike.log");
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    writeln!(file, "{line}").map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// Windows: which window is in front and what has the keyboard, for the restore check. Asks
/// Windows itself: with a child webview, Tauri's `is_focused` is a saved state, and was
/// false just after restoring.
#[cfg(target_os = "windows")]
fn keyboard(window: &WebviewWindow) -> (bool, String) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetGUIThreadInfo, GetWindowThreadProcessId,
        GUITHREADINFO,
    };
    let Ok(main) = window.hwnd() else {
        return (false, "no window".into());
    };
    unsafe {
        let main = windows::Win32::Foundation::HWND(main.0 as _);
        let front = GetForegroundWindow() == main;
        let mut info = GUITHREADINFO {
            cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
            ..Default::default()
        };
        let thread = GetWindowThreadProcessId(main, None);
        let focus = match GetGUIThreadInfo(thread, &mut info) {
            Err(error) => format!("unknown: {error}"),
            Ok(()) if info.hwndFocus.is_invalid() => "nothing in the app's own thread".into(),
            Ok(()) if info.hwndFocus == main => "the main window itself".into(),
            Ok(()) => {
                let mut name = [0u16; 128];
                let length = GetClassNameW(info.hwndFocus, &mut name).max(0) as usize;
                String::from_utf16_lossy(&name[..length])
            }
        };
        (front, focus)
    }
}

/// Windows: gives the page the keyboard again shortly after its window is restored from
/// being minimized, if the window is in front. Tests one explanation for a paste that did
/// nothing after restoring from the taskbar. `PASTE_SPIKE_RESTORE=0` only reports.
#[cfg(target_os = "windows")]
pub fn focus_after_restore(window: &WebviewWindow) {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::Duration;
    let fix = std::env::var("PASTE_SPIKE_RESTORE").as_deref() != Ok("0");
    let minimized = AtomicBool::new(false);
    let main = window.clone();
    window.on_window_event(move |event| {
        let tauri::WindowEvent::Resized(size) = event else {
            return;
        };
        if size.width == 0 || size.height == 0 {
            minimized.store(true, Ordering::Relaxed);
            return;
        }
        if !minimized.swap(false, Ordering::Relaxed) {
            return;
        }
        eprintln!("PASTE SPIKE: restored, at once {:?}", keyboard(&main));
        let main = main.clone();
        // The window may not be in front yet when it is resized.
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(300));
            let before = keyboard(&main);
            let result = (fix && before.0).then(|| main.as_ref().set_focus());
            std::thread::sleep(Duration::from_millis(300));
            eprintln!(
                "PASTE SPIKE: 300 ms {before:?}, Tauri says {:?}, set_focus {result:?}, then {:?}",
                main.is_focused(),
                keyboard(&main)
            );
        });
    });
}

/// On the main thread (Tauri runs a plain command there): AppKit on macOS.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn spike_read_clipboard(window: WebviewWindow) -> Result<Report, String> {
    main_only(&window)?;
    Ok(mac::read(&objc2_app_kit::NSPasteboard::generalPasteboard()))
}

/// Off the main thread: another app may hold the clipboard or be slow to render it.
#[cfg(not(target_os = "macos"))]
#[tauri::command(async)]
pub fn spike_read_clipboard(window: WebviewWindow) -> Result<Report, String> {
    main_only(&window)?;
    #[cfg(target_os = "windows")]
    return Ok(win::read());
    #[cfg(not(target_os = "windows"))]
    Err("unsupported".into())
}

/// macOS: sends this app its own Cmd+V (`key`), or performs Edit > Paste (`menu`). Reaches
/// no other app and needs no Accessibility permission.
#[tauri::command]
pub fn spike_paste(window: WebviewWindow, how: String) -> Result<String, String> {
    main_only(&window)?;
    #[cfg(target_os = "macos")]
    return mac::paste(&how);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = how;
        Err("macOS only".into())
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{png_size, shown, Report};
    use objc2::runtime::AnyObject;
    use objc2::{msg_send, sel, ClassType, MainThreadMarker};
    use objc2_app_kit::{
        NSApplication, NSEvent, NSEventModifierFlags, NSEventType, NSPasteboard,
        NSPasteboardTypePNG, NSPasteboardTypeTIFF, NSPasteboardURLReadingFileURLsOnlyKey,
    };
    use objc2_foundation::{
        NSArray, NSDictionary, NSNumber, NSObjectProtocol, NSPoint, NSProcessInfo, NSString, NSURL,
    };
    use std::time::Instant;

    fn access(board: &NSPasteboard) -> isize {
        if !board.respondsToSelector(sel!(accessBehavior)) {
            return -1;
        }
        unsafe { msg_send![board, accessBehavior] }
    }

    pub fn read(board: &NSPasteboard) -> Report {
        let before = access(board);
        let started = Instant::now();
        let mut report = Report {
            main_thread: MainThreadMarker::new().is_some(),
            sequence: board.changeCount() as i64,
            ..Report::default()
        };
        if let Some(items) = board.pasteboardItems() {
            for (index, item) in items.iter().enumerate() {
                let types: Vec<String> = item.types().iter().map(|t| t.to_string()).collect();
                report
                    .formats
                    .push(format!("item {index}: {}", types.join(", ")));
            }
        }
        let classes = NSArray::from_slice(&[NSURL::class()]);
        let only = NSNumber::new_bool(true);
        let value: &AnyObject = only.as_ref();
        let found = unsafe {
            let options =
                NSDictionary::from_slices(&[NSPasteboardURLReadingFileURLsOnlyKey], &[value]);
            board.readObjectsForClasses_options(&classes, Some(&options))
        };
        for object in found.iter().flat_map(|found| found.iter()) {
            let Ok(url) = object.downcast::<NSURL>() else {
                continue;
            };
            let reference = url.isFileReferenceURL();
            let path = url
                .filePathURL()
                .and_then(|url| url.path())
                .map(|path| path.to_string());
            report.paths.push(match path {
                Some(path) if reference => format!("{} (from a file reference)", shown(&path)),
                Some(path) => shown(&path),
                None => "<no path>".into(),
            });
        }
        if report.paths.is_empty() {
            for kind in unsafe { [NSPasteboardTypePNG, NSPasteboardTypeTIFF] } {
                if let Some(data) = board.dataForType(kind) {
                    let bytes = data.to_vec();
                    report
                        .images
                        .push(format!("{kind}: {} bytes, {}", bytes.len(), png_size(&bytes)));
                }
            }
        }
        report.ms = started.elapsed().as_secs_f64() * 1000.0;
        report.access = Some((before, access(board)));
        report
    }

    pub fn paste(how: &str) -> Result<String, String> {
        let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
        let app = NSApplication::sharedApplication(mtm);
        let Some(window) = app.keyWindow() else {
            return Err("no key window".into());
        };
        let responder = window
            .firstResponder()
            .map(|responder| responder.class().name().to_string_lossy().into_owned());
        if how == "key" {
            for kind in [NSEventType::KeyDown, NSEventType::KeyUp] {
                let v = NSString::from_str("v");
                let event = NSEvent::keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode(
                    kind,
                    NSPoint::new(0.0, 0.0),
                    NSEventModifierFlags::Command,
                    NSProcessInfo::processInfo().systemUptime(),
                    window.windowNumber(),
                    None,
                    &v,
                    &v,
                    false,
                    9,
                )
                .ok_or("no event")?;
                app.postEvent_atStart(&event, false);
            }
            return Ok(format!("posted responder={responder:?}"));
        }
        let menu = app.mainMenu().ok_or("no menu")?;
        for top in menu.itemArray().iter() {
            let Some(submenu) = top.submenu() else {
                continue;
            };
            submenu.update();
            for item in submenu.itemArray().iter() {
                // muda may wrap the action, so the item is known by its key as well.
                let is_paste = item.action() == Some(sel!(paste:))
                    || item.keyEquivalent().to_string() == "v";
                if is_paste {
                    let enabled = item.isEnabled();
                    if enabled {
                        submenu.performActionForItemAtIndex(submenu.indexOfItem(&item));
                    }
                    return Ok(format!(
                        "enabled={enabled} action={:?} responder={responder:?}",
                        item.action()
                    ));
                }
            }
        }
        Err("no Paste item".into())
    }

    /// Private pasteboards only: the developer's clipboard is never read or changed.
    #[cfg(test)]
    mod tests {
        use super::*;
        use objc2::rc::Retained;
        use objc2::runtime::ProtocolObject;
        use objc2_app_kit::NSPasteboardWriting;

        fn board(urls: Vec<Retained<NSURL>>) -> Retained<NSPasteboard> {
            let board = NSPasteboard::pasteboardWithUniqueName();
            board.clearContents();
            let objects: Vec<Retained<ProtocolObject<dyn NSPasteboardWriting>>> = urls
                .into_iter()
                .map(ProtocolObject::from_retained)
                .collect();
            assert!(board.writeObjects(&NSArray::from_retained_slice(&objects)));
            board
        }

        #[test]
        fn paste_spike_reads_private_pasteboards() {
            let dir = std::env::temp_dir().join(super::super::FIXTURES);
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(dir.join("a folder")).unwrap();
            let names = ["z last.png", "诗歌 幻灯片.pptx", "a first.mp4", "100% #1?.jpg"];
            let mut urls = Vec::new();
            for name in names {
                let path = dir.join(name);
                std::fs::write(&path, b"x").unwrap();
                urls.push(NSURL::fileURLWithPath(&NSString::from_str(path.to_str().unwrap())));
            }
            // A 4 GB sparse file: far too big to be read by accident without showing.
            let big = dir.join("big.mp4");
            std::fs::File::create(&big).unwrap().set_len(4 << 30).unwrap();
            let made = |name: &str| {
                NSURL::fileURLWithPath(&NSString::from_str(dir.join(name).to_str().unwrap()))
            };
            urls.push(made("big.mp4"));
            urls.push(made("a folder"));
            urls.push(made("missing.png"));
            let files = board(urls);
            println!("FILES {:#?}", read(&files));
            let _: () = unsafe { msg_send![&*files, releaseGlobally] };

            let reference = made("z last.png").fileReferenceURL().expect("a reference");
            let web = NSURL::URLWithString(&NSString::from_str("https://example.com/a.png"))
                .expect("a web address");
            let mixed = board(vec![reference, web]);
            println!("REFERENCE AND WEB {:#?}", read(&mixed));
            let _: () = unsafe { msg_send![&*mixed, releaseGlobally] };

            let empty = NSPasteboard::pasteboardWithUniqueName();
            empty.clearContents();
            println!("EMPTY {:#?}", read(&empty));
            let _: () = unsafe { msg_send![&*empty, releaseGlobally] };
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

#[cfg(target_os = "windows")]
pub(crate) mod win {
    use super::{png_size, shown, Report};
    use std::time::{Duration, Instant};
    use windows::Win32::Foundation::{HANDLE, HGLOBAL};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EnumClipboardFormats, GetClipboardData, GetClipboardFormatNameW,
        GetClipboardSequenceNumber, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
    use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};

    const CF_DIB: u32 = 8;
    const CF_HDROP: u32 = 15;
    const CF_DIBV5: u32 = 17;

    struct Open;
    impl Drop for Open {
        fn drop(&mut self) {
            let _ = unsafe { CloseClipboard() };
        }
    }

    /// The first bytes of a global memory block, and its whole length.
    fn head(handle: HANDLE) -> Option<(Vec<u8>, usize)> {
        unsafe {
            let global = HGLOBAL(handle.0);
            let size = GlobalSize(global);
            let start = GlobalLock(global) as *const u8;
            if start.is_null() {
                return None;
            }
            let bytes = std::slice::from_raw_parts(start, size.min(64)).to_vec();
            let _ = GlobalUnlock(global);
            Some((bytes, size))
        }
    }

    pub fn read() -> Report {
        let started = Instant::now();
        let mut report = Report {
            sequence: unsafe { GetClipboardSequenceNumber() } as i64,
            ..Report::default()
        };
        let mut tries = 1;
        while let Err(error) = unsafe { OpenClipboard(None) } {
            if tries == 10 {
                report.error = Some(format!("locked after {tries} tries: {error}"));
                report.ms = started.elapsed().as_secs_f64() * 1000.0;
                return report;
            }
            tries += 1;
            std::thread::sleep(Duration::from_millis(20));
        }
        let _open = Open;
        report.formats.push(format!("opened on try {tries}"));
        let mut format = 0;
        let mut pngs = Vec::new();
        loop {
            format = unsafe { EnumClipboardFormats(format) };
            if format == 0 {
                break;
            }
            let mut name = [0u16; 128];
            let length = unsafe { GetClipboardFormatNameW(format, &mut name) }.max(0) as usize;
            let name = String::from_utf16_lossy(&name[..length]);
            if name == "PNG" || name == "image/png" {
                pngs.push(format);
            }
            report.formats.push(format!("{format} {name}"));
        }
        let files = unsafe { GetClipboardData(CF_HDROP) };
        if let (Err(error), Ok(())) = (&files, unsafe { IsClipboardFormatAvailable(CF_HDROP) }) {
            report.error = Some(format!("files are listed but cannot be read: {error}"));
        }
        if let Ok(handle) = files {
            let drop = HDROP(handle.0);
            let count = unsafe { DragQueryFileW(drop, u32::MAX, None) };
            for index in 0..count {
                // Sized for each path, so paths over 260 characters are whole.
                let length = unsafe { DragQueryFileW(drop, index, None) } as usize;
                let mut path = vec![0u16; length + 1];
                let copied = unsafe { DragQueryFileW(drop, index, Some(&mut path)) } as usize;
                let path = String::from_utf16_lossy(&path[..copied]);
                report.paths.push(format!("{} ({copied} units)", shown(&path)));
            }
        }
        if report.paths.is_empty() {
            for format in pngs.into_iter().chain([CF_DIBV5, CF_DIB]) {
                let Some((bytes, size)) = unsafe { GetClipboardData(format) }.ok().and_then(head)
                else {
                    continue;
                };
                let detail = if format == CF_DIB || format == CF_DIBV5 {
                    dib_size(&bytes)
                } else {
                    png_size(&bytes)
                };
                report.images.push(format!("{format}: {size} bytes, {detail}"));
            }
        }
        report.ms = started.elapsed().as_secs_f64() * 1000.0;
        report
    }

    fn dib_size(bytes: &[u8]) -> String {
        if bytes.len() < 20 {
            return "no DIB header".into();
        }
        let n = |at: usize| i32::from_le_bytes(bytes[at..at + 4].try_into().unwrap());
        let bits = u16::from_le_bytes([bytes[14], bytes[15]]);
        format!("{}x{} {bits}-bit compression {}", n(4), n(8), n(16))
    }
}
