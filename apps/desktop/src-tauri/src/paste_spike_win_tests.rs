//! THROWAWAY: M0 checks for Windows, on another window station. Never merged.
//!
//! Each window station has its own clipboard, so these never read or change the developer's.
//! `enter` stops unless that is so. The station is not private: without administrator rights
//! it has the sign-in session's default name, which Chromium's sandboxes also use. It can
//! outlive the test, so `enter` also stops if its clipboard is not empty, and `Leave` empties
//! what a test put there. They change the whole process's window station, so run
//! them alone, not with the other tests:
//! `cargo test --lib paste_spike_win_tests::windows_checks -- --ignored --exact --nocapture`

use crate::paste_spike::win;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::Foundation::{HANDLE, HGLOBAL, HWND};
use windows::Win32::System::Com::IDataObject;
use windows::Win32::System::DataExchange::*;
use windows::Win32::System::Memory::*;
use windows::Win32::System::Ole::{OleInitialize, OleSetClipboard};
use windows::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows::Win32::System::StationsAndDesktops::*;
use windows::Win32::System::Threading::GetCurrentProcess;
use windows::Win32::UI::Shell::{ILCreateFromPathW, ILFindLastID, SHCreateDataObject};
use windows::Win32::UI::WindowsAndMessaging::*;

const CF_DIB: u32 = 8;
const CF_HDROP: u32 = 15;
const CF_DIBV5: u32 = 17;
const STATION_ACCESS: u32 = 0x37F | 0x2_0000; // WINSTA_ALL_ACCESS | READ_CONTROL
const GENERIC_ALL: u32 = 0x1000_0000;
const DESKTOP: PCWSTR = w!("paste-spike");

fn station_name() -> String {
    unsafe {
        let station = GetProcessWindowStation().unwrap();
        let mut name = [0u16; 256];
        GetUserObjectInformationW(
            HANDLE(station.0),
            UOI_NAME,
            Some(name.as_mut_ptr().cast()),
            512,
            None,
        )
        .unwrap();
        String::from_utf16_lossy(&name[..name.iter().position(|c| *c == 0).unwrap()])
    }
}

/// Every thread that touches the clipboard calls this first.
fn join_desktop() {
    unsafe {
        let desktop = OpenDesktopW(DESKTOP, DESKTOP_CONTROL_FLAGS(0), false, GENERIC_ALL)
            .expect("the other desktop");
        SetThreadDesktop(desktop).expect("join the other desktop");
    }
    assert_ne!(station_name(), "WinSta0", "this is the developer's station");
}

/// The parent makes the station; a child is told its name and opens it.
fn enter(existing: Option<&str>) -> String {
    unsafe {
        let theirs = GetClipboardSequenceNumber();
        let station = match existing {
            Some(name) => OpenWindowStationW(&HSTRING::from(name), false, STATION_ACCESS),
            None => CreateWindowStationW(PCWSTR::null(), 0, STATION_ACCESS, None),
        }
        .expect("a window station");
        SetProcessWindowStation(station).expect("enter the station");
        // Opens the desktop if it is already there.
        CreateDesktopW(
            DESKTOP,
            PCWSTR::null(),
            None,
            DESKTOP_CONTROL_FLAGS(0),
            GENERIC_ALL,
            None,
        )
        .expect("a desktop");
        join_desktop();
        let ours = GetClipboardSequenceNumber();
        println!(
            "STATION {} (sequence numbers differ: {})",
            station_name(),
            ours != theirs
        );
        assert_ne!(ours, theirs, "this may be the developer's clipboard");
        if existing.is_none() {
            assert_eq!(CountClipboardFormats(), 0, "a new clipboard is empty");
        }
    }
    station_name()
}

