# Worship Q — Pasting Media Task Breakdown

**Drafted:** 30 November 2026  
**Status:** M0 is in progress on the `media-paste-spike` branch, with its notes. Copied files have been pasted and read by hand on one Mac, but a few Mac checks and everything on Windows are still to do, so M1 has not started. The project owner asked for the check before anything is added (C3), and for copied files to be added even when pasted in a text field (C2). The other decisions are proposed.  
**Source:** the project owner's request of 30 November 2026, the [Media Uploads Plan](media-uploads-plan.md) (decisions U1–U30), and the code at version 2.16.0. There is no separate plan; the decisions are in §2.

## 1. How to read this

Media is added today by dropping files or with **Add media…**. This feature adds pasting: copy files in Finder or Explorer, paste them into Worship Q, check the list, and add them. It suits a full-screen window, where there is nowhere to drag from. A second step does the same for a screenshot or a copied image, which today must be saved as a file first.

Dropped and chosen files already reach one queue as file paths (`cloud.addMedia(paths, target)`). Pasted files use the same queue, with its checks, progress, HEIC conversion (U25) and storing uploads once (U28). Nothing changes on the server or in the protocol. The new parts are reading the clipboard and the check dialog.

Task identifiers are `M<milestone>.<n>`; a task lists the tasks it needs first. Sizes are S, M and L as in the phase plans. Pure logic gets unit tests in `apps/desktop`, and the native core's file handling gets Rust tests. The system clipboard and the interface are covered by the walkthroughs (M1.7, M2.5). M1 can be released without M2.

### Where things live today

| Concern | Location |
| --- | --- |
| Adding files to a run sheet, in the calendar and in Live: `addMedia`, `useFileDrop`, the **Add media…** button | `apps/desktop/src/components/RunSheetEditor.tsx` |
| Dropping on the library, which opens the Media tab | `apps/desktop/src/pages/SongsPage.tsx` |
| Asking the server what it takes, then queueing | `addMedia` and `mediaOffer` in `apps/desktop/src/app/cloud.ts` |
| The upload queue: targets, **Try again**, **Dismiss**, removing HEIC conversions | `apps/desktop/src/app/uploads.ts` |
| File kinds, formats and limits: `mediaKindOf`, `offerProblem`, `sizeProblem` | `apps/desktop/src/app/media.ts` |
| Why media cannot be added now (`useMediaBlocked`), and the message naming refused files | `apps/desktop/src/components/UploadProgress.tsx` |
| Dialogs, including `focusCancel`; an open one is marked `data-dialog` | `apps/desktop/src/components/Dialog.tsx` |
| Live's keys, ignored while typing (`isTyping`) or while a dialog is open | `apps/desktop/src/pages/PresentPage.tsx` |
| Native file commands: `file_size`, `convert_heic`, `remove_converted` | `apps/desktop/src-tauri/src/media.rs`, registered in `lib.rs`, bindings in `apps/desktop/src/platform/native.ts` |
| A workspace's own folders, deleted with it (`FIRST_DIRS`) | `apps/desktop/src-tauri/src/workspaces.rs` |
| Interface strings, in three languages | `packages/i18n/src/en`, `zh-hans`, `zh-hant` (`desktop.ts`), and `translated.json` |

## 2. Decisions

