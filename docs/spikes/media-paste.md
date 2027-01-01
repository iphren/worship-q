# Spike: pasting media (M0)

**Status:** done. Pasting was merged after these notes: M1.1 in #67, and the rest of M1 and M2 in #71. The choices M0.3 left open were made while building M2, under **Starting M2** in the breakdown. What follows is as it was written during the spike, from 30 November to 2 December 2026, so "still open" and the open boxes mean then. The automatic checks on a Mac (macOS 27.2.1, Tauri 2.12.3, wry 0.57.0) are done, and so are two sessions by hand on that Mac. Starting a paste and reading the paths of copied local files both worked, with no question from macOS. On one Windows PC (Windows 11 Pro 10.0.26300, WebView2 158.0.4370.45, built with the MSVC toolchain), the automatic checks and five sessions by hand are done. Windows apps lost the keyboard when restored from the taskbar, installed ones included. A fix worked in the probe, and its own change was released in 2.17.2 on 2 December 2026. Some Mac checks and the M2 image choices are still to do. **On 1 December 2026 the project owner agreed that M0 is done for M1, and agreed the Windows plan below.** M0.1 and M0.2 are done. M0.3 is still open, so M2 waits. Parts of the plan have not been built or tried, so M1.1 must try its parts before the dialog is built.  
**Source:** [Pasting Media Task Breakdown](../media-paste-task-breakdown.md) M0.  
**Code:** throwaway, on the `media-paste-spike` branch, and never merged. The files and commands below that run the probe are not on `main`.

An open box is a check with no result recorded here, even if someone has tried it. Automatic results are not counted as a real key press.

## The probe

`apps/desktop/src/pasteSpike.ts` adds a green panel to the real app, and `src-tauri/src/paste_spike.rs` reads the clipboard. It records types, counts, sizes and timings, not clipboard text or pixels. For a paste in a field, it compares the field's text before and after, and records only whether it changed. Paths are hidden unless they contain `worship-q-paste-fixtures`. `paste-spike.conf.json` gives the probe its own app identifier and port, so it does not open the usual workspace or share its page storage.

From the repository, make the files to copy, then start the probe. The first command prints their folder:

```bash
node apps/desktop/paste-spike-fixtures.mjs
```

```bash
pnpm --filter @worship-q/desktop tauri dev --no-watch --config src-tauri/paste-spike.conf.json
```

The panel names its log file, `paste-spike.log` in the probe's own data folder. Version 3 of the probe adds **block file names**, on by default. It tries the new rule for C2: when a paste has `Files` but neither `text/plain` nor `text/html`, the page cancels it during the event, then the native read runs as before. Each `paste` line gives `filePaste` and `blocked`, and a paste in a field adds a `field` line with `textChanged`. Other pastes still go into the field, so use the panel's text field or a search field, not a song's. On macOS, setting `VITE_PASTE_AUTO=1` makes the probe send itself a key event for Cmd+V and perform **Edit → Paste**. In that mode it makes no native clipboard read, stops the webview from inserting anything, and leaves clipboard types out of its results.

## M0.1 — What paste gives

### macOS, automatic (30 November 2026)

- [x] **It depends on whether the webview has the keyboard, not on `beforepaste`.** The first run suggested that cancelling `beforepaste` made paste work with nothing focused. That was wrong: its uncancelled cases ran before the webview had the keyboard, and its cancelled cases after. The second run tried both, before and after:

  | First responder | `beforepaste` | Cases | `paste` events |
  | --- | --- | --- | --- |
  | `TaoView`, since launch | cancelled | nothing focused, with and without selected page text; key and menu (4) | none |
  | `TaoView`, since launch | not cancelled | the same 4 | none |
  | The webview | not cancelled | the same 4, plus a button and a text field; key and menu (8) | one each |
  | The webview | cancelled | the same 8 | one each |
  | The webview, again | not cancelled | nothing focused, with and without selected page text; key and menu (4) | one each |

- [x] **With the webview focused, nothing on the page needs the focus.** The event's target is `body`, or the focused button or field. Cmd+V and **Edit → Paste** give the same single event.
- [x] **The page got no `keydown` for the key event for Cmd+V**, in any case. Listening for the shortcut would miss it, and would miss the menu too. Still to check with a real key press.
- [x] **Edit → Paste looks available even when it does nothing.** Right after launch it was enabled, with the action `paste:`, but the page got no event.

### macOS, by hand (30 November 2026)

The tester was asked to use Cmd+V and **Edit → Paste** for the files, including on the Calendar, Present and Library pages, and reported the session done. A second session covered the checks left over, and the tester reported that all were tried, then said that cloud files were not. Short sessions then covered a OneDrive file, text fields and an iCloud file. A session with version 3 then tried blocking file names. Four more launches tried the keyboard fix. Two more sessions then tried text and the slideshow, and an SMB drive. The log has 65 pastes: 13, 13, 3, 4, 2, 6, 1, 2, 1, 1, 13 and 6. **It does not record the page, whether a paste came from the shortcut or the menu, or a paste that never reached the page.**

- [x] **Each of the 65 `paste` events had one native read**: 59 immediate and 6 delayed on purpose. All 65 were trusted, 47 with nothing on the page focused (`body`) and 18 in text fields. The first session has 2 pastes of one file, 6 of seven items, 2 of a screenshot, 2 of a browser image and one delayed paste of a file. The 6 match two pastes on each of three pages, but the log cannot confirm that.
- [x] **The page got no `keydown` for any of the 65**, as in the automatic checks. The tester confirmed that the first paste used Cmd+V.
- [x] **Without a click in the app, paste can do nothing after launch.** With version 3, freshly started and without the fix below, the tester reported that paste did nothing until they clicked in the app. The log cannot record such a paste. In the first session, the tester had reported that the first Cmd+V worked without a click. The probe had been open for over two hours by then, and the paste came 0.6 s after the app became active. What had given the webview the keyboard in that session is not known, so that result does not cover a fresh launch.
- [x] **Likely cause: Tauri's `unstable` feature**, which the app has used since website support was added on 24 October 2026 (`38d9d16`). This comes from reading the code of `tauri-runtime-wry` 2.12.1, wry 0.57.0 and tao 0.37.1. With it, Tauri creates the main webview as a child (`build_as_child`). wry makes a webview the first responder only when it fills the window, so `TaoView`, which tao sets as the window's initial first responder, keeps the keyboard. **This is already in the app, not caused by the probe**, and may affect other keys pressed before the first click. It has not been tried without `unstable`.
- [x] **A fix that works in the automatic checks (macOS):** in `setup`, call `set_focus` on the main window's `Webview`, not on the window. In wry this only calls `makeFirstResponder`, while the window's own `set_focus` brings it to the front. Each way was run once with version 3, as a fresh launch of the same code. `PASTE_SPIKE_FOCUS=0` turned it off:

  | `set_focus` | First responder when cold | `paste` events when cold | Later cases |
  | --- | --- | --- | --- |
  | Off | `TaoView` | 0 of 8 | 7 of 7; 13 more not run, as no window had the keyboard |
  | On | The webview | 8 of 8 | 20 of 20 |

  When cold, the page reported the window focus (`document.hasFocus()`) only with the fix on.
