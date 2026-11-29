//! Reopening the app (adding or switching a workspace) without breaking `tauri dev`.
//!
//! `AppHandle::restart` starts a new copy of the app and ends this one. `tauri dev` takes
//! the end of the process it launched as the app quitting: it stops the dev server and
//! exits. The new copy has already loaded the interface, so it carries on until the page
//! next loads (joining a church reloads it) and finds no dev server: "localhost refused to
//! connect". Installed apps serve their pages themselves and are not affected.
//!
//! So in a dev build the process `tauri dev` launched stays alive across the reopen:
//! - on macOS and Linux it is replaced by a fresh copy of the app, keeping its process id;
//! - on Windows, which cannot replace a process, it runs no app of its own and only
//!   supervises: it starts the app, and starts it again each time the app asks to reopen.
//!   It exits when the app really quits, and `tauri dev` then stops as usual.
//!
//! The app asks by leaving a file the supervisor named, not by its exit code: on Windows,
//! WebView2 shutting down can replace the code a process exits with (seen as -1).

// Only Windows dev builds supervise, and phones never reopen this way.
#![cfg_attr(not(all(desktop, debug_assertions, windows)), allow(dead_code))]

use std::io;
use std::path::PathBuf;
use std::process::Command;

/// Set on the app a supervising process starts: the file to leave to be started again.
const SUPERVISED_ENV: &str = "WORSHIP_Q_DEV_REOPEN_FILE";

/// How the app reopens itself.
#[derive(Debug, PartialEq, Eq)]
pub enum Reopen {
    /// Starts a new copy and ends this process: `AppHandle::restart`.
    NewProcess,
    /// Replaces this process with a fresh copy, keeping its id.
    ReplaceProcess,
    /// Leaves the supervisor's file and quits, for the supervisor to start the app again.
    AskSupervisor,
}

/// How to reopen: a dev build never ends the process `tauri dev` waits on.
pub fn plan(dev: bool, unix: bool, supervised: bool) -> Reopen {
    match (dev, unix, supervised) {
        (false, _, _) => Reopen::NewProcess,
        (true, true, _) => Reopen::ReplaceProcess,
        (true, false, true) => Reopen::AskSupervisor,
        // Not started by a supervisor (it is started by one in `run`): as installed.
        (true, false, false) => Reopen::NewProcess,
    }
}

/// Runs the app until it quits without asking to reopen; returns its exit code.
/// `asked_to_reopen` tells, once the app has ended, whether it asked, and forgets it.
pub fn supervise(
    mut run_app: impl FnMut() -> io::Result<Option<i32>>,
    mut asked_to_reopen: impl FnMut() -> bool,
) -> i32 {
    loop {
        let ended = run_app();
        if asked_to_reopen() {
            continue;
        }
        return match ended {
            Ok(Some(code)) => code,
            // Ended without a code: killed.
            Ok(None) => 1,
            Err(e) => {
                eprintln!("failed to start the app: {e}");
                1
            }
        };
    }
}

/// Runs this process's own executable again, with the same arguments.
fn this_app() -> io::Result<Command> {
    let mut command = Command::new(std::env::current_exe()?);
    command.args(std::env::args_os().skip(1));
    Ok(command)
}

/// The file the supervisor named, when this app was started by one.
fn reopen_file() -> Option<PathBuf> {
    std::env::var_os(SUPERVISED_ENV).map(PathBuf::from)
}

/// In a Windows dev build, makes this process the supervisor, which never returns, unless it
/// is the app a supervisor started.
#[cfg(all(desktop, debug_assertions, windows))]
pub fn supervise_unless_supervised() {
    if reopen_file().is_some() {
        return;
    }
    let file = std::env::temp_dir().join(format!("worship-q-dev-reopen-{}", std::process::id()));
    let _ = std::fs::remove_file(&file);
    let code = supervise(
        || {
            this_app()?
                .env(SUPERVISED_ENV, &file)
                .status()
                .map(|status| status.code())
        },
        || std::fs::remove_file(&file).is_ok(),
    );
    std::process::exit(code);
}

