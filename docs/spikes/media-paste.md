# Spike: pasting media (M0)

**Status:** in progress, started 30 November 2026 on the `media-paste-spike` branch, which is not to be merged. The automatic checks on a Mac (macOS 27.2.1, Tauri 2.12.3, wry 0.57.0) are done, and so are two sessions by hand on that Mac. Starting a paste and reading the paths of copied local files both worked, with no question from macOS. Some Mac checks and everything on Windows are still to do. **M0's exit is not met, so M1 should not start.**  
**Source:** [Pasting Media Task Breakdown](../media-paste-task-breakdown.md) M0.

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

The tester was asked to use Cmd+V and **Edit → Paste** for the files, including on the Calendar, Present and Library pages, and reported the session done. A second session covered the checks left over, and the tester reported that all were tried, then said that cloud files were not. Short sessions then covered a OneDrive file, text fields and an iCloud file. The log has 35 pastes: 13, 13, 3, 4 and 2. **It does not record the page, whether a paste came from the shortcut or the menu, or a paste that never reached the page.**

- [x] **Each of the 35 `paste` events had one native read**: 29 immediate and 6 delayed on purpose. All 35 were trusted, 28 with nothing on the page focused (`body`) and 7 in text fields. The first session has 2 pastes of one file, 6 of seven items, 2 of a screenshot, 2 of a browser image and one delayed paste of a file. The 6 match two pastes on each of three pages, but the log cannot confirm that.
- [x] **The page got no `keydown` for any of the 35**, as in the automatic checks. The tester confirmed that the first paste used Cmd+V.
- [x] **The first Cmd+V worked without a click inside the probe**, the tester reported. The probe had been open for over two hours, and the paste came 0.6 s after the app became active. The automatic problem, where `TaoView` had the keyboard, was not seen. This was one launch, and the probe did not record what had the keyboard, so M1's walkthrough must check the first paste soon after launch. Give the webview the keyboard when the window opens only if the problem is seen there. If so, check that this does not take the keyboard from another app or the slideshow.
- [x] **A focused text field also gets the `paste` event**: 4 pastes in the panel's field and 3 in another `input`, with one native read each. A copied file does not make the webview skip the event, so one listener covers text fields too.
- [x] **Pasting copied files in a text field or a search field types their names there**, the tester reported, unless something stops it. The project owner decided on 30 November 2026 that this should not happen: files pasted anywhere, text fields included, should be added to the run sheet or library after the check dialog. C2 now says so. Pastes with text still go into the field as usual.
- [x] **The page can tell copied files from text in time**, in every paste by hand in versions 1 and 2. The page has to cancel the paste during the event, before the native read answers. Every Finder paste gave the page only `Files`, with no text type, even though the pasteboard also had plain text. This includes all 7 in text fields. The screenshot and the third image also gave only `Files`, so the rule cancels those too, which loses nothing in a plain text field. The browser image had HTML, so the rule leaves it alone. Running the rule on every type list in the log gave these results.
- [ ] **Blocking the names, with version 3.** The log has several `start` lines for version 3. Only count what follows the one at 19:54:43 on 30 November 2026, or a later clean start: the live reload before it logged two starts, so its pastes could have been counted twice. Copy two test files and paste once in the panel's field and once in a search field, with **block file names** on. Each gives one `paste`, one `native` with both paths, and a `field` line with `textChanged` false. Then turn it off and paste in the panel's field again: `textChanged` should be true, which shows that the check can see a change. The automatic runs do not show this: they cancelled every paste, but did not check the field and did not use copied files.
- [ ] **Text with other content, with version 3 and blocking on.** Copy plain text, then some cells from Excel, then text with a picture from Word or a similar app. Paste each in the panel's field. Each gives `filePaste` false and the text goes in. If a paste with text gives `filePaste` true, the rule has to change before M1.
- [x] **No paste by hand had a button as its target.** The tester reported trying it, but the log does not record clicks. WebKit on macOS does not normally focus a button when it is clicked, which would leave the target as `body`. The automatic checks focused the button from code and got one event each time. Focusing it with the keyboard was not recorded.
- [x] **Returning to the app, and closing another window.** The tester reported trying both and no failures. The Mac's log shows pastes 0.8 to 1.7 s after the app became active again, but not how it was activated. It also shows a second webview open for 8 s. It does not name it, but it fits the slideshow. A paste reached the main window while it was open, and another 1.7 s after it closed.
- [x] **Reads can overlap and finish out of order.** A paste with the 6 s delay was followed 4 s later by one read immediately, so the second paste's read came first. The delay made this easy to cause, but it shows why M1.2 must ignore pastes while one is being read.

