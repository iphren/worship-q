# Worship Q — Native Apps Task Breakdown

**Drafted:** 26 November 2026
**Status:** M0 done for Apple devices and Windows discovery, Android's slideshow done (M4.15a) ([spike](spikes/native-apps.md)). M1 done: the router page is live and the desktop's router links are switched off until release. **M2 done** on the `m2-mobile-build` branch for Apple devices: M2.1–M2.18, with the device checks (M2.15) passed on an iPhone and an iPad on 28 November 2026 ([results](spikes/native-apps.md#m2-device-checks-m215)); the Android phone's checks found [problems](spikes/native-apps.md#android-device-checks-m215-m37) to fix (M3.8, M3.11–M3.13), and a church workspace is still to check on it. **M3 done** (§4) for Apple devices and Windows, merged on 30 November 2026 ([iphren/worship-q#64](https://github.com/iphren/worship-q/pull/64)): M3.1–M3.7, with the device checks (M3.7) run on the iPhone, the iPad, the Mac and the Windows PC on 30 November 2026 ([results](spikes/native-apps.md#m3-device-checks-m37)), all six passing, some when repeated after fixes, and the remaining questions closed without further investigation; the Android phone's checks found [problems](spikes/native-apps.md#android-device-checks-m215-m37) to fix (M3.8, M3.11–M3.13), and a church workspace is still to check on it. **M4 and M5** are broken down together (§5, 30 November 2026), with a device check at the end of each; nothing of them is built, and their decisions were agreed by the owner on 1 January 2027, B5 with a change. **M6** is broken down (§7, 30 November 2026) in two parts, the first to start beside M4; nothing of it is built. M7 is to be broken down when M5 is close.
**Source:** the [native apps plan](native-apps-plan.md), the [spike results](spikes/native-apps.md), and the code at version 2.15.0 (protocol version 11); §5 from version 2.17.1.

## 1. How to read this

Task identifiers are `M<milestone>.<n>`; a task lists the tasks it needs first. Sizes are S, M and L as in the plan. Logic gets unit tests, as in earlier phases; the device walkthrough is M7, and each milestone's "done when" is checked on devices at its end.

Android is built and run in the emulator throughout. The checks that need real hardware (Wi-Fi, locked-screen audio, the camera) wait for the test phone, and M2 is not called done on Android until they pass.

### Where things live today

| Concern | Location |
| --- | --- |
| The phone page: connection, approval, grant in browser storage, LAN hints read but unused | `apps/remote/src/connection.ts` (`RemoteConnection`) |
| The phone page's screens: run sheet, slide, video bar, search, Bible, OBS, listening | `apps/remote/src/RemoteApp.tsx`, `Bible.tsx`, `Language.tsx`, `audio.ts` |
| The phone page's words | `packages/i18n` (`@worship-q/i18n/remote`) |
| What a phone sees and sends (`RemoteView`, `RemoteCommand`, `thumbnailVia`) | `packages/protocol/src/wire.ts` |
| The desktop's side of remote control: invitations, approvals, grants, views, thumbnails from the desktop | `packages/remote/src/index.ts` (`RemoteHost`) |
| The coordinator's LAN room, which already accepts phones (`kind: 'remote'`) and runs the relay logic over them | `apps/desktop/src/app/lan.ts` (`LanHost`), `apps/desktop/src-tauri/src/lan.rs` |
| A pinned outgoing LAN connection, which always sends a device token | `lan.rs` (`lan_connect`) |
| Choosing between the LAN and the relay | `apps/desktop/src/app/transport.ts` (`TransportSwitch`) |
| Invitation links and the router | `packages/protocol/src/invitation.ts`, `apps/desktop/src/app/inviteLink.ts` |
| The desktop's start-up, one window per workspace folder | `apps/desktop/src/main.tsx`, `App.tsx`, `app/boot.ts` |
| Spike code (throwaway, on the local `native-apps-spike` branch) | `bonjour.rs`, `Info.ios.plist`, `tauri.mobile.conf.json`, `capabilities/mobile.json` |

### Four facts that shape the tasks

1. **The coordinator already serves phones on the LAN.** `LanHost` hands a connection without a device token to the same relay logic the church server runs, which checks the invitation or grant. What is missing is on the phone's side: a browser cannot accept the coordinator's self-signed certificate. The app can, through `lan_connect`, once it can connect *without* a device token.
2. **The phone page's logic is one class.** `RemoteConnection` holds the approval flow, the grant, reconnection, commands, search, thumbnails and audio signalling over one browser WebSocket. Giving it a pluggable connection lets the page and the app share it, instead of porting it.
3. **Thumbnails from a church server come by HTTP.** With no internet that fails, so a phone on the LAN must get them from the coordinator, as phones of the public server already do (`thumbnailVia: 'host'`). Today that choice is per desktop; it needs to be per phone.
4. **Trust comes only from the invitation and the coordinator.** A phone stores the fingerprints it may connect to. It starts with the invitation's, and the coordinator replaces the list over a trusted connection with its workspace's operator devices (N30). mDNS and remembered addresses only say where to look.

## 2. Decisions for M2

These follow from the plan and the spike. Those marked **P** were proposed here and agreed by the owner on 26 November 2026.

| # | Decision |
| --- | --- |
| A1 | **P.** The shared phone screens move into a new package, `packages/phone`, used by `apps/remote` and the app. The phone page looks and behaves exactly as before. |
| A2 | **P.** `RemoteConnection` moves into `packages/phone` with a connection interface. The phone page gives it the browser WebSocket; the app gives it a switch between a pinned LAN connection and the relay, the LAN preferred, as the desktop's `TransportSwitch` does. |
| A3 | **P.** The coordinator's list of trusted fingerprints (N30) is sent in the phone's view over **both** the LAN and the relay. The relay is the church server, which the phone reaches over normal HTTPS, so its word is as good as the pinned connection's. The plan said the pinned channel only; this lets a phone that has only ever used the relay connect offline next time. |
| A4 | **P.** A remote-control workspace is kept in one small file in the app's data folder, one entry per workspace; its grant is in the keychain under that entry. No database: there is nothing to query. |
| A5 | The phone's name is asked once per device and used for every workspace, as the phone page asks once per browser. |
| A6 | Each entry is matched by the server's host and the workspace's server identifier, or by the permanent identifier `l` (N13, N22). A direct link (N31) is matched by its full server address. |
| A7 | **P.** No custom `worship-q://` scheme in M2. The plan gave the router page an **Open in Worship Q** button using one, but iOS already shows its own banner for this on the router page (seen in M1), and Android opens App Links directly. Revisit if testers ask for it. **Revisited 30 November 2026:** agreed to plan it for M6, before router links are switched on, as a link can open in a browser other than Safari ([plan](native-apps-plan.md#m6--store-release-m)). |
| A8 | The app's mDNS on iOS uses the system's Bonjour (`bonjour.rs` from the spike, made production code); Android keeps `mdns-sd`, to be checked on the test phone. |
| A9 | The app uses Tauri's official barcode scanner plugin for the in-app scanner. |

**Changed while building (26 November 2026):**

- **A2.** The app does not switch between the LAN and the relay on a live connection, as the desktop's `TransportSwitch` does. Each connection attempt tries both at once and keeps the LAN if it answers within 2.5 seconds; when a connection drops, the next attempt chooses again. Nothing is said on any connection before one is chosen, so a first scan never shows as two approval requests. A phone that connected through the relay moves to the LAN only when its connection next drops.
- **M2.8 went further.** The desktop received phones only while it reached the church server, so a coordinator with no internet could not answer phones on the LAN at all. It now receives them either way, and forgets only the relay's phones when the server goes away. Church desktops now download slide thumbnails, as public-server ones did.
- **Thumbnails a desktop lacks (27 November 2026).** On the first iPhone test, every deck showed its slides' text. A desktop sends phones on the LAN thumbnails from its own files, but decks it downloaded before M2.8 have only the full images (1,395 full images and 9 thumbnails on the test Mac). The phone now loads a thumbnail the desktop lacks from the church server, as the phone page does, and shows the text only when that fails too. With no internet that still leaves the text, so M2.16 was added.
- **M2.16** makes the thumbnail in the Rust core (`make_thumbnail`, the `image` crate with JPEG only), fitted within 320 × 240 at quality 75 as the server makes them, and keeps it beside the slide image. It does not download: making it always works when the slide image is there, and it is not there for a deck the desktop cannot present. The making is in the desktop's thumbnail reader, not in `RemoteHost`, so it is tested in Rust only.
- **M2.17, the device's name (27 November 2026).** Added after the first test: the name box, shown on a device's first join, now starts with the device's own name. iOS gives it only with Apple's user-assigned-device-name entitlement, requested with screenshots in `docs/native-apps/device-name/`; until then, the name it gives is the model ("iPhone"), which is left out, so the box stays empty. Once the entitlement is granted, it goes in `worship-q_iOS.entitlements` and the box fills by itself. Android gives the name from its settings. The hint now says the operator sees the name when approving "this device", since it may be a tablet.
- **M2.18, the desktop's live screen on big screens (28 November 2026).** On the iPad the remote control was the phone's screen made big. The plan's tablet line ("run sheet, slide and preview side by side") fits a remote control already, so it was brought forward from M4: a screen at least 1000 × 600 points (an iPad on its side, a big iPad upright, a computer's browser on the phone page) has the desktop's Present page, as close as a remote control allows. The panel on the left has the date, live audio, the run sheet with its move and remove buttons, the search and the Bible button, what is on screen and the controls; on the right are OBS (the live image, the switch button, the outputs and the scenes), every item's slides on one page, side by side as columns while two fit, and a video's controls. A tap on the run sheet scrolls to the item's slides, and the Bible opens over them. There is no **Edit** screen: the run sheet is always there. What a remote control cannot do (new songs, media, pinned items, the date and the output) is left out. The preview shows a slide's image or its text on black, without the background, which a remote control on the venue network does not have. Smaller screens keep the M2.14 layouts.
- **M2.15, carrying on with no internet (28 November 2026).** The device checks found that a desktop following another over the venue network could not carry on when the coordinator quit with no internet: the role badge and the coordinator-lost banner showed only while the church server was connected, and **Carry on here** only asked the server. The badge now always shows for a church's workspace and never on the public server; a follower whose link stays down past the usual silence says the coordinator is lost (D18); and with no server, **Carry on here** makes the desktop coordinator from its latest copy, as the offline rule does (D14). The iPhone then reconnected with no scan; the iPad did only once the internet was back, which is accepted as a rare case.
- **M2.14: tablets use the phone's side-by-side layout.** The phone page already had one for a phone on its side (`land`): slides on the left, controls in a rail on the right. It now applies to any screen in landscape, so a tablet on its side shows the run sheet and controls side by side, and so does the phone page in a wide browser window. Upright, a tablet keeps the column, which the rail squeezed on an iPad mini. Every control is at least 44 points, measured in each screen, upright and on its side; the language and **Edit** buttons keep their size and take taps from a wider area around them. The iOS permission prompts are in English, Simplified and Traditional Chinese (`InfoPlist.strings`); Android's prompts are the system's own.
- **The scanner** runs the camera behind the page (`windowed`), because the plugin's full-screen camera has no way to cancel. The page draws the frame and **Cancel**.
- **Android keychain:** `android-native-keyring-store`, from the maintainers of `keyring`, rather than a Keystore plugin of our own.
- **Android OpenSSL:** the vendored OpenSSL stays (M2.2). reqwest's `rustls` on Android needs Java-side set-up for the system's certificates.

## 3. M2 — The app with remote control (L)

**Done when (from the plan):** a phone on the venue Wi-Fi with no internet moves the slides, sees thumbnails, adds a song and listens; after a restart, the workspace opens from the list without a scan; scanning it again opens it; after the coordinator moves to another desktop with no internet, the phone reconnects with no scan. G15 and G16 closed; criteria 5 and 24 for phones.

### The mobile build

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M2.1 | **Mobile builds of `apps/desktop`.** A mobile Tauri configuration over the desktop's (identifiers, the deep-link plugin for `app.worship-q.com/j`, development team), `Info.ios.plist` (local network, Bonjour service, camera, microphone, audio background mode), the Associated Domains entitlement, and the Android manifest (`ACCESS_LOCAL_NETWORK`, camera, microphone). Desktop-only crates and commands gated off (`cfg(desktop)`): window state, updater, `output.rs`, `overlay.rs`, `obs.rs`. Capabilities split by platform. A check that fails the build if the entitlement is missing. | M | — |
| M2.2 | **Mobile CI.** The check job compiles the Rust core for `aarch64-apple-ios` and `aarch64-linux-android`, so a desktop change cannot break the mobile build unseen. The OpenSSL question from the spike is settled here: `rustls` on Android if it builds cleanly, else the vendored OpenSSL with the NDK tool links. | S | M2.1 |
| M2.3 | **Platform pieces in the Rust core.** `bonjour.rs` for `lan_browse` and `lan_advertise` on iOS (A8); `lan_connect` without a device token, for a phone; the keychain on Android (Keystore) and a mobile keychain service name; restarting the LAN listener and reconnecting when the app returns to the screen. Rust unit tests where the logic is not a platform call. | M | M2.1 |
| M2.4 | **The mobile start-up.** On iOS and Android the app opens the mobile shell (the workspace list) instead of the desktop window; the updater is never called; the page draws under the status bar and home indicator and pads by the safe-area insets. The desktop's start-up is unchanged. | S | M2.1 |

### Shared phone screens and connection

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M2.5 | **`packages/phone` (A1, A2).** Move `RemoteConnection` and the phone screens out of `apps/remote`, behind a `PhoneConnection` interface (open, send, close, events) and a `files(name)` function for server files. `apps/remote` supplies the browser WebSocket and relative file addresses; its tests move with it. No change to the phone page, checked by its tests and a before-and-after look. | M | — |
| M2.6 | **The workspace source.** The interface the screens read and act through: the live run sheet and slide, commands, search, Bible, OBS, listening, thumbnails, and the state of the connection and approval. `RemoteConnection` is its remote implementation. The operator implementation is M4; the screens hide what a remote control cannot do. | M | M2.5 |
| M2.7 | **The app's connection (A2).** A `PhoneConnection` that tries the coordinator on the LAN first (pinned, with no device token), then the relay at the server's `/api/v1/remote`, and switches as `TransportSwitch` does, losing no command. Where it looks on the LAN: the invitation's or remembered addresses, then mDNS for the workspace; it connects only to a fingerprint on the entry's list. Tests for the choice and the switch with fake transports. | L | M2.3, M2.5 |
| M2.8 | **Thumbnails over the LAN.** `RemoteHost` decides `thumbnailVia` per phone: from the coordinator for a phone on the LAN, from the server otherwise, as now. The app reads server files at the server's full address. Tests in `packages/remote`. | S | M2.5 |
| M2.9 | **Trusted fingerprints (N30, A3).** An optional field in `RemoteView` with the fingerprints of the workspace's operator devices the coordinator knows, and their last addresses. The desktop fills it; older phones ignore it; the app replaces the entry's list each time. Protocol and `RemoteHost` tests; no protocol version change. | M | M2.6 |

### The app

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M2.10 | **The workspace list (A4, A6).** The home screen: each workspace with its church or server, the **Remote control** label, and whether it was presenting when last seen; **Scan a QR code**; removing an entry (forgets it, deletes its grant). Entries in the app's data folder, grants in the keychain. Reopens the workspace last used. Tests for the store and matching. | M | M2.3, M2.4 |
| M2.11 | **Opening an invitation (N13).** From a universal link or App Link (`readInvitation`), and from the in-app scanner (A9), which also reads a direct link to a church server's phone page (N31). An entry already on the list opens with no request; one whose access ended asks again; a new one asks for the phone's name the first time (A5) and joins the list on approval. `readDirectLink` beside `readInvitation`, with tests. | M | M2.10 |
| M2.12 | **Remote control in the app.** The shared screens over the app's connection, with the approval steps (name, **Waiting for approval** with the four-digit code, denied, revoked) and the grant kept in the keychain (G16). Leaving a workspace closes its connection, so gestures never reach another (criterion 23). | M | M2.6, M2.7, M2.11 |
| M2.13 | **Listening with the screen locked.** The phone page's listening over the app's connection, with the audio background mode on iOS; on Android, whatever keeps the web view playing with the screen off, decided on the test phone. Says when the system interrupts it. | M | M2.12 |
| M2.14 | **Phone and tablet layouts.** Touch targets of at least 44 points, no hover-only controls, the tablet showing run sheet and slide side by side. In English, Simplified and Traditional Chinese. | M | M2.12 |
| M2.16 | **Thumbnails the desktop lacks.** When a phone on the LAN asks for a thumbnail the desktop does not have, the desktop makes it from the slide's full image, which it always has for a deck in the run sheet, and keeps it; a deck downloaded before M2.8 then shows its pictures with no internet. The same size and quality as the server's thumbnails. Rust tests for the name check and the resize. | S | M2.8 |
| M2.17 | **The device's name in the name box.** `device_name` reads it from UIKit or Android's settings; the box offers it, editable, and typing first wins. Empty on iOS until Apple grants the entitlement, and in a browser. | S | M2.12 |
| M2.18 | **The desktop's live screen on big screens** (at least 1000 × 600 points): the desktop's Present page with what a remote control can do. On the left the date, live audio, the run sheet edited in place, the search, the Bible button, a preview of what is on screen and the controls; on the right OBS, every item's slides on one page and a video's controls. Smaller screens as in M2.14. | M | M2.14 |

### Checks

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M2.15 | **The "done when" on devices**, recorded in the spike results: on an iPhone and an iPad, and on the Android phone when it arrives. The venue Wi-Fi with no internet: slides, thumbnails, adding a song, listening locked; restart; a second scan; the coordinator moving to another desktop. | S | all |

**On devices so far (27 November 2026, iPhone 13 Pro Max, iOS 27.2.1, against the first church's server and a desktop from this branch):** scanning the Remote control QR code with the in-app scanner added the workspace, the name prompt and approval worked, and the app reached the desktop on the LAN. Slides moved both ways. Thumbnails were missing until the fix above. Listening kept playing with the screen locked (M2.13).

### Order

M2.1 → M2.2, M2.3, M2.4 in parallel. M2.5 and M2.6 can start at once, beside the build work, because they change only TypeScript. M2.7 needs both lines. M2.8 and M2.9 are independent of the app and can land on their own. Then M2.10 → M2.11 → M2.12 → M2.13, M2.14, M2.16, M2.17, M2.18, and M2.15 last.

Each task, or a few small ones together, is a pull request. The desktop and the phone page keep working after every one.

## 4. M3 — Desktop: venue network in local mode (M)

**Done when (from the plan):** M2's checks pass against a computer with no church server, a computer with no internet invites a phone with the app, and after the public server forgets the workspace, a scan reopens the same list entry with no new approval. A Windows computer first allowed on a Public network, then moved to a Private one, shows the warning, and after the button a phone connects to it.

### Where things stand

1. **A local workspace's phones come only through the public server.** Its live link starts only once it has joined the public server (`startPublic` in `cloud.ts`), which needs the internet, and it runs without the LAN: `startPublic` clears the LAN status and `wireLive` makes no `LanHost` for a public workspace. A local workspace with no internet has no live link and no phones.
2. **Its identifiers come from the public server.** The workspace's server identifier and the computer's device identifier are both given by the public server, and both are new after it forgets the workspace (S4, 90 days unseen). The workspace record's own identifier is random and made on the computer when the workspace is created (`ensureWorkspace`), so existing local workspaces already have one that never changes.
3. **The QR code needs the relay.** The Remote control dialog shows "offline" unless the relay is connected, and `remoteLink` needs a server and a server identifier. The invitation format already has `l` for the permanent identifier (M1), and the app reads it and matches list entries by it (M2.12).
4. **The coordinator checks invitations and grants itself** (`RemoteHost`), so approving a phone needs no server once the phone can reach the coordinator. A church workspace's grants reach the server with the live backup (D25).
5. **The app looks for a local workspace by its public-server identifier.** `RemoteWorkspace.tsx` browses with `entry.workspace`, and a new invitation for a known local workspace updates the entry without the fingerprint check N22 asks for.
6. **Nothing checks the Windows firewall.** The spike's finding stands: Windows' first-run prompt allows the app only on the network type it is on then.

### Decisions for M3 (proposed)

- **P: The permanent identifier is the workspace record's own identifier** (N22), not a new column. Existing local workspaces need no migration. A workspace that joins a church stops being local, and its invitations stop carrying `l`.
- **P: A local workspace has its own device identifier for the venue network,** made once on the computer and kept with the workspace's settings, so the LAN does not depend on the public server's. As written (M3.1): the computer keeps using the public server's device identifier while it has one, since the relay names devices by it, and its own otherwise. Phones trust the computer by its certificate fingerprint, not its identifier, so the change when the public server forgets the workspace does not matter to them; the live link starts again with the new one.
- **As written (M3.2): the public server is never told where a local workspace's computer is on its network.** Its hello carries no venue-network addresses.
- **As written (M3.4): the button allows the app on every network type,** Domain networks too, and for all its traffic, so phones can also find the computer with mDNS. It first removes the app's earlier inbound rules, because a block rule would win.
- **As written (M3.5): advertisements are merged only when the device, fingerprint and port all match,** so another device using a computer's identifier cannot take its place. "Found but cannot be reached" is said only of a computer already trusted. The desktop says so in a banner that can be dismissed, when it has no server, and in Settings either way. The app says so when no server answers either; with one, it controls the slides through the server.
- **As written (M3.6): an invitation naming a known local workspace from a device the phone does not trust for it replaces the entry under a new identifier,** so the grant kept for the old one is never sent to it, and it asks for approval. Trusted means the same server and workspace, or a fingerprint the phone already trusts for that workspace.
- **P: An invitation from a local workspace with no internet is always a router link** (`l`, `i`, `f`, `a`, `p`), even while the desktop's router links are switched off (N15): there is no server to link to. Until the app is released only the in-app scanner reads it, and the spike showed a camera scan opens the installed app with no internet.
- **P: A church workspace with no internet keeps its direct link** with the LAN hints while router links are off. A phone's browser cannot use it with no internet, so the dialog says to scan it with the Worship Q app.

### The desktop

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M3.1 | **Local identity.** The permanent identifier (the workspace record's) and a device identifier made on the computer for a local workspace; both survive the public server forgetting the workspace. Unit tests. | S | — |
| M3.2 | **The venue network for a local workspace.** The live link starts at launch for a local workspace, with or without the internet: this computer coordinates, a `LanHost` serves the venue network, and mDNS advertises the permanent identifier. The public server's relay joins when it is reachable, as today, and phones then come both ways. Grants are checked on the computer; thumbnails go from it, as for every public-server phone. The view's device list (N30) names this computer. Unit tests on the start-up decisions. | M | M3.1 |
| M3.3 | **Invitations with no internet** (N29). `remoteLink` gives: a church workspace, `s`, `w`, `i` and the LAN hints whenever known; a local workspace online, all of them with `l`; a local workspace with no internet, `l`, `i`, `f`, `a`, `p` as a router link. The Remote control dialog shows the QR code whenever this computer serves the venue network, also with no relay, and says when only the app can use it. Approving works with no server; a grant made offline reaches the church server when it is back (D25). Unit tests on the three link shapes and on what the dialog shows. In English, Simplified and Traditional Chinese. | M | M3.1, M3.2 |
| M3.4 | **The Windows firewall.** On Windows, the desktop checks without administrator rights whether an inbound rule covers it for the current network type. If not, a banner across the main window (not in viewer mode) and the Remote control dialog say so, with a button that allows it on Private and Public networks through one administrator prompt. The LAN listener restarts after that and when the network changes, as a rule applies only to a socket that starts listening after it. Rust tests for reading the rules; the prompt is checked by hand. In English, Simplified and Traditional Chinese. | M | — |
| M3.5 | **Reaching a computer found on the venue network.** Following desktops try every advertised address of a coordinator at once and keep the first that answers with the right fingerprint, as the app does; entries with the same device (`dev` in TXT) are merged, so a renamed advertisement is not listed twice. When a computer is found but cannot be reached, the desktop and the app say so and name the firewall as a likely cause. Unit tests on choosing and merging. | S | M3.4 |

### The app

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M3.6 | **A local workspace on the venue network.** The app looks for a local workspace by its permanent identifier and keeps the public server's only as a relay address. A new invitation for a known local workspace updates its entry and sends no request only if its fingerprint matches one the app trusts for it; otherwise it asks for approval (N22). Unit tests. | S | M3.2 |

### Checks

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M3.7 | **The "done when" on devices**, recorded in the spike results, on an iPhone and an iPad with a Mac and the Windows PC: M2's checks against a local workspace, one that has used the public server and one that never has; a church workspace and a local workspace inviting a phone with no internet; the public server forgetting the workspace (a test server with a short expiry), then a scan reopening the same entry with no request; the Windows PC first allowed on a Public network, moved to a Private one, showing the warning, and after the button a phone connecting. The Android phone's checks when it arrives. | S | all |

### Found later

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M3.8 | **Finding a computer again on the venue network.** Found on 1 and 2 January 2027 with a Mac and a Pixel 11: after both moved to another router with their apps open, the phone reached the Mac only through the public server, though the Mac's new address answered it directly. Restarting the apps cured it. Two separate faults together, and a gap. **(1) The search stops finding computers about two minutes after it first found them,** on any network, changed or not. On the phone, searches found the Mac until the app had been open for 1:58 and found nothing from 2:13. `lan.rs` keeps one `mdns-sd` daemon (0.12.0) for as long as the app runs. From its code: a computer's port and address expire after 120 seconds, but its name is kept for 75 minutes; the next search lists that name as already known, so the computer need not answer again, and the expired entry is left empty rather than removed, so its details are never asked for. It goes unnoticed while the saved address still works. Following desktops search with the same code, so they are likely affected, not yet seen; iOS uses the system's Bonjour. Fixed by a newer `mdns-sd` if it cures this, else by a new daemon for each search, apart from the one that advertises. **(2) A computer sends out its old address:** the desktop reads its address when the workspace opens, and again only when Windows' firewall reading changes, so never on a Mac. It is read again every so often on every system; a change updates the invitation and its QR code, the devices sent to phones, the advertisement, and what a church server is told (the public server still is not). **(3) Going back to the venue network:** a phone connected through a server stays on it until that connection drops. It looks for the computer again every so often, and when the network changes, and moves over with nothing lost and no new approval. Tests that fail first: for (1), a search repeated after the details expire; for (2) and (3), unit tests. On devices, for an Android phone, an iPhone, and a computer following another: a search still finds the computer after the app has been open for five minutes, and after a change of Wi-Fi with both apps open they come back to **On this network** with no restart. | M | M3.5, M3.6 |
| M3.9 | **The app's list leaves edit mode when a workspace opens.** Reported on 2 January 2027: with **Edit** on, scanning a QR code opens the workspace, and on the way back the list is still in edit mode, where entries cannot be opened. `MobileApp` turns `editing` off only with **Done**. It is turned off whenever a workspace opens, by a scan or an invitation link, and when the last entry is removed. A test that fails first. | S | — |
| M3.10 | **The desktop notices that the internet has gone.** Reported on 2 January 2027 on a Mac (2.19.0), with the internet blocked at the router: the connection's dot never turned yellow and the Remote control QR code stayed on `public.worship-q.com`, which a phone with no internet cannot use, until Worship Q was restarted. Seen once: the owner says it had always noticed before. The relay is meant to be given up after about 30 seconds with no answer to a ping. Cause not known. Repeated the same night with the connections recorded, it worked: the block cut open connections as well as new ones, the app gave up the relay within about 25 seconds and the dot turned yellow, and the app was connected again within 5 seconds of the internet's return. So the block was not letting the old connection through, and a rare fault in the app is likely, such as its 15-second timer not running. First find a way to reproduce it. A test that fails first. On devices: with the internet off, the dot and the QR code change within a minute with no restart, and change back when it returns. | S | — |
| M3.11 | **Android's local network permission.** The app declares `ACCESS_LOCAL_NETWORK` but never asks for it, so on Android 17 a new install finds no computer and cannot connect to one. It asks when a workspace is first opened, connects and searches as soon as it is granted, with no restart (with M3.8), and when it is refused says so and offers the phone's settings. Older Android versions, which have no such permission, are not asked. In English, Simplified and Traditional Chinese. On a fresh install on the phone. | S | M3.8 |
| M3.12 | **Listening with an Android phone locked.** What M2.13 left to the test phone: seconds after locking, Android stops the app's network, and later freezes it. Proposed, not tried: a media playback foreground service that runs only while this phone is listening, with its notification and a way to stop it there. N14's "no Android foreground service" is about a phone coordinating in the background, and stands. Google Play asks for the service to be declared (M6). On the phone: 10 minutes locked with no gap, and nothing left running after listening stops. | M | — |
| M3.13 | **The venue network stays on Wi-Fi.** When the Wi-Fi has no internet, Android moves apps to mobile data, and the app's new connections to the computer go there and time out. Its connections to the venue network are tied to the Wi-Fi network (or Ethernet), whatever Android uses for the internet; the relay keeps Android's choice. Listening and thumbnails are checked too. An iPhone with mobile data on is checked as well, as the earlier checks did not note it. On the phone: with no internet and mobile data on, a first scan, reopening the app and returning from a locked screen all connect. | M | — |

### Order

M3.1 → M3.2 → M3.3 and M3.6. M3.4 can start at once, beside them, as it is Windows and Rust only; M3.5 follows it. M3.7 last. M3.8 to M3.13 were added after M3 was merged: M3.11 after M3.8, the others in any order.

Each task, or a few small ones together, is a pull request. The desktop, the phone page and the app keep working after every one.

## 5. M4 and M5 — Operator features, pairing and coordinating (L, L)

Broken down together on 30 November 2026, from the code at version 2.17.1 (protocol version 11), because both rest on one thing: the desktop's session, store and church connection running on the phone. They keep two "done when" checks, and the work is merged at each. Tasks up to the first check are `M4.n`; those after it are `M5.n`.

**First check, M4 (from the plan):** a phone with no account creates a workspace, adds songs and presents while mirrored and on an external display; it also controls another workspace as a remote control, with separate permissions; a workspace made with no internet invites a phone on the venue Wi-Fi, which listens to its broadcast; an exported backup restores on a desktop. G17 closed; criteria 10, 23 and 33.

**Second check, M5 (from the plan):** a phone added by scan requests full access, is approved in the admin app and gains the operator features without a new scan; a phone approved into a different workspace keeps both entries; a local workspace joins a church with **Keep both** only when allowed; a tablet paired the same way coordinates a service with a desktop in viewer mode and two phones on the venue Wi-Fi with no internet; when the tablet goes to the background, the desktop carries on; a broadcast from a paired phone, including a stretch offline, reaches the church server as a playable recording. Criteria 9 and 32 with a mobile coordinator; criterion 16 for a paired phone.

**Moved from M5 to M4:** serving the venue network from the device, and showing an invitation and approving phones on it. The first check has a phone-made workspace inviting another phone, which needs both.

### Where things stand

1. **The app never opens a workspace of its own.** On iOS and Android `main.tsx` draws `MobileApp`, the list of remote-control entries. `boot()`, which opens the database and starts the session, the slideshow output, the church connection and the updater, is called only by the desktop's `App`.
2. **The Rust core opens one workspace folder for the life of the process.** `setup` opens `AppData` on the registry's active folder, and adding or switching a workspace reopens the app (`dev_restart::reopen`), which a phone cannot do. With no folder yet, the registry makes one, so the app already holds an empty workspace that nothing shows.
3. **Most of the core is already built for phones:** the database, files, backups (`export_backup`, `restore_backup`, `backup_before_join`), media and transfers, the keychain, the workspace registry, and the LAN's serving, connecting, advertising and browsing. Left out are `output.rs`, `obs.rs`, `audio_output.rs`, the updater, window places, and `overlay.rs`, which besides the OBS pages serves the localhost YouTube page and this device's video files.
4. **The phone screens already read one interface.** `WorkspaceSource` is the part of `RemoteConnection` the screens use: the connection's state, a `RemoteView`, and `RemoteCommand`s. `buildRemoteView` in `packages/remote` makes that view from a session; it is what a coordinator sends its phones.
5. **The desktop's pages read the session directly** (`useSession`, `useCloud`, `useApp`). Its window is never narrower than 760 points. Unchanged on an iPad mini they were usable ([spike](spikes/native-apps.md)), with white strips at the safe areas, controls under 44 points, and the hover preview.
6. **Nothing presents on a phone.** `OutputController` calls the desktop's window commands, and `keep_display_awake` does nothing outside macOS and Windows. The spike's `output_mobile.rs`, scene accessory and patched `tao` are throwaway code. Presenter Mode, the external display and the website view passed on iPad; **on Android none of them was run**, in the emulator or on a device.
7. **The font list is empty on iOS** (`fontdb` finds no system fonts there), so the font picker would be empty and the missing-character warning silent. Android was not run.
8. **Website scale (N35) is not built**, on the desktop either.
9. **Pairing, joining and synchronization are the desktop's** (`probe`, `startPairing`, `pollPairing`, `enroll` and `join` in `cloud.ts`, with the screens in `ChurchConnection.tsx`). The device token is kept in the keychain under the workspace's folder.
10. **Devices say "computer" everywhere.** The capabilities have no `mobile` field, and the words for a lost coordinator, in the desktop and on phones, name "the presenting computer".
11. **Waiting recordings are kept in IndexedDB.** `RecordQueue` writes through a `RecordStorage` interface whose only implementation is the web view's, with a 500 MB limit that iOS cannot measure (spike).
12. **Nothing restarts the device's LAN server when the app returns to the screen.** The spike found the listening socket dead after a suspension, and the advertisement gone.

### Decisions for M4 and M5

Those marked **P** were proposed here. The owner agreed them all on 1 January 2027, B5 with a change: phones and tablets keep keyboard shortcuts.

| # | Decision |
| --- | --- |
| B1 | **P.** Opening or leaving an operator workspace loads the page again, as the desktop's viewer-mode switch does. The core first swaps the open folder (database, files, LAN identity), and the page reads at its start which workspace is open, if any. The desktop's application layer has no way to stop a session cleanly, and writing one across it is more work and more risk than a reload. The cost is a moment of blank screen, measured in M4.2. A remote-control entry opens with no reload, as now. |
| B2 | **P.** One list, two stores. Operator workspaces are folders in the registry, as on the desktop; remote-control entries stay in the list file (A4). The home screen shows both, labelled **Remote control**, **Operator** or **On this device**. The app makes no workspace folder until **New local workspace** or a pairing asks for one. |
| B3 | **P.** The live screen is the shared `PhoneApp` over an operator source, at every size (N19). The source makes its view with `buildRemoteView` from the device's own session and applies commands as the coordinator applies a phone's, through the coordinator when this device follows, with no invitation, approval or grant. The parts M2.18 left out for a remote control are added for an operator: Go live and ending, the date, new songs and media, pinned items, and the output. |
| B4 | **P.** Calendar, Songs and Settings are the desktop's pages in the same `AppContext`, with a narrow layout added below 760 points. They are not written again in `packages/phone`. The desktop's layouts at its own sizes do not change, checked by its tests and a before-and-after look. |
| B5 | **P, changed.** Settings on a phone or tablet leave out OBS, the overlay page and output links for OBS, the workspace list (it is the home screen) and updates. They keep language, typography, backgrounds, live audio, the church connection, viewer mode, connected devices, backup and keyboard shortcuts, for a tablet or phone used with a keyboard. **Changed by the owner on 1 January 2027:** the proposal left out keyboard shortcuts. |
| B6 | **P.** The mobile output answers the commands `OutputController` already calls. It reports two displays: **This device** (Presenter Mode) and the external display while one is connected. `OutputController` and the frames it sends do not change. |
| B7 | **P.** The `tao` fix for naming a second screen is carried as a patch in the repository and reported upstream; the patch goes when a release has the fix. |
| B8 | **Agreed 30 November 2026.** Android's output is spiked first of all (M4.15a), before any other M4 work, in the emulator with a simulated second display. It is the one open question that could reopen the framework for a platform, and it is cheap to answer. If Presenter Mode or the external display cannot be drawn there, N34 reopens N1 for Android, and the owner decides before M4 goes on. **Answered 1 January 2027:** both can be drawn, so N1 stands. |
| B9 | **P.** Removing a local workspace from a phone offers **Export backup** first, then deletes it. The desktop's hidden copy in `removed-workspaces/` is not kept: nobody can reach that folder on a phone. |
| B10 | **P, beyond the plan.** **Restore from backup** is offered on phones too, in M4. The core already has it, and without it a backup from a lost phone restores only on a computer. |
| B11 | **P.** On phones and tablets waiting recordings are kept as files through the Rust core, behind the existing `RecordStorage` interface, with the same 500 MB limit counted from the files. The desktop keeps IndexedDB. |
| B12 | **P.** On phones and tablets a recording ends when the app leaves the screen and a new one starts on return, so each file is whole and lines up with the clock (R5, R16). |
| B13 | **P.** `mobile` in the capabilities is `'phone'` or `'tablet'`, from the platform (the iPad idiom; Android's smallest width of 600 dp or more), not from the window's size. |
| B14 | **P.** **Request full access** makes the new folder and pairs from inside it (N26). The remote-control entry stays until the approval says which workspace it is (N27). If the request is refused, cancelled or expires, the folder is deleted and the entry is as it was. |
| B15 | The app keeps both of a device's kinds of access apart as now: opening an operator workspace closes any remote-control connection, and the other way round (criterion 23). |
| B16 | **P.** Leaving a workspace this device holds the presentation for asks first, whether by **Back**, a scan or an invitation link: leaving stops it for everyone following. |
| B17 | **P.** The screen stays awake while this device holds a live presentation, not only in Presenter Mode: a tablet that coordinates for a projector computer shows controls, and must not lock itself. |
| B18 | **P.** The backup saved before a local workspace joins a church (N23) is handed to the share sheet, for B9's reason. Joining carries on whether or not it is saved anywhere. |
| B19 | **P.** The desktop's words about itself ("this computer") say "this phone" or "this tablet" on one, by B13. |
| B20 | **P.** A `mobile` value this version does not know is read as absent, so a later kind of device never has its hello refused. |

### The app's core

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M4.0 | **The Rust tests in CI.** CI runs `pnpm test` and compiles the core for iOS and Android, but never runs `cargo test`: the core's 62 tests run only on a developer's computer. A job runs them on macOS, which also has the Bonjour and Core Text calls iOS uses, and on Windows for the firewall rules. Before M4.1, which changes how every command finds its folder. | S | — |
| M4.1 | **Opening a workspace folder in the running app (B1, B2).** On iOS and Android the core holds the open workspace as state it can swap: `open_workspace`, `close_workspace` and `new_workspace` change the database connection, the folder, the allowed asset folders and the LAN identity, and nothing is opened at launch. Every command that reads the open folder answers "no workspace" when there is none. The desktop opens its active folder at launch as now. Rust tests for the swap and for commands with nothing open. | M | M4.0 |
| M4.2 | **The operator start-up (B1).** With a workspace open, the app runs `boot()` and the desktop's services in its own shell. What only a computer has is left out or stubbed: no updater, no app menu, no OBS (`obs` false in the capabilities), no overlay page; the output reports no display until M4.11. Leaving loads the page again with nothing open. The blank time is measured in a release build on the iPhone, and a splash added if it shows. Unit tests on what starts on each platform. | M | M4.1 |
| M4.3 | **The list with operator workspaces (B2, B9, B15).** Both kinds on the home screen with their labels and whether each is presenting; **New local workspace**, which asks for a name; reopening the one last used, of either kind; removing a local workspace with the export offer. Tests for the merged list and what reopens. In English, Simplified and Traditional Chinese. | M | M4.1 |
| M4.4 | **The operator source (B3).** A `WorkspaceSource` over the device's session: always connected, the view from `buildRemoteView`, commands as in B3, search, Bible, thumbnails and files from the device's own copy, OBS through the workspace's linked desktop, listening as on the desktop. The interface gains what an operator can do, and `PhoneApp` shows those parts only for a source that has them. Unit tests with a real session and a fake link, as coordinator and as follower. | L | M4.2 |
| M4.5 | **The operator shell.** Present, Calendar, Songs and Settings: a bar along the bottom on a phone, the rail of M2.18 on a big screen, with the way back to the list, which asks first while this device holds the presentation (B16). The desktop's banners that apply (a lost coordinator, phone requests, phone edits) drawn within the safe areas. | M | M4.4 |

### The operator's screens

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M4.6 | **Calendar and run sheets on a narrow screen (B4).** The calendar, other dates, Go live, the run sheet editor, and copying with Append and Replace. | M | M4.5 |
| M4.7 | **Songs on a narrow screen (B4).** The library, the lyrics editor, backgrounds, Bible passages and websites. On a tablet the full editor works with a keyboard. | L | M4.5 |
| M4.8 | **Adding media on the device.** Photos and videos from the photo library and files from the system's picker, copied into the workspace folder; slide decks sent to the server for conversion as on the desktop. HEIC photos, and what each picker hands over on iOS and Android, are checked on devices. | M | M4.7 |
| M4.9 | **Settings on a phone or tablet (B5).** The reduced set, on a narrow screen. | M | M4.5 |
| M4.10 | **Touch and words on the desktop's pages (B19).** Every control at least 44 points; nothing that needs a hover (the hover preview becomes a tap, or is left out); the pages drawn under the status bar and home indicator and padded by the safe areas. Measured upright and on its side, on a phone and a tablet. The words that name this computer name the phone or tablet, in three languages. | M | M4.6, M4.7, M4.9 |
| M4.11 | **The font list.** On iOS the families and the missing characters both come from Core Text, behind `list_font_families` and `font_missing_chars`. macOS has the same calls, so the code is compiled and tested there, as `bonjour.rs` is. Android is run in the emulator and given its own call if `fontdb` finds nothing there. | S | M4.0, M4.2 |

### Presenting

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M4.12 | **Presenter Mode on iPhone and iPad (B6).** The output window over the app on the device's own screen: clean slides that turn with the device (N16), swipes sent as Page Down and Page Up, a tap showing the controls for a few seconds. The window is hidden and shown, not closed. The screen stays awake while this device holds a live presentation (B17; `keep_display_awake` on iOS). | M | M4.2 |
| M4.13 | **The external display on iPhone and iPad (B6, B7).** The slideshow scene by cable and by AirPlay: the scene declaration, the scene accessory where iOS has it, no safe-area insets on that display, the `tao` patch. The display picker lists it while connected, and the operator turns it on and off. A wired display on iOS 27 was not tested in M0 and is checked here. | M | M4.12 |
| M4.14 | **Websites and YouTube in the mobile slideshow.** A native web view over the output for a presented website, in Presenter Mode and on the external display, taking no touches; the controls drawn above it; failed loads reported. The localhost page server for YouTube and this device's video files is built for phones, without the OBS pages. | M | M4.12 |
| M4.15a | **The Android output spike (B8), first of all.** Throwaway code on the spike branch, as in M0, in the emulator with a simulated second display: the slideshow over the app on the device's own screen (Presenter Mode); the slideshow on the second display through `Presentation`, with the controls staying on the device; a website and a YouTube item in each, taking no touches; swipes reaching the slideshow. Each item works, or the gap and its workaround are written down, in the [spike results](spikes/native-apps.md) beside M0's. A failure that N34 names goes to the owner before M4.1 starts. **Done 1 January 2027,** on a Pixel 11 with a real monitor instead of the emulator ([results](spikes/native-apps.md#android-slideshow-m415a)): nothing reopens N1. Presenter Mode is a Tauri window; the second display is a `Presentation`. | S | — |
| M4.15b | **Android's output.** M4.12, M4.13 and M4.14 for Android, sized from what M4.15a found, whose list of [what the real app must handle](spikes/native-apps.md#android-slideshow-m415a) is part of this task. A cabled display worked in the spike and is checked again here. | L | M4.15a, M4.12 |
| M4.16 | **Website scale per device (N35).** The setting in the device's settings, the "− 100% +" control in the preview box while a website other than a YouTube video is presenting, in Chrome's steps, applied to the desktop's slideshow and to the mobile web view. The desktop's part needs nothing else here and can go first. Unit tests on the steps. | M | — (mobile: M4.14) |

### The venue network, phones and audio

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M4.17 | **Serving the venue network from the device.** The device's `LanHost` and advertisement, as a desktop's. When the app returns to the screen it starts its LAN server again, advertises again and reconnects, from the app's lifecycle and not the page's. The local network prompt appears with its reason when first needed, and the app says so when it is refused (Android 17's `ACCESS_LOCAL_NETWORK` fails with no error otherwise). Rust tests where the logic is not a platform call. | M | M4.2 |
| M4.18 | **Inviting and approving phones on the device.** The Remote control dialog on a phone: the QR code in the three shapes of M3.3, requests with their four-digit code, connected devices, and disconnecting one. | S | M4.17 |
| M4.19 | **A local workspace and the public server.** Joining it, its relay, Bible, slide decks and live audio from a phone, as a desktop in local mode; HTTPS from Android to the real servers, which M0 did not test. Mostly checks, with what they find fixed. | S | M4.2 |
| M4.20 | **Broadcasting from the device (N28).** The desktop's broadcast settings on a phone: the input picker with every input by name, the level meter, the built-in microphone warning, and the microphone prompt's own words about broadcasting, in three languages. It runs only on screen: when the system interrupts it, the status says so and listeners see it stop. | M | M4.9, M4.17 |
| M4.21 | **Waiting for the device (N25).** While a local workspace's device is away, its remote controls, the phone page and the app, show "Waiting for [device] to come back" with the device's name from the last view, and reconnect by themselves. No **Carry on here** is offered. In three languages. | S | M4.17 |
| M4.22 | **Backup (N24, B10).** **Export backup** writes the desktop's format and hands the file to the share sheet (iOS's activity view, Android's share intent); **Restore from backup** takes one from the system's picker. A test that a file exported by the mobile build's core restores through the desktop's. | S | M4.9 |

### First check

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M4.23 | **M4's "done when" on devices**, recorded in the spike results, on an iPhone and an iPad with a Mac, an Apple TV and a wired display: a new local workspace with no account; songs added; presenting mirrored and on the external display, with a website and a YouTube item; a second workspace controlled as a remote control, each leaving the other; a workspace made with no internet inviting a phone on the venue Wi-Fi, which listens to its broadcast; the app left and reopened while phones wait; a backup exported and restored on a desktop. Android in the emulator, and on the phone when it arrives. | S | all M4 |

### Pairing

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M5.1 | **Connect to a church from a local workspace (N23).** The desktop's flow on a phone: the address, the eight-character code with the admin link's QR code and a share button, or a connection code where the instance still uses them; the backup first, handed to the share sheet (B18); **Keep both** only when the administrator allowed it. The device token in the keychain under the workspace's folder. | M | M4.23 |
| M5.2 | **Request full access (N26, N27, B14).** From a church's remote-control entry: the new folder, pairing from inside it with the entry's server, then synchronization. When the approved workspace is the entry's, the entry becomes **Operator** and its grant is ended; otherwise both stay. Not offered for a workspace on the public server. Unit tests on the three outcomes: the same workspace, a different one, and a request that ends without approval. | M | M5.1 |
| M5.3 | **When operator access is removed (N20).** The workspace stays in the list with a note; its folder is kept until the entry is removed; a scan asks to control it again. Unit tests. | S | M5.2 |

### Coordinating

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M5.4 | **Coordinating a church workspace from the device.** **Use this device** and **Carry on here**, the role badge, the live-state backup, grants made on the device reaching the server (D25), and the venue network served to desktops in viewer mode, other operators and phones. The logic is the desktop's; the task is its controls on a phone and what the checks find. | M | M5.1, M4.17 |
| M5.5 | **The coordinator leaving the screen (N14).** The interface says a phone or tablet holds the presentation only while Worship Q is on screen. Away, the others say the presenting device is not responding and offer **Carry on here** (D18). On return the device restarts its server (M4.17), then follows whoever carried on (D14) or resumes when nobody did. Unit tests on the return with a fake link: carried on, not carried on, and with no internet. | M | M5.4 |
| M5.6 | **"Presenting phone" and "presenting tablet" (B13).** The optional `mobile` field in the capabilities; the desktop, the phone page, the app and the admin app's Devices page use it in their words for the presenting device, and say "computer" without it. No protocol version change; a test that an older relay's stripping leaves "computer", and one for a value not known (B20). In three languages. | M | — |

### Recording

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M5.7 | **Waiting recordings in files (B11).** A `RecordStorage` over the Rust core: chunks as files in the workspace's folder, read back in order after the app is killed, the limit counted from the files, the oldest dropped past it as now. Rust tests, and the queue's own tests run over it. | M | M4.2 |
| M5.8 | **Recording a broadcast from the device (N28, B12).** When the church server takes recordings, the device records its capture track and uploads in chunks, as the desktop does (R3–R9). Leaving the screen ends the recording and returning starts a new one; chunks made offline go up when the server is back. The words under the broadcast switch say it is recorded (R6). Unit tests on the interruption. | M | M5.7, M4.20 |

### Second check

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M5.9 | **M5's "done when" on devices**, recorded in the spike results, with the first church's server, the admin app, a Mac in viewer mode, an iPad and two iPhones: full access requested from a scanned workspace and approved, with no new scan; an approval into a different workspace keeping both entries; a local workspace joining with and without **Keep both**; the iPad coordinating with no internet; the iPad sent to the background and the Mac carrying on, then the iPad returning; operator access removed in the admin app; a broadcast from a paired phone with a stretch offline, played back from the server. Once against a church server one release older, as store reviews delay app updates. Android in the emulator, and on the phone when it arrives. | S | all |

### Order

**M4.15a first**, with M4.0 beside it: the spike needs nothing else, and what it finds can change the plan for Android. Then M4.0 → M4.1 → M4.2, and four lines side by side:

- **Screens:** M4.3 beside M4.4 → M4.5 → M4.6, M4.7 and M4.9 in any order → M4.8, M4.10.
- **Presenting:** M4.12 → M4.13 and M4.14, then M4.15b for Android.
- **Venue network:** M4.17 → M4.18, M4.21; M4.19 beside them.
- **On their own:** M4.11 (after M4.0), M4.22, and the desktop's part of M4.16, which can ship in a desktop release before any of this. M5.6 and M5.7 need nothing from the first check and can be done early.

M4.20 needs the settings screen and the venue network. M4.23 closes the first check, and its branch is merged.

Then M5.1 → M5.2 → M5.3, with M5.4 → M5.5 beside them, M5.8 once M5.7 is in, and M5.9 last.

The work up to each check is one branch, merged when its check passes, as M2 and M3 were. The desktop and the phone page keep working throughout: the desktop's tests run on every change, and B4's before-and-after look is repeated at each check.

### Risks

- **Android's output is proven on one phone** (M4.15a, a Pixel 11 with a cabled monitor). Other makers' phones may treat a second display differently, and some send no video by cable. Everything else Android in these milestones follows iOS code paths that the emulator has run.
- **The reload (B1)** is a visible pause on every move between the list and an operator workspace. If it is too long, the alternative is stopping and starting the session in place, which touches the whole application layer.
- **The desktop's pages on a 390-point screen (B4).** The lyrics editor and the run sheet editor were designed for a wide window with a pointer, and M4.6, M4.7 and M4.10 may grow. A tablet is close to the desktop already.
- **App Review** of the audio background mode and local network use is first met at M6; the first submission still goes in when M5 is stable.

## 6. Unit tests for M4 and M5

The aim is to catch a wrong rule in CI, not at a rehearsal. Every case in §6.1 to §6.17 is a unit test. What only a device can show is kept apart in §6.18, and is short.

### How tests run here, and what that asks of the code

- **The interface's tests run in Node, with no page** (`vitest`, `environment: 'node'`). No test draws a component, and none is planned. What a screen decides is tested only when it is a function outside the component, as `RunSheetEditor.test.ts`, `presentLayout.test.ts` and `monitors.test.ts` do now.
- **The core's tests are `cargo test`,** which CI does not run until M4.0.
- **So each task puts its decisions in a module with no Tauri, page or platform call,** and the platform code around it only carries them out. A task is not done until that module has its tests. The table names the module for each area; names marked *new* are proposals.

| Area | Where the decisions live | Tested with |
| --- | --- | --- |
| The open workspace | `workspaces.rs`: the open folder as a state that takes a path, not an `AppHandle`. `mobile/startScreen.ts` (*new*): what the page shows at its start | `cargo test`; `vitest` |
| The list | `mobile/workspaceList.ts` (*new*): merging, matching, the one last used, what a removal deletes. `mobile/leaving.ts` (*new*): when to ask (B16) | `vitest` |
| The operator source | `mobile/operatorSource.ts` (*new*), over a real `Session` and a fake link, as `liveLink.test.ts` does | `vitest` |
| The pages on a phone | `lib/screenLayout.ts` (*new*): narrow or desktop from a size. `mobile/operatorShell.ts` (*new*): the pages and Settings sections for a platform and role. `packages/i18n`: the word for this device | `vitest` |
| Media | `app/mediaFiles.ts`: what to do with a picked file. `media.rs`: the copy | `vitest`; `cargo test` |
| Fonts | `fonts.rs` through Core Text | `cargo test` on macOS |
| Presenting | `lib/monitors.ts`: the display decision with the two mobile displays. `mobile/presenter.ts` (*new*): a touch to a key, the controls' timer, when the screen stays awake, and what happens to the website view between two frames | `vitest`, with a fake clock |
| Website scale | `lib/websiteScale.ts` (*new*) | `vitest` |
| The venue network | `mobile/returning.ts` (*new*): what runs, in order, when the app returns, over fake native calls. `lan.rs`: stopping and listening again, on loopback. `packages/phone/src/connection.ts`: the waiting state | `vitest`; `cargo test` |
| Broadcasting | `packages/audio/src/input.ts`, told when the app is hidden | `vitest`, with its fake tracks |
| Backup | `files.rs` | `cargo test` |
| Pairing | `mobile/fullAccess.ts` (*new*): the request as a state machine over a fake church connection, folders, list and keychain, with the waiting request kept across a restart | `vitest` |
| Coordinating | `app/liveLink.ts`, over fake transports and a fake clock | `vitest` |
| "Presenting phone" | `packages/protocol`: the capability. `packages/i18n`: the word for a device | `vitest` |
| Recording | `packages/audio`: one set of `RecordStorage` tests run over the web view's storage and over the files. `recorder.ts`. The core's file commands | `vitest`; `cargo test` |

Each subsection below names the rules, then the cases.

### 6.1 The open workspace (B1, B2; M4.1, M4.2)

Tests: `workspaces.rs`, `db.rs`; `mobile/startScreen.test.ts`.

Rules: at most one folder is open; a phone opens none at launch; no command reads or writes a folder other than the open one; the desktop is unchanged.

- A phone's first launch makes no folder and no registry entry. The desktop's first launch still makes and opens one.
- With nothing open, every command that reads the folder (database, backgrounds, media, backup, thumbnails, LAN identity) answers "no workspace"; none panics or opens one.
- Open A and write; open B: B has none of A's rows, the asset scope allows B's backgrounds and videos and no longer A's, and the LAN serves with B's certificate. A's LAN connections are closed first.
- A transfer running in A when B opens is cancelled, or finishes into A's folder. Nothing of it lands in B.
- An identifier that is not in the registry, or not lowercase hex, is refused before it names a folder.
- A folder whose database is from a newer version of the app: the message says so and the list is still reachable. On the desktop this is a dead end with a link; on a phone the other workspaces must stay usable.
- A database that cannot be opened: nothing is left open, and the list shows why.
- The page loads again from inside a workspace (joining a church, leaving one, viewer mode, a restore): the same workspace is open afterwards, not the list.
- The app is killed with a workspace open: the next launch reopens it, from the list's own record of the one last used.
- The empty folder the M2 build made at every launch (fact 2) is not listed, and is removed when it holds no workspace record.
- On leaving: no heartbeat, no LAN server, no advertisement and no relay connection of that workspace is left running.

### 6.2 The list (B2, B9, B15, B16; M4.3)

Tests: `mobile/remoteList.test.ts`, `workspaceList.test.ts`, `leaving.test.ts`.

Rules: one list of both kinds; a workspace is matched by server and identifier or by permanent identifier, never by name; one workspace is open at a time; removing forgets everything of it on this device.

- A remote-control entry and an operator workspace of two different workspaces of one church both show, each with its own label. Two local workspaces with the same name both show.
- The one last used is reopened whichever kind it is. When it was removed, the list shows.
- A scanned invitation for a workspace this device is an operator of opens that workspace and sends no request (N13). The match uses the folder's server host and workspace identifier. The same identifier on another host is not a match.
- A link or a scan arrives while another workspace is open: that one is left, then the invitation's is opened. While this device holds the presentation there, it asks first (B16), and **Stay** drops the link.
- **New local workspace** with no network: the folder, the record and the permanent identifier are made, and it opens. An empty name is not accepted.
- Removing a local workspace: the export is offered; declining it still removes after the confirmation; cancelling the confirmation removes nothing. The folder, the keychain entries and its waiting recordings go.
- Removing a workspace with recordings not yet sent says so first (§6.16).
- Removing a church's operator workspace deletes its device token from the keychain. The device stays on the admin app's Devices page until an administrator removes it.
- The workspace that is open cannot be removed.
- After leaving operator workspace A for remote-control entry B, a gesture reaches B only (criterion 23); and the other way round.

### 6.3 The operator source (B3; M4.4)

Tests: `mobile/operatorSource.test.ts`; `packages/phone/src/connection.test.ts` for the remote source, unchanged.

Rules: an operator sees what a phone of the same coordinator would, and more; a command has the effect it has on the desktop; there is no approval; it works with no network.

- The source's view equals `buildRemoteView` for the same session, and changes when the session does.
- As coordinator, each `RemoteCommand` (next, previous, an item's slide, blank, a video's play, pause and seek, adding, removing and moving an item, a passage, a website) changes the session as a phone's would. The device's own edits raise no "edited from a phone" banner.
- As follower, each command goes to the coordinator and is applied once. With the coordinator lost, the screen says so and offers **Carry on here**; a command is not dropped in silence.
- Nothing live: the view says ended, and an operator has **Go live** where a remote control has nothing.
- In viewer mode the live screen shows the presentation and has no controls (D16).
- Thumbnails and files come from the device's own copy. A missing thumbnail is made from the slide image; a missing image shows the slide's text.
- The library search works with no network. A new Bible passage with no server says it cannot be reached; passages already in run sheets present.
- OBS shows only when a desktop of the workspace is linked to it, and its commands go through that desktop.
- The device that broadcasts is not offered **Listen** to itself.
- Over a remote source every operator-only part is hidden, and the phone page's existing tests pass unchanged.

### 6.4 The desktop's pages on a phone (B4, B5, B19; M4.5–M4.10)

Tests: `lib/screenLayout.test.ts`, `mobile/operatorShell.test.ts`, `components/RunSheetEditor.test.ts`, `packages/i18n/src/index.test.ts`.

Rules: the desktop's layouts do not change; nothing a phone cannot do is offered; nothing is lost by leaving a page. How the pages look and feel under a finger is §6.18's.

- The layout is narrow at 759 points wide and the desktop's at 760, and on the desktop it is the desktop's at every size its window can have.
- An operator's pages are Present, Calendar, Songs and Settings; a viewer's are Present and Settings; a remote control's is Present.
- The Settings sections for iOS and for Android have no OBS, overlay links, workspace list or updates, and do have keyboard shortcuts (B5); for macOS and Windows the list is exactly today's.
- The capabilities a phone announces have `obs` false, so no device asks it to control OBS.
- Moving a run sheet item up, down, to the top and to the end, and removing one, are functions the buttons call, with the edges covered: the first item up, the last down, the only item.
- A song with unsaved changes: changing page, going back to the list and an arriving invitation each ask first; with no changes none asks.
- The word for this device is "computer" on a desktop, "phone" or "tablet" by B13. No message shown on a phone names "this computer": a test reads every message the mobile build uses, in the three languages.

### 6.5 Media on the device (M4.8)

Tests: `app/mediaFiles.test.ts`, `uploads.test.ts`; `media.rs`. The pickers themselves are §6.18's.

Rules: a picked file is copied into the workspace at once; the original is only read; a failure leaves nothing behind.

- A photo from the library and a file from the system's picker are each copied, and present after the app restarts with the original deleted.
- A cancelled picker adds nothing and shows no error.
- Photo access refused or limited: the app says so and leads to the system's settings.
- A HEIC photo is converted when it is added, so the workspace holds a JPEG; when it cannot be converted it is refused with the reason, not added as it is.
- A video larger than the free space: the existing disk-full message, no partial copy, no item.
- A type the app cannot present is refused with the existing message.
- A slide deck in a local workspace with no internet: the existing message that conversion needs the server; nothing is queued in silence.

### 6.6 Fonts (M4.11)

Tests: `fonts.rs`, on macOS.

- On iOS the list is not empty and has PingFang SC and TC. On Android the list is not empty (emulator).
- A family with no Chinese glyphs reports the Chinese characters of a line as missing; PingFang reports none.
- A workspace whose font this device lacks: the device reports it in `missingFonts`, draws with a fallback, and the coordinator's warning names the device.
- A family asked for by a name in another language of the same font is found.

### 6.7 Presenting (B6, B17; M4.12–M4.15)

Tests: `lib/monitors.test.ts`, `mobile/presenter.test.ts`.

Rules: the external display shows only the slideshow; a display coming or going never ends the live presentation; a touch never pauses or leaves a presented website or video; the screen does not sleep while this device holds the presentation.

- With nothing connected the displays are **This device** only. A display reported by the core joins the list, and leaves it when it goes.
- The external display is unplugged during a service: the live state is untouched, the device keeps its controls, and the slideshow returns to that display when it is back, without a tap.
- In Presenter Mode a swipe sends Page Down or Page Up, never the arrow keys. A swipe at the last slide of the last item does nothing. A swipe shorter than the threshold, or more up than across, is a tap or nothing.
- A tap shows the controls and they go after a few seconds. A tap over a website or a video does not pause it; a swipe over a website moves the slideshow.
- Leaving Presenter Mode leaves the session on the same slide. Entering with nothing live gives the empty frame, not an error.
- The screen stays awake while this device holds a live presentation, with or without Presenter Mode (B17), and the request is released on ending, on leaving the workspace and when the page loads again.
- Between two frames the website view is shown, replaced, kept or removed: a slide after a website removes it; a second website replaces the first; the same website again is kept, not loaded again; a YouTube item after a slide or a website shows its page (the M0 failure on a wired display).
- A failed load reported by the website view reaches the operator's screen, and the slideshow shows the empty slide.
- Play, pause and seek from this device and from a remote control give followers the same clock as the desktop's, from the same code.
- The page server binds to localhost only, and refuses a file name outside the workspace's videos and backgrounds.

### 6.8 Website scale (N35; M4.16)

Tests: `lib/websiteScale.test.ts`, `app/deviceSettings.test.ts`.

- The steps are exactly 25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400 and 500. **−** does nothing at 25 and **+** nothing at 500.
- A stored value that is not a step goes to the nearest one. No stored value is 100.
- The control shows only while a website other than a YouTube video is presenting.
- A change applies to the presented website at once, and to the next one.
- It is this device's: changing it on a phone changes nothing on the desktop, and it is the same in every workspace on the device and after a restart.

### 6.9 The venue network from the device (N25; M4.17, M4.18, M4.21)

Tests: `mobile/returning.test.ts`, `app/lan.test.ts`, `inviteLink.test.ts`; `lan.rs`; `packages/phone/src/connection.test.ts`; `packages/remote/src/index.test.ts`.

Rules: no device without a valid credential reads or sends anything (criterion 32); the device serves only while on screen; returning needs no action from anyone.

- The app returns: the server is stopped and started, then the advertisement, then the outgoing connections, in that order and once each, also when two return events arrive together. A failure of the first is shown and tried again, not swallowed (the M3 `relisten` finding).
- In the core, a server stopped and started again on the same port accepts a connection, and its grants still stand.
- The Wi-Fi network changed while it was away: the advertisement and the invitation carry the new address.
- No Wi-Fi: the Remote control dialog says there is no venue network. A local workspace that is online still offers its relay link.
- The core reports the local network permission refused: the status says so, and the session carries on alone. Reported granted later, serving starts without a restart.
- A connection with no grant, an expired invitation, or a revoked grant is refused. A phone refuses a device whose fingerprint it does not trust.
- The invitation's three shapes of M3.3 come from a phone as from a desktop.
- A request shows its four-digit code; approving, denying and letting it expire each end it. A grant is still valid after the device restarts. Disconnecting a phone makes it scan again.
- The device of a local workspace goes away: its remote controls show "Waiting for [device] to come back" after the usual silence, with the name from their last view, or without a name when they have none. No **Carry on here** shows. They reconnect when it returns.
- The same phone on a church workspace shows the lost-coordinator words instead, never the waiting ones.
- A remote control that comes through the public server's relay while the device is away gets the same waiting message.
- A listener's sound stops when the broadcasting device goes away and says so, and starts again on return without a tap.

### 6.10 A local workspace and the public server (M4.19)

Tests: `app/publicServer.test.ts`, `localWorkspace.test.ts`.

- A workspace made with no internet works, and joins the public server when the internet appears, without a restart.
- After the public server forgets it, its permanent identifier, its grants and its phones' list entries are as before.
- The public server unreachable: the notice appears, and presenting, the venue network and phones on it carry on.

### 6.11 Broadcasting from the device (N28; M4.20)

Tests: `packages/audio/src/input.test.ts`, `app/audioShare.test.ts`.

Rules: it broadcasts only while the app is on screen; an interruption is always said; the input is the operator's choice.

- The app is hidden: the status says interrupted and listeners see the broadcast stop. On return it resumes without a press.
- While hidden, the input is not taken again: the desktop's retry of a muted input would ask a microphone the system will not give. On return it is taken once.
- The chosen USB input is unplugged: the status says the input is gone. It does not move to the built-in microphone by itself.
- The built-in microphone chosen shows the warning. A hub's silent audio device shows no level, so the operator can tell.
- Microphone permission refused: the switch stays off, with the way to the system's settings.
- Another device switches its broadcast on: this one goes off, as on the desktop (A3).
- With no internet, a listener on the venue network hears it: the offer is made without waiting for the connection servers (the M3 finding).

### 6.12 Backup (N24, B9, B10; M4.22)

Tests: `files.rs`.

- A file exported by the mobile build's core restores through the desktop's, and the desktop's on a phone: songs, run sheets, settings and backgrounds.
- An export while presenting is a whole snapshot, and presenting carries on.
- The share sheet cancelled: the temporary file is removed and nothing is said.
- Too little space: the export fails with the reason and leaves no partial file.
- A backup from a newer version is refused with the existing message; a damaged file is refused; either leaves the workspace as it was.
- The file holds no device token. Restored on another device, the phone's old remote controls ask for approval again, as the new device's fingerprint is not one they trust (N22).
- A workspace name with a slash or an emoji gives a file name the system accepts.

### 6.13 Pairing (N20, N23, N26, N27, B14, B18; M5.1–M5.3)

Tests: `mobile/fullAccess.test.ts`, `app/joinMethod.test.ts`, `credentials.test.ts`.

Rules: only an administrator gives operator access; the device token is only in the keychain; nothing is merged unless the administrator allowed it; a request that ends without approval leaves the device as it was.

- Approved into the entry's workspace: one entry, now **Operator**; its grant is revoked on the coordinator and deleted from the keychain; no second entry.
- Approved into another workspace: a new **Operator** entry; the remote-control entry and its grant still work.
- The same workspace identifier on another server host is another workspace.
- Refused, expired after fifteen minutes, or cancelled: the new folder is deleted and the entry is unchanged.
- The app is killed while waiting: on the next launch the request is still shown and polled. Killed between the approval and the token arriving: the next poll still gets the token (D29).
- Approved while the app is in the background: it completes on return.
- No internet at **Request full access**: it says the church server is needed, and makes no folder.
- An instance on connection codes asks for a code. A workspace on the public server has no **Request full access**; nor has one this device is already an operator of.
- The first synchronization is cut off: the workspace is listed as **Operator**, presents what it has, and carries on when next opened.
- **Connect to a church** from a local workspace: the backup is made first and offered to the share sheet (B18), and joining carries on if the sheet is cancelled. **Keep both** shows only with `allowMerge`; the four cases of church empty or not, and merge allowed or not, read as on the desktop.
- After it joins, its invitations carry no `l`, and a phone that controlled it as a local workspace must scan and be approved again.
- An administrator removes the device: at its next connection the entry gets its note, the operator features go, and the folder is kept. Changes not yet sent are never sent. A scan then asks to control it, and the list never shows two entries for it. Whether the folder's unsent changes are offered as a backup then is settled in M5.3.
- The keychain refuses the token, or its entry is gone: as on the desktop (`credentials.ts`), the workspace keeps its content and asks to be paired again.
- The folders and the list are there but the keychain is empty, as on a phone set up from another phone's backup: each operator workspace asks to pair again and each remote-control entry asks for approval again; nothing is lost, and nothing is sent without a credential.

### 6.14 Coordinating and the background (N14, B17; M5.4, M5.5)

Tests: `app/liveLink.test.ts`.

Rules: one device holds the presentation (criterion 9); the one that carried on keeps it (D14); a returning device never puts its old state over a newer one.

- Away 20 seconds and nobody carried on: the device returns still holding the presentation, followers and phones reconnect, and the slide is unchanged.
- Away, a desktop carried on and moved three slides: the device returns as a follower on the desktop's slide, with the "another device carried on" notice.
- The same with no internet, where no server decides: both devices end on the desktop's state by the same rule, whichever hears the other first.
- Away with only phones connected: the phones say the presenting device is not responding and wait; a remote control is never offered **Carry on here**.
- Away for less than the silence time (Control Centre, a notification, a glance at the app switcher): no banner anywhere and no change of role.
- The device does not lock itself while it holds a live presentation and shows only controls (B17).
- A desktop's **Use this device** while the tablet is on screen: the tablet follows, as a desktop would.
- The system ends the app while it is away: the next launch reopens the workspace as a follower, or resumes if nobody carried on.
- A grant approved on the tablet with no internet reaches the church server when it is back (D25).
- A phone in viewer mode never holds the presentation.

### 6.15 "Presenting phone" (B13, B20; M5.6)

Tests: `packages/protocol/src/index.test.ts`, `packages/relay`'s tests, `packages/i18n/src/index.test.ts`.

- No `mobile` field reads as a computer; `phone` and `tablet` give their words in the lost-coordinator banner, the role badge, the phone page and app, and the admin app's Devices page.
- A value not known is read as absent, and the hello is accepted (B20).
- Through a relay that strips the field every device says "computer", and nothing else changes. A desktop from before the field ignores it.
- The kind comes from what the platform reports, never from the window's size: the iPad idiom is `tablet`; on Android a smallest width of 600 dp is `tablet` and 599 is `phone`.
- Each new message exists in English, Simplified and Traditional Chinese.

### 6.16 Recording from the device (N28, B11, B12; M5.7, M5.8)

Tests: `packages/audio/src/recorder.test.ts`, the shared `RecordStorage` tests, `app/audioRecord.test.ts`; the core's file commands.

Rules: every recording the server gets is whole and playable; waiting chunks survive the app being killed; a workspace's recordings go only to its own server.

- Chunks written, the app killed, the app reopened: every chunk reads back in order at full size.
- Killed in the middle of writing a chunk: that chunk is dropped, the ones before it are whole, and the recording completes with them.
- Past 500 MB the oldest recording is dropped, and the amount is counted from the files after a restart too.
- Too little free space to write a chunk: the status says recordings are not being kept; the broadcast carries on.
- The app hidden for 50 seconds during a broadcast: two recordings, each playable, each as long as its time on screen, with no silent join inside either, and the presentation log lines up with both (R5, R16).
- A mute shorter than the input's grace does not split the recording.
- A stretch offline: chunks wait, then go up in order; a gap the server reports is sent again; a recording the server refuses for good is dropped (as `audioRecord.ts` does now).
- Workspace A's waiting chunks are never sent to workspace B's server after switching; they go when A is next opened. Removing A with chunks waiting says so first.
- A local workspace, or a church server that takes no recordings: nothing is recorded, and the words under the switch do not say it is.
- The recording is opened with the type the web view reports, MP4 with AAC or WebM with Opus, and the server's check accepts both; a type it does not know is refused before any chunk is queued.
- The desktop's queue stays in IndexedDB, with its recordings from before the change still sent.

### 6.17 Versions (M4.2, M5.9)

Tests: `app/serverInfo.test.ts`, `packages/protocol/src/index.test.ts`, `packages/store`'s migration tests.

- The app steps down to a church server one protocol version older and still pairs, synchronizes and presents (`negotiateProtocol`).
- A workspace not opened since before an app update migrates when it is opened, not at launch; the others are untouched until then.
- A phone on a newer version and a desktop on the last release in one workspace: each follows the other, and the desktop says "computer".

### 6.18 What only a device can show

These are not unit tests. They are checked at M4.23 and M5.9, and again in the M7 walkthrough. Each is here because it depends on the system, not on a rule of ours; when one fails, the fix should come with a unit test for whatever rule it uncovers.

- **Touch and layout:** every control at least 44 points; nothing needing a hover; the field being edited and **Save** in view with the keyboard up; no dialog wider than a 360-point screen in any language; the desktop's window looking as before (before-and-after pictures).
- **Pickers and permissions:** the photo and file pickers on iOS and Android; a photo still in iCloud; each permission prompt, refused and granted.
- **Presenting:** AirPlay stopped and started, another app opened, the device locked; a call, Control Centre or a notification over Presenter Mode; the iPhone's silent switch and a presented video; a 4:3 projector and a 16:9 TV; a wired display on iOS 27.
- **The network:** a phone joined to the presenting phone's personal hotspot; HTTPS from Android to the public server and a church server.
- **Audio:** a phone call during a broadcast; a presented video's sound not picked up twice by the broadcast; what iOS and Android record being accepted by the server and played in the admin app.
- **The background:** how long each system takes to suspend the app; the coordinating iPad locked with AirPlay on, and what followers and the TV then show.
- **Start-up:** the blank time when a workspace opens (B1).

## 7. M6 — Store release (M)

Broken down on 30 November 2026, from the code at version 2.17.1. M6 does not wait for M4 and M5 as a whole: it is in two parts.

- **Part one, beside M4** (`M6.1`–`M6.8`): signed builds reaching TestFlight and Google Play's internal track, and **Open in Worship Q**. It needs only M2's app. Testers then get M4's builds without a cable, and the first upload gives the certificate Android's App Links need.
- **Part two, after M5's check** (`M6.9`–`M6.15`): what the stores ask about the finished app, the two reviews, the website, and switching router links on.

**Done when (from the plan):** **Open in Worship Q** opens the right workspace from Firefox on an iPhone, an iPad and an Android phone, with the app closed and with another workspace open, and the page still offers the phone page or the store links without the app; **Worship Q** is in both stores. Router links are switched on only after both.

### Where things stand

1. **No build is signed for a store.** `gen/apple/ExportOptions.plist` says `debugging`, Android's release build has no signing set, and its version code falls back to 1. Every build so far went to a device by cable.
2. **Nothing in CI builds the app.** The `mobile` job compiles the core for iOS and Android and stops there. `release.yml` builds the Mac and Windows installers when a release is made, and nothing else.
3. **The version script knows the desktop's files only** (`scripts/version.mjs`). The mobile configurations inherit the version from `tauri.conf.json`; no build number exists.
4. **The app reads two kinds of link** (`readScanned`): `https://app.worship-q.com/j#…` and a direct link to a church server's phone page. No `worship-q://` scheme is registered: iOS has no URL types, and Android's only link filter is the verified `https` one.
5. **A link that starts the app on iOS comes through `launch_link.rs`,** which reads a universal link from the scene's user activities. A custom-scheme link arrives in the scene's URL contexts, which it does not read.
6. **The router page has three views** (`routerView`): continue to the church's phone page, app only, or an incomplete link. Its store links are empty, so it says the app is not in the stores yet. Its script is inline, by its Content-Security-Policy.
7. **`assetlinks.json` holds one development computer's debug key.** `apple-app-site-association` is final.
8. **The desktop's router links are off** (`ROUTER_LINKS` in `inviteLink.ts`), except for a local workspace with no internet, which has no server to link to (M3.3).
9. **The website offers Mac and Windows downloads only,** and its privacy page speaks of "your computer" and of updates from GitHub.
10. **Google Play:** the organisation account is verified and the app is created with its package registered; nothing is uploaded. **Apple:** the membership and the bundle identifier exist, and the user-assigned device name entitlement is requested and not yet granted (M2.17).

### Decisions for M6 (proposed)

Those marked **P** are proposed here and wait for the owner. Those marked **O** are the owner's to answer: they are declarations to Apple or Google, or accounts only the owner holds.

| # | Decision |
| --- | --- |
| C1 | **P.** The first signed builds are made and uploaded by hand from a Mac (M6.1), and the workflow is written from what that needed (M6.3). Signing has too many settings to find out one CI run at a time. |
| C2 | **P.** The workflow is `mobile-release.yml`, started by hand only, with the platform and the branch or tag as inputs. It uploads to TestFlight and to Play's internal track and nowhere else: sending a build for review, and releasing it, are done in the consoles by a person. A desktop release never starts it (N33). |
| C3 | **P.** The build number is the workflow's run number plus a fixed offset, so it only ever goes up. The offset exists because the first builds are uploaded by hand, and because renaming the workflow file would start its run numbers again at 1. |
| C4 | **P.** Signing: on iOS an App Store Connect API key, which signs and uploads; on Android our own upload key, with Google keeping the app signing key (plan). The secrets live in a GitHub environment that only this workflow uses, and in the password manager. |
| C5 | **P.** `worship-q://j#<fields>` is read exactly as `https://app.worship-q.com/j#<fields>`, with the same checks (N13, N22). Anything else under the scheme is not an invitation. The fragment is passed on unchanged. |
| C6 | **P.** The page's **Open in Worship Q** is an ordinary link the visitor taps. There is no timer, no attempt to detect the app and no fallback that forwards: tapped without the app, the browser says it cannot open the link, and the page's other choices are still there (criterion 24). |
| C7 | **P.** At release `assetlinks.json` holds Play's app signing certificate only. The development debug key goes: it lets any build signed with that one computer's key claim the links. The upload key is added only if testers install builds signed with it. |
| C8 | **P.** The store pages are in English, Simplified and Traditional Chinese, as the app is. |
| C9 | **P.** Router links are switched on in a desktop release of their own, after both stores show the app and M6.7 has passed, so the change can be told apart and undone by itself. |
| C10 | **O.** Export compliance. The app uses encryption (TLS, with its own pinned certificates on the venue network). Apple asks at every upload unless the answer is written in the app; the owner decides the answer and whether it qualifies for the exemption. |
| C11 | **O.** The privacy answers. The app has no account, analytics or crash reporting, and the public server logs an address only when it refuses a request. Whether that counts as data collected, in Apple's privacy label and Google's Data safety form, is the owner's declaration. |
| C12 | **O.** Countries, price and age rating. Proposed: free, every country the stores offer, the lowest age rating the questionnaires give. Mainland China's App Store asks for a filing number before an app is listed there, to be confirmed; leaving it out at first is the simple course. |
| C13 | **O.** Who the testers are, and the support address the stores show. |

### Part one: builds and Open in Worship Q

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M6.1 | **The first signed builds, by hand (C1).** An iOS build exported for App Store Connect and an Android app bundle signed with the upload key, each uploaded once: to TestFlight and to Play's internal track. Every setting it took is written into the runbook (M6.8). Whatever the first uploads complain about is fixed here: the export options, a privacy manifest if Apple asks for one, the export compliance key once C10 is answered, Play's checks on the bundle. Play then shows its app signing certificate. | M | — |
| M6.2 | **Version and build number (C3).** The mobile builds take the repository's version, and a build number from one function, in `scripts/version.mjs`, that the workflow calls. `version:check` also covers the mobile configurations. Unit tests. | S | — |
| M6.3 | **The workflow (C2, C4).** `mobile-release.yml`: builds the interface, then the iOS app on a Mac runner and the Android bundle on Linux, signs both, and uploads them. Secrets from their environment. A test reads the file and fails if it can be started by anything but hand. | M | M6.1, M6.2 |
| M6.4 | **Play's certificate in `assetlinks.json` (C7).** The fingerprint from Play's **App signing** page, not from the list of three keys already shown there. The router is deployed, and Android reports the link as verified for a build installed from Play. The debug key stays until release so cabled builds keep opening links, and M6.14 removes it. | S | M6.1 |
| M6.5 | **The app opens `worship-q://` links (C5).** `readScanned` reads the scheme; the scheme is registered for iOS and Android in the mobile configurations, on Android in a filter of its own with no verification; `launch_link.rs` also keeps a custom-scheme link that started the app. The same paths as an `https` link from there on, B16's question included once M4 has it. Unit tests. | M | — |
| M6.6 | **Open in Worship Q on the page (C5, C6).** `routerView` gives the app link for an invitation with a server and for one without; the page shows the button, with words saying it is for people who have the app, in three languages. Nothing for an incomplete link. Unit tests. | S | M6.5 |
| M6.7 | **Open in Worship Q on devices**, recorded in the spike results: from Firefox, Chrome and Safari on an iPhone and an iPad, and Chrome and Firefox on Android; with the app closed, open on the list, and open in another workspace; with no app installed, where the page still offers the phone page or says the app is needed. The Android phone when it arrives; the emulator until then. | S | M6.5, M6.6 |
| M6.8 | **The runbook.** `docs/mobile-release.md`: the secrets and where each comes from, how to renew them, how to run the workflow, and what is checked by hand at every upload: Play's automatic protection is off (plan), the build number went up, the build opens an invitation link. | S | M6.3 |

### Part two: the stores

| Task | What | Size | Needs |
| --- | --- | --- | --- |
| M6.9 | **Privacy for phones and tablets (C11).** The website's privacy page says what the app does on a phone: the camera for scanning, the microphone for broadcasting, the local network, photos and files the operator picks, the keychain, and updates through the stores, not from GitHub. In three languages. Apple's privacy label and Google's Data safety form are filled from it, and the app's privacy manifest agrees with both. | M | M5.9 |
| M6.10 | **The store pages (C8, C12).** The name's availability in both stores (N11); subtitle, description, keywords, category, support and privacy addresses; age and content ratings. Screenshots of the finished app for an iPhone, an iPad, an Android phone and a tablet, in three languages: from the repository's screenshot tool if it can draw the phone screens at the stores' sizes, else from the simulators. | M | M5.9 |
| M6.11 | **Apple's review.** The review notes: how to try the app with nothing else (**New local workspace**, a song, **Present on this device**), a short film of remote control with a desktop, and why the app plays audio in the background, uses the local network, the camera and the microphone. Sent as soon as M5 is stable, as the first review takes longest. What the review asks for is fixed and sent again. | S | M6.9, M6.10 |
| M6.12 | **Google's review.** The same notes as app access instructions, the content rating and target audience, then from the internal track to production. Automatic protection checked off for the release (plan). | S | M6.9, M6.10 |
| M6.13 | **The website and the router's store links.** The download section gains the App Store and Google Play; the phone remote page says there is an app; the router page's `STORES` are filled, so it stops saying the app is not in the stores. Unit tests. Published when both stores show the app. | S | M6.11, M6.12 |
| M6.14 | **Router links on (C9, C7).** `ROUTER_LINKS` on in a desktop release; the development key out of `assetlinks.json`. A server the router does not carry keeps its direct link (N31), and an older desktop's QR codes keep working. Closes G15. | S | M6.13, M6.7 |
| M6.15 | **The "done when" on devices.** The app installed from each store on a device that never had it; a QR code from the released desktop opens it; on a phone without it the page offers the church's phone page and both stores. | S | all |

### Unit tests for M6

As in §6: each decision is in a module a test can call, and what only a device or a store can show is listed apart.

**Reading the scheme (C5; M6.5).** `packages/protocol/src/invitation.test.ts`

- For every shape of invitation (a church workspace, a local one online, a local one with no internet, each with and without venue network hints), the `worship-q://j#…` link reads to exactly what the `https` link reads to.
- Values that need encoding survive the trip from the `https` link's fragment to the scheme's unchanged.
- `worship-q://j`, `worship-q://j/` and `WORSHIP-Q://J` with a fragment are read; `worship-q://other#…`, `worship-q://#…`, and `worship-q://j` with no fragment or with an incomplete one are not.
- A server the router would refuse is refused here too, and a field that is not an invitation's is ignored: nothing in a link can carry a grant.
- The link is read from its text, not from `URL`'s host and path: web views disagree on how they split a scheme they do not know. The test feeds the reader both splits.

**The link that starts the app (M6.5).** `apps/desktop/src/mobile/links.test.ts`, `launch_link.rs`

- A custom-scheme link given by the plugin, by the core, or by both is opened once.
- A custom-scheme link arriving while the app starts is kept and opened after the list has loaded, as an `https` one is.
- In the core, choosing between a universal link and a URL context is a function with no UIKit in it: either alone is kept, the first one wins when both are there, and a later link never replaces the one that started the app.

**The page (C5, C6; M6.6).** `packages/protocol/src/invitation.test.ts`, `apps/router/src/j/words.test.ts`

- `routerView` gives the app link for an invitation with a server and for one without, and none for an incomplete link.
- The app link is `worship-q://j` followed by the fragment as it came, whatever the fragment holds, so nothing in it can change the scheme or the target.
- The view has nothing that says when to open the link: there is no delay or automatic step to test, because there is none (criterion 24).
- Every language has the new sentences, and the English page has no Chinese.

**The builds agree with the router (M6.2–M6.5, M6.13).** `apps/desktop/src/mobileConfig.test.ts`, a test for `scripts/version.mjs`

- Both mobile configurations register the scheme `worship-q`. Android's filter for it is separate from the verified `https` one, which is unchanged.
- Each fingerprint in `assetlinks.json` is 32 bytes in the form Android expects, and the package is the Android build's.
- The build number goes up with the run number, is never below the offset, and fits both stores' limits; the version is the repository's on both platforms.
- `mobile-release.yml` starts only by hand: no push, tag, release or schedule.
- The Google Play link on the website and on the router page names the Android build's package, and the App Store link is an `apps.apple.com` address. With one store filled, the router page shows that one and does not say the app is missing.

**Router links (C9; M6.14).** `apps/desktop/src/app/inviteLink.test.ts`

- Switched on, a church server the router carries gets a router link, and one it does not (an IP address, `http`, a path) keeps its direct link.
- A local workspace with no internet has the same router link on and off.
- A router link and the direct link for the same workspace open the same list entry in the app (already in `invitation.test.ts`; kept).

**What only a device or a store can show.** Checked at M6.7 and M6.15.

- Each browser's own behaviour on the button: Safari's banner beside it, Firefox and Chrome on iOS, a tap with no app installed.
- The link starting the app from closed on iOS, which no test can drive.
- Android reporting the `https` link as verified after M6.4.
- The signing itself, and whatever each store's upload and review turn up.

### Order

Part one can start now. M6.1 and M6.2 first, then M6.3 → M6.8, with M6.4 as soon as Play shows its certificate. M6.5 → M6.6 → M6.7 run beside them and need no signed build, only a cable.

Part two starts when M5.9 has passed: M6.9 and M6.10 together, then M6.11 and M6.12 at once, since each review takes its own time. M6.13 when both are approved, M6.14 after it, M6.15 last. M7's walkthrough runs on the builds under review, before M6.13 makes anything public.

### Risks

- **Apple's first review.** An app that needs a computer to do most of what it does may be asked to show it works alone. That is what M4's local workspace is for, and why the first submission waits for M5.
- **The background audio mode** must be justified by listening, which the user starts. The notes say so, and the app uses it for nothing else (spike).
- **The owner's answers (C10–C13)** are needed before M6.1's first upload (C10) and before part two (the rest). None blocks M6.5 to M6.7.
- **Play's automatic protection** can make an installed app ask for a connection. It is checked at every upload, by hand, because turning it off does not carry over (plan).

