//! The paths of copied files, read from the clipboard after a paste (Pasting Media Task
//! Breakdown M1.1, C8).
//!
//! Only paths are read, never a file's contents, text or images, and nothing read is logged.
//! Only the main window may ask. Each answer is either the copied files or a reason, and a
//! clipboard that could not be read is never reported as an empty one.
//!
//! macOS reads file URLs on the main thread. Windows reads `CF_HDROP` on a thread of its own,
//! one read at a time, with the clipboard opened by a hidden window of the app's own: opened
//! with no window, M0 found that it can get past another program's lock and end it. The
//! clipboard is closed before anything else is done, so no file is looked up while it is open.
//!
//! What an answer is (`outcome`) and the one-read limit (`OneRead`) are the same everywhere,
//! so they are tested on every platform; the reading itself is per platform.

use crate::pasted_image::{self, SavedImage};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::time::Duration;

/// The copied files, in the clipboard's order, and how many file entries had no path, as for
/// a file on a drive that has gone. Entries with no path are counted, never dropped.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopiedFiles {
    pub paths: Vec<String>,
    pub without_path: u32,
}

/// Why the copied files could not be read. None of these is an empty clipboard.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReadError {
    /// Asked by a window other than the main one.
    NotMain,
    /// This system cannot read copied files.
    #[cfg_attr(any(target_os = "macos", target_os = "windows"), allow(dead_code))]
    Unsupported,
    /// macOS is set to deny the app the clipboard, and no file entries were found (C8).
    Blocked,
    /// File entries are there, but not one has a path.
    Unreadable,
    /// Another program kept the clipboard open for as long as a read may wait.
    Locked,
    /// An earlier read has not finished: it cannot be stopped, so no other may start.
    Busy,
    /// The read did not finish in time. It may still be running, and its answer is dropped.
    TimedOut,
}

impl ReadError {
    /// What the interface is told.
    pub fn code(self) -> &'static str {
        match self {
            Self::NotMain => "not-main",
            Self::Unsupported => "unsupported",
            Self::Blocked => "blocked",
            Self::Unreadable => "unreadable",
            Self::Locked => "locked",
            Self::Busy => "busy",
            Self::TimedOut => "timed-out",
        }
    }
}

/// macOS's setting for the app's access to the clipboard (`accessBehavior`), from macOS 15.4.
/// Other systems have none, so for them it is always `Unknown`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub enum Access {
    /// Not known: an earlier system, another platform, or not asked.
    Unknown,
    Default,
    Ask,
    AlwaysAllow,
    AlwaysDeny,
}

impl Access {
    /// From the system's value, or `None` when the system has no such setting.
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    pub fn from_raw(raw: Option<isize>) -> Self {
        match raw {
            Some(0) => Self::Default,
            Some(1) => Self::Ask,
            Some(2) => Self::AlwaysAllow,
            Some(3) => Self::AlwaysDeny,
            _ => Self::Unknown,
        }
    }
}

/// The answer for the file entries found, each with its path or none, in order. `access`
/// counts only when no file entries were found: denied access can hide them all.
pub fn outcome(entries: Vec<Option<String>>, access: Access) -> Result<CopiedFiles, ReadError> {
    if entries.is_empty() {
        return match access {
            Access::AlwaysDeny => Err(ReadError::Blocked),
            _ => Ok(CopiedFiles::default()),
        };
    }
    let total = entries.len();
    let paths: Vec<String> = entries.into_iter().flatten().collect();
    if paths.is_empty() {
        return Err(ReadError::Unreadable);
    }
    let without_path = u32::try_from(total - paths.len()).unwrap_or(u32::MAX);
    Ok(CopiedFiles {
        paths,
        without_path,
    })
}

/// Whether a window may read the clipboard: only the main one (C8).
pub fn may_read(label: &str) -> bool {
    label == "main"
}

/// How long a read is waited for, retries for a locked clipboard included (C8).
pub const READ_LIMIT: Duration = Duration::from_secs(2);

/// Allows one read at a time, each on a thread of its own. A read that runs out of time keeps
/// running, as it cannot safely be stopped, and every read asked for meanwhile is refused as
/// busy. Kept by the native core, so a reload of the page cannot start a second one.
#[derive(Default)]
pub struct OneRead {
    busy: Arc<AtomicBool>,
}