### Windows, by hand

- [ ] Repeat all the macOS checks by hand, done or not, with Ctrl+V. This includes the version 3 checks: record the types the page gets for files copied in Explorer, with blocking on and off. If it does not get `Files`, or gets a text type too, the rule has to change. Windows has no menu bar. Check whether Ctrl+V gives a `keydown`, a `paste`, or both, so one paste never starts two reads.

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
- [x] **All 37 reads worked**: 29 immediate, 6 delayed and 2 with no paste. 30 gave paths and 7 gave image data.
- [x] **`access` was 2 before and after every read, including before the first.** With macOS in that state, the late read and the read without a paste worked too. **These results do not show that macOS would treat a read after `paste` as related to it.**
- [x] **It was not specific to Worship Q.** The header says an app that has never made macOS ask reports 0. A new throwaway app with its own identifier, opened through Launch Services, read only `accessBehavior` from the general pasteboard, not its types or contents. It also got 2. It still got 2 with `EnablePasteboardPrivacyDeveloperPreview` on, first as a launch argument, then saved for that app alone. The app and setting were removed. Why this Mac reports 2 is not known, and no state where macOS would ask was found.
- [x] **The probe was signed**, which earlier notes missed. `scripts/dev-runner.sh` signed it with the Developer ID and the release identifier, `com.worship-q.desktop`, despite the identifier in `paste-spike.conf.json`. It was still not a release build: it was a bare program without the hardened runtime, started from a development tool. macOS may link its clipboard permission to the installed app's, so a remembered answer might affect both.

Still open:

- [ ] Repeat with a packaged, signed release build opened from Finder.
- [ ] Try a Mac that reports 0 or 1 for a new app, if one can be found. Paste immediately with Cmd+V and **Edit → Paste** first. Leave the delayed read and the read without a paste until last, because a remembered answer would affect later results. If macOS asks, or the paths do not arrive, try reading while `paste:` is being handled, before the page is told. Record how to do that, or reconsider M1. If no such Mac is found, **this stays an accepted risk, not a pass**, and the project owner decides whether M1 can start.

Whatever the result, M1 should not stay silent when copied files cannot be read. It should say so, and suggest **Add media…**. **`Files` on the page with no native paths does not show this**: a screenshot gives the same, and in M1 a screenshot should do nothing. The native command has to tell a clipboard with no file entries from one whose file entries cannot be read, for example by checking its formats. If macOS denies access, the formats may be hidden too, so that case has to be tried where access is restricted.

### macOS, other files

By hand, 30 November 2026:

- [x] **Finder gives file references.** All 70 paths logged, repeats included, came from one, so M1 needs `filePathURL`. Each of the 65 in the test folder became an ordinary path under `/Users`, including names with spaces and Chinese, folders and the 300 MB video.
- [x] **Reading paths was quick**: 0.1 to 2.6 ms on the main thread. Copying the video did not slow it down.
- [x] **The long path works on macOS.** The 354-character path came back in full in all 5 reads: 4 after pastes and 1 without.
- [x] **The order is not alphabetical.** Seven items arrived as `transparent image.png`, the long-named folder, `诗歌 幻灯片.pptx`, `a first.pdf`, `a folder`, `big video.mp4`, `z last.txt`. All 6 pastes gave the same order, and the page's item types matched it. It was one copy, so this does not show how Finder chooses the order. The check dialog needs to show the order clearly.
- [x] **The page also sees the files**, with a type for some and no path in the data logged. Folders are included, with an empty type. It can tell that files were pasted, but M1 still needs the native paths. The probe did not read the files' contents through the page.