- [x] **The first Cmd+V works by hand with the fix.** After a fresh launch at 20:03:04 on 30 November 2026 with the fix on, the tester reported that Cmd+V worked before any click in the app. The log's first paste after that launch came at 20:07:45, 1.9 s after the app became active again. It had nothing focused (`body`) and one native read, which gave the path. Without the fix, paste did nothing before a click, as above. Each was one launch by hand.
- [x] **With the fix, Cmd+V also works as soon as the app opens.** In another fresh launch, at 20:09:48, the tester reported that the first paste worked without a click inside the app. It came 4.4 s after the page started, and another followed 2 s later. Both had nothing focused (`body`) and gave the path. The Mac's log shows that the app was active from launch until after both pastes. The tester confirmed that they used Cmd+V when the app opened, without switching apps. **This does not show a switch back from another app.**
- [x] **With the fix, Edit → Paste works as the first paste.** The tester reported that it worked after a fresh launch at 20:17:06, without a click inside the window. The only paste came 5.2 s after the page started, with nothing focused (`body`), and its native read gave the path. The app was active from launch until after the paste. The log does not tell the menu from the shortcut, so that comes from the tester.
- [x] **The fix is on `main`** as `206922b`, for macOS only and without the probe's code. `main`'s own code was also launched with a temporary check of the first responder, about 3, 6 and 9 s after startup. Without the fix it was `TaoView` each time, in one launch. With it, it was the webview each time, in two launches. The fix has no permanent automatic test.
- [x] **With the fix, Cmd+V works after returning with the Dock icon.** The tester reported that it worked without a click inside the window, after a launch with its page starting at 20:23:47. The Mac's log shows the app inactive from 20:23:44.8, before the page started, until 20:24:00.4. The first and only paste came 1.2 s later, with nothing focused (`body`), and its native read gave the path. The log does not show how the app was activated, so the Dock icon and Cmd+V come from the tester. The app stayed inactive for over 12 s after its page started, but it was active at first, so **this does not show what a launch in the background does**.
- [x] **The startup bug was in released apps too.** In an installed release without the fix (2.15.0 or 2.16.0; which one was not recorded), the tester pressed `/`, which moves to the search field. It did nothing until they clicked in the app. 2.15.0 also came to the front when opened with `open -g`, so the fix did not introduce that. tao and wry both ask macOS to activate the app at launch.
- [x] **The slideshow had the same bug, which is fixed separately** (`339d9fa`, macOS only). The tester found that the slideshow took its keys only after a click. The same cause fits: it is also a child webview. A temporary test on one screen used `main`'s code, with automatic closing turned off. For a windowed slideshow and one covering the screen, it selected the window in code without a click and sent it Space. The slideshow page should pass that on to the main window. Without the fix, `TaoView` was the first responder and Space was not passed on (0 of 2). With the fix, a webview was, and Space was passed on (2 of 2). As a control, the same key was passed on in all 4 cases once the page had been given the keyboard. With the fix, the main window had the keyboard after the slideshow opened, changed kind, showed and removed a website, and closed. An earlier run was not counted, because the app had closed the slideshow. Neither fix has a permanent automatic test.
- [x] **Released.** 2.17.0 has the startup fix, and 2.17.1 has both. Both were published on 30 November 2026. The tester reported that 2.17.1 works well. The app installed on the Mac was 2.17.1, signed and notarized. Which checks were repeated was not recorded, so this does not confirm `/`, the slideshow's keys or a second screen one by one.
- [x] **Launch focus on Windows.** The first Ctrl+V worked without a click, in one launch by hand (below). Both fixes are only for macOS. Released apps cannot add pasted files yet, so the first paste in a packaged build is part of M1's walkthrough.
- [x] **A focused text field also gets the `paste` event**: 11 pastes in the panel's field and 7 in another `input`, with one native read each. A copied file does not make the webview skip the event, so one listener covers text fields too.
- [x] **Pasting copied files in a text field or a search field types their names there**, the tester reported, unless something stops it. The project owner decided on 30 November 2026 that this should not happen: files pasted anywhere, text fields included, should be added to the run sheet or library after the check dialog. C2 now says so. Pastes with text still go into the field as usual.
- [x] **The page can tell copied files from text in time**, in every paste by hand in versions 1 and 2. The page has to cancel the paste during the event, before the native read answers. Every Finder paste gave the page only `Files`, with no text type, even though the pasteboard also had plain text. This includes all 7 in text fields. The screenshot and the third image also gave only `Files`, so the rule cancels those too, which loses nothing in a plain text field. The browser image had HTML, so the rule leaves it alone. Running the rule on every type list in the log gave these results.
- [x] **Blocking the names works on macOS, with version 3.** Only lines from the clean start at 19:54:43 on 30 November 2026 are counted, because the live reload before it logged two starts. Three files were copied and pasted 6 times, 3 with **block file names** on and 3 with it off. Every paste gave one `native` line with all three paths. With it on, the text did not change in the panel's field or in another `input`. With it off, the text changed in both, which shows that the check can see a change. The other paste each way had no field focused. The tester was asked to use a search field for the other `input`, and reported nothing unexpected, apart from the first paste above.
- [x] **Text with other content goes in as usual on macOS, with version 3.** The tester pasted text and content from Office apps, and reported nothing unexpected. All 13 pastes gave `filePaste` false and `blocked` false. The log does not record the app or whether blocking was on. The apps below are inferred from the format names; the page's types decide the rule:

  | Copied, probably | Page's types | Pastes | In the panel's field |
  | --- | --- | --- | --- |
  | Plain text | `text/plain` | 2 | Not tried |
  | Word, first copy | `text/html`, `text/plain` | 3 | 1, text changed |
  | Excel cells, with a PNG and a TIFF | **`Files`**, `text/html`, `text/plain` | 3 | 1, text changed |
  | Word, second copy | `text/html`, `text/plain` | 5 | 1, text changed |

  **The Excel copy is why `Files` alone cannot decide**: it has text as well, and the rule let it in. Neither Word copy gave the page `Files` or listed a PNG or TIFF, so the log cannot show which one had a picture. Plain text was pasted only with nothing focused. The rule does not match it, so it is not stopped, but that case has no field result.