| # | Decision |
| --- | --- |
| C1 | **Where pasted files go.** On an editable run sheet, in the calendar or in Live, they go to the end in clipboard order, as with **Add media…** (U17). A paste has no drop point, and the item highlighted in Live is not used as one. In the library they go to the library only, and **Add** opens the Media tab; **Cancel** leaves the tab as it was. On other pages, nothing is added. Adding media never changes what is on screen. |
| C2 | **What is copied decides what a paste does, not where the cursor is.** Copied files pasted anywhere on a page that can take them, text fields and the song search included, open the check dialog. Their names are never typed in the main window. While any dialog is open, for viewers, on a read-only run sheet or on a page with nowhere to add files, nothing is added and no names are typed. **Text in a field still pastes as usual**, with or without an image beside it, as some apps copy both. The page must cancel the paste during its event, before the native core can answer, so it goes by the types it is given: `Files`, with neither `text/plain` nor `text/html`. It must not go by the items or the number of files: on macOS, a file copied from a drive that has since disconnected gives `Files` with none of either. M0 must confirm this on both platforms. A clipboard with no files (or, from M2, no image) does nothing else and shows no message, unless macOS is set to block access (C8). A copied image may look the same to the page as copied files. In M1 its paste is cancelled too, and adds nothing. Pasting text, lyrics or web addresses to make items is out of scope. |
| C3 | **Every paste is checked first.** The clipboard cannot be seen, so a dialog always shows what would be added, even for one file. Nothing is queued, sent or added to the library or a run sheet before **Add**. Drops and **Add media…** keep working without it, because their files have just been chosen. |
| C4 | **What the dialog shows.** The title names where the files will go: a run sheet's date, or the library. Each file has its kind's icon, full name and size, in the order it will be added. Long names wrap, because their ends often tell versions apart; button labels never wrap. A long list scrolls while the buttons stay in view. There are no checkboxes or reordering: cancel and copy again, or move the items afterwards. |
| C5 | **Files that cannot be added** stay in the list, greyed, with the reason: for example a folder, a file that is gone or empty, an unsupported kind, a kind the server does not take, a file over the limit, or HEIC on Windows. **Files that cannot be read at all**, for example from a drive that has disconnected, may have no name or path. If some of the copied files can be read, the dialog says how many could not. If none can, no dialog opens, and the page says that the files could not be read and suggests **Add media…**. The button counts only the files that can be added ("Add 2 files") and is disabled when there are none. Opening the dialog does not convert HEIC photos or load videos in a player. The queue still makes all its own checks, so a listed file can fail later, for example a video this computer cannot play or a HEIC photo whose JPEG is over the limit. |
| C6 | **Cancel has the focus when the dialog opens**, even when **Add** is disabled. Space and Enter are presentation keys in Live, so pressing either out of habit closes the dialog and adds nothing. Escape closes it too. Live's keys do not work while it is open, as with any dialog, and the key press that closes it must not also change the slide. |
| C7 | **What was checked is what is added.** The dialog keeps its list of paths and its destination, including the workspace and the run sheet's date. **Add** does not read the clipboard again, and another paste of files while the dialog is open adds nothing (C2). If the live date changes, the files never go to the new date instead. **Add** asks the server again what it takes. If the original run sheet can no longer be edited, or media can no longer be added, the dialog stays open with the reason and queues nothing. If files have changed so that some can no longer be added, the dialog updates its list and waits for another **Add**. **Add** works only once, however often it is pressed. Once queued, files follow the queue's existing rules. |
| C8 | **The native core reads file paths**, not file contents, so a large video is never loaded into the webview. The page looks only at the types in the paste event (C2). The native core reads the clipboard only after a paste by the operator, never in the background, and only for the main window. Clipboard contents and paths are not logged. **On macOS 15.4 and later, the user can block the app's access to the clipboard**, and a read may then find nothing. If a paste matches C2's rule for copied files, but the native core finds no file entries and the access setting is "always deny", the page says that macOS is blocking access to the clipboard, and suggests **Add media…**. A screenshot can look the same to the page, so it can show this message too. Nothing else changes: files that can be read are still offered. The setting is checked only after a paste, and not on earlier versions of macOS or on Windows. It does not show that someone refused a single prompt. On 30 November 2026 the project owner accepted the risk that macOS asks or refuses, so M1 does not wait for a Mac that restricts the clipboard. |
| C9 | **Copied images (M2).** When the clipboard has both files and image data, the files are used: the image may be only an icon or a preview. If there are no files, the first image is saved as a temporary PNG and shown as a thumbnail with a suggested name, such as "Pasted image 2026-11-30 10.42", which can be changed before adding. The name becomes the item's title and the name kept for **Download original** (U18), with `.png` added. In a text field, an image pastes as usual if it has text or HTML beside it, and otherwise opens the dialog. Outside fields, it opens the dialog either way. Image size limits (U1) and the 100 megapixel limit (U13) apply. |
| C10 | **Desktop only.** Phones, tablets and the browser remote are not changed. |