Still open:

- [ ] Compare the order with Finder's, using different views, sort orders and ways of selecting.
- [x] **OneDrive: pasting did not leave the file downloaded.** The log has 3 pastes of one `.pptx` outside the test folder, with its path hidden. Each gave one path, in 0.2 to 0.7 ms. The tester confirmed that it was cloud-only and was not downloaded.
- [x] **iCloud: pasting did not leave the file downloaded.** The log has 2 pastes of one `.pptx` outside the test folder, with its path hidden. Each gave one path, in 0.2 to 0.3 ms. The tester confirmed that it was cloud-only before the copy and after the pastes.
- [x] **Reading a path is only the first step.** M1.3 checks each file afterwards, and that could still start a download. M1 must test its check dialog with a cloud-only file from each service, and the upload after it.
- [ ] A file on a network drive: record the time. There is no result for one.

### Windows

The probe reads `CF_HDROP` with `DragQueryFileW`. It asks for each path's length first, so paths are not cut at 260 characters. It runs off the main thread and tries to open the clipboard up to 10 times, 20 ms apart. Bounding those tries does not bound `GetClipboardData`, which can wait for the app that owns the content. The `windows` crate needs `Win32_System_DataExchange` and `Win32_System_Memory` for the probe. `Win32_System_Memory` is only for images.

- [x] The code compiles for Windows: `cargo check --target x86_64-pc-windows-gnu`, run on the Mac. **This does not show that it works**; releases also use a different Windows toolchain.
- [ ] Copy one file, several files, a folder, names in Chinese, the 300 MB video and, if Explorer allows it, the long path. Record the paths, their order and the time.
- [ ] A OneDrive file that is not downloaded, and a file on a network drive: as on macOS.
- [ ] Paste while another program holds the clipboard open. The window stays responsive, and the log says it was locked. Try for less and for more than the 200 ms or so the probe waits.
- [ ] Paste content from a slow or stuck app. Decide how M1 stops waiting without freezing the window or starting more reads.

## M0.3 — Images

On macOS, one screenshot, one browser image and one more image have been tried. Nothing has been tried on Windows. The probe looks for images only when there are no file paths. On macOS it reads PNG and TIFF, recording their byte lengths and the size in a PNG's header. Reading copies the encoded image into memory before its length is known, so **the probe does not settle how M2 limits memory use**. On Windows it reads the start of `PNG`, `CF_DIBV5` and `CF_DIB`, which may still make the owning app produce the whole image.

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

Still open:

- [ ] On macOS, record an image from Photos, a transparent image known to be from an image editor, and screenshots taken in other ways. The log cannot match a result to any of these. On Windows, try a screenshot and all three image sources. Record the formats, their order, the sizes, and any files or text beside them.
- [ ] Choose the formats M2 reads and how it keeps transparency, and whether it needs another crate or crate feature. The app's `image` crate has JPEG only.
- [ ] Find a way to limit memory use before copying and decoding an image on each platform, or record that there is none.

## Findings so far

- Listen for the webview's `paste` event, not the shortcut or the menu. On macOS, all 35 pastes by hand fit this, including the first Cmd+V. Windows still has to confirm it. `beforepaste` is not needed.
- On macOS, the first Cmd+V by hand worked without a click, so giving the webview the keyboard when the window opens is not planned. M1's walkthrough checks the first paste soon after launch.
- A paste in a text field also gives the event. C2 now opens the check dialog for copied files there too, and stops their names being typed. The decision is made during the event, from the page's types. Blocking the names by hand, Office content and Windows still have to be checked.
- Pastes can overlap, so M1.2 must ignore new ones during a read.
- On macOS, read file URLs on the main thread and resolve each with `filePathURL`. This gave the right paths from Finder as well as from private pasteboards. macOS never asked, but **this has not been tried where macOS restricts the clipboard**, so M1 may still need to read them another way.
- For M2 on macOS, TIFF has to be handled, by decoding it or by using the webview's PNG file. Neither has been tried.
- On Windows, nothing is confirmed beyond the code compiling.

Once the open checks are done, the decisions and tasks in the breakdown are updated to match.