- [x] **Slideshow, with the fix.** The tester reported nothing unexpected when opening and closing one. The Mac's log shows a second webview open from 20:28:41 to 20:29:58, which fits. The log has no paste while it was open. Two more reached the page after the app became active again at 20:30:11, with nothing focused. This does not record which window had the keyboard.
- [x] **No paste by hand had a button as its target.** The tester reported trying it, but the log does not record clicks. WebKit on macOS does not normally focus a button when it is clicked, which would leave the target as `body`. The automatic checks focused the button from code and got one event each time. Focusing it with the keyboard was not recorded.
- [x] **Returning to the app, and closing another window.** The tester reported trying both and no failures. The Mac's log shows pastes 0.8 to 1.7 s after the app became active again, but not how it was activated. It also shows a second webview open for 8 s. It does not name it, but it fits the slideshow. A paste reached the main window while it was open, and another 1.7 s after it closed.
- [x] **Reads can overlap and finish out of order.** A paste with the 6 s delay was followed 4 s later by one read immediately, so the second paste's read came first. The delay made this easy to cause, but it shows why M1.2 must ignore pastes while one is being read.

### Windows, automatic (30 November 2026)

`webview_checks` in `paste_spike_win_tests.rs` ran the probe on another window station, whose clipboard is separate from the developer's. The test put one format at a time on that clipboard, then sent Ctrl+V through WebView2's DevTools port. **These are not real key presses, and the files were not copied in Explorer**: the clipboard had only a `CF_HDROP` the test made. This says nothing about the keyboard when the app opens.

- [x] **One `keydown`, then one `paste`**, in all 24 cases: four kinds of content, with nothing, a button and the panel's text field focused, and with blocking on and off. All were trusted, and `paste` went to `body` or the focused element. macOS gave no `keydown`, so acting on both events would start two reads on Windows only. In the first full run, the probe's log had 24 `keydown`, 24 `paste` and 24 native reads, with no failed calls.

  | On the clipboard | Page's types | Items | In the panel's field |
  | --- | --- | --- | --- |
  | Two files and a folder | `Files` | 3, the folder with an empty type | Nothing, with blocking on or off |
  | A file on a missing drive (`X:`) | `Files` | 1, `application/pdf` | Nothing, with blocking on or off |
  | Text | `text/plain` | 1 | All 11 characters, with blocking on or off |
  | A small image (`CF_DIB`) | `Files` | 1, `image/png` | Nothing, with blocking on or off |

- [x] **The rule fits these cases.** It matched the files and the image, and not the text. WebView2 typed no file names even with blocking off, so **these cases do not show that blocking works on Windows**. Copies from Explorer and Office still have to be checked.
- [x] **A missing file is not like the Mac's disconnected drive.** The page still got an item, and the native read still gave the path, so M1.3 has to find that it is missing. A real drive that disconnects was not tried.
- [x] **From the code, the Mac's launch focus problem is not expected here.** On Windows, wry 0.57.0 calls `MoveFocus` when it creates a webview, child or not, unless focus is turned off. It ignores any error. The automatic checks did not try this, but the first paste by hand, below, fits it.

### Windows, by hand

First session, 30 November 2026, with version 3. The log has 13 pastes: 5 of one `.exe` from outside the test folder, 7 of five items from it, and one of a file with a hidden path. **As on the Mac, the log does not record the page, clicks, or a paste that never reached the page.**

- [x] **Each real Ctrl+V gave one `keydown`, one `paste` and one native read**, as in the automatic checks. All 13 were trusted, and no read reported an error. The reads took 0.05 to 0.3 ms, or 2 to 12 ms from the page.
- [x] **Explorer gives the page only `Files`**, with no text type, in all 13 pastes, so the rule matches them. A folder has an empty type.
- [x] **Windows does not type the file names, even with blocking off.** Of 7 pastes in fields, 5 had blocking on and 2 had it off. None changed the text: 4 were in the panel's field and 3 in another `input`, with one of the unblocked pastes in each. The tester also saw no difference between on and off. Cancelling the paste is needed on macOS, and does no harm here.
- [x] **The first Ctrl+V worked soon after launch, without a click.** It came 2.5 s after the page started, with `body` as its target, and was one of the `.exe` pastes. Its native read gave one path. The tester reported that it worked, and confirmed that they had not clicked inside the probe. The log does not record clicks. This was one launch of a development build, so a packaged build is still part of M1's walkthrough. Whether they switched windows first was not recorded.
- [x] **Several items**: 3 of the 7 pastes had `body` as their target. This fits one on each of Calendar, Present and Library, and the tester reported that they seemed fine.

Second session, 1 December 2026, with version 3. The log has 15 pastes, each with one `keydown`, one `paste` and one native read. All were trusted, and no read reported an error. Sources come from the order the tester was asked to use, and the format names fit them. The tester reported that every step was done, that the image editor was Photoshop, and that the OneDrive file was still online-only.

- [x] **Office and plain text go in as usual.** `filePaste` and `blocked` were false in all 8 of these pastes, so the rule let them in. All 5 in the panel's field changed its text:

  | Copied, probably | Page's types | Pastes | In the panel's field |
  | --- | --- | --- | --- |
  | Word text | `text/plain`, `text/html`, `text/rtf` | 3 | 2, text changed |
  | Excel cells | `text/plain`, `text/html`, `text/rtf`, **`Files`** | 3 | 2, text changed |
  | Notepad text | `text/plain` | 2 | 1, text changed |

  The log does not record whether blocking was on when the rule does not match. The tester was asked to repeat the Word and Excel field pastes with it off, and the log has both repeats. As on macOS, Excel has `Files` beside its text, so `Files` alone cannot decide.

Third session, 1 December 2026, with version 3. The log has 10 pastes, each with one `keydown`, one `paste` and one native read. Which check each belongs to comes from the order the tester was asked to use, and what they reported.