## 3. Tasks by milestone

### M0 — Spike (S)

Throwaway code on a branch that is not merged, tried on real Macs and Windows PCs. Ends in `docs/spikes/media-paste.md`.

| # | Task | Done when |
| --- | --- | --- |
| M0.1 | Paste events with nothing, a button and a text field focused: Cmd/Ctrl+V on both platforms, and **Edit → Paste** on macOS. Check on the calendar, Present and Library pages, and after clicking empty space. In a text field, cancel the paste when its types match C2's rule. Try copied files, plain text, cells from Excel, and text with a picture from Word or a similar app | It is known which event each case gives, and one way to start is chosen that never reads the clipboard twice for one paste. If the menu does not work without a focused field, the notes say how it will be handled without breaking ordinary paste. On both platforms, the rule stops file names being typed, and text still pastes as usual, or a rule that does both is chosen |
| M0.2 | Read the paths of copied files: `NSPasteboard` file URLs on macOS (on the main thread if needed), and `CF_HDROP` on Windows. Try one file, several files and a folder; names in Chinese and with spaces; long Windows paths; iCloud and OneDrive files that are not downloaded; a network drive; and a clipboard another app has locked | The paths and their order are recorded, along with the APIs, crate features and threading rules. Reading never loads a file's contents. Slow or locked cases have a plan that does not freeze the window |
| M0.3 | See what a screenshot, an image copied from a browser, and an image copied from Photos or an image editor put on the clipboard, on each platform, including transparency and any file or text alongside | The image formats to read for C9, how to limit memory use before decoding, and any extra crate are recorded. If this needs more work, M2 waits and M1 goes ahead |

**Exit:** the notes choose how paste starts, how copied files are told from text, and how files are read, on both platforms. If any of these fails on a platform, M1 is reconsidered before any product code is written.

### M1 — Copied files (M)

