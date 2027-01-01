//! Checking pasted files before the check dialog lists them (media paste plan, M1.3). Each
//! file is looked up on a thread of its own, with a time limit, so a slow or disconnected
//! drive never holds up the window or Cancel; a file that takes too long is listed as one
//! that cannot be read. On Windows, a path Explorer gave in its short form (`LONGPA~1.TXT`)
//! is made long again here, after the clipboard has been closed, never while it is open (C8).
//! Only the file system's own record is read: never a file's contents, so an online-only
//! iCloud or OneDrive file is not downloaded. Paths are not logged.

use serde::Serialize;
use std::fs;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::Duration;

/// How long one file's check may take before it is listed as one that cannot be read.
pub const CHECK_LIMIT: Duration = Duration::from_secs(2);
/// Checks still stuck past their limit, across pastes, before no more are started: their
/// threads cannot be stopped, and more would only wait on the same drive.
const MAX_STUCK: usize = 4;

/// What was found at a pasted path. `path` is the long form on Windows where it could be
/// found, otherwise the path as pasted.
#[derive(Clone, Serialize, Debug, PartialEq)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Checked {
    File {
        path: String,
        bytes: u64,
    },
    Folder {
        path: String,
    },
    /// Nothing is there, or it cannot be looked up.
    Gone {
        path: String,
    },
    /// The check took too long, or no more checks could be started.
    Slow {
        path: String,
    },
}

/// Looks up one file. Waits as long as the file system does: `Checks` adds the time limit.
pub fn check(pasted: &str) -> Checked {
    let path = long_name(pasted);
    match fs::metadata(&path) {
        Ok(meta) if meta.is_dir() => Checked::Folder { path },
        Ok(meta) => Checked::File {
            path,
            bytes: meta.len(),
        },
        Err(_) => Checked::Gone { path },
    }
}

/// Checks run one at a time, each on its own thread, and the number stuck past their limit.
#[derive(Clone, Default)]
pub struct Checks {
    stuck: Arc<AtomicUsize>,
}

impl Checks {
    /// Checks `paths` in order with `look`, giving each `limit`. A check that is still running
    /// when its time is up is left to finish on its own, and counted until it does.
    pub fn run(
        &self,
        paths: Vec<String>,
        limit: Duration,
        look: fn(&str) -> Checked,
    ) -> Vec<Checked> {
        paths
            .into_iter()
            .map(|path| self.one(path, limit, look))
            .collect()
    }

    fn one(&self, path: String, limit: Duration, look: fn(&str) -> Checked) -> Checked {
        if self.stuck.load(Ordering::SeqCst) >= MAX_STUCK {
            return Checked::Slow { path };
        }
        let (send, receive) = mpsc::channel();
        let running = Running(self.stuck.clone());
        running.0.fetch_add(1, Ordering::SeqCst);
        let given = path.clone();
        let started = thread::Builder::new()
            .name("file check".into())
            .spawn(move || {
                // Counted until the check ends, however it ends, and no longer once it answers.
                let found = look(&given);
                drop(running);
                let _ = send.send(found);
            });
        if started.is_err() {
            return Checked::Slow { path };
        }
        receive
            .recv_timeout(limit)
            .unwrap_or(Checked::Slow { path })
    }
}

/// Counts a check while its thread runs, so one stuck past its limit is still counted.
struct Running(Arc<AtomicUsize>);

