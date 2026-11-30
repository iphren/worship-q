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
- [ ] **Still open for launch focus.** On Windows, check the first Ctrl+V before any click: both fixes are only for macOS. Released apps cannot add pasted files yet, so the first paste in a packaged build is part of M1's walkthrough.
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
- [x] **The order is not alphabetical.** Seven items arrived as `transparent image.png`, the long-named folder, `诗歌 幻灯片.pptx`, `a first.pdf`, `a folder`, `big video.mp4`, `z last.txt`. All 6 pastes gave the same order, and the page's item types matched it. It was one copy, so this does not show how Finder chooses the order. The check dialog needs to show the order clearly.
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

- Listen for the webview's `paste` event, not the shortcut or the menu. On macOS, all 65 pastes by hand that reached the page fit this. On macOS, the webview must have the keyboard first. Windows still has to confirm it. `beforepaste` is not needed.
- On macOS, M1 needs the webview to have the keyboard from launch. Giving it the keyboard in `setup` fixed this in the automatic checks and for the first Cmd+V by hand. The fix (`206922b`) was released in 2.17.0, separately from M1. The same fix for the slideshow (`339d9fa`) was released in 2.17.1. What has the keyboard first on Windows is not known.
- A paste in a text field also gives the event. C2 now opens the check dialog for copied files there too, and stops their names being typed. The decision is made during the event, from the page's types. Blocking the names works on macOS. Text from Office apps goes in as usual there, even with `Files` beside it. Windows still has to be checked.
- Decide from the page's `types`, not its items or file count. A file on a disconnected drive has no items and no path, so M1.1 must report it as a file that cannot be read, not as an empty clipboard.
- Pastes can overlap, so M1.2 must ignore new ones during a read.
- On macOS, read file URLs on the main thread and resolve each with `filePathURL`. This gave the right paths from Finder as well as from private pasteboards. macOS never asked. This has not been tried where macOS restricts the clipboard, and the project owner has accepted that risk.
- For M2 on macOS, TIFF has to be handled, by decoding it or by using the webview's PNG file. Neither has been tried.
- On Windows, nothing is confirmed beyond the code compiling.

Once the open checks are done, the decisions and tasks in the breakdown are updated to match.