- [x] **Paste did nothing after restoring the window from the taskbar.** The tester minimized the probe, restored it, and pasted without clicking inside. They reported that nothing was pasted. The log has no `keydown` or `paste` for it, so the key did not reach the page. **This is not specific to the clipboard**, and may stop other keys too, Live's included. Other keys and an installed release were not tried.
- [x] **A likely cause, not proven.** From the code of tao 0.37.1 and `tauri-runtime-wry` 2.12.1, Windows can activate the window before it is restored. Tauri then asks the last focused webview to take the keyboard, and ignores any error. wry's own comment says that this fails while the window is minimized. No retry was found. This fits the app's use of `unstable`, where the main webview is a child and wry does not pass on focus from its parent window. The order of these events was not recorded.
- [x] **Slideshow and a focused button.** After opening and closing the slideshow, the paste went to a `button`. With the panel's button focused, it went to that button. Each gave one path. The log does not record the slideshow or Tab.
- [x] **Overlapping reads finish out of order on Windows too.** In the second try, a paste with the 6 s delay was followed 1.3 s later by one read at once. The later paste's read came first, 4.7 s before the delayed one. In the first try, the second paste came too late to overlap.

Still to do by hand:

- [x] **The first attempt at a fix did not run (fourth session).** The tester restored the window and pasted twice, and nothing happened. The log has no `keydown` or `paste` for either. The probe's code ran 150 ms after three restores. Each time Tauri's `is_focused` was false, so it never called `set_focus`. **This says nothing about whether `set_focus` would help.** With child webviews on Windows, `is_focused` is Tauri's own saved state, not what Windows reports, so a fix must not rely on it. A paste that does nothing has now been seen after three restores.
- [x] **Giving the page the keyboard again fixed it in the probe (fifth session).** The tester was asked to restore the window twice, wait about 2 s and paste without clicking, and reported that it worked. The log has both pastes, with nothing focused (`body`), `Files` and the right path. The probe's corrected code ran for both restores, with the same results:

  | When | Windows says the probe is in front | What has the keyboard |
  | --- | --- | --- |
  | As the window is restored | Yes | Nothing in the app's own thread |
  | 300 ms later, before `set_focus` | Yes | **The main window itself** |
  | 300 ms after `set_focus` | Yes | `Chrome_WidgetWin_1`, part of WebView2 |

  So 300 ms after the window is restored, its frame has the keyboard, not the page. `set_focus` on the main **webview** moves it to the page. This shows where the keyboard was, but not why Tauri did not move it, so the likely cause above is still not proven. The same build was not run with `PASTE_SPIKE_RESTORE=0`. The three earlier restores failed without a `set_focus` call, in builds that differed only in this probe code.
- [x] **An installed release has it too, and not only for paste.** The tester reported that in the installed app, `/`, which moves to the search field, did nothing after restoring from the taskbar. The steps asked for a click on the page before minimizing and none after. Windows' installed apps list shows 2.16.0. The focus fixes in 2.17.0 and 2.17.1 are only for macOS, and `main` has no fix for this. **Live's keys are likely to be affected, but were not tried.**
- [x] **Outside M0: fixed on `main` and released separately from M1.** The fix (`ce64208`) was released in 2.17.2 on 2 December 2026, under the [Windows Keyboard Task Breakdown](../windows-keyboard-task-breakdown.md). When Windows tells the main window that it has the keyboard, the app checks again from its event loop. It passes the keyboard to the page only if the window is in front, not minimized and holds the keyboard itself, so it takes it from nothing else and brings nothing to the front. It does not rely on Tauri's `is_focused` or wait for a set time. The project owner reported that the Windows walkthrough and the Mac checks passed before it was published. The record is `docs/acceptance/windows-keyboard.md` on `main`. The slideshow could not be selected without a click on Windows, so it was left as it was.

## M0.2 — File paths

### macOS, private pasteboards (30 November 2026)

A Rust test used private pasteboards, so it did not read or change the clipboard. Run it with `cargo test --lib paste_spike -- --nocapture` in `apps/desktop/src-tauri`.

- [x] **`readObjectsForClasses:options:` with `NSURL` and "file URLs only"** returned seven paths in the order they were written: names with spaces, Chinese, `%`, `#` and `?`; a 4 GB sparse file; a folder; and a file that does not exist. Folders and missing files must therefore be refused when the list is prepared (M1.3).
- [x] **It reads paths, not contents.** The whole read took 6 ms, including the 4 GB file.
- [x] **File references become paths.** `filePathURL` turned one into an ordinary path, starting with `/private/var` instead of `/var`. A web address beside it was left out. Code must not compare paths only as text.
- [x] **An empty pasteboard** gives no paths.
- [x] No crate features need to be added on macOS. The test ran off the main thread, which does not show that AppKit allows it. Use the main thread, where a Tauri command that is not `async` runs.

### macOS, clipboard privacy

The macOS 27.2 SDK (`NSPasteboard.h`) says that an app reading the general pasteboard in code can make macOS ask the user. Access that is both started by the user and related to paste is always allowed, with no question. By default, private pasteboards always allow access, so the test's access value of 2 ("always allow") **says nothing about the general pasteboard**. Nor can the simulated key event show what a real one does. C8 needs a separate native read after the webview's `paste` event.

By hand, 30 November 2026:

- [x] **macOS never asked**, the tester reported before the OneDrive, text field and iCloud sessions.
- [x] **None of the 67 reads reported an error**: 59 immediate, 6 delayed and 2 with no paste. 44 gave paths, 3 gave a file entry with no path (the disconnected drive, below), 10 gave image data, and 10 gave none of these, as their clipboards had only text formats or Word-like content. **The first read of the Excel-like copy took 40 ms** on the main thread; the next two took about 0.2 ms. The probe asks for PNG and TIFF when there are no paths, which may make an app produce them. M1 should not ask for image data. M2 has to measure this, and not freeze the window.
- [x] **`access` was 2 before and after every read, including before the first.** With macOS in that state, the late read and the read without a paste worked too. **These results do not show that macOS would treat a read after `paste` as related to it.**
- [x] **It was not specific to Worship Q.** The header says an app that has never made macOS ask reports 0. A new throwaway app with its own identifier, opened through Launch Services, read only `accessBehavior` from the general pasteboard, not its types or contents. It also got 2. It still got 2 with `EnablePasteboardPrivacyDeveloperPreview` on, first as a launch argument, then saved for that app alone. The app and setting were removed. Why this Mac reports 2 is not known, and no state where macOS would ask was found.
- [x] **The probe was signed**, which earlier notes missed. `scripts/dev-runner.sh` signed it with the Developer ID and the release identifier, `com.worship-q.desktop`, despite the identifier in `paste-spike.conf.json`. It was still not a release build: it was a bare program without the hardened runtime, started from a development tool. macOS may link its clipboard permission to the installed app's, so a remembered answer might affect both.

Decided by the project owner:

- **Skipped, not passed: clipboard access in a packaged release build, and on a Mac that restricts the clipboard.** On 30 November 2026 the project owner accepted the risk that macOS asks or refuses when M1 reads the clipboard, so these checks do not hold up M1. If it is reported later, try reading while `paste:` is being handled. The focus fix was released separately, as above.

Whatever the result, M1 should not stay silent when copied files cannot be read. It should say so, and suggest **Add media…**. **`Files` on the page with no native paths does not show this**: a screenshot gives the same, and in M1 a screenshot should do nothing. The native command has to tell a clipboard with no file entries from one whose file entries cannot be read, for example by checking its formats. If macOS denies access, the formats may be hidden too, so a blocked clipboard could look empty. C8 in the breakdown now covers this: on macOS 15.4 and later, when a paste looks like copied files but the native read finds no file entries, M1 checks whether `accessBehavior` is 3 (always deny). If it is, M1 says that access is blocked and suggests **Add media…**. A screenshot can show the same message. This has not been tried, as this Mac always reports 2, and it does not cover someone refusing a single prompt.

### macOS, other files

By hand, 30 November 2026:

- [x] **Finder gives file references.** All 96 paths logged, repeats included, came from one, so M1 needs `filePathURL`. Each of the 88 in the test folder became an ordinary path under `/Users`, including names with spaces and Chinese, folders and the 300 MB video.
- [x] **Reading paths was quick**: 0.1 to 2.8 ms on the main thread. Copying the video did not slow it down.
- [x] **The long path works on macOS.** The 354-character path came back in full in all 5 reads: 4 after pastes and 1 without.
- [x] **The order is not alphabetical.** Seven items arrived as `transparent image.png`, the long-named folder, a `.pptx` with a Chinese name, `a first.pdf`, `a folder`, `big video.mp4`, `z last.txt`. All 6 pastes gave the same order, and the page's item types matched it. It was one copy, so this does not show how Finder chooses the order. The check dialog needs to show the order clearly.
- [x] **The page also sees the files**, with a type for some and no path in the data logged. Folders are included, with an empty type. It can tell that files were pasted, but M1 still needs the native paths. The probe did not read the files' contents through the page.

Decided by the project owner:

- **Decided, not compared with Finder: use the clipboard's order.** The project owner chose this on 30 November 2026, and C1 and C4 already say it. Three different copies of several files were pasted 6, 4 and 6 times, and each copy kept the same order every time. Two were in name order and the seven items above were not. How each was selected, and Finder's view and sort order, were not recorded.

  A web search that day found no Apple or Microsoft documentation of the order, and nothing on Finder's copy and paste. User reports on related things disagree: one says that the Finder selection AppleScript gets was in the displayed order on Sierra, but in the order clicked on Mojave ([MacScripter, 2018](https://www.macscripter.net/t/finder-file-ordering/71273)). Another thread says that the order clicked was kept only on the Desktop ([MacScripter, 2014](https://www.macscripter.net/t/order-of-selection/67303)). On Windows, a thread about dragging from Explorer found no rule, and one reply said not to depend on the order ([Bytes, 2007](https://post.bytes.com/node/538266)). None of this is evidence for copy and paste, so M1 should not promise an order based on Finder or Explorer. The check dialog shows the order before anything is added.
- [x] **OneDrive: pasting did not leave the file downloaded.** The log has 3 pastes of one `.pptx` outside the test folder, with its path hidden. Each gave one path, in 0.2 to 0.7 ms. The tester confirmed that it was cloud-only and was not downloaded.
- [x] **iCloud: pasting did not leave the file downloaded.** The log has 2 pastes of one `.pptx` outside the test folder, with its path hidden. Each gave one path, in 0.2 to 0.3 ms. The tester confirmed that it was cloud-only before the copy and after the pastes.
- [x] **Reading a path is only the first step.** M1.3 checks each file afterwards, and that could still start a download. M1 must test its check dialog with a cloud-only file from each service, and the upload after it.
- [x] **A file on an SMB drive, connected and then disconnected.** The tester copied one PDF from the drive and pasted it 3 times, then disconnected the drive and pasted the same copy 3 more times. They reported nothing unexpected. Its size was not recorded, so this does not show what a large file does. Each set of 3 had one paste with nothing focused, one in the panel's field and one in another `input`. All 4 in fields were blocked and left the text unchanged.

  | Drive | Page | Native read |
  | --- | --- | --- |
  | Connected | `Files`, one `application/pdf` item, 1 file | One path, in 0.3 to 2.8 ms |
  | Disconnected | **`Files`, but no items and 0 files** | **One file URL with no path**, in 0.1 to 0.2 ms. `public.file-url` was still in the formats |

- [x] **What M1 must do about it.** The page's rule must use `types`, not `items` or `files.length`: with the drive disconnected, those would have let the names be typed. The native command must not drop entries with no path, or the paste looks like an empty clipboard and does nothing. It must report them as file entries that cannot be read (M1.1). If only some have no path, the dialog should say so, not quietly leave them out: this case has not been tried. M1.3's check must not freeze the window on a drive that is slow, or that disconnects after its path is read. The plan now covers all of these.

### Windows

The probe reads `CF_HDROP` with `DragQueryFileW`. It asks for each path's length first, so paths are not cut at 260 characters. It runs off the main thread and tries to open the clipboard up to 10 times, 20 ms apart. Bounding those tries does not bound `GetClipboardData`, which can wait for the app that owns the content. The `windows` crate needs `Win32_System_DataExchange` and `Win32_System_Memory` for the probe. `Win32_System_Memory` is only for images.

- [x] The code compiles for Windows: `cargo check --target x86_64-pc-windows-gnu`, run on the Mac. **This does not show that it works**; releases also use a different Windows toolchain.
Automatic, 30 November 2026. `windows_checks` uses the other window station's clipboard. From `apps/desktop/src-tauri`:

```bash
cargo test --lib paste_spike_win_tests::windows_checks -- --ignored --exact --nocapture
```

For `webview_checks`, first serve the page with `pnpm dev --port 1422 --strictPort` in `apps/desktop`. Then, in Git Bash in `src-tauri`, run `export TAURI_CONFIG="$(cat paste-spike.conf.json)"`, then `cargo build`, then the test by its own name. Run each test alone.