/// Reopens the app, in the open workspace as written in the registry.
#[cfg(desktop)]
pub fn reopen(app: &tauri::AppHandle) {
    let file = reopen_file();
    match plan(cfg!(debug_assertions), cfg!(unix), file.is_some()) {
        Reopen::NewProcess => app.restart(),
        Reopen::ReplaceProcess => {
            app.cleanup_before_exit();
            #[cfg(unix)]
            {
                use std::os::unix::process::CommandExt;
                // Returns only on failure. Files and sockets are closed on exec, so the new
                // copy can take the database, the overlay port and the instance lock.
                let error = match this_app() {
                    Ok(mut command) => command.exec(),
                    Err(e) => e,
                };
                eprintln!("failed to reopen the app: {error}");
            }
            app.restart();
        }
        Reopen::AskSupervisor => {
            let Some(file) = file else { app.restart() };
            if let Err(e) = std::fs::write(&file, b"") {
                eprintln!("failed to ask to reopen the app: {e}");
                app.restart();
            }
            // Closes the windows and their web views before the process ends.
            app.exit(0);
        }
    }
}

/// Phones and tablets have no `tauri dev` desktop process to keep.
#[cfg(not(desktop))]
pub fn reopen(app: &tauri::AppHandle) {
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    /// The first bug: a dev build reopened through `AppHandle::restart`, which ends the
    /// process `tauri dev` launched, so `tauri dev` stopped the dev server under the new copy.
    #[test]
    fn a_dev_build_never_reopens_by_ending_the_process_tauri_dev_waits_on() {
        for unix in [true, false] {
            // `run` makes every Windows dev build supervised.
            let supervised = !unix;
            assert_ne!(plan(true, unix, supervised), Reopen::NewProcess);
        }
        assert_eq!(plan(true, true, false), Reopen::ReplaceProcess);
        assert_eq!(plan(true, false, true), Reopen::AskSupervisor);
    }

    #[test]
    fn installed_apps_reopen_as_before() {
        for unix in [true, false] {
            for supervised in [true, false] {
                assert_eq!(plan(false, unix, supervised), Reopen::NewProcess);
            }
        }
    }

    /// The second bug: on Windows the app asked to reopen by its exit code, which WebView2
    /// shutting down replaced with -1, so the supervisor quit and `tauri dev` with it.
    #[test]
    fn the_supervisor_reopens_the_app_whatever_code_it_ends_with() {
        let codes = [0x5751, -1, 0, 3];
        let started = Cell::new(0);
        let code = supervise(
            || {
                started.set(started.get() + 1);
                Ok(Some(codes[started.get() - 1]))
            },
            // Asked to reopen the first three times.
            || started.get() < 4,
        );
        assert_eq!((started.get(), code), (4, 3));
    }

    #[test]
    fn the_supervisor_ends_when_the_app_is_killed_or_cannot_start() {
        assert_eq!(supervise(|| Ok(None), || false), 1);
        assert_eq!(supervise(|| Err(io::Error::other("missing")), || false), 1);
    }

    /// With a real file and real processes, as the Windows supervisor runs.
    #[test]
    fn the_supervisor_follows_the_file_the_app_leaves() {
        let file =
            std::env::temp_dir().join(format!("worship-q-dev-reopen-test-{}", std::process::id()));
        let _ = std::fs::remove_file(&file);
        let started = Cell::new(0);
        let code = supervise(
            || {
                started.set(started.get() + 1);
                // The app leaves the file the first two times, ending with -1 as on Windows.
                let asks = started.get() <= 2;
                let script = if asks {
                    format!("echo > \"{}\" && exit 255", file.display())
                } else {
                    "exit 0".to_string()
                };
                shell(&script).status().map(|status| status.code())
            },
            || std::fs::remove_file(&file).is_ok(),
        );
        assert_eq!((started.get(), code), (3, 0));
        assert!(!file.exists());
    }

    fn shell(script: &str) -> Command {
        let mut command = if cfg!(windows) {
            let mut command = Command::new("cmd");
            command.arg("/C");
            command
        } else {
            let mut command = Command::new("sh");
            command.arg("-c");
            command
        };
        command.arg(script);
        command
    }
}
