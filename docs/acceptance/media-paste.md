# Pasting Media — Acceptance record

**Date:** started 4 December 2026, for M1 (copied files). Open.  
**Source:** [Pasting Media Task Breakdown](../media-paste-task-breakdown.md), §4.3.

Results by hand are the project owner's reports, from a development build on a Mac unless a row
says otherwise. The project owner has no Windows PC until about 11 December 2026, so every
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
| **Edit → Paste** (macOS) | Not tried | — |
| First paste soon after launch | Not tried with M1 | Not tried |
| Restore from the taskbar and Alt+Tab, then paste without clicking | — | Not tried |
| Locked clipboard and a stuck program, in and outside fields | — | Not tried |
| Links from several browsers in and outside fields | Not tried | Not tried |
| A path over 260 characters shows its full name and uploads | — | Not tried |
| Copied files in search and other fields: dialog opens, field unchanged | Search tried for M1.2 only, before the dialog | Not tried |
| Fields in an open dialog, viewer, read-only run sheet, page with no files | Viewer tried: nothing happens | Not tried |
| Text, Excel cells and Word text with a picture go in as usual | Text and Excel tried for M1.2 | Not tried |
| A screenshot adds nothing and shows no message | Not tried | Not tried |
| iCloud and OneDrive files that are only online | Not tried | Not tried |
| Network drive disconnected at each step, and a slow connection | Not tried | Not tried |
| macOS set to block clipboard access | Not tried: no such Mac found in M0 | — |
| Local and network files together, drive disconnected | Not tried | Not tried |
| One, several, refused and many files; long names that differ at the end | Many files, refused kinds and long names looked right in the library | Not tried |
| Lyrics, a deck and a playing video on screen: nothing shown changes | Not tried | Not tried |
| Close with Space, Enter (held too), Escape and Cancel in Live: nothing added, no slide change | Reported working; Enter held down not tried | Not tried |
| Live date changed while the dialog is open | Not tried | Not tried |
| Adding as a follower | Not tried | Not tried |
| Library: Cancel keeps the tab, Add opens Media | Reported working | Not tried |
| Network off, with and without a church server | Not tried | Not tried |
| Three languages at the narrowest window, and a screen reader | Not tried | Not tried |
| A packaged build | Not tried | Not tried |
