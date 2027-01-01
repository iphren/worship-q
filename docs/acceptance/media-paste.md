# Pasting Media — Acceptance record

**Date:** started 4 December 2026, for M1 (copied files), and 8 December 2026 for M2 (copied images). Tried on Windows on 1 January 2027. Open: some cases were not tested.  
**Source:** [Pasting Media Task Breakdown](../media-paste-task-breakdown.md), §4.3.

Results by hand are the project owner's reports, case by case as the steps asked, with what was seen only as they described it, from a development build on a Mac unless a row
says otherwise. Every Windows result in the walkthroughs is from 1 January 2027, in a development build on Windows 11. Where
one report covered several steps, such as "35-47 All passed", each of its rows quotes it. No
packaged build has been tried yet, and the rows below say what else was not tested.

## Tasks

| Task | Status | Evidence |
| --- | --- | --- |
| M1.1 clipboard reader | Merged (#67) | Rust tests on both systems; by hand from the developer tools on both (see the breakdown) |
| M1.2 paste listener | Built, not merged | 33 unit tests. Mac, by hand: copied files typed nothing in a field or on the page; text and Excel cells pasted as usual. Windows, by hand: passed, below |
| M1.3 preparing the list | Built, not merged | Unit tests and Mac Rust tests pass. Its Windows tests passed on their first run, 1 January 2027 |
| M1.4 check dialog | Built, not merged | Unit tests for the counts, the label and when **Add** is enabled |
| M1.5 Add | Built, not merged | Unit tests for §4.2 |
| M1.6 pages | Built, not merged | Mac, by hand: the dialog opens and adds on the calendar, on Present and in the library; nothing happens in viewer mode. A first try found the dialog missing on run sheets, fixed in `3a30bb5` |
| M1.7 guides and walkthrough | Guides updated in all three languages; walked through on both systems in development builds, with some cases not tested | Below |

## Walkthrough (§4.3)

| Case | Mac | Windows |
| --- | --- | --- |
| Cmd/Ctrl+V on the calendar, Present and Library pages | Passed in a development build | "All passed", 1 January 2027, in a development build |
| **Edit → Paste** (macOS) | Passed, 8 December | — |
| First paste soon after launch | Passed without a click, 8 December | "All passed", after Alt+Tab and without a click, 1 January 2027 |
| Restore from the taskbar and Alt+Tab, then paste without clicking | — | "All passed", 1 January 2027 |
| Locked clipboard and a stuck program, in and outside fields | — | "All fine", on the calendar and, for the locked one, in the song search, 1 January 2027 |
| Links from several browsers in and outside fields | Not tried | Firefox, Edge and Chrome, in the song search and on the page: "All passed", 1 January 2027. Apps that give only `text/uri-list` not tried |
| A path over 260 characters shows its full name and uploads | — | "All passed", with a path of 272 characters, 1 January 2027 |
| Copied files in search and other fields: dialog opens, field unchanged | Search passed, 8 December | "All passed, tried all search bar", 1 January 2027 |
| Fields in an open dialog, viewer, read-only run sheet, page with no files | A song's lyrics and title while it was being edited, and a viewer: nothing typed or added. Read-only run sheet not tried | "All passed", in a song's title and lyrics while it was being edited, as a viewer, on a read-only run sheet and on the Settings page, 1 January 2027 |
| Text, Excel cells and Word text with a picture go in as usual | Passed in lyrics, 8 December | "All passed", in the song search and in lyrics, 1 January 2027 |
| A screenshot adds nothing and shows no message | Passed, 8 December, before M2. From M2 a screenshot opens the dialog: see §4.4 | — |
| iCloud and OneDrive files that are only online | iCloud passed: no freeze. Whether it stayed online-only was as the tester saw it; OneDrive not tried | OneDrive: "All passed", added after **Free up space**, 1 January 2027 |
| Network drive disconnected at each step, and a slow connection | SMB disconnected before pasting, and while the dialog was open before **Add**: passed. During the upload and a slow connection not tried | Disconnected before pasting, and while the dialog was open before **Add**: "All passed", 1 January 2027. While the dialog was checking, during the upload and a slow connection not tried |
| macOS set to block clipboard access | Not tried: no such Mac found in M0 | — |
| Local and network files together, drive disconnected | Not tried | "All passed", 1 January 2027 |
| Several reads at once while one is stuck | — | "All passed", from the developer tools, 1 January 2027. The step asked for two `busy` and one `locked` or `timed-out` |
| A drive without short names | — | "All passed", 1 January 2027 |
| One, several, refused and many files; long names that differ at the end | Many files, refused kinds and long names looked right in the library | "All passed", with one, three and 30 files, refused kinds and long names, 1 January 2027 |
| Lyrics, a deck and a playing video on screen: nothing shown changes | Passed, 8 December | "All passed", with a deck and a video, 1 January 2027. The slideshow window was first "all white": the development build's web cache was damaged, and it worked once that was cleared |
| Close with Space, Enter (held too), Escape and Cancel in Live: nothing added, no slide change | Passed, Enter held down included, 8 December | "All fine", 1 January 2027 |
| Live date changed while the dialog is open | Passed: files went to the dialog's date, 8 December | "All passed", 1 January 2027 |
| Adding as a follower | Not tried | Not tried |
| Library: Cancel keeps the tab, Add opens Media | Reported working | "All passed", 1 January 2027 |
| Network off, with and without a church server | Not tried | Not tried |
| Three languages at the narrowest window, and a screen reader | Three languages at the narrowest window passed, 8 December. Screen reader not tried | Three languages at the narrowest window: "All passed", 1 January 2027. Screen reader not tried |
| A packaged build | Not tried | Not tried |

## M2 tasks

M2 started on 8 December 2026, before M1's remaining cases, at the project owner's request: the
whole feature is to be tried on Windows from 14 December 2026, then merged as one pull request.
The image choices M0.3 left open are proposed in the breakdown, under **Starting M2**.

| Task | Status | Evidence |
| --- | --- | --- |
| M2.1 reading and saving images | Built, not merged | Rust tests and Mac tests on private pasteboards pass. Its Windows tests passed on their first run, 1 January 2027 |
| M2.2 the chosen name | Built, not merged | Unit tests for the names in the breakdown, **Try again**, and files added by their path |
| M2.3 thumbnail, name and paste rule | Built, not merged | Unit tests for images with and without text or HTML, in and outside fields, errors, late results and when **Add image** is enabled |
| M2.4 removing temporary PNGs | Built, not merged | Unit tests for every ending; Rust tests for what may be deleted and startup |
| M2.5 guides and walkthrough | Guides updated in all three languages; Mac walkthrough passed on 13 December, after two changes; Windows walkthrough passed on 1 January 2027, with some cases not tested | Below |

## Automatic checks on Windows

On 1 January 2027, at `c21f0a3`: type checks, lint and Clippy passed, and so did all 706 desktop unit
tests. Of the Rust library tests, 105 passed, two were ignored and one failed:
`dev_restart::tests::the_supervisor_follows_the_file_the_app_leaves`, which already failed on
Windows before this feature.

## Walkthrough (§4.4)

| Case | Mac | Windows |
| --- | --- | --- |
| A screenshot (⌘⇧4 to the clipboard; Win+Shift+S and Print Screen) | Passed, 13 December | "All passed", with both, 1 January 2027 |
| An image from a browser, with HTML beside it | Passed outside fields, 13 December | "All passed", from Firefox, 1 January 2027 |
| An image from an image editor, with and without transparency | Passed with transparency, from Preview or an editor, 13 December | "All passed. Tried photoshop and photos built-in editor, transparency not kept". A transparent PNG copied from Firefox: "Transparency kept when copied directly". 1 January 2027 |
| An image from Photos, which may be a file | Not tried | "All passed", 1 January 2027. Whether it came as a file or an image was not said |
| Files and an image copied together: the files are added | A file from Finder gave the files list, 13 December | Not tried |
| In a text field: a screenshot and a browser image open the dialog; Excel cells paste as text | Passed, 13 December, after a browser image first did nothing in a field and the rule was changed | A screenshot and a browser image in the song search, and Excel cells as text: "All passed", 1 January 2027 |
| Outside fields: an image with text or HTML opens the dialog | Passed, 13 December | A browser image, with HTML: "All passed", 1 January 2027 |
| The thumbnail matches; the name changes the title and **Download original**'s name | Passed, a name with `/`, `:` and `.png` included, 13 December | "All passed", 1 January 2027 |
| Cancel has the focus; typing in **Name** moves no slide; an empty name disables **Add image** | Passed, 13 December | "All passed", 1 January 2027 |
| The dialog opens at once for a large image, saying it is reading it; Cancel while it reads | Passed with an 81-megapixel image, Cancel while reading included, 13 December | "All passed", with an 81-megapixel image, Cancel while reading included, 1 January 2027. Saving took about 1 s, and the app's memory peaked at about 350 MB, as a script measured |
| Locked clipboard while an image is read | — | "The copy dialog showed for a short while and closed automatically, then a warning showed about clipboard occupied", 1 January 2027. After the lock ended, pasting worked |
| Over the byte limit, over 100 megapixels, and damaged: a message, no freeze | Over 100 megapixels passed with a 144-megapixel test image, 13 December. Over the byte limit and damaged not tried | Over 100 megapixels: "All passed", with a 144-megapixel image, 1 January 2027. Over the byte limit and damaged not tried by hand |
| Cancel, finished, cancelled, failed then **Try again**, failed then **Dismiss**: the PNG kept or removed as M2.4 says | Passed, 13 December | "All passed", 1 January 2027. A script watching the folder saw each PNG removed |
| Quit or switch workspace with a failed upload: its PNG is removed on reopening, other workspaces' are left | Quitting passed, 13 December; switching workspace not tried | Quitting: the PNG was there after quitting and gone after reopening, as a script saw, 1 January 2027. Switching workspace not tried |
| Three languages at the narrowest window | Passed, 13 December | "All passed", 1 January 2027 |

