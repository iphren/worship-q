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

// Only Windows dev builds supervise, and phones never reopen this way.
#![cfg_attr(not(all(desktop, debug_assertions, windows)), allow(dead_code))]

use std::io;
use std::process::Command;

/// Asks the supervising process (Windows dev builds) to start the app again. "WQ".
pub const REOPEN_EXIT_CODE: i32 = 0x5751;

/// Set on the app a supervising process starts.
const SUPERVISED_ENV: &str = "WORSHIP_Q_DEV_SUPERVISED";

/// How the app reopens itself.
#[derive(Debug, PartialEq, Eq)]
pub enum Reopen {
    /// Starts a new copy and ends this process: `AppHandle::restart`.
    NewProcess,
    /// Replaces this process with a fresh copy, keeping its id.
    ReplaceProcess,
    /// Ends with `REOPEN_EXIT_CODE`, for the supervising process to start the app again.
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

/// Runs the app until it quits rather than asks to reopen; returns its exit code.
pub fn supervise(mut run_app: impl FnMut() -> io::Result<Option<i32>>) -> i32 {
    loop {
        match run_app() {
            Ok(Some(REOPEN_EXIT_CODE)) => continue,
            Ok(Some(code)) => return code,
            // Ended without a code: killed.
            Ok(None) => return 1,
            Err(e) => {
                eprintln!("failed to start the app: {e}");
                return 1;
            }
        }
    }
}

/// Runs this process's own executable again, with the same arguments.
fn this_app() -> io::Result<Command> {
    let mut command = Command::new(std::env::current_exe()?);
    command.args(std::env::args_os().skip(1));
    Ok(command)
}

/// In a Windows dev build, makes this process the supervisor, which never returns, unless it
/// is the app a supervisor started.
#[cfg(all(desktop, debug_assertions, windows))]
pub fn supervise_unless_supervised() {
    if std::env::var_os(SUPERVISED_ENV).is_some() {
        return;
    }
    let code = supervise(|| {
        this_app()?
            .env(SUPERVISED_ENV, "1")
            .status()
            .map(|status| status.code())
    });
    std::process::exit(code);
}

/// Reopens the app, in the open workspace as written in the registry.
#[cfg(desktop)]
pub fn reopen(app: &tauri::AppHandle) -> ! {
    let how = plan(
        cfg!(debug_assertions),
        cfg!(unix),
        std::env::var_os(SUPERVISED_ENV).is_some(),
    );
    if how == Reopen::NewProcess {
        app.restart();
    }
    app.cleanup_before_exit();
    #[cfg(unix)]
    if how == Reopen::ReplaceProcess {
        use std::os::unix::process::CommandExt;
        // Returns only on failure. Files and sockets are closed on exec, so the new copy
        // can take the database, the overlay port and the instance lock.
        let error = match this_app() {
            Ok(mut command) => command.exec(),
            Err(e) => e,
        };
        eprintln!("failed to reopen the app: {error}");
        app.restart();
    }
    std::process::exit(REOPEN_EXIT_CODE);
}

/// Phones and tablets have no `tauri dev` desktop process to keep.
#[cfg(not(desktop))]
pub fn reopen(app: &tauri::AppHandle) -> ! {
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The bug: a dev build reopened through `AppHandle::restart`, which ends the process
    /// `tauri dev` launched, so `tauri dev` stopped the dev server under the new copy.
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

    #[test]
    fn the_supervisor_outlives_reopens_and_ends_when_the_app_quits() {
        let mut runs = vec![Ok(Some(REOPEN_EXIT_CODE)), Ok(Some(REOPEN_EXIT_CODE)), Ok(Some(3))]
            .into_iter();
        let mut started = 0;
        let code = supervise(|| {
            started += 1;
            runs.next().unwrap()
        });
        assert_eq!((started, code), (3, 3));
    }

    #[test]
    fn the_supervisor_ends_when_the_app_is_killed_or_cannot_start() {
        assert_eq!(supervise(|| Ok(None)), 1);
        assert_eq!(supervise(|| Err(io::Error::other("missing"))), 1);
    }
}