/// Frees the limit when a read ends, even if it panics.
struct Done(Arc<AtomicBool>);

impl Drop for Done {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl OneRead {
    /// Runs `read` on a new thread and waits for it for up to `limit`.
    pub fn run<T, F>(&self, limit: Duration, read: F) -> Result<T, ReadError>
    where
        T: Send + 'static,
        F: FnOnce() -> Result<T, ReadError> + Send + 'static,
    {
        if self.busy.swap(true, Ordering::SeqCst) {
            return Err(ReadError::Busy);
        }
        let done = Done(Arc::clone(&self.busy));
        let (send, answer) = mpsc::channel();
        let started = std::thread::Builder::new()
            .name("clipboard".into())
            .spawn(move || {
                let result = read();
                // Free the limit before answering, so a paste just after this one is not
                // refused as busy.
                drop(done);
                let _ = send.send(result);
            });
        if started.is_err() {
            // The thread never started, so `done` was dropped with the closure.
            return Err(ReadError::Unreadable);
        }
        match answer.recv_timeout(limit) {
            Ok(result) => result,
            Err(mpsc::RecvTimeoutError::Timeout) => Err(ReadError::TimedOut),
            // The read panicked: `done` has already freed the limit.
            Err(mpsc::RecvTimeoutError::Disconnected) => Err(ReadError::Unreadable),
        }
    }
}

/// Reads the paths of copied files for the main page (M1.1). macOS reads on the main thread,
/// where a command that is not `async` runs.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn clipboard_files(window: tauri::WebviewWindow) -> Result<CopiedFiles, String> {
    if !may_read(window.label()) {
        return Err(ReadError::NotMain.code().into());
    }
    mac::read(&objc2_app_kit::NSPasteboard::generalPasteboard()).map_err(|e| e.code().into())
}

/// Reads the paths of copied files for the main page (M1.1). Windows reads on a thread of its
/// own, so the main thread never waits for the clipboard.
#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn clipboard_files(
    window: tauri::WebviewWindow,
    reads: tauri::State<'_, OneRead>,
) -> Result<CopiedFiles, String> {
    if !may_read(window.label()) {
        return Err(ReadError::NotMain.code().into());
    }
    reads
        .run(READ_LIMIT, win::read)
        .map_err(|e| e.code().into())
}

/// Other systems cannot read copied files.
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
#[tauri::command]
pub fn clipboard_files(window: tauri::WebviewWindow) -> Result<CopiedFiles, String> {
    let _ = window;
    Err(ReadError::Unsupported.code().into())
}

/// Saves an image read from the clipboard, off the main thread; nothing when there was none.
/// The page may then show that one file as its thumbnail, and no other in the folder (M2.3).
#[cfg(any(target_os = "macos", target_os = "windows"))]
async fn save_image(
    window: &tauri::WebviewWindow,
    encoded: Option<pasted_image::Encoded>,
    data_dir: std::path::PathBuf,
) -> Result<Option<SavedImage>, String> {
    use tauri::Manager;
    let Some(encoded) = encoded else {
        return Ok(None);
    };
    let dir = pasted_image::pasted_dir(&data_dir);
    let saved = tauri::async_runtime::spawn_blocking(move || pasted_image::save(encoded, &dir))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.code())?;
    if let Err(e) = window
        .app_handle()
        .asset_protocol_scope()
        .allow_file(&saved.path)
    {
        let _ = std::fs::remove_file(&saved.path);
        return Err(format!("failed:{e}"));
    }
    Ok(Some(saved))
}

/// Saves a copied image as a PNG in the workspace's `pasted` folder, when there are no copied
/// files (M2.1, C9): the page asks only after `clipboard_files` found none. Nothing when the
/// clipboard has no image. macOS reads the pasteboard on the main thread, as for files.
#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn clipboard_image(
    window: tauri::WebviewWindow,
    data: tauri::State<'_, crate::db::AppData>,
) -> Result<Option<SavedImage>, String> {
    if !may_read(window.label()) {
        return Err(ReadError::NotMain.code().into());
    }
    let (send, answer) = mpsc::channel();
    window
        .run_on_main_thread(move || {
            let _ = send.send(mac::image(&objc2_app_kit::NSPasteboard::generalPasteboard()));
        })
        .map_err(|e| e.to_string())?;
    let encoded = answer.recv().map_err(|e| e.to_string())?;
    save_image(&window, encoded, data.dir.clone()).await
}