/// Empties the station's clipboard when a test ends, even if it fails. Made only after
/// `enter` has found it empty, so what is there is the test's own.
struct Leave;
impl Drop for Leave {
    fn drop(&mut self) {
        assert_ne!(station_name(), "WinSta0");
        unsafe {
            for _ in 0..100 {
                if OpenClipboard(Some(window())).is_ok() {
                    let emptied = EmptyClipboard();
                    let _ = CloseClipboard();
                    println!(
                        "LEFT EMPTY: {}",
                        emptied.is_ok() && CountClipboardFormats() == 0
                    );
                    return;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
        println!("COULD NOT EMPTY THE STATION'S CLIPBOARD");
    }
}

/// Runs on a new thread of the other desktop. It can stop waiting, but not stop the thread.
fn within<T: Send + 'static>(
    limit: Duration,
    work: impl FnOnce() -> T + Send + 'static,
) -> Option<T> {
    let (done, wait) = mpsc::channel();
    std::thread::spawn(move || {
        join_desktop();
        let _ = done.send(work());
    });
    wait.recv_timeout(limit).ok()
}

fn read(what: &str) {
    match within(Duration::from_secs(90), win::read) {
        Some(report) => println!("{what} {report:#?}"),
        None => println!("{what}: no answer in 90 s"),
    }
}

fn global(bytes: &[u8]) -> HANDLE {
    unsafe {
        let block = GlobalAlloc(GMEM_MOVEABLE, bytes.len()).unwrap();
        let start = GlobalLock(block) as *mut u8;
        assert!(!start.is_null());
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), start, bytes.len());
        let _ = GlobalUnlock(block);
        HANDLE(block.0)
    }
}

/// A `DROPFILES` block: a 20-byte header, then the paths, each ended by a zero, and one more.
fn dropfiles(paths: &[&str]) -> Vec<u8> {
    let mut bytes = vec![0u8; 20];
    bytes[0] = 20;
    bytes[16] = 1;
    for path in paths {
        for unit in path.encode_utf16().chain([0]) {
            bytes.extend(unit.to_le_bytes());
        }
    }
    bytes.extend([0, 0]);
    bytes
}

fn window() -> HWND {
    unsafe {
        CreateWindowExW(
            WINDOW_EX_STYLE(0),
            w!("STATIC"),
            w!("paste spike"),
            WINDOW_STYLE(0),
            0,
            0,
            0,
            0,
            None,
            None,
            None,
            None,
        )
        .unwrap()
    }
}

/// Puts one format on the station's clipboard. `None` is rendered later, when something asks.
fn put(format: u32, data: Option<HANDLE>) {
    assert_ne!(station_name(), "WinSta0");
    unsafe {
        OpenClipboard(Some(window())).unwrap();
        EmptyClipboard().unwrap();
        let set = SetClipboardData(format, data);
        // A delayed format gives back a null handle, which the binding reports as an error.
        if data.is_some() {
            set.unwrap();
        }
        assert!(IsClipboardFormatAvailable(format).is_ok());
        CloseClipboard().unwrap();
    }
}

