# Spike: pasting media (M0)

**Status:** in progress, started 30 November 2026 on the `media-paste-spike` branch, which is not to be merged. The automatic checks on a Mac (macOS 27.2.1, Tauri 2.12.3, wry 0.57.0) are done. The checks that need a real key press or copied content on that Mac, and everything on Windows, are still to do. **M0's exit is not met, so M1 should not start.**  
**Source:** [Pasting Media Task Breakdown](../media-paste-task-breakdown.md) M0.

An open box is a check nobody has done. Automatic results are not counted as a real key press.

## The probe

`apps/desktop/src/pasteSpike.ts` adds a green panel to the real app, and `src-tauri/src/paste_spike.rs` reads the clipboard. It records types, counts, sizes and timings, not clipboard text or pixels. Paths are hidden unless they contain `worship-q-paste-fixtures`. `paste-spike.conf.json` gives the probe its own app identifier and port, so it does not open the usual workspace or share its page storage.

From the repository, make the files to copy, then start the probe. The first command prints their folder:

```bash
node apps/desktop/paste-spike-fixtures.mjs
```

```bash
pnpm --filter @worship-q/desktop tauri dev --no-watch --config src-tauri/paste-spike.conf.json
```

The panel names its log file, `paste-spike.log` in the probe's own data folder. Ordinary paste still works, so use the panel's text field, not a song's, for the text field case. On macOS, setting `VITE_PASTE_AUTO=1` makes the probe send itself a key event for Cmd+V and perform **Edit → Paste**. In that mode it makes no native clipboard read, stops the webview from inserting anything, and leaves clipboard types out of its results.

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

### macOS, by hand

- [ ] Copy a test file, start the probe, and press Cmd+V **before clicking in its window**. If nothing happens, click empty space and try again. If a real launch has the same problem, try giving the webview the keyboard when the window opens, and check that this does not take the keyboard from another app or the slideshow.
- [ ] Press Cmd+V and choose **Edit → Paste** on the Calendar, Present and Library pages: after clicking empty space, with the panel's button focused, and with its text field focused. Each paste gives one `paste` line and one `native` line. Check whether Cmd+V gives a `keydown` line.
- [ ] Return to the app from another app with Cmd+Tab, without clicking, and after closing the slideshow. Paste still works, or the case is recorded.

### Windows, by hand

- [ ] Repeat all the macOS checks by hand with Ctrl+V. Windows has no menu bar. Check whether Ctrl+V gives a `keydown`, a `paste`, or both, so one paste never starts two reads.

## M0.2 — File paths

### macOS, private pasteboards (30 November 2026)

A Rust test used private pasteboards, so it did not read or change the clipboard. Run it with `cargo test --lib paste_spike -- --nocapture` in `apps/desktop/src-tauri`.

- [x] **`readObjectsForClasses:options:` with `NSURL` and "file URLs only"** returned seven paths in the order they were written: names with spaces, Chinese, `%`, `#` and `?`; a 4 GB sparse file; a folder; and a file that does not exist. Folders and missing files must therefore be refused when the list is prepared (M1.3).
- [x] **It reads paths, not contents.** The whole read took 6 ms, including the 4 GB file.
- [x] **File references become paths.** `filePathURL` turned one into an ordinary path, starting with `/private/var` instead of `/var`. A web address beside it was left out. Code must not compare paths only as text.
- [x] **An empty pasteboard** gives no paths.
- [x] No crate features need to be added on macOS. The test ran off the main thread, which does not show that AppKit allows it. Use the main thread, where a Tauri command that is not `async` runs.

### macOS, clipboard privacy

The macOS 27.2 SDK (`NSPasteboard.h`) says that an app reading the general pasteboard in code can make macOS ask the user. Access that is both started by the user and related to paste is always allowed, with no question. Private pasteboards always allow access, as the test's access value of 2 ("always allow") shows, so **it says nothing about the real clipboard**. Nor can the simulated key event show what a real one does. C8 needs a separate native read after the webview's `paste` event, so this decides whether the plan works as it stands.

- [ ] First, paste a test file with a real Cmd+V, with **read 6 s after the paste** off, then again with **Edit → Paste**. Record whether macOS asks, whether the paths arrive, and `access` before and after (0 default, 1 ask, 2 always allow, 3 always deny).
- [ ] Only after those, turn on **read 6 s after the paste** and paste again, then click **read without a paste**. They compare a late read and one with no paste. Either may make macOS ask, and the answer may be remembered for the app, so they must come last.
- [ ] If macOS asks, or the paths do not arrive, try reading while `paste:` is being handled, before the page is told. Record how to do that, or reconsider M1.
- [ ] Repeat with a signed build. A development build may be treated as a different app, so its result is not enough.

### macOS, other files

- [ ] Copy several files in Finder, a folder, names in Chinese, and the 300 MB video. Record the order compared with Finder's, and the time.
- [ ] An iCloud or OneDrive file that is not downloaded, and a file on a network drive: record the time, and check that reading the path does not download the file.

### Windows

The probe reads `CF_HDROP` with `DragQueryFileW`. It asks for each path's length first, so paths are not cut at 260 characters. It runs off the main thread and tries to open the clipboard up to 10 times, 20 ms apart. Bounding those tries does not bound `GetClipboardData`, which can wait for the app that owns the content. The `windows` crate needs `Win32_System_DataExchange` and `Win32_System_Memory` for the probe. `Win32_System_Memory` is only for images.

- [x] The code compiles for Windows: `cargo check --target x86_64-pc-windows-gnu`, run on the Mac. **This does not show that it works**; releases also use a different Windows toolchain.
- [ ] Copy one file, several files, a folder, names in Chinese, the 300 MB video and, if Explorer allows it, the long path. Record the paths, their order and the time.
- [ ] A OneDrive file that is not downloaded, and a file on a network drive: as on macOS.
- [ ] Paste while another program holds the clipboard open. The window stays responsive, and the log says it was locked. Try for less and for more than the 200 ms or so the probe waits.
- [ ] Paste content from a slow or stuck app. Decide how M1 stops waiting without freezing the window or starting more reads.

## M0.3 — Images

Nothing here has been tried. The probe looks for images only when there are no file paths. On macOS it reads PNG and TIFF, recording their byte lengths and the size in a PNG's header. Reading copies the encoded image into memory before its length is known, so **the probe does not settle how M2 limits memory use**. On Windows it reads the start of `PNG`, `CF_DIBV5` and `CF_DIB`, which may still make the owning app produce the whole image.

- [ ] On each platform, copy a screenshot, an image from a browser, an image from Photos, and a transparent image from an image editor. Record the formats, their order, the sizes, and any files or text beside them.
- [ ] Choose the formats M2 reads and how it keeps transparency, and whether it needs another crate or crate feature. The app's `image` crate has JPEG only.
- [ ] Find a way to limit memory use before copying and decoding an image on each platform, or record that there is none.

## Findings so far

- Listen for the webview's `paste` event, not the shortcut or the menu. Real key presses and Windows still have to confirm it. `beforepaste` is not needed.
- On macOS, M1 may need to give the webview the keyboard when the window opens. Check a real launch first, and try the fix before choosing it.
- On macOS, read file URLs on the main thread and resolve each with `filePathURL`. This gives the right paths on private pasteboards, but **the clipboard privacy check can still change how M1 reads them**.
- On Windows, nothing is confirmed beyond the code compiling.

Once the open checks are done, the decisions and tasks in the breakdown are updated to match.
