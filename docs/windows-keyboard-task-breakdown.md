# Worship Q — Windows Keyboard Task Breakdown

**Drafted:** 1 December 2026  
**Status:** M1.1 and M1.2 built and squashed into one commit for `main`, 1 December 2026. M1.3 passed by hand. M1.4 passed by hand, with no change to the slideshow. M2 has not started, and no macOS build or CI run has been done. See the [acceptance record](acceptance/windows-keyboard.md). On 1 December 2026 the project owner decided that this is fixed on its own, before the pasting media work begins, and that it is built without another spike. They agreed the other decisions (K2–K8) the same day.  
**Source:** the pasting media spike's notes (`docs/spikes/media-paste.md` on the `media-paste-spike` branch, M0.1, "Windows, by hand"), the [Pasting Media Task Breakdown](media-paste-task-breakdown.md), and the code at version 2.17.1. There is no separate plan; the decisions are in §3.

## 1. How to read this

On Windows, after the main window is minimized and restored from the taskbar, key presses do nothing until the operator clicks in the window. The spike found it with Ctrl+V, and an installed 2.16.0 ignored `/` in the same way. Live's keys are likely to be affected too, which matters most: an operator who restores the window during a service and presses Space gets no slide change.

The Mac had a similar problem when the app opened, fixed in 2.17.0 and 2.17.1. Those fixes are for macOS only. This is the Windows one, and it is small: one rule in the native core, checked by hand, and released as a patch.

Task identifiers are `M<milestone>.<n>`; a task lists the tasks it needs first. Sizes are S, M and L as in the phase plans. The decision the rule makes is pure, so it gets Rust tests that run on every platform. No automatic test can press a real key or restore a real window, so the walkthrough in §5 covers the rest.

### Where things live today

| Concern | Location |
| --- | --- |
| The main window's setup, with the Mac fix (`set_focus` on the main webview) | `setup` in `apps/desktop/src-tauri/src/lib.rs` |
| The main window's events (closing, resizing) | `on_window_event` in `lib.rs` |
| The slideshow window and its website webview, which keep the keyboard with the operator | `open_output` and `output_website` in `apps/desktop/src-tauri/src/output.rs` |
| The slideshow page passing its keys to the main window | `apps/desktop/src/output/OutputApp.tsx` |
| Keys the main page takes: Live's keys, `/` for search, the save shortcut, a dialog's keys | `pages/PresentPage.tsx`, `lib/searchShortcut.ts`, `lib/saveShortcut.ts`, `components/Dialog.tsx` in `apps/desktop/src` |
| A Windows-only action whose decision is tested everywhere (`coverage`), as a pattern | `apps/desktop/src-tauri/src/firewall.rs` |
| The `windows` crate's features | `apps/desktop/src-tauri/Cargo.toml` |
| The probe's code for this: what has the keyboard (`keyboard`), and the fix it tried (`focus_after_restore`) | `apps/desktop/src-tauri/src/paste_spike.rs` on the spike branch |

## 2. What is known

From the spike, by hand on one Windows 11 PC:

- **Keys did not reach the page after a restore from the taskbar.** In the probe, a paste did nothing after three restores, with no `keydown` or `paste` in the log. The installed 2.16.0 ignored `/`.
- **The window itself had the keyboard, not the page.** 300 ms after two restores, Windows reported the probe in front, with the main window's frame holding the keyboard.
- **Giving the keyboard to the main webview fixed both.** After `set_focus` on the main webview, part of WebView2 held the keyboard, and both pastes worked without a click.
- **Tauri's `is_focused` was wrong then.** It was false 150 ms after restoring, so the first attempt at a fix never ran.

From reading the code of tao 0.37.1, `tauri-runtime-wry` 2.12.1 and wry 0.57.0, not from running it:

- **wry already has this rule, but not for this app's webviews.** For a webview that fills its window, wry watches the window, and passes the keyboard to the webview whenever the window gets it (`WM_SETFOCUS`). It leaves this out for a child webview. With Tauri's `unstable` feature, which the app needs for the website in the slideshow, the main webview is a child.
- **Tauri's own focus event cannot be the trigger.** Tauri drops a window's focus event when its saved state says the window is already focused, and tao sends one only when its own state changes.