fn pump(time: Duration) {
    let started = Instant::now();
    while started.elapsed() < time {
        unsafe {
            let mut message = MSG::default();
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                DispatchMessageW(&message);
            }
        }
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// Another program, in the same station, that has reached READY.
fn other(station: &str, role: &str) -> Child {
    let mut child = Command::new(std::env::current_exe().unwrap())
        .args([
            "paste_spike_win_tests::other_program",
            "--ignored",
            "--exact",
            "--nocapture",
        ])
        .env("PASTE_SPIKE_STATION", station)
        .env("PASTE_SPIKE_ROLE", role)
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    while let Some(Ok(line)) = lines.next() {
        if line.contains("READY") {
            // Keeps the pipe open, so the child can still print.
            std::thread::spawn(move || lines.for_each(drop));
            return child;
        }
    }
    let _ = child.kill();
    panic!("{role} did not start");
}

#[test]
#[ignore = "started by windows_checks"]
fn other_program() {
    let (Ok(station), Ok(role)) = (
        std::env::var("PASTE_SPIKE_STATION"),
        std::env::var("PASTE_SPIKE_ROLE"),
    ) else {
        return;
    };
    enter(Some(&station));
    let (kind, value) = role.split_once(':').unwrap();
    match kind {
        // Holds the clipboard open for so many milliseconds.
        "hold" => unsafe {
            OpenClipboard(Some(window())).unwrap();
            println!("READY");
            std::thread::sleep(Duration::from_millis(value.parse().unwrap()));
            CloseClipboard().unwrap();
        },
        // The same, but opened with no window, as the probe itself opens it.
        "holdnowindow" => unsafe {
            OpenClipboard(None).unwrap();
            println!("READY");
            std::thread::sleep(Duration::from_millis(value.parse().unwrap()));
            // Fails if a reader with no window has opened and closed it meanwhile.
            println!("STILL HELD: {:?}", CloseClipboard());
        },
        // Promises copied files, then handles no messages for so many seconds.
        "stuck" => {
            put(CF_HDROP, None);
            println!("READY");
            std::thread::sleep(Duration::from_secs(value.parse().unwrap()));
            std::process::exit(0);
        }
        // A 32-bit image with so many pixels on a side.
        "image" => {
            let side: usize = value.parse().unwrap();
            let mut dib = vec![0u8; 40 + side * side * 4];
            dib[0] = 40;
            dib[4..8].copy_from_slice(&(side as i32).to_le_bytes());
            dib[8..12].copy_from_slice(&(side as i32).to_le_bytes());
            dib[12] = 1;
            dib[14] = 32;
            put(CF_DIB, Some(global(&dib)));
            drop(dib);
            println!("READY");
            pump(Duration::from_secs(60));
        }
        _ => panic!("{role}"),
    }
}

/// Whether a program holding the clipboard stops another, with and without a window.
#[test]
#[ignore = "changes the whole process's window station: run it alone"]
fn hold_checks() {
    let station = enter(None);
    let _leave = Leave;
    for role in ["hold", "holdnowindow"] {
        for with_window in [false, true] {
            let mut holder = other(&station, &format!("{role}:1500"));
            let opened = within(Duration::from_secs(5), move || unsafe {
                let owner = with_window.then(window);
                let opened = OpenClipboard(owner).is_ok();
                if opened {
                    let _ = CloseClipboard();
                }
                opened
            });
            println!("HOLDER {role}, READER WITH WINDOW {with_window}: opened {opened:?}");
            holder.wait().unwrap();
        }
    }
}

/// Committed and resident memory, in MB.
fn memory() -> (usize, usize) {
    let mut counters = PROCESS_MEMORY_COUNTERS::default();
    let size = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
    unsafe {
        assert!(K32GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, size).as_bool());
    }
    (counters.PagefileUsage >> 20, counters.WorkingSetSize >> 20)
}