/// Saves a copied image as a PNG, as on macOS. Windows reads on a thread of its own, sharing
/// the one-read limit with copied files.
#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn clipboard_image(
    window: tauri::WebviewWindow,
    data: tauri::State<'_, crate::db::AppData>,
    reads: tauri::State<'_, OneRead>,
) -> Result<Option<SavedImage>, String> {
    if !may_read(window.label()) {
        return Err(ReadError::NotMain.code().into());
    }
    let encoded = reads
        .run(READ_LIMIT, win::image)
        .map_err(|e| e.code().to_string())?;
    save_image(&window, encoded, data.dir.clone()).await
}

/// Other systems cannot read copied images.
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
#[tauri::command]
pub fn clipboard_image(window: tauri::WebviewWindow) -> Result<Option<SavedImage>, String> {
    let _ = window;
    Err(ReadError::Unsupported.code().into())
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{outcome, Access, CopiedFiles, ReadError};
    use crate::pasted_image::{Encoded, MAX_ENCODED};
    use objc2::runtime::AnyObject;
    use objc2::{msg_send, sel, ClassType};
    use objc2_app_kit::{
        NSPasteboard, NSPasteboardTypeFileURL, NSPasteboardTypePNG, NSPasteboardTypeTIFF,
        NSPasteboardURLReadingFileURLsOnlyKey,
    };
    use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSObjectProtocol, NSURL};

    /// The app's access to the clipboard, where macOS has the setting.
    fn access(board: &NSPasteboard) -> Access {
        if !board.respondsToSelector(sel!(accessBehavior)) {
            return Access::Unknown;
        }
        let raw: isize = unsafe { msg_send![board, accessBehavior] };
        Access::from_raw(Some(raw))
    }

    /// The pasteboard's file URLs, each resolved to a path. A file reference becomes an
    /// ordinary path; one whose file is gone has none. Items listing a file URL that could not
    /// be read at all are counted as entries with no path.
    pub fn read(board: &NSPasteboard) -> Result<CopiedFiles, ReadError> {
        let file_url = unsafe { NSPasteboardTypeFileURL };
        let listed = board.pasteboardItems().map_or(0, |items| {
            items
                .iter()
                .filter(|item| item.types().iter().any(|kind| &*kind == file_url))
                .count()
        });
        let classes = NSArray::from_slice(&[NSURL::class()]);
        let only = NSNumber::new_bool(true);
        let value: &AnyObject = only.as_ref();
        let found = unsafe {
            let options =
                NSDictionary::from_slices(&[NSPasteboardURLReadingFileURLsOnlyKey], &[value]);
            board.readObjectsForClasses_options(&classes, Some(&options))
        };
        let mut entries: Vec<Option<String>> = found
            .iter()
            .flat_map(|found| found.iter())
            .filter_map(|object| object.downcast::<NSURL>().ok())
            .map(|url| {
                url.filePathURL()
                    .and_then(|url| url.path())
                    .map(|path| path.to_string())
            })
            .collect();
        entries.extend(std::iter::repeat_n(
            None,
            listed.saturating_sub(entries.len()),
        ));
        let access = if entries.is_empty() {
            access(board)
        } else {
            Access::Unknown
        };
        outcome(entries, access)
    }

    /// The copied image, PNG first, else TIFF: a screenshot may give only TIFF (M0.3). Too
    /// large an image is not copied.
    pub fn image(board: &NSPasteboard) -> Option<Encoded> {
        let png = unsafe { NSPasteboardTypePNG };
        let tiff = unsafe { NSPasteboardTypeTIFF };
        let (data, tiff_only) = match board.dataForType(png) {
            Some(data) => (data, false),
            None => (board.dataForType(tiff)?, true),
        };
        if data.len() > MAX_ENCODED {
            return Some(Encoded::Oversized);
        }
        let bytes = data.to_vec();
        Some(if tiff_only {
            Encoded::Tiff(bytes)
        } else {
            Encoded::Png(bytes)
        })
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use objc2::rc::Retained;
        use objc2::runtime::ProtocolObject;
        use objc2_app_kit::{
            NSPasteboardTypePNG, NSPasteboardTypeString, NSPasteboardTypeTIFF, NSPasteboardWriting,
        };
        use objc2_foundation::{NSData, NSString};
        use std::path::{Path, PathBuf};

        /// A pasteboard of its own, never the general one, released when dropped.
        struct Private(Retained<NSPasteboard>);

        impl Private {
            fn new() -> Self {
                let board = NSPasteboard::pasteboardWithUniqueName();
                board.clearContents();
                Self(board)
            }

            fn with_urls(urls: Vec<Retained<NSURL>>) -> Self {
                let private = Self::new();
                let objects: Vec<Retained<ProtocolObject<dyn NSPasteboardWriting>>> = urls
                    .into_iter()
                    .map(ProtocolObject::from_retained)
                    .collect();
                assert!(private
                    .0
                    .writeObjects(&NSArray::from_retained_slice(&objects)));
                private
            }
        }

        impl Drop for Private {
            fn drop(&mut self) {
                let _: () = unsafe { msg_send![&*self.0, releaseGlobally] };
            }
        }

        /// A folder of its own for a test, removed when dropped.
        struct Folder(PathBuf);

        impl Folder {
            fn new(name: &str) -> Self {
                let dir = std::env::temp_dir()
                    .join(format!("worship-q-clipboard-{name}-{}", std::process::id()));
                let _ = std::fs::remove_dir_all(&dir);
                std::fs::create_dir_all(&dir).unwrap();
                Self(dir)
            }

            fn file(&self, name: &str) -> PathBuf {
                let path = self.0.join(name);
                std::fs::write(&path, b"x").unwrap();
                path
            }
        }

        impl Drop for Folder {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }

        fn url(path: &Path) -> Retained<NSURL> {
            NSURL::fileURLWithPath(&NSString::from_str(path.to_str().unwrap()))
        }

        /// The path as macOS gives it back, which may start `/private` for a temporary one.
        fn real(path: &Path) -> String {
            std::fs::canonicalize(path)
                .unwrap()
                .to_string_lossy()
                .into_owned()
        }

        #[test]
        fn reads_paths_in_order_with_spaces_and_chinese_names() {
            let folder = Folder::new("order");
            let names = [
                "z last.png",
                "诗歌 幻灯片.pptx",
                "a first.mp4",
                "100% #1?.jpg",
            ];
            let paths: Vec<PathBuf> = names.iter().map(|name| folder.file(name)).collect();
            std::fs::create_dir(folder.0.join("a folder")).unwrap();
            let mut urls: Vec<_> = paths.iter().map(|path| url(path)).collect();
            urls.push(url(&folder.0.join("a folder")));
            let board = Private::with_urls(urls);
            let read = read(&board.0).unwrap();
            let mut expected: Vec<String> = paths.iter().map(|path| real(path)).collect();
            expected.push(real(&folder.0.join("a folder")));
            let got: Vec<String> = read
                .paths
                .iter()
                .map(|path| real(Path::new(path)))
                .collect();
            assert_eq!(got, expected);
            assert_eq!(read.without_path, 0);
        }

        #[test]
        fn a_file_reference_becomes_a_path() {
            let folder = Folder::new("reference");
            let path = folder.file("photo.png");
            let reference = url(&path).fileReferenceURL().expect("a file reference");
            let board = Private::with_urls(vec![reference]);
            let read = read(&board.0).unwrap();
            assert_eq!(read.paths.len(), 1);
            assert_eq!(real(Path::new(&read.paths[0])), real(&path));
        }

        #[test]
        fn a_reference_to_a_file_that_is_gone_has_no_path() {
            let folder = Folder::new("gone");
            let kept = folder.file("kept.pdf");
            let gone = folder.file("gone.pdf");
            let reference = url(&gone).fileReferenceURL().expect("a file reference");
            std::fs::remove_file(&gone).unwrap();
            let some = Private::with_urls(vec![url(&kept), reference.clone()]);
            let read = read(&some.0).unwrap();
            assert_eq!(read.paths.len(), 1);
            assert_eq!(read.without_path, 1);
            let all = Private::with_urls(vec![reference]);
            assert_eq!(super::read(&all.0), Err(ReadError::Unreadable));
        }

        fn put(board: &Private, bytes: &[u8], kind: &NSString) {
            assert!(board
                .0
                .setData_forType(Some(&NSData::with_bytes(bytes)), kind));
        }

        #[test]
        fn reads_png_before_tiff() {
            let both = Private::new();
            put(&both, b"tiff", unsafe { NSPasteboardTypeTIFF });
            put(&both, b"png", unsafe { NSPasteboardTypePNG });
            assert!(matches!(image(&both.0), Some(Encoded::Png(bytes)) if bytes == b"png"));
        }

        #[test]
        fn reads_tiff_when_there_is_no_png() {
            // A screenshot copied in some apps gives only TIFF.
            let tiff = Private::new();
            put(&tiff, b"tiff", unsafe { NSPasteboardTypeTIFF });
            assert!(matches!(image(&tiff.0), Some(Encoded::Tiff(bytes)) if bytes == b"tiff"));
        }

        #[test]
        fn text_files_and_nothing_give_no_image() {
            let text = Private::new();
            assert!(text
                .0
                .setString_forType(&NSString::from_str("a lyric"), unsafe {
                    NSPasteboardTypeString
                }));
            let folder = Folder::new("no-image");
            let file = folder.file("a.png");
            let files = Private::with_urls(vec![NSURL::fileURLWithPath(&NSString::from_str(
                file.to_str().unwrap(),
            ))]);
            let empty = Private::new();
            for board in [&text, &files, &empty] {
                assert!(image(&board.0).is_none());
            }
        }

        #[test]
        fn text_images_and_nothing_give_no_files() {
            let text = Private::new();
            assert!(text
                .0
                .setString_forType(&NSString::from_str("a lyric"), unsafe {
                    NSPasteboardTypeString
                }));
            let image = Private::new();
            let png = NSData::with_bytes(b"\x89PNG\r\n\x1a\n");
            assert!(image
                .0
                .setData_forType(Some(&png), unsafe { NSPasteboardTypePNG }));
            let empty = Private::new();
            for board in [&text, &image, &empty] {
                // A private pasteboard always allows access, so this is never blocked.
                assert_eq!(read(&board.0), Ok(CopiedFiles::default()));
            }
        }

        #[test]
        fn a_web_address_beside_a_file_is_left_out() {
            let folder = Folder::new("web");
            let path = folder.file("song.mp3");
            let web = NSURL::URLWithString(&NSString::from_str("https://example.com/a.png"))
                .expect("a web address");
            let board = Private::with_urls(vec![web, url(&path)]);
            let read = read(&board.0).unwrap();
            assert_eq!(read.paths.len(), 1);
            assert_eq!(read.without_path, 0);
        }
    }
}