| # | Task | Where | Needs | Tests | Done when |
| --- | --- | --- | --- | --- | --- |
| M1.1 | A native command that returns the clipboard's file paths in order, and how many file entries have no path. With no file entries, it returns an empty list and 0. Entries with no path are never dropped without being counted. It refuses any window but `main`. A locked clipboard, and a clipboard where no file entry can be read, are each their own error, so a screenshot is not mistaken for either. On macOS, when there are no file entries, check `accessBehavior` if the system has it, and report "always deny" as a separate result. Other systems return `unsupported`. Add its binding and the crate features from M0.2 | new `src-tauri/src/clipboard.rs`, `lib.rs`, `Cargo.toml`, `platform/native.ts` | M0.2 | Rust: path decoding, with spaces, Chinese names and several files in order; an empty list and 0 for text and for images; some and all file entries with no path; each access setting, and a system without one, with and without file entries: only "always deny" with no file entries is reported as blocked; windows other than `main` refused. Tests do not change the developer's clipboard | C8 |
| M1.2 | `useMediaPaste`, used once for the whole main window. Pages register where files would go, so names are stopped on pages that cannot take files too. A pure function checks the event's types (C2), and another decides whether files can be added now. Cancel a paste of files during the event, before anything asynchronous, even if nothing will be added. Outside text fields, also read the clipboard when a paste has `Files` with text or HTML. Do not skip text fields for copied files. Take the destination before reading the clipboard, and drop the result if the page, workspace or destination has changed, or a dialog has opened. While one paste is being read, cancel another paste of files without reading it, and leave text alone. Pass on blocked access only when the paste matches C2's rule, not for `Files` with text or HTML | new `lib/mediaPaste.ts`, `App.tsx` | M0.1, M1.1 | Unit: the type lists recorded in M0, text with an image, no types, and `Files` with no items and 0 files; files in text fields and editable content; names stopped but nothing read with a dialog open, for viewers, on read-only run sheets and on other pages; text pasted as usual in each; `Files` with text outside fields; blocked access with and without a match for C2's rule; repeated pastes; a late result after the destination changes or a dialog opens; a page's destination removed when it closes | One paste gives at most one read and one dialog. Names of copied files are never typed, and text in fields pastes as usual (C1, C2) |
| M1.3 | Prepare the list: each file's kind, size and any reason it cannot be added. Reuse the queue's rules instead of copying them, asking the server what it takes as `addMedia` does. Before HEIC conversion, do not apply the image limit to the HEIC file: the queue checks the JPEG. Check files without blocking the window, and stop waiting after a set time if a drive is slow or disconnected: that file is listed as one that cannot be read. A check that is still stuck must not start more checks or hold up Cancel | new `app/mediaReview.ts`, with shared helpers from `uploads.ts` and `cloud.ts` as needed; `media.rs` if its file check can block | M1.1 | Unit: §4.1 | Every row in C5 can be shown without sending, converting or playing a file |
| M1.4 | The check dialog. `ConfirmDialog` gains a way to disable its confirm button, or the dialog uses `Dialog` directly. Include a checking state and errors; if files cannot be prepared, the reason shows and **Add** stays disabled. Say how many copied files could not be read (C5). Add strings in all three languages, with singular and plural forms where needed | new `components/MediaPasteDialog.tsx`, `Dialog.tsx`, `packages/i18n` | M1.3 | Unit: the count of files to add, the count of files that could not be read, and whether **Add** is enabled; existing translation checks pass. Manual: focus, screen reader names and reasons, long names, long lists and all three languages at the narrowest window | C3–C6 |
| M1.5 | **Add**, once: check the destination, whether media is blocked, and the files again (C7), then queue the accepted paths without reading the clipboard. Make the final destination check after the server answers and immediately before queueing, so waiting for the server cannot let a date or workspace change through | `MediaPasteDialog.tsx`, `cloud.ts`, `mediaReview.ts` | M1.3, M1.4 | Unit: §4.2 | What was checked goes to the original destination, or nothing is queued |
| M1.6 | Connect the run sheet editor in the calendar and Live, and the library. On Live, a follower's items reach the coordinator through the existing edit commands. Each page registers its destination with M1.2's listener. Reading errors show in the page's existing message area, and when no file entry can be read, the message suggests **Add media…**. So does the message for blocked access (C8). Add these messages in all three languages | `RunSheetEditor.tsx`, `SongsPage.tsx`, `packages/i18n` | M1.2, M1.5 | Unit: each page gives the right destination, and cancelling on the library does not change its tab | C1 on every page; existing drops and **Add media…** behave as before |
| M1.7 | Update the volunteer guide in all three languages, without Chinese in the English guide. Walk through §4.3 on macOS and Windows, with and without a church server, in Live as coordinator and follower | `docs/volunteer-guide.md`, `docs/zh-hans/volunteer-guide.md`, `docs/zh-hant/volunteer-guide.md`, new `docs/acceptance/media-paste.md` | M1.6 | Manual: §4.3 | Each case passes or is fixed, and the record says what was not tested |

**Milestone done:** a volunteer can copy files, paste them, check their names, and add them to the intended run sheet or the library. Cancelling adds nothing, and nothing on screen changes.

### M2 — Screenshots and copied images (M)

Starts only after M1 is accepted and M0.3 has chosen the image formats.