#[test]
#[ignore = "changes the whole process's window station: run it alone"]
fn windows_checks() {
    let station = enter(None);
    let _leave = Leave;
    read("EMPTY");

    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("target")
        .join("worship-q-paste-fixtures");
    let root = root.to_str().unwrap().to_owned();
    let names = [
        "z last.txt",
        "诗歌 幻灯片.pptx",
        "a folder",
        "big video.mp4",
        "a first.pdf",
        "transparent image.png",
    ];

    // The shell's own data object for these files, rendered by OLE when asked, from a thread
    // that handles its messages. It is not a copy made in Explorer.
    let (ready, wait) = mpsc::channel();
    let (stop, stopped) = mpsc::channel::<()>();
    let folder = root.clone();
    let shell = std::thread::spawn(move || unsafe {
        join_desktop();
        OleInitialize(None).unwrap();
        let parent = ILCreateFromPathW(&HSTRING::from(folder.as_str()));
        assert!(!parent.is_null(), "make the fixtures first");
        let children: Vec<_> = names
            .iter()
            .map(|name| {
                let full = ILCreateFromPathW(&HSTRING::from(format!("{folder}\\{name}")));
                assert!(!full.is_null(), "{name}");
                ILFindLastID(full) as *const _
            })
            .collect();
        let object: IDataObject = SHCreateDataObject(
            Some(parent as *const _),
            Some(&children),
            None::<&IDataObject>,
        )
        .unwrap();
        assert_ne!(station_name(), "WinSta0");
        OleSetClipboard(&object).unwrap();
        ready.send(()).unwrap();
        while stopped.try_recv().is_err() {
            pump(Duration::from_millis(20));
        }
        OleSetClipboard(None::<&IDataObject>).unwrap();
    });
    wait.recv().unwrap();
    read("SHELL DATA OBJECT, first read");
    read("SHELL DATA OBJECT, second read");
    stop.send(()).unwrap();
    shell.join().unwrap();

    let long = (0..5).fold(root.clone(), |path, i| {
        format!("{path}\\{i}-{}", "long".repeat(12))
    });
    let long = format!("{long}\\long path.txt");
    println!("LONG PATH is {} units", long.encode_utf16().count());
    let missing = format!("{root}\\missing.png");
    let network = "\\\\no-such-host.invalid\\worship-q-paste-fixtures\\诗 歌.pdf";
    put(
        CF_HDROP,
        Some(global(&dropfiles(&[&long, &missing, network]))),
    );
    read("LONG, MISSING AND UNREACHABLE");

    put(CF_HDROP, Some(global(&dropfiles(&[]))));
    read("CF_HDROP WITH NO FILES");

    for ms in [100, 1000] {
        let mut holder = other(&station, &format!("hold:{ms}"));
        read(&format!("HELD BY ANOTHER PROGRAM FOR {ms} MS"));
        holder.wait().unwrap();
    }

    let mut stuck = other(&station, "stuck:75");
    let started = Instant::now();
    let listed = unsafe { IsClipboardFormatAvailable(CF_HDROP).is_ok() };
    println!(
        "STUCK: IsClipboardFormatAvailable {listed} in {:?}",
        started.elapsed()
    );
    let (first, first_done) = mpsc::channel();
    std::thread::spawn(move || {
        join_desktop();
        let started = Instant::now();
        let report = win::read();
        let _ = first.send((started.elapsed(), report));
    });
    std::thread::sleep(Duration::from_secs(2));
    let early = first_done.try_recv().ok();
    println!("STUCK: first read answered within 2 s: {}", early.is_some());
    read("STUCK: a second read during the first");
    match early.or_else(|| first_done.recv_timeout(Duration::from_secs(100)).ok()) {
        Some((time, report)) => println!("STUCK: first read took {time:?} {report:#?}"),
        None => println!("STUCK: first read never answered"),
    }
    let _ = stuck.kill();
    let _ = stuck.wait();

    let mut stuck = other(&station, "stuck:75");
    let (done, wait) = mpsc::channel();
    std::thread::spawn(move || {
        join_desktop();
        let _ = done.send(win::read());
    });
    std::thread::sleep(Duration::from_secs(2));
    let early = wait.try_recv().is_ok();
    let killed = Instant::now();
    let _ = stuck.kill();
    let _ = stuck.wait();
    let ended = early || wait.recv_timeout(Duration::from_secs(60)).is_ok();
    println!(
        "STUCK, THEN ENDED: answered before it ended {early}, answered at all {ended}, {:?} after",
        killed.elapsed()
    );

    // 100 megapixels, U13's limit: what GetClipboardData costs before any header is read.
    let mut image = other(&station, "image:10000");
    within(Duration::from_secs(60), || unsafe {
        OpenClipboard(None).unwrap();
        println!("IMAGE: committed and resident MB before {:?}", memory());
        for format in [CF_DIB, CF_DIBV5] {
            let started = Instant::now();
            let data = GetClipboardData(format);
            let size = data
                .as_ref()
                .map(|data| GlobalSize(HGLOBAL(data.0)) >> 20)
                .map_err(|error| error.to_string());
            println!(
                "IMAGE: format {format}, {size:?} MB in {:?}, memory {:?}",
                started.elapsed(),
                memory()
            );
        }
        CloseClipboard().unwrap();
        println!("IMAGE: after closing {:?}", memory());
    })
    .expect("the image reads");
    let _ = image.kill();
    let _ = image.wait();
}