Not known:

- **The cause is not proven.** The fix acts on what was measured, the frame holding the keyboard, so it does not depend on the cause.
- **Not tried:** the same build with the fix off and on; Alt+Tab; a maximized window; Live's keys; the slideshow; a field keeping its cursor; any way of losing the keyboard other than minimizing.

## 3. Decisions

| # | Decision |
| --- | --- |
| K1 | **Its own change and its own release, before pasting media M1 starts.** It is a `fix:` commit, so it makes a patch release. It is Windows only. The Mac code does not change. |
| K2 | **When the main window itself gets the keyboard, it passes it to its page.** This is wry's rule for a webview that fills its window, applied to the main window's child webview. It covers a restore from the taskbar, and any other way the frame ends up with the keyboard. It uses `set_focus` on the main **webview**, which only moves the keyboard. The window's own `set_focus` brings the window to the front, and is not used. |
| K3 | **It is started by Windows' own message, not by a wait.** The probe's 300 ms was a guess. The rule runs when the window is told it has the keyboard. If the window is minimized then, it does nothing, and runs again at the next such message. The spike's result fits one arriving after the restore, but M1.3 has to confirm it. If none arrives, M1.3 finds what does. A timed wait is the last resort, and is recorded as one. |
| K4 | **It never takes the keyboard from anything else.** It acts only when Windows says that the main window is in front, is not minimized, and holds the keyboard itself. It asks Windows, never Tauri's `is_focused`. It does not bring the window to the front, and does nothing while another app, the slideshow or a system dialog has the keyboard. |
| K5 | **What had the focus on the page keeps it.** A text field keeps its cursor and its text, and a dialog keeps its focused button. The page's code does not change. If WebView2 does not do this by itself, M1.3 records what it does, and the project owner decides before release. |
| K6 | **The slideshow is checked, and changed only if it has the problem.** It is not in the taskbar and opens without the keyboard, so it may never meet this. M1.4 tries it. |
| K7 | **A switch for comparing, in development builds only.** An environment variable turns the rule off, so one build can be tried both ways. Released builds have no switch. For those, the comparison is with the installed 2.17.1. |
| K8 | **Nothing is logged in released builds.** A development build prints each decision: whether the window was in front, whether it was minimized, and what held the keyboard. It records no keys and no text. |

## 4. Tasks by milestone

### M1 — The fix (S)

| # | Task | Where | Needs | Tests | Done when |
| --- | --- | --- | --- | --- | --- |
| M1.1 | A pure decision: given whether the main window is in front, whether it is minimized, and what holds the keyboard (the window itself, something else, or nothing), say whether to pass the keyboard to the page | new `src-tauri/src/keyboard.rs`, `lib.rs` | — | Rust, on every platform: passes only when in front, not minimized and held by the window itself; every other combination does nothing | K4 |
| M1.2 | Windows only: watch the main window for the message that it has the keyboard (K3), read the three facts from Windows as the probe's `keyboard` did, and call `set_focus` on the main webview when M1.1 says so. Start it in `setup`, beside the Mac fix. Add the development switch and the development log (K7, K8). The watch is removed with the window, and a second start does not add a second watch. Check whether the `windows` crate needs more features: `Win32_UI_Shell` and `Win32_UI_WindowsAndMessaging` are already there | `keyboard.rs`, `lib.rs`, `Cargo.toml` if needed | M1.1 | `cargo check` and `cargo test` pass on Windows and macOS; CI passes | The app builds and starts on both platforms, and the Mac build has no new code running |
| M1.3 | Try it in a development build on Windows. With the switch off and then on, in the same build: minimize, restore from the taskbar and press `/` without clicking, three times each. Read the log to see which message came, and when. Then try a text field's cursor and a dialog's focused button across a restore (K5). If no message comes after a restore, change the trigger as K3 says and repeat | notes in the acceptance record | M1.2 | Manual | Off fails and on works in the same build, or the record says what happened instead. The trigger is settled, with no fixed wait unless recorded as the last resort |
| M1.4 | The slideshow on Windows, windowed and covering a screen: after it opens, changes kind, shows and removes a website, and closes, the main page still takes keys without a click. With the slideshow selected, its page passes Space on to the main window. Apply the same rule to the slideshow window only if a case fails | `output.rs` only if needed | M1.3 | Manual | Each case passes, or is fixed and passes (K6) |