| # | Task | Where | Needs | Tests | Done when |
| --- | --- | --- | --- | --- | --- |
| M2.1 | When there are no files, save the first supported image as a PNG in the workspace's own `pasted` folder, keeping transparency. Check its byte and pixel sizes before allocating memory for the decoded image where the format allows, and stop if a limit is passed. Remove partial files on failure. Add the folder to the first workspace's `FIRST_DIRS` | `clipboard.rs`, `workspaces.rs` | M0.3, M1.1 | Rust: files chosen over images; transparency; damaged and oversized images; partial files removed; the folder deleted with its workspace and no other | C9; the webview is given a path, never the image's bytes |
| M2.2 | Separate the uploaded name from the temporary file's path in the queue. Clean the chosen name, refuse an empty one, and use it for the item's title and the original's name. Existing uploads keep using the name in their path | `uploads.ts`, `cloud.ts`, `mediaReview.ts` | M2.1 | Unit: Chinese names, characters Windows does not allow, reserved names, an empty or very long name, names that already end in `.png`, and **Try again** keeping the chosen name; existing uploads unchanged | The chosen name is used throughout, and never changes where the temporary file is saved |
| M2.3 | Show the thumbnail and the name field. Allow only the saved PNG through the asset protocol. Cancel keeps the focus when the dialog opens, and typing in the field does not trigger Live's keys. Start an image paste by C9's rule | `MediaPasteDialog.tsx`, `mediaPaste.ts`, `packages/i18n` | M2.1, M2.2 | Unit: when the name can be used; images with and without text or HTML beside them, in and outside fields. Manual: thumbnail, focus, typing, all three languages and the narrowest window | The operator can see the image and change its name before adding it (C3, C9) |
| M2.4 | Remove temporary PNGs. The dialog owns the file until **Add**, then the queue does. Delete it on Cancel, if the dialog closes or its page goes away before adding, or if a late result is dropped (M1.2). After adding, delete it when the upload succeeds, is cancelled or is dismissed after failing. Keep it after a failure so **Try again** works. At startup, before paste is available, remove files left in the active workspace's `pasted` folder: the upload queue does not survive a restart or a workspace switch. Allow deletion only of the app's own files inside that folder, without following links, and never delete copied files | `clipboard.rs`, `uploads.ts`, `mediaPaste.ts`, `MediaPasteDialog.tsx`, startup in `lib.rs` | M2.1–M2.3 | Unit: every ending, cancelling while waiting and sending, failure then success, failure then dismissal, and cleanup failure not failing the upload. Rust: only the app's files inside the folder can be deleted, including attempts with `..` and links | No temporary PNG is left once its upload can no longer be retried, apart from a failed cleanup, which startup tries again |
| M2.5 | Update the three volunteer guides and the acceptance record for images. Walk through §4.4 on macOS and Windows | as M1.7 | M2.4 | Manual: §4.4 | Each case passes or is fixed |

**Milestone done:** a screenshot can be pasted, checked, named and added without saving it as a file first, and its temporary file is removed as M2.4 says.

## 4. What the tests and walkthroughs must cover

### 4.1 Preparing the list

`apps/desktop/src/app/mediaReview.test.ts`

- One file, several files in clipboard order, the same name from different folders, and Chinese names.
- Supported and unsupported files together; only unsupported files; a folder; a missing or empty file.
- Files at, just under and just over their limit; a kind the server does not take; a server that does not report limits.
- HEIC on Windows is refused; on macOS it is listed without converting it, even when the HEIC file itself is over the image limit.
- Without a church server, videos are local with no upload limit; images and decks use the public server's limits. If it cannot be reached, the dialog does not promise that an upload will succeed.
- Media blocked (`useMediaBlocked`) and errors while asking the server are shown, not treated as an empty clipboard.
- Some entries with no path: the files that can be read are listed in order, with the number that could not be read.
- A file whose check takes too long, or whose drive disconnects during it, is listed as one that cannot be read. The other files can still be added. Cancel works meanwhile, and a late answer changes nothing.

### 4.2 Adding

`apps/desktop/src/app/mediaReview.test.ts` and `uploads.test.ts`

