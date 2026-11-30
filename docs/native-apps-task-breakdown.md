# Worship Q — Native Apps Task Breakdown

**Drafted:** 26 November 2026
**Status:** M0 done for Apple devices and Windows discovery, Android waiting for a device ([spike](spikes/native-apps.md)). M1 done: the router page is live and the desktop's router links are switched off until release. **M2 done** on the `m2-mobile-build` branch for Apple devices: M2.1–M2.18, with the device checks (M2.15) passed on an iPhone and an iPad on 28 November 2026 ([results](spikes/native-apps.md#m2-device-checks-m215)); the Android phone's checks wait for the device. **M3 done** (§4) for Apple devices and Windows, merged on 30 November 2026 ([iphren/worship-q#64](https://github.com/iphren/worship-q/pull/64)): M3.1–M3.7, with the device checks (M3.7) run on the iPhone, the iPad, the Mac and the Windows PC on 30 November 2026 ([results](spikes/native-apps.md#m3-device-checks-m37)), all six passing, some when repeated after fixes, and the remaining questions closed without further investigation; the Android phone's checks wait for the device; M4 is to be broken down next, and later milestones after it.
**Source:** the [native apps plan](native-apps-plan.md), the [spike results](spikes/native-apps.md), and the code at version 2.15.0 (protocol version 11).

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

### Order

M3.1 → M3.2 → M3.3 and M3.6. M3.4 can start at once, beside them, as it is Windows and Rust only; M3.5 follows it. M3.7 last.

Each task, or a few small ones together, is a pull request. The desktop, the phone page and the app keep working after every one.