**Milestone done:** in a development build on Windows, keys reach the page after a restore without a click, with the rule on and not with it off.

### M2 — Walkthrough and release (S)

| # | Task | Where | Needs | Done when |
| --- | --- | --- | --- | --- |
| M2.1 | Walk through §5 on Windows in a packaged build, beside the installed 2.17.1 for the cases marked for comparison | new `docs/acceptance/windows-keyboard.md` | M1.3, M1.4 | Each case passes or is fixed, and the record says what was not tested |
| M2.2 | On the Mac, in a build from the same code: the first key after launch works without a click, and the slideshow takes keys before a click, as in 2.17.1 | `docs/acceptance/windows-keyboard.md` | M1.2 | Both still work |
| M2.3 | Release it as a patch. Then update the Pasting Media Task Breakdown's status, and tick the open "Outside M0" box in the spike notes on the spike branch | `docs/media-paste-task-breakdown.md`, the spike branch | M2.1, M2.2 | The release is published, and the paste plan says M1 can start |

**Milestone done:** a released Windows build takes keys after the window is restored, without a click, and the pasting media work can begin.

## 5. Walkthrough (M2.1)

No case has a click inside the window after the restore. "Keys work" means that `/` moves to the search field, the save shortcut saves, Escape closes a dialog, and on Live the presentation keys change the slide once.

Compared with 2.17.1, which should fail them:

- Minimize with the window's button and by clicking the taskbar icon. Restore by clicking the taskbar icon. Keys work.
- The same on Live as the coordinator, with a slideshow on a second screen. Space changes the slide once, not twice, and holding a key down behaves as before.

With the fix only:

- Restore with Alt+Tab, and with the Windows key and the app's number on the taskbar.
- A maximized window, a snapped window, and a window on a second screen.
- With the cursor in the search field after some text, minimize and restore, then type. The text goes in at the cursor. Then the same in a song's lyrics field.
- With a dialog open and Cancel focused, minimize and restore, then press Enter. The dialog closes and nothing else happens.
- Switch to another app and back without minimizing: with Alt+Tab, and by clicking the other window and then the taskbar icon. Keys work. This may already work in 2.17.1; record which.
- Open and cancel **Add media…**, then choose a file with it. Keys work after each. Then the same after the Windows prompt for the firewall, if it can be shown. These were not tried in the spike, so record what 2.17.1 does too.
- The first key after the app opens, and after switching workspace, which restarts it.
- Click the window's title bar, drag it, and resize it by an edge. Keys work after each.

Taking the keyboard from nothing else (K4):

- Type in another app while Worship Q is behind it, as changes arrive from another computer and as a phone changes the slide. Every letter stays in the other app, and Worship Q does not come to the front.
- Restore Worship Q, and at once click another app. The other app keeps the keyboard.
- Open the slideshow from the main window. The main page keeps the keyboard, as today.
- With the window minimized, nothing changes on screen, and no window comes to the front by itself.

Also record the Windows version, the WebView2 version, and whether a Windows 10 PC was tried. If none was, the record says so.

## 6. Out of scope

- Any change on macOS, or to the page's own handling of keys and focus.
- Removing Tauri's `unstable` feature. The slideshow's website needs it.
- Finding or fixing the cause inside Tauri, tao or wry. Reporting it to Tauri can follow, with this record as the evidence.
- Pasting media. Its walkthrough repeats the restore check with Ctrl+V (§4.3 of its breakdown).