#[cfg(target_os = "windows")]
mod win {
    use super::{outcome, Access, CopiedFiles, ReadError, READ_LIMIT};
    use crate::pasted_image::{Encoded, MAX_ENCODED};
    use std::time::{Duration, Instant};
    use windows::core::w;
    use windows::Win32::Foundation::{HGLOBAL, HWND};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
        RegisterClipboardFormatW,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
    use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, HWND_MESSAGE, WINDOW_EX_STYLE, WINDOW_STYLE,
    };

    const CF_HDROP: u32 = 15;
    const CF_DIBV5: u32 = 17;

    /// How long to keep trying a clipboard another program has open. Less than `READ_LIMIT`,
    /// so a lock is reported as one before the read runs out of time.
    const LOCK_LIMIT: Duration = Duration::from_millis(1500);
    const LOCK_RETRY: Duration = Duration::from_millis(20);
    const _: () = assert!(LOCK_LIMIT.as_millis() < READ_LIMIT.as_millis());

    /// A hidden window of the app's own, for this thread, that opens the clipboard. It gets
    /// no messages from other programs, and none are needed to read.
    pub struct Hidden(pub HWND);

    impl Hidden {
        pub fn new() -> Option<Self> {
            let hwnd = unsafe {
                CreateWindowExW(
                    WINDOW_EX_STYLE(0),
                    w!("STATIC"),
                    None,
                    WINDOW_STYLE(0),
                    0,
                    0,
                    0,
                    0,
                    Some(HWND_MESSAGE),
                    None,
                    None,
                    None,
                )
            };
            hwnd.ok().map(Self)
        }
    }

    impl Drop for Hidden {
        fn drop(&mut self) {
            let _ = unsafe { DestroyWindow(self.0) };
        }
    }

    /// Closes the clipboard when dropped, on the thread that opened it.
    struct Open;

    impl Drop for Open {
        fn drop(&mut self) {
            let _ = unsafe { CloseClipboard() };
        }
    }

    /// Opens the clipboard, trying again while another program has it open.
    fn open(window: &Hidden) -> Result<Open, ReadError> {
        let started = Instant::now();
        while unsafe { OpenClipboard(Some(window.0)) }.is_err() {
            if started.elapsed() >= LOCK_LIMIT {
                return Err(ReadError::Locked);
            }
            std::thread::sleep(LOCK_RETRY);
        }
        Ok(Open)
    }

    /// Whether copied files are listed. This neither opens the clipboard nor asks for data.
    fn files_listed() -> bool {
        unsafe { IsClipboardFormatAvailable(CF_HDROP) }.is_ok()
    }

    /// Each path in a `CF_HDROP` block, in order, sized for each one, so a path over 260
    /// characters is whole. An empty one has no path. Paths are returned as they are: a short
    /// one is made long again later, not here (M1.3).
    pub fn paths(drop: HDROP) -> Vec<Option<String>> {
        let count = unsafe { DragQueryFileW(drop, u32::MAX, None) };
        (0..count)
            .map(|index| {
                let length = unsafe { DragQueryFileW(drop, index, None) } as usize;
                if length == 0 {
                    return None;
                }
                let mut path = vec![0u16; length + 1];
                let copied = unsafe { DragQueryFileW(drop, index, Some(&mut path)) } as usize;
                (copied > 0).then(|| String::from_utf16_lossy(&path[..copied]))
            })
            .collect()
    }

    /// Reads the copied files' paths. Runs on a thread of its own (`OneRead`).
    pub fn read() -> Result<CopiedFiles, ReadError> {
        if !files_listed() {
            return Ok(CopiedFiles::default());
        }
        let window = Hidden::new().ok_or(ReadError::Unreadable)?;
        let open = open(&window)?;
        let entries = match unsafe { GetClipboardData(CF_HDROP) } {
            Ok(handle) => paths(HDROP(handle.0)),
            // Gone since it was listed, or never given by the program that copied it.
            Err(_) if files_listed() => return Err(ReadError::Unreadable),
            Err(_) => Vec::new(),
        };
        // Closed before anything else, so no other program waits on this one.
        drop(open);
        drop(window);
        outcome(entries, Access::Unknown)
    }

    /// A copied block of memory: its bytes, or too large to copy.
    #[derive(Debug, PartialEq)]
    pub enum Copied {
        Bytes(Vec<u8>),
        Oversized,
    }

    /// Copies a clipboard block while it is locked. Nothing when it cannot be read.
    pub fn copy_block(handle: HGLOBAL) -> Option<Copied> {
        let size = unsafe { GlobalSize(handle) };
        if size == 0 {
            return None;
        }
        if size > MAX_ENCODED {
            return Some(Copied::Oversized);
        }
        let start = unsafe { GlobalLock(handle) } as *const u8;
        if start.is_null() {
            return None;
        }
        let bytes = unsafe { std::slice::from_raw_parts(start, size) }.to_vec();
        let _ = unsafe { GlobalUnlock(handle) };
        Some(Copied::Bytes(bytes))
    }

    /// The copied image, from the registered `PNG` format first, which keeps transparency,
    /// else `CF_DIBV5`, which Windows also makes from any other bitmap (M0.3). Runs on a thread
    /// of its own (`OneRead`); the clipboard is closed before anything is decoded.
    pub fn image() -> Result<Option<Encoded>, ReadError> {
        let png = unsafe { RegisterClipboardFormatW(w!("PNG")) };
        let listed =
            |format: u32| format != 0 && unsafe { IsClipboardFormatAvailable(format) }.is_ok();
        let format = if listed(png) {
            png
        } else if listed(CF_DIBV5) {
            CF_DIBV5
        } else {
            return Ok(None);
        };
        let window = Hidden::new().ok_or(ReadError::Unreadable)?;
        let open = open(&window)?;
        let block = match unsafe { GetClipboardData(format) } {
            Ok(handle) => copy_block(HGLOBAL(handle.0)),
            Err(_) => None,
        };
        drop(open);
        drop(window);
        match block {
            None => Err(ReadError::Unreadable),
            Some(Copied::Oversized) => Ok(Some(Encoded::Oversized)),
            Some(Copied::Bytes(bytes)) if format == png => Ok(Some(Encoded::Png(bytes))),
            Some(Copied::Bytes(bytes)) => Ok(Some(Encoded::Dib(bytes))),
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use windows::Win32::Foundation::GlobalFree;
        use windows::Win32::System::Memory::{
            GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
        };

        /// A `CF_HDROP` block in memory of its own, never on the clipboard: a 20-byte
        /// `DROPFILES` header for wide paths, then each path ended by a zero, and one more.
        struct Block(HGLOBAL);

        impl Block {
            fn new(paths: &[&str]) -> Self {
                let mut bytes = Vec::new();
                bytes.extend_from_slice(&20u32.to_le_bytes());
                bytes.extend_from_slice(&[0; 12]);
                bytes.extend_from_slice(&1u32.to_le_bytes());
                for path in paths {
                    for unit in path.encode_utf16().chain([0]) {
                        bytes.extend_from_slice(&unit.to_le_bytes());
                    }
                }
                bytes.extend_from_slice(&[0, 0]);
                unsafe {
                    let global = GlobalAlloc(GMEM_MOVEABLE, bytes.len()).unwrap();
                    let start = GlobalLock(global) as *mut u8;
                    std::ptr::copy_nonoverlapping(bytes.as_ptr(), start, bytes.len());
                    let _ = GlobalUnlock(global);
                    Self(global)
                }
            }
        }

        impl Drop for Block {
            fn drop(&mut self) {
                let _ = unsafe { GlobalFree(Some(self.0)) };
            }
        }

        #[test]
        fn reads_whole_paths_in_order() {
            let long = format!(
                r"C:\{}\long path.txt",
                vec!["0-long".repeat(12); 6].join(r"\")
            );
            assert!(long.chars().count() > 260);
            let given = [
                r"C:\Songs\z last.png",
                r"C:\Songs\诗歌 幻灯片.pptx",
                r"\\server\share\a first.pdf",
                r"C:\WORSHI~1\LONGPA~1.TXT",
                long.as_str(),
            ];
            let block = Block::new(&given);
            let read = paths(HDROP(block.0 .0));
            let expected: Vec<Option<String>> =
                given.iter().map(|path| Some(path.to_string())).collect();
            assert_eq!(read, expected);
        }

        #[test]
        fn a_block_with_no_paths_has_no_entries() {
            let block = Block::new(&[]);
            assert!(paths(HDROP(block.0 .0)).is_empty());
        }

        #[test]
        fn copies_a_whole_block() {
            let block = Block::new(&["a.png"]);
            let Some(Copied::Bytes(bytes)) = copy_block(block.0) else {
                panic!("a copied block");
            };
            // The 20-byte header, the path in UTF-16 and its two ends; Windows may round up.
            assert!(bytes.len() >= 20 + 2 * 6 + 2);
            assert_eq!(&bytes[..4], &20u32.to_le_bytes());
        }

        #[test]
        fn makes_and_removes_its_hidden_window() {
            let window = Hidden::new().expect("a hidden window");
            assert!(!window.0.is_invalid());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    fn files(paths: &[&str], without_path: u32) -> CopiedFiles {
        CopiedFiles {
            paths: paths.iter().map(|path| path.to_string()).collect(),
            without_path,
        }
    }

    #[test]
    fn keeps_the_order_and_counts_entries_with_no_path() {
        let entries = vec![Some("/b.png".into()), None, Some("/a.mp4".into()), None];
        assert_eq!(
            outcome(entries, Access::Unknown),
            Ok(files(&["/b.png", "/a.mp4"], 2))
        );
    }

    #[test]
    fn entries_that_all_have_no_path_are_unreadable_not_empty() {
        for access in [Access::Unknown, Access::AlwaysAllow, Access::AlwaysDeny] {
            assert_eq!(
                outcome(vec![None, None], access),
                Err(ReadError::Unreadable)
            );
        }
    }

    #[test]
    fn only_always_deny_with_no_file_entries_is_blocked() {
        for raw in [None, Some(0), Some(1), Some(2), Some(3), Some(7)] {
            let access = Access::from_raw(raw);
            let empty = outcome(Vec::new(), access);
            if raw == Some(3) {
                assert_eq!(empty, Err(ReadError::Blocked), "{raw:?}");
            } else {
                assert_eq!(empty, Ok(CopiedFiles::default()), "{raw:?}");
            }
            assert_eq!(
                outcome(vec![Some("/a.pdf".into())], access),
                Ok(files(&["/a.pdf"], 0)),
                "{raw:?}"
            );
        }
    }

    #[test]
    fn only_the_main_window_may_read() {
        assert!(may_read("main"));
        for label in ["output", "website", "bible", "Main", ""] {
            assert!(!may_read(label), "{label}");
        }
    }

    #[test]
    fn every_error_has_its_own_code() {
        let all = [
            ReadError::NotMain,
            ReadError::Unsupported,
            ReadError::Blocked,
            ReadError::Unreadable,
            ReadError::Locked,
            ReadError::Busy,
            ReadError::TimedOut,
        ];
        let mut codes: Vec<&str> = all.iter().map(|error| error.code()).collect();
        codes.sort_unstable();
        codes.dedup();
        assert_eq!(codes.len(), all.len());
        assert!(!codes.contains(&""));
    }

    #[test]
    fn copied_files_reach_the_page_in_camel_case() {
        let json = serde_json::to_value(files(&["/a.pdf"], 1)).unwrap();
        assert_eq!(
            json,
            serde_json::json!({"paths": ["/a.pdf"], "withoutPath": 1})
        );
    }

    const SHORT: Duration = Duration::from_millis(150);

    #[test]
    fn a_read_that_finishes_in_time_gives_its_answer() {
        let reads = OneRead::default();
        let answer = reads.run(READ_LIMIT, || Ok(files(&["/a.pdf"], 0)));
        assert_eq!(answer, Ok(files(&["/a.pdf"], 0)));
        // And the next one may start at once.
        assert_eq!(
            reads.run::<CopiedFiles, _>(READ_LIMIT, || Err(ReadError::Locked)),
            Err(ReadError::Locked)
        );
    }

    #[test]
    fn a_stuck_read_times_out_and_refuses_others_until_it_ends() {
        let reads = OneRead::default();
        let (release, stuck) = mpsc::channel::<()>();
        let (ended, end) = mpsc::channel::<()>();
        let started = Instant::now();
        let first = reads.run(SHORT, move || {
            let _ = stuck.recv();
            let _ = ended.send(());
            Ok(files(&["/late.pdf"], 0))
        });
        assert_eq!(first, Err(ReadError::TimedOut));
        assert!(started.elapsed() < SHORT * 4);
        // As after a reload of the page: the same native limit refuses it.
        for _ in 0..2 {
            assert_eq!(
                reads.run(SHORT, || Ok(files(&["/second.pdf"], 0))),
                Err(ReadError::Busy)
            );
        }
        release.send(()).unwrap();
        end.recv_timeout(Duration::from_secs(5)).unwrap();
        // The late answer is dropped; the next read gives its own.
        let next = wait_until_free(&reads, || Ok(files(&["/next.pdf"], 0)));
        assert_eq!(next, Ok(files(&["/next.pdf"], 0)));
    }

    #[test]
    fn a_read_that_panics_frees_the_limit() {
        let reads = OneRead::default();
        let answer = reads.run::<CopiedFiles, _>(READ_LIMIT, || panic!("a failed read"));
        assert_eq!(answer, Err(ReadError::Unreadable));
        assert_eq!(
            wait_until_free(&reads, || Ok(CopiedFiles::default())),
            Ok(CopiedFiles::default())
        );
    }

    /// After a panic, the limit may be freed just after the answer, so this may take a moment.
    fn wait_until_free<F>(reads: &OneRead, read: F) -> Result<CopiedFiles, ReadError>
    where
        F: Fn() -> Result<CopiedFiles, ReadError> + Send + Clone + 'static,
    {
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            match reads.run(READ_LIMIT, read.clone()) {
                Err(ReadError::Busy) if Instant::now() < deadline => {
                    std::thread::sleep(Duration::from_millis(5))
                }
                answer => return answer,
            }
        }
    }
}
