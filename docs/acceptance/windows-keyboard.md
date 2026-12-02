# Windows Keyboard — Acceptance record

**Date:** 1 December 2026 for M1; M2 and the release on 2 December 2026  
**Source:** [Windows Keyboard Task Breakdown](../windows-keyboard-task-breakdown.md).

Results by hand are the tester's reports for a development build of the fix, before its commits
were squashed into one for `main` (its code was then `f4f90b3`, with no change since). The `[keyboard]`
log lines were not kept here. The PC used for the automated checks has Windows 11 Pro
10.0.26300 and WebView2 158.0.4370.45; which PC the tester used was not recorded.

## Tasks

| Task | Status | Evidence |
| --- | --- | --- |
| M1.1 decision | Done | `keyboard.rs` test `passes_only_when_in_front_not_minimized_and_held_by_the_window`: all 12 combinations |
| M1.2 watch, switch and log | Done | `cargo test` on Windows: 71 pass, and only `dev_restart::tests::the_supervisor_follows_the_file_the_app_leaves` fails, as it did before this change. Clippy and formatting pass. Clippy also passes without `debug_assertions`, so without the switch and log. On a Mac, at `ce64208` on 2 December 2026: formatting, `cargo check` and 75 tests pass, including the new one; Clippy passes for the app's code. Clippy with `--all-targets` fails only on test-only code in `bonjour.rs`, which this change did not touch, and CI does not run Clippy. CI passed on `ce64208` |
| M1.3 off and on | Done | Table below |
| M1.4 slideshow | Done; no change to `output.rs` (K6) | Table below |
| M2.1 walkthrough | Done | The project owner reported on 2 December 2026 that it passed, in the packaged 2.17.2 draft, before publishing. Which cases were tried, and beside which installed version, was not recorded case by case |
| M2.2 Mac | Done | The project owner reported on 2 December 2026 that the Mac checks passed in 2.17.2 before publishing. An automatic check on `ce64208` the same day, from a development build with temporary code that was not kept, also found the main page with the keyboard about 8 s after launch. With a slideshow covering the screen and selected without a click, Space reached its page and was passed on. The main window kept the keyboard while the slideshow changed kind, showed and removed a website, and closed. The windowed case was only partial, as the app was not active then. The new code does not run on macOS |
| M2.3 release | Done | 2.17.2 was published on 2 December 2026, with its Mac and Windows builds and the Release workflow's `check` passing. The pasting media breakdown and the spike notes were updated to match |

## By hand, development build (M1.3, M1.4)

| Check | Result |
| --- | --- |
| M1.3: rule off, then on (`WORSHIP_Q_PASS_KEYBOARD=off`, then unset). Minimize, restore from the taskbar and press `/` without clicking, three times each | The tester reported that M1.3 passes. The steps expected `/` to fail each time with the rule off and work each time with it on, and asked them to say if a restore printed no `[keyboard]` line; none was reported |
| M1.3: a text field's cursor, and a dialog with Cancel focused, across a restore (K5) | Part of the same steps and report |
| M1.4: the slideshow opens, changes between windowed and full screen, shows and removes a website, and closes. The main page takes keys after each, without a click. The steps asked for this in a window and covering a screen | The tester reported that it is fine |
| M1.4: select the slideshow without a click | Not possible: the tester found that it is not in Alt+Tab, the taskbar or Task View |
| M1.4: minimize and restore the slideshow | Win+D minimizes it. The tester found no way to restore it without the main window, which is then in front |
| M1.4: click the slideshow, then press Space. Its page passes it to the main window, and the slide changes once | The tester reported that the slide changes once |

The tester found no way to select the slideshow without a click, or to restore it in front of
the main window. No case tried needs the rule for the slideshow, so it is left as it was.

## Changes from the breakdown

- The check runs from the event loop just after `WM_SETFOCUS`, not inside it, where calling
  Tauri is not safe. It does not wait for a set time (K3).
- With the switch off, development builds still print each decision, so both ways can be
  compared (K7, K8).
- An earlier version, not kept on `main`, was built before the breakdown reached the branch. It acted
  only after a restore and included the slideshow. Its tests by hand are not counted here.