- **Cancel** and Escape queue nothing.
- Pressing **Add** twice queues each file once, and the clipboard is not read again.
- The clipboard changes while the dialog is open: the files already shown are used.
- The live date or workspace changes while the dialog is open or the server is being asked: nothing goes to the new one.
- Editing is turned off, media becomes blocked, a limit is lowered, or a file is removed before **Add**: C7's result for each.
- If an accepted file disappears after queueing, the queue's existing error and **Try again** apply.
- Dropping and **Add media…** still queue files without the dialog.

### 4.3 Walkthrough: files (M1.7)

- Cmd+V and **Edit → Paste** on macOS, and Ctrl+V on Windows, on the calendar, Live and Library pages, including the first paste soon after launch.
- Paste copied files with the cursor in search and in any other field on each page, with and without text already in it. The dialog opens, and the field does not change after Cancel or **Add**.
- Paste copied files into a field in an open dialog, such as a song's lyrics or title, as a viewer, on a read-only run sheet, and on a page that takes no files. No names are typed and nothing is added. The open dialog and what was typed in it stay as they were.
- Paste plain text, cells from Excel, and text with a picture from Word or a similar app into search, lyrics and title fields. Each goes in as usual and opens no check dialog. In M1, a screenshot adds nothing and, unless macOS is set to block access, shows no message.
- Paste files that are only in iCloud or OneDrive. The check dialog does not download them or freeze. After **Add**, each upload finishes or gives a clear reason.
- Paste a small and a large file from a network drive. Disconnect the drive after copying, while the dialog is checking, before **Add** and during the upload. Try a slow connection too. The window never freezes, no names are typed, and each case gives a clear reason. When no file can be read, no dialog opens, and the message suggests **Add media…**.
- If a Mac can be set to block Worship Q's access to the clipboard, paste copied files, a screenshot and text. Either the files open the check dialog as usual, or the page says that access is blocked and suggests **Add media…**. Text pastes as usual with no message. If no such Mac is found, the record says this was not tested, and it does not hold up M1.
- Copy files from this computer and a network drive together, if the system allows it, then disconnect the drive and paste. The dialog lists the files that can be read, and says how many could not.
- Paste one file, several files, files that cannot be added, and more files than fit in the dialog. Compare long names that differ only at the end.
- Paste while a lyrics song, a slide deck and a playing video are on screen. Opening, cancelling and adding do not change what is shown, its slide or its playback.
- In Live, close the dialog once each with Space, Enter and Escape, and by clicking Cancel. Nothing is added and no slide changes, including when Enter is held down. Live's keys work again afterwards.
- Change the live date while the dialog is open. Nothing is added to the new date.
- Add files as a follower. They land once, at the end, and other desktops and phones see them when ready.
- Cancelling in the library keeps its tab. Adding opens Media and does not change a run sheet.
- With the network off, with a church server, and without one, the dialog or upload gives the right reason. Videos still work without a church server.
- Long lists, button labels and every reason can be read in English, Simplified Chinese and Traditional Chinese at the narrowest window, and by a screen reader.

### 4.4 Walkthrough: images (M2.5)

- A screenshot and images copied from a browser and an image editor, with and without transparency. Files on the clipboard take priority over image data.
- With the cursor in a text field, a screenshot opens the dialog, and text with an image pastes as usual. Outside fields, an image copied with text or HTML opens the dialog.
- The thumbnail matches what was copied. Changing the name changes the item's title and the name **Download original** offers.
- Images over the byte or pixel limit, damaged images and unsupported formats show an error without freezing the app.
- Cancel, a finished upload, a cancelled upload, a failure followed by **Try again**, and a failure followed by **Dismiss** each keep or remove the temporary file as M2.4 says.
- Quit or switch workspace with a failed upload. Reopening that workspace removes its temporary file; other workspaces' files are left alone.

## 5. Out of scope

- Making items from pasted text, lyrics or web addresses.
- Pasting at a chosen place, or after the highlighted item.
- Choosing or reordering files in the dialog.
- Adding the dialog to drops or **Add media…**.
- Copying media out of Worship Q to the clipboard.
- Adding several images from one clipboard, unless they are files.
- Pasting on phones, tablets or the browser remote.