- [x] **The developer's clipboard did not change.** Its sequence number was 39 before and after the first `windows_checks` run and each completed `webview_checks` run. It was not checked around the last `windows_checks` run.
- [x] **The station is separate, but not private.** It has the sign-in session's default name, which Chromium's sandboxes also use, so it can outlive a test. The first run left its 100-megapixel image there, and the next test's check stopped it. The image was removed after checking its size and that there were only 3 formats. The tests now empty the station's clipboard when they end, even on a failed check, but not if their process is killed. They still stop at the start if it is not empty.
- [x] **`CF_HDROP` gives whole paths in order.** The shell's own data object for six items, rendered through OLE, kept the order they were given. They included names with spaces and Chinese, a folder and the 300 MB video. In the first run, the first read took 5.1 ms and the next 0.06 ms. The formats also included `Shell IDList Array`, `FileName` and `FileNameW`, but no text. The data object was made in code, so **this does not show Explorer's formats or order**.
- [x] **Long, missing and unreachable paths** came back whole from a `CF_HDROP` the test made: the 362-character path, a missing file, and one on a network host that does not exist. Reading all three took 0.03 ms in the first run, so it did not wait for the network. Preparing the list can still wait (M1.3). It was not checked whether Explorer can copy the long path.
- [x] **`CF_HDROP` can be listed with no paths in it**, with no error. An empty clipboard also gave no paths.
- [x] **A clipboard held open by another program.** Held for 100 ms, it opened on the 6th try, after about 102 ms. Held for 1 s, the probe gave up after 10 tries, about 183 ms, and reported "access denied" (`0x80070005`). This was off the main thread, but no app window was open, so whether it stays responsive is still to check by hand.
- [x] **A stuck app blocks `GetClipboardData` for 30 s.** Another program promised `CF_HDROP`, then handled no messages. In two runs, all four reads took about 30.0 s, and none of them gave paths. `IsClipboardFormatAvailable` still answered in 2 to 3 µs, because it does not ask for the data. Ending the stuck program freed a waiting read in about 2 ms, in both runs. The 30 s was measured, not taken from Microsoft's documentation, so M1 must not rely on it.
- [x] **At first, the probe showed this as an empty clipboard**: no paths and no error. It now reports an error when `CF_HDROP` is listed but cannot be read, which was a timeout (`0x800705B4`) in the second run. M1.1 must do the same.
- [x] **The clipboard lock did not stop reads overlapping.** While the first read waited, a second one on another thread of the same program opened the clipboard on its first try, then waited 30 s too. Both opened it with no window, which Windows does not treat as a conflict between programs (see `hold_checks` below). M1 must prevent this itself.

**Agreed for M1 on 1 December 2026, not built or tried:** one native worker thread reads the clipboard, with at most one read at a time, and the native core enforces that. The page stops waiting after a short time, such as 2 s, shows a message, and ignores a late result. The thread cannot safely be stopped, so a new paste is refused as busy until it ends. Reloading the page must not allow a second read. Retries for a locked clipboard count towards the same time.

By hand:

- [x] **Explorer gives whole paths quickly.** The five items, with a folder, a Chinese name with a space, and the 300 MB video, gave whole paths in 0.06 to 0.15 ms. The `.exe` gave one path, in 0.05 to 0.3 ms. Listed formats included `Preferred DropEffect` and `AsyncFlag`, but no text. The single files also listed `FileContents` and `FileGroupDescriptorW`, and the five items did not. M1 must not ask for `FileContents` (C8).
- [x] **The order was not the Explorer selection list the tester was given.** All 7 pastes of the one copy gave `a first.pdf`, `big video.mp4`, `z last.txt`, a `.pptx` with a Chinese name, `a folder`, and the page's item types matched. The steps listed `z last.txt` first and `a first.pdf` last, but the order used was not reported. The result would fit Explorer's display order, with the folder first, started at `a first.pdf` and wrapping round. That is a guess from one copy. It supports using the clipboard's order and showing it, without promising that it matches Explorer.
- [x] **Explorer can give a long path in its old short form.** The tester copied `long path.txt`, and reported that it looked fine. The log has one hidden `text/plain` path of 133 characters, without the test folder's name. The real path has 362. Windows' short path for this file is also exactly 133 characters, and without that name: `…\WORSHI~1\0-LONG~1\…\LONGPA~1.TXT`. The logged path itself is hidden, so this is a strong match, not proof. In the automatic check, a `CF_HDROP` the test made kept all 362 characters, so the short form comes from the copy, not from the read.
- [x] **What M1 must do about it.** Without a change, the check dialog and the item's title would show `LONGPA~1.TXT`, which would break C4's full names. On this PC, `GetLongPathNameW` turned the short path back into the 362-character one, with and without `\\?\`. That was a separate check in PowerShell, not in the app. M1.1 should try it on every path, and keep the original path if it fails. It looks up the file, so on a network drive it can be slow and must stay on the worker thread, within the time limit. Later steps must also be able to open the 362-character path. Neither has been tried in the app. Drives without short names may behave differently.
- [ ] If it matters for M1, copy a long path on a drive without short names.
- [x] **OneDrive: pasting did not leave the file downloaded.** One `.pptx` gave one hidden path, in 0.17 ms. The tester confirmed that it was still online-only after the paste. They were asked to choose an online-only file.
- [x] **Network drive: the path came back both times.** The tester was asked to copy a file, paste it, disconnect the drive and paste again without copying, and reported every step done. Two pastes of one PDF have the same clipboard sequence number, so nothing was copied between them. Both gave one hidden 21-character path, in 0.05 and 0.11 ms, and the page got `Files` and one `application/pdf` item both times. The log cannot show that the drive was disconnected. **This differs from macOS**, where a disconnected drive gave no path and no item. On Windows, M1 cannot count on the clipboard to show that the drive has gone, so M1.3 must check each file, off the main thread and with a time limit. Copying an online-only file, or preparing its list in M1.3, was not tried beyond the paste itself.
- [x] **The first locked clipboard check by hand was not valid.** All three pastes the tester made were read on the first try, with `Files` and the right path, so the log shows no lock. The log does not show when the helper held the clipboard. Its first version opened it **with no window**, and so does the probe. An automatic test, `hold_checks`, ran twice on the other window station with two programs, and shows why that does not work:

  | Held open by another program | Opened with no window | Opened with a window |
  | --- | --- | --- |
  | With a window | Refused | Refused |
  | **With no window** | **Opened** | Refused |

  In the first run, the reader with no window then closed the clipboard, and the other program's own `CloseClipboard` failed with "thread does not have a clipboard open" (`0x8007058A`). So the reader **had ended the other program's hold**. The helper now holds the clipboard with a window.
- [x] **M1 must open the clipboard with a window of its own**, never `OpenClipboard(None)`. Otherwise it can get past another program's lock, and end it. A hidden message-only window made on the worker thread is the likely way, but this was not built. It also explains the overlapping reads above: both opened the clipboard with no window. A window may stop them, but that was not tried between threads of one program, so M1 still needs its own limit of one read at a time.
- [x] **A stuck app looked different by hand.** The last paste came in the stuck app check, after the tester's three pastes in the locked one. The clipboard's sequence number had gone up by 2 since the paste before, which fits the helper emptying it and promising `CF_HDROP`:

  - The page got its `paste` 625 ms after its `keydown`. The other nine took 2 to 23 ms.
  - The page's types were only **`text/uri-list`**, as one string item, with no `Files` and no files. `filePaste` was false.
  - The native read did not wait 30 s. It gave up after 10 tries, in 183 ms, as locked ("access denied", `0x80070005`). Some other program, perhaps WebView2 or a program that watches the clipboard, may have been holding it while waiting for the stuck one. That was not recorded.
  - The tester reported that scrolling and changing pages were fine, so the window did not seem to freeze. How long they tried for was not recorded.
- [x] **The page's rule misses this paste.** It needs `Files`, so M1 would do nothing and show no message. **Agreed on 1 December 2026, not tried:** the page should also ask the native core when the types have `text/uri-list` but no `text/plain` or `text/html`. M1 should show a message if `CF_HDROP` is listed but the clipboard is locked or cannot be read, and do nothing if it is not listed. This must not break pasted links (one was tried, below), or stop a link going into a text field: in this case the page should not cancel the paste. `IsClipboardFormatAvailable` can check for `CF_HDROP` without opening the clipboard.
- [x] **A locked clipboard, by hand, with the corrected helper (fourth session).** The log has one paste for this check:

  - The page got its `paste` 622 ms after its `keydown`, with only **`text/uri-list`**, no `Files`, and `filePaste` false. The stuck app check gave the same page types and nearly the same delay.
  - The native read gave up after 10 tries, in 182 ms, as locked ("access denied", `0x80070005`).
  - The tester reported that the probe did not freeze.

  So **a locked clipboard is enough to give the page only `text/uri-list`**, and the stuck app check may also have met a lock. A shorter hold is too quick to time by hand, and was only tried automatically.
- [x] **A link copied from a browser does not look like this.** It gave the page only `text/plain`, with nothing focused and in the panel's field, where the text changed. The tester saw the link appear. It was not `text/uri-list`, so the proposal above would leave it alone. This was one link from one browser, so others may differ.
- **Left to M1:** try the agreed plan with a locked clipboard and a stuck app once it is built, and try `text/uri-list` pastes in text fields. Both pastes that gave only that type had nothing focused, so it is not known whether one would type anything in a field. More kinds of link and browsers are also left to M1.
- **Crate features for M1 on Windows**, checked in the `windows` 0.62.2 source: `Win32_System_DataExchange` for the clipboard, and `Win32_Storage_FileSystem` for `GetLongPathNameW`. `main` has neither. `Win32_UI_Shell` (`DragQueryFileW`) and `Win32_UI_WindowsAndMessaging` (the hidden window) are already there. `Win32_System_Memory` is only for M2's images. The others the branch adds are only for its tests. A hidden window may need more when it is built.

## M0.3 — Images

On macOS, one screenshot, one browser image and one more image have been tried. On Windows, images made by the tests, one screenshot, and one image each from a browser, Photos and Photoshop have been tried. The probe looks for images only when there are no file paths. On macOS it reads PNG and TIFF, recording their byte lengths and the size in a PNG's header. Reading copies the encoded image into memory before its length is known, so **the probe does not settle how M2 limits memory use**. On Windows it reads the start of `PNG`, `CF_DIBV5` and `CF_DIB`, which may still make the owning app produce the whole image.

macOS, by hand, 30 November 2026:

| Copied | Native formats, in order | Page |
| --- | --- | --- |
| Screenshot | TIFF only, 844,406 bytes | One `image/png` file |
| Another image, from a source the log does not name | PNG (128×128, RGBA, 10,484 bytes) and a type with no public name. TIFF was not listed, but 68,996 bytes of it could be read | One `image/png` file |
| Browser image | PNG (236×48, RGBA, 7,900 bytes), TIFF (48,678 bytes), HTML | HTML and one `image/png` file |

- [x] **PNG alone is not enough for a native read on macOS.** This screenshot had only TIFF, so M2 needs a TIFF decoder there, or another way to get a PNG. Other ways of taking a screenshot may give different formats.
- [x] **The webview offered all three images as a PNG file**, even when the pasteboard had only TIFF. Using that file could avoid a TIFF decoder, but it would go through the webview. Its contents, size, transparency and memory use were not checked.
- [x] **The data that can be read can differ from the listed types.** AppKit probably made the third image's TIFF from its PNG. Asking for TIFF can do extra work, so M2 should try PNG first. The screenshot gave no PNG when asked for one, so the reverse did not happen. The image is the same size as the transparent test image and RGBA, but the probe did not check its source or pixels.
- [x] **The browser image had HTML beside it.** M2 must not treat HTML as a reason to ignore the image. RGBA means the PNG can hold transparency, not that this one had any.

Windows, automatic, 30 November 2026, with 32-bit `CF_DIB` images made by the tests:

- [x] **Windows offered other image formats too.** For the small image, the clipboard listed `CF_DIB`, `CF_BITMAP` and `CF_DIBV5`, although the test set only `CF_DIB`. WebView2 gave the page one `image/png` file. Its contents and transparency were not checked.
- [x] **Checking a DIB's header first does not limit memory.** For a 100-megapixel image (10,000 × 10,000, U13's limit), `GetClipboardData(CF_DIB)` added about 382 MB to the reading program's committed memory before its header could be read, in 36 to 48 ms. Asking for `CF_DIBV5` as well added about 383 MB more, in about 200 ms. Memory was the same just after closing the clipboard, and was not measured later. M2 should ask for one format, not both. The header still lets it refuse an image before making its own copy or PNG.
- [x] **Not tried with a large image:** the PNG format, and reading the size from `CF_BITMAP` first. Neither is shown to limit memory. Small PNGs were read by hand, below.

Windows, by hand, 1 December 2026, all pasted with nothing focused. The sources are from the order asked for:

| Copied | Native formats that matter | Page |
| --- | --- | --- |
| Screenshot (Win+Shift+S was asked for first) | `PNG` (852×140, RGBA, 19,713 bytes), `CF_BITMAP`, and a 32-bit DIB and DIBV5 (about 477 KB each) | `Files`: one `image/png` |
| Browser image. The `_moz_` formats fit Firefox | `PNG` (64×64, RGBA, 8,191 bytes), HTML, and a **24-bit** DIB and DIBV5 | `text/html` and `Files`: one `image/png` |
| Photos | **`CF_HDROP` with the test file's path**, `CF_BITMAP`, DIB, DIBV5, HTML and `FileContents` | `Files`: one `image/png`, with no HTML type |
| Photoshop, asked to be transparent | **No `PNG`.** A **24-bit** DIB and DIBV5 (108×108), `CF_BITMAP` and Photoshop's own formats | `Files`: one `image/png` |

- [x] **A copy from Photos can be a file.** It gave the path of `transparent image.png`, so C9's rule, files before images, means M1 would add that file. The image beside it was not read. Other photos, such as edited ones, may differ.
- [x] **Read `PNG` first when it is listed.** The screenshot and browser PNGs can hold transparency. The browser's DIB and DIBV5 were 24-bit, so reading those instead would lose any transparency. The probe did not check whether any image had transparent pixels.
- [x] **Photoshop's copy had no transparency to read.** The formats the probe read were both 24-bit, and there was no `PNG`. It read no Photoshop format. The tester was asked for a transparent image, but the log cannot confirm that it was one. The page's PNG may be made from the same bitmap: its transparency was not checked. M2 should not promise transparency from every app.
- [x] **The browser image has HTML beside it**, as on macOS, so the rule does not match it. M2 needs its own way to notice it.
- [x] **Only one screenshot is in the log.** Print Screen was also asked for, but there is no second screenshot paste, so it has no result.

Reading these took 0.08 to 1.65 ms. The screenshot was the slowest, with its PNG, DIB and DIBV5 all read.

Still open:

- [ ] On macOS, record an image from Photos, a transparent image known to be from an image editor, and screenshots taken in other ways. The log cannot match a result to any of these. On Windows, try Print Screen, and another image editor if transparency matters.
- [ ] Choose the formats M2 reads and how it keeps transparency, and whether it needs another crate or crate feature. The app's `image` crate has JPEG only. **Proposed for Windows, not built or tried:** read `PNG` if it is listed, checking the size in its header before decoding. Otherwise read `CF_DIBV5` alone, and refuse one that is too large from its header, which does not avoid its first copy into memory. This would need PNG support, and code to read a DIB.
- [ ] Find a way to limit memory use before copying and decoding an image on each platform, or record that there is none.

## Findings so far

- Listen for the webview's `paste` event, not the shortcut or the menu. On macOS, all 65 pastes by hand that reached the page fit this. On macOS, the webview must have the keyboard first. Automatic checks on Windows gave one `paste` for each Ctrl+V, and also a `keydown`, so do not start a read from both. Real key presses by hand gave the same. `beforepaste` is not needed.
- On macOS, M1 needs the webview to have the keyboard from launch. Giving it the keyboard in `setup` fixed this in the automatic checks and for the first Cmd+V by hand. The fix (`206922b`) was released in 2.17.0, separately from M1. The same fix for the slideshow (`339d9fa`) was released in 2.17.1. On Windows, the code suggests the webview gets the keyboard when the app opens. In one launch by hand, the first Ctrl+V worked without a click, 2.5 s after the page started. So no Windows fix is needed **for when the app opens**. Restoring the window is a different case, below.
- A paste in a text field also gives the event. C2 now opens the check dialog for copied files there too, and stops their names being typed. The decision is made during the event, from the page's types. Blocking the names works on macOS. Text from Office apps goes in as usual there, even with `Files` beside it. On Windows, names were not typed even without blocking, and Word, Excel and Notepad text went in as usual.
- Decide from the page's `types`, not its items or file count. A file on a disconnected drive has no items and no path, so M1.1 must report it as a file that cannot be read, not as an empty clipboard.
- Pastes can overlap, so M1.2 must ignore new ones during a read.
- On macOS, read file URLs on the main thread and resolve each with `filePathURL`. This gave the right paths from Finder as well as from private pasteboards. macOS never asked. This has not been tried where macOS restricts the clipboard, and the project owner has accepted that risk.
- For M2 on macOS, TIFF has to be handled, by decoding it or by using the webview's PNG file. Neither has been tried.
- On Windows, automatic checks read whole `CF_HDROP` paths in order, and the page's rule fits simple files, text and images. By hand, 13 real key presses with files from Explorer each gave one `paste` and one read, with only `Files` as the type. Their names were not typed in fields, even with blocking off. Explorer can give a long path in its short form, so M1.1 must try to expand it, or volunteers could see names like `LONGPA~1.TXT`. The first paste soon after launch worked without a click, in one launch. Pasting an online-only OneDrive file did not leave it downloaded. A file on a network drive that the tester was asked to disconnect still gave its path, so M1.3 must check each file. With a stuck app, the tester reported that scrolling and changing pages were fine. With a locked clipboard, they reported that it did not freeze.
- On Windows, a stuck app blocked reads for 30 s. M1 needs its own time limit, one read at a time, and an error when `CF_HDROP` is listed but cannot be read. The clipboard lock does not prevent overlapping reads. The agreed plan is in M0.2.
- On Windows, **paste did nothing after the window was restored from the taskbar**, because its frame had the keyboard, not the page. Giving it to the main webview fixed both restores in the probe. The installed app ignored `/` in the same way, so this was not only about paste. It was fixed and released separately in 2.17.2, before M1.
- On Windows, M1 must open the clipboard with a window of its own. Opening it with no window can get past another program's lock and end it.
- On Windows, a locked clipboard and the stuck app check gave the page only `text/uri-list`, so the rule would miss the paste. A copied link gave only `text/plain`. The agreed plan is in M0.2.
- **How M1 starts and reads on Windows:** start from `paste`, never `keydown`. Read `CF_HDROP` with `DragQueryFileW` on one worker thread, with the clipboard opened by a window of its own. Allow one read at a time, with a time limit. Try `GetLongPathNameW` on each path, and show an error if files are listed but cannot be read. The window, the time limit, the long names and the `text/uri-list` check are agreed, but not built or tried.
- For M2 on Windows, reading a DIB can use hundreds of MB before its size is known. No way to limit that has been found. A screenshot and a browser image also offered a PNG, which should be read first, because the browser's DIB was only 24-bit. Photoshop offered no PNG, and only 24-bit DIBs, so its transparency may be lost. Photos gave the file's path.

The breakdown on `main` is updated to match for M1. M2's image decisions wait for the rest of M0.3.
