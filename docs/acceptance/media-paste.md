# Pasting Media — Acceptance record

**Date:** started 4 December 2026, for M1 (copied files), and 8 December 2026 for M2 (copied images). Open.  
**Source:** [Pasting Media Task Breakdown](../media-paste-task-breakdown.md), §4.3.

Results by hand are the project owner's reports, case by case as the steps asked, with what was seen only as they described it, from a development build on a Mac unless a row
says otherwise. The project owner has no Windows PC until 14 December 2026, so every
Windows case waits; the breakdown's **Left for Windows** lists them with the Windows parts of
M1.1–M1.3. No packaged build has been tried yet. M1.7 is done only when each row below passes
or is fixed, and this record says what was not tested.

## Tasks

| Task | Status | Evidence |
| --- | --- | --- |
| M1.1 clipboard reader | Merged (#67) | Rust tests on both systems; by hand from the developer tools on both (see the breakdown) |
| M1.2 paste listener | Built, not merged | 33 unit tests. Mac, by hand: copied files typed nothing in a field or on the page; text and Excel cells pasted as usual |
| M1.3 preparing the list | Built, not merged | Unit tests and Mac Rust tests pass. The Windows code type-checks and passes Clippy from the Mac; **its Windows tests have not run** |
| M1.4 check dialog | Built, not merged | Unit tests for the counts, the label and when **Add** is enabled |
| M1.5 Add | Built, not merged | Unit tests for §4.2 |
| M1.6 pages | Built, not merged | Mac, by hand: the dialog opens and adds on the calendar, on Present and in the library; nothing happens in viewer mode. A first try found the dialog missing on run sheets, fixed in `3a30bb5` |
| M1.7 guides and walkthrough | Guides updated in all three languages; walkthrough open | Below |

## Walkthrough (§4.3)

| Case | Mac | Windows |
| --- | --- | --- |
| Cmd/Ctrl+V on the calendar, Present and Library pages | Passed in a development build | Not tried |
| **Edit → Paste** (macOS) | Passed, 8 December | — |
| First paste soon after launch | Passed without a click, 8 December | Not tried |
| Restore from the taskbar and Alt+Tab, then paste without clicking | — | Not tried |
| Locked clipboard and a stuck program, in and outside fields | — | Not tried |
| Links from several browsers in and outside fields | Not tried | Not tried |
| A path over 260 characters shows its full name and uploads | — | Not tried |
| Copied files in search and other fields: dialog opens, field unchanged | Search passed, 8 December | Not tried |
| Fields in an open dialog, viewer, read-only run sheet, page with no files | A song's lyrics and title while it was being edited, and a viewer: nothing typed or added. Read-only run sheet not tried | Not tried |
| Text, Excel cells and Word text with a picture go in as usual | Passed in lyrics, 8 December | Not tried |
| A screenshot adds nothing and shows no message | Passed, 8 December, before M2. From M2 a screenshot opens the dialog: see §4.4 | — |
| iCloud and OneDrive files that are only online | iCloud passed: no freeze. Whether it stayed online-only was as the tester saw it; OneDrive not tried | Not tried |
| Network drive disconnected at each step, and a slow connection | SMB disconnected before pasting, and while the dialog was open before **Add**: passed. During the upload and a slow connection not tried | Not tried |
| macOS set to block clipboard access | Not tried: no such Mac found in M0 | — |
| Local and network files together, drive disconnected | Not tried | Not tried |
| One, several, refused and many files; long names that differ at the end | Many files, refused kinds and long names looked right in the library | Not tried |
| Lyrics, a deck and a playing video on screen: nothing shown changes | Passed, 8 December | Not tried |
| Close with Space, Enter (held too), Escape and Cancel in Live: nothing added, no slide change | Passed, Enter held down included, 8 December | Not tried |
| Live date changed while the dialog is open | Passed: files went to the dialog's date, 8 December | Not tried |
| Adding as a follower | Not tried | Not tried |
| Library: Cancel keeps the tab, Add opens Media | Reported working | Not tried |
| Network off, with and without a church server | Not tried | Not tried |
| Three languages at the narrowest window, and a screen reader | Three languages at the narrowest window passed, 8 December. Screen reader not tried | Not tried |
| A packaged build | Not tried | Not tried |

## M2 tasks

M2 started on 8 December 2026, before M1's remaining cases, at the project owner's request: the
whole feature is to be tried on Windows from 14 December 2026, then merged as one pull request.
The image choices M0.3 left open are proposed in the breakdown, under **Starting M2**.

| Task | Status | Evidence |
| --- | --- | --- |
| M2.1 reading and saving images | Built, not merged | Rust tests and Mac tests on private pasteboards pass. The Windows code type-checks and passes Clippy from the Mac; **its Windows tests have not run** |
| M2.2 the chosen name | Built, not merged | Unit tests for the names in the breakdown, **Try again**, and files added by their path |
| M2.3 thumbnail, name and paste rule | Built, not merged | Unit tests for images with and without text or HTML, in and outside fields, errors, late results and when **Add image** is enabled |
| M2.4 removing temporary PNGs | Built, not merged | Unit tests for every ending; Rust tests for what may be deleted and startup |
| M2.5 guides and walkthrough | Guides updated in all three languages; Mac walkthrough passed on 13 December, after two changes | Below |

## Walkthrough (§4.4)

| Case | Mac | Windows |
| --- | --- | --- |
| A screenshot (⌘⇧4 to the clipboard; Win+Shift+S and Print Screen) | Passed, 13 December | Not tried |
| An image from a browser, with HTML beside it | Passed outside fields, 13 December | Not tried |
| An image from an image editor, with and without transparency | Passed with transparency, from Preview or an editor, 13 December | Not tried |
| An image from Photos, which may be a file | Not tried | Not tried |
| Files and an image copied together: the files are added | A file from Finder gave the files list, 13 December | Not tried |
| In a text field: a screenshot and a browser image open the dialog; Excel cells paste as text | Passed, 13 December, after a browser image first did nothing in a field and the rule was changed | Not tried |
| Outside fields: an image with text or HTML opens the dialog | Passed, 13 December | Not tried |
| The thumbnail matches; the name changes the title and **Download original**'s name | Passed, a name with `/`, `:` and `.png` included, 13 December | Not tried |
| Cancel has the focus; typing in **Name** moves no slide; an empty name disables **Add image** | Passed, 13 December | Not tried |
| The dialog opens at once for a large image, saying it is reading it; Cancel while it reads | Passed with an 81-megapixel image, Cancel while reading included, 13 December | Not tried |
| Over the byte limit, over 100 megapixels, and damaged: a message, no freeze | Over 100 megapixels passed with a 144-megapixel test image, 13 December. Over the byte limit and damaged not tried | Not tried |
| Cancel, finished, cancelled, failed then **Try again**, failed then **Dismiss**: the PNG kept or removed as M2.4 says | Passed, 13 December | Not tried |
| Quit or switch workspace with a failed upload: its PNG is removed on reopening, other workspaces' are left | Quitting passed, 13 December; switching workspace not tried | Not tried |
| Three languages at the narrowest window | Passed, 13 December | Not tried |