impl Drop for Running {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Checks pasted files, in the order given, off the main thread.
#[tauri::command]
pub async fn check_pasted_files(
    checks: tauri::State<'_, Checks>,
    paths: Vec<String>,
) -> Result<Vec<Checked>, String> {
    let checks = checks.inner().clone();
    tauri::async_runtime::spawn_blocking(move || checks.run(paths, CHECK_LIMIT, check))
        .await
        .map_err(|e| e.to_string())
}

/// The long form of a Windows path, or the path as given if it cannot be found.
#[cfg(target_os = "windows")]
pub fn long_name(path: &str) -> String {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::GetLongPathNameW;

    // Only a short name has `~`; any other path is already long.
    if !path.contains('~') {
        return path.to_owned();
    }
    // A path too long for the old limit needs the `\\?\` form to be looked up.
    let (prefix, lookup) = if path.len() < 260 || path.starts_with(r"\\?\") {
        ("", path.to_owned())
    } else if let Some(share) = path.strip_prefix(r"\\") {
        (r"\\?\UNC\", format!(r"\\?\UNC\{share}"))
    } else {
        (r"\\?\", format!(r"\\?\{path}"))
    };
    let wide: Vec<u16> = lookup.encode_utf16().chain(Some(0)).collect();
    let mut buffer = vec![0u16; 300];
    for _ in 0..3 {
        let length = unsafe { GetLongPathNameW(PCWSTR(wide.as_ptr()), Some(&mut buffer)) } as usize;
        if length == 0 {
            return path.to_owned();
        }
        if length < buffer.len() {
            let long = String::from_utf16_lossy(&buffer[..length]);
            if prefix.is_empty() {
                return long;
            }
            let Some(rest) = long.strip_prefix(prefix) else {
                return long;
            };
            return if prefix == r"\\?\UNC\" {
                format!(r"\\{rest}")
            } else {
                rest.to_owned()
            };
        }
        // Too small: `length` is the size needed, ending zero included.
        buffer = vec![0u16; length];
    }
    path.to_owned()
}

/// Other systems give long paths already.
#[cfg(not(target_os = "windows"))]
pub fn long_name(path: &str) -> String {
    path.to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::Mutex;
    use std::time::Instant;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "worship-q-pasted-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn text(path: &std::path::Path) -> String {
        path.to_str().unwrap().to_owned()
    }

    #[test]
    fn files_folders_and_missing_files() {
        let dir = temp_dir("kinds");
        let file = dir.join("诗歌 幻灯片.pptx");
        fs::write(&file, b"twelve bytes").unwrap();
        let empty = dir.join("empty.pdf");
        fs::write(&empty, b"").unwrap();
        let gone = dir.join("gone.mp4");
        assert_eq!(
            check(&text(&file)),
            Checked::File {
                path: text(&file),
                bytes: 12
            }
        );
        assert_eq!(
            check(&text(&empty)),
            Checked::File {
                path: text(&empty),
                bytes: 0
            }
        );
        assert_eq!(check(&text(&dir)), Checked::Folder { path: text(&dir) });
        assert_eq!(check(&text(&gone)), Checked::Gone { path: text(&gone) });
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn keeps_the_order_given() {
        let dir = temp_dir("order");
        let names = ["z last.txt", "a first.pdf", "m.mp4"];
        let paths: Vec<String> = names
            .iter()
            .map(|name| {
                let path = dir.join(name);
                fs::write(&path, name.as_bytes()).unwrap();
                text(&path)
            })
            .collect();
        let found = Checks::default().run(paths.clone(), CHECK_LIMIT, check);
        let got: Vec<&str> = found
            .iter()
            .map(|checked| match checked {
                Checked::File { path, .. } => path.as_str(),
                other => panic!("{other:?}"),
            })
            .collect();
        assert_eq!(got, paths);
        fs::remove_dir_all(dir).unwrap();
    }

    /// Releases the stuck checks in these tests, one gate per test.
    static GATE: Mutex<()> = Mutex::new(());

    fn stuck_on(path: &str) -> Checked {
        if path.starts_with("stuck") {
            drop(GATE.lock());
        }
        Checked::File {
            path: path.to_owned(),
            bytes: 1,
        }
    }

    #[test]
    fn a_stuck_check_is_slow_and_the_rest_still_checked() {
        let gate = GATE.lock().unwrap();
        let checks = Checks::default();
        let started = Instant::now();
        let found = checks.run(
            vec!["stuck one".into(), "fine".into()],
            Duration::from_millis(100),
            stuck_on,
        );
        assert!(started.elapsed() < Duration::from_secs(1));
        assert_eq!(
            found,
            vec![
                Checked::Slow {
                    path: "stuck one".into()
                },
                Checked::File {
                    path: "fine".into(),
                    bytes: 1
                },
            ]
        );
        assert_eq!(checks.stuck.load(Ordering::SeqCst), 1);
        drop(gate);
        // Once it ends, it is no longer counted.
        let waited = Instant::now();
        while checks.stuck.load(Ordering::SeqCst) > 0 {
            assert!(waited.elapsed() < Duration::from_secs(5));
            thread::sleep(Duration::from_millis(5));
        }
    }

    #[test]
    fn no_more_checks_start_while_too_many_are_stuck() {
        let gate = GATE.lock().unwrap();
        let checks = Checks::default();
        let stuck: Vec<String> = (0..MAX_STUCK).map(|n| format!("stuck {n}")).collect();
        checks.run(stuck, Duration::from_millis(20), stuck_on);
        assert_eq!(checks.stuck.load(Ordering::SeqCst), MAX_STUCK);
        // Refused at once, without a thread or a wait.
        let started = Instant::now();
        let found = checks.run(vec!["fine".into()], Duration::from_secs(5), stuck_on);
        assert!(started.elapsed() < Duration::from_millis(500));
        assert_eq!(
            found,
            vec![Checked::Slow {
                path: "fine".into()
            }]
        );
        // Shared by every clone, as each paste's command uses one.
        assert_eq!(checks.clone().stuck.load(Ordering::SeqCst), MAX_STUCK);
        drop(gate);
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn paths_stay_as_given_away_from_windows() {
        assert_eq!(
            long_name("/Volumes/a/LONGPA~1.TXT"),
            "/Volumes/a/LONGPA~1.TXT"
        );
    }

    #[cfg(target_os = "windows")]
    mod windows_names {
        use super::*;
        use windows::core::PCWSTR;
        use windows::Win32::Storage::FileSystem::GetShortPathNameW;

        fn short_name(path: &str) -> Option<String> {
            let wide: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
            let mut buffer = vec![0u16; 1024];
            let length =
                unsafe { GetShortPathNameW(PCWSTR(wide.as_ptr()), Some(&mut buffer)) } as usize;
            (length > 0 && length < buffer.len())
                .then(|| String::from_utf16_lossy(&buffer[..length]))
        }

        #[test]
        fn a_short_path_is_made_long_again() {
            let dir = temp_dir("short");
            let file = dir.join("a rather long file name.txt");
            fs::write(&file, b"x").unwrap();
            let long = text(&file);
            // Drives can have short names turned off; then there is nothing to make long.
            let Some(short) = short_name(&long).filter(|short| short.contains('~')) else {
                eprintln!("this drive gives no short names");
                return;
            };
            // The temporary folder may itself be given in short form.
            let expected = long_name(&long);
            assert_eq!(long_name(&short), expected);
            assert_eq!(
                check(&short),
                Checked::File {
                    path: expected,
                    bytes: 1
                }
            );
            fs::remove_dir_all(dir).unwrap();
        }

        #[test]
        fn a_missing_short_path_stays_as_given() {
            assert_eq!(
                long_name(r"C:\NOWHERE\LONGPA~1.TXT"),
                r"C:\NOWHERE\LONGPA~1.TXT"
            );
        }

        #[test]
        fn paths_over_260_characters_are_checked() {
            let dir = temp_dir("long");
            let mut deep = dir.clone();
            while deep.as_os_str().len() < 300 {
                deep = deep.join("a folder with a long name");
            }
            fs::create_dir_all(&deep).unwrap();
            let file = deep.join("a file with a long name.mp4");
            fs::write(&file, b"four").unwrap();
            let path = text(&file);
            assert!(path.len() > 260);
            assert_eq!(
                check(&path),
                Checked::File {
                    path: path.clone(),
                    bytes: 4
                }
            );
            if let Some(short) = short_name(&path).filter(|short| short.contains('~')) {
                assert_eq!(long_name(&short), long_name(&path));
            }
            fs::remove_dir_all(dir).unwrap();
        }
    }
}