/// The probe itself, on the other station, pasting files, then text, then a picture with
/// no files. Needs the page served on port 1422, and the probe built with its own identifier
/// (`TAURI_CONFIG` set to the contents of `paste-spike.conf.json`).
#[test]
#[ignore = "changes the whole process's window station: run it alone"]
fn webview_checks() {
    use windows::core::PWSTR;
    use windows::Win32::System::Threading::{
        CreateProcessW, TerminateProcess, PROCESS_CREATION_FLAGS, PROCESS_INFORMATION, STARTUPINFOW,
    };
    const PORT: &str = "9333";
    const CF_UNICODETEXT: u32 = 13;
    let here = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let app = here.join("target/debug/worship-q.exe");
    let bytes = std::fs::read(&app).unwrap();
    let ours = b"com.worship-q.paste-spike";
    assert!(
        bytes.windows(ours.len()).any(|part| part == ours),
        "build the probe with its own identifier first"
    );
    let station = enter(None);
    let _leave = Leave;
    // Runs the app itself, not a debug build's supervisor (dev_restart.rs), so it can be
    // stopped. Nothing asks to reopen, so the file is never made.
    std::env::set_var(
        "WORSHIP_Q_DEV_REOPEN_FILE",
        here.join("target/paste-spike-reopen"),
    );
    std::env::set_var(
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        format!("--remote-debugging-port={PORT}"),
    );
    let mut desktop: Vec<u16> = format!("{station}\\paste-spike\0").encode_utf16().collect();
    let start = STARTUPINFOW {
        cb: std::mem::size_of::<STARTUPINFOW>() as u32,
        lpDesktop: PWSTR(desktop.as_mut_ptr()),
        ..Default::default()
    };
    let mut started = PROCESS_INFORMATION::default();
    unsafe {
        CreateProcessW(
            &HSTRING::from(app.as_os_str()),
            None,
            None,
            None,
            false,
            PROCESS_CREATION_FLAGS(0),
            None,
            None,
            &start,
            &mut started,
        )
        .unwrap();
    }
    struct App(HANDLE);
    impl Drop for App {
        fn drop(&mut self) {
            println!("PROBE STOPPED: {:?}", unsafe {
                TerminateProcess(self.0, 0)
            });
        }
    }
    let _app = App(started.hProcess);
    let root = here.join("target").join("worship-q-paste-fixtures");
    let files = [
        root.join("z last.txt").to_str().unwrap().to_owned(),
        root.join("a folder").to_str().unwrap().to_owned(),
        root.join("诗歌 幻灯片.pptx").to_str().unwrap().to_owned(),
    ];
    let files: Vec<&str> = files.iter().map(String::as_str).collect();
    let text: Vec<u8> = "paste spike\0"
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect();
    let mut dib = vec![0u8; 40 + 4 * 4 * 4];
    dib[0] = 40;
    dib[4] = 4;
    dib[8] = 4;
    dib[12] = 1;
    dib[14] = 32;
    let gone = r"X:\worship-q-paste-fixtures\gone.pdf";
    for (what, format, data) in [
        ("FILES AND A FOLDER", CF_HDROP, dropfiles(&files)),
        ("A FILE THAT IS NOT THERE", CF_HDROP, dropfiles(&[gone])),
        ("TEXT", CF_UNICODETEXT, text),
        ("A PICTURE", CF_DIB, dib),
    ] {
        put(format, Some(global(&data)));
        println!("WEBVIEW2: {what}");
        let mut node = Command::new("node")
            .arg(here.join("../paste-spike-webview2.mjs"))
            .arg(PORT)
            .spawn()
            .unwrap();
        // This thread owns the clipboard's window, so it keeps handling messages.
        let begun = Instant::now();
        loop {
            pump(Duration::from_millis(50));
            if let Some(status) = node.try_wait().unwrap() {
                println!("WEBVIEW2: {status}");
                break;
            }
            if begun.elapsed() > Duration::from_secs(70) {
                let _ = node.kill();
                println!("WEBVIEW2: gave up");
                break;
            }
        }
    }
}
