# Worship Q — Media Through AI Assistants: Discovery

**Date:** 29 November 2026
**Status:** Discovery. Nothing is built. Read from the code after the [MCP plan](mcp-plan.md) was merged (PR #56), and from the assistants' documentation and developer reports as of this date. Several findings are from developer reports, not official documentation, and are marked so; §6 lists what to test before building.
**Source:** the project owner's request of 29 November 2026; `apps/server/src/mcp`, `apps/server/src/app.ts`, `apps/server/src/storedUploads.ts`; the sources in §8.

The question: can a coworker forward a slide deck, PDF, poster or video from WhatsApp to ChatGPT or Claude on their phone, and have the assistant put it in the library or on a run sheet through the church server's MCP endpoint?

The case that matters is the phone. The projector team gets a file from the pastor in WhatsApp and shares it straight into their assistant: "put this on Sunday's run sheet after the sermon". Anything that needs a second app, a browser or a computer misses the point. The desktop app, and the phone app in development, already upload media.

## 1. Answer in short

**Partly, and not reliably yet on the phone.**

- **Through the model: no.** An assistant never holds an attachment's bytes. Images become vision input and PDFs become extracted text, so it cannot put the file into a tool's JSON arguments. Writing it out as base64 garbles or truncates anything but a tiny file. The core MCP specification has no file argument.
- **ChatGPT: there is a direct mechanism, but it fails in exactly this case.** A tool can declare file arguments (`openai/fileParams`), and ChatGPT then hands the server a temporary download link for the attached file. Developers report two problems:
  - the iOS and Android apps send a placeholder instead of the link;
  - on ChatGPT web, developer-mode connectors (how a church adds its own server) may not get files at all, while the desktop app did.
- **Claude: the official mechanism is closed to a church's own server.** Claude's file transfers (beta) reach only connectors linked to a Connectors Directory listing. Anthropic's help says, "With custom connectors, Claude can't use file transfers."
  - **A workaround exists, but it is fragile.** Claude's code sandbox, which works in the phone apps too, can see attached files. It could send one to a short-lived address the server gives it, but only if the person allows the sandbox network access to all domains.
- **Cost to try:** the server work behind any of these is the same (§5). Doing ChatGPT's mechanism first is cheap, and the tool can say plainly when the file did not arrive.

## 2. What exists today

- **The upload pipeline works, but the MCP layer cannot reach it.** `app.ts` keeps it inside `buildServer`:
  - **Receiving:** `receive()` streams a request body to a file, counting bytes against the limits and hashing as it goes.
  - **Converting:** `makeDeck` turns an image (with sharp, `images.ts`) or a slide deck or PDF (LibreOffice and Ghostscript, `decks/convert.ts`, one at a time through a queue) into a `Deck`.
  - **Storing:** `storedDeck`, `findStoredVideo` and `rememberVideo` keep each file once by SHA-256 (U28).
  - **Where files go:** `uploadDir` picks the Church Library's folder when the workspace manages that type.

  The functions in `storedUploads.ts` and `images.ts` are exported, but `makeDeck`, the queue and `uploadDir` are closures, and `receive()` takes a Fastify request.
- **Records:** a deck, PDF or image is a song with `deck` set and `lyrics` from the deck's text. A video is a song with `video: {file, source, width, height, durationSeconds, bytes, autoplay}` (`VideoSchema`, `packages/protocol/src/records.ts`). The server writes such records through `McpContent.write` like any other, so the existing rules apply: workspace reach, `workspace-not-ready` and `confirm-date`.
- **Videos:** the server never reads a video's size or length. The desktop reads them before uploading (U14), and the server has no ffprobe.
- **Limits:** images 25 MB; slide decks, PDFs and videos 200 MB (`WORSHIP_Q_MAX_*_MB`, `media.ts`).
- **Network:** a church server can already fetch from the internet (it does for Bible providers and OIDC), so it can download a file from a link the assistant gives it.

## 3. ChatGPT: `openai/fileParams`

**How it works.** A tool lists the top-level arguments that take files in `_meta["openai/fileParams"]`, and declares each as an object with `download_url` and `file_id` (plus optional `mime_type` and `file_name`). When the person attaches a file and the model calls the tool, ChatGPT replaces the argument with that object. The server fetches the bytes from the temporary `download_url`. It should do this straight away, and never log, store or return the link.

**What developers report:**

- **Mobile:** uploads from the ChatGPT iOS and Android apps arrive as incomplete references, not download links, while the same tool works on the web (openai-apps-sdk-examples #185). As of September 2026 it is still cited as open (#237).
- **Developer-mode connectors:** one developer found that ChatGPT web never filled the file argument for their developer-mode connector across several schema variants. Later the same connector, called from the ChatGPT desktop app, received the file and fetched it. Their open question is whether developer-mode ChatGPT web is excluded on purpose. A church server can only be added in developer mode, on a paid plan.
- **Missing argument:** a report says the file argument is missing entirely on about one call in ten, and a retry usually carries it (#237).
- **Not confirmed:** the official limits on file types and size. The OpenAI developer site was unreachable from the environment used for this discovery.

**What this means.** It is worth building because it costs little once §5 exists, and it fits the WhatsApp case exactly if OpenAI fixes the mobile apps. Until then, the tool must detect a missing or placeholder file and say what to do. For example: "ChatGPT didn't pass the file. Try ChatGPT on a computer, or add it from the Worship Q app."

## 4. Claude

### 4.1 File transfers (beta): not for a church's own server

Claude's beta file transfers use an experimental MCP extension, File Uploads and Downloads (`io.modelcontextprotocol/files`):

1. A tool marks an argument with `x-mcp-file`. Claude sends the file's id, name, type, size and SHA-256 digest.
2. The server answers `upload_required` with a target address.
3. Anthropic's servers send the bytes there, and Claude calls the tool again.

The design is good, and it is where MCP is heading. But it needs MCP revision 2026-07-28, a connector linked to a Connectors Directory listing, and storage hosts approved by Anthropic. Claude sends no files to a connector added by URL, which is how every church adds its server.

### 4.2 The code sandbox: possible, fragile

In a chat with "Code execution and file creation" on, Claude works in a sandbox. Files attached in the chat are available there. Anthropic's help says this feature works on every plan, on the web, desktop and the iOS and Android apps.

A server tool could therefore give Claude a short-lived upload address: single use, a few minutes, tied to the user, workspace and date. Claude would send the attached file there from the sandbox, for example with `curl -T`.

- **The obstacle:** network access. By default the sandbox reaches only package registries.
  - For Free, Pro and Max users, the person turns on network egress in Settings → Capabilities. The help describes no per-domain choice for them.
  - On Team and Enterprise, an owner can add the church's domain. For Cowork, Anthropic documents that only "All domains" lifts its upload blocks. Whether a custom allowed domain accepts uploads from a chat's sandbox is not stated, and has to be tested.
- **Other drawbacks:**
  - Developers report bugs where the egress proxy ignores "All domains".
  - Allowing all domains is a broad change to ask of a volunteer.
  - It relies on the model running the command correctly every time.

Keep it as an experiment for churches that want it, not something to promise.

## 5. Server work shared by every path

Whatever reaches the server, it arrives as bytes, from a download link or from an upload. One piece of work serves all paths:

1. **A media service:** lift `makeDeck`, `storedDeck`, the conversion queue, `uploadDir` and a `receive` that takes any `Readable` out of `buildServer`, so the HTTP routes and the MCP tools share them.
2. **An `add_media` tool:**
   - takes `{workspace, date?, after?, title?, confirmed?}` plus a file argument, declared for ChatGPT with `openai/fileParams`;
   - fetches the file within the media limits, converts it, and adds it to the library, and to the run sheet if a date is given;
   - reuses a file already stored, by its hash (U28);
   - keeps the run sheet rules: all or nothing, confirming the date, and the workspace must have content.
3. **Videos need their size and length.** Two ways:
   - add ffprobe to the Docker image, at the cost of image size;
   - read them from the MP4/MOV header (`moov` → `mvhd`, `tkhd`) in TypeScript. This covers what phones send, though WebM would still need ffprobe.
4. **Optional, Claude only:** a single-use upload address for the sandbox route in §4.2, under the same limits.

## 6. What to test before building

A short spike with a test server on HTTPS, before committing to §5:

| Assistant | Surfaces | Files | Check |
| --- | --- | --- | --- |
| ChatGPT, developer-mode connector | iOS, Android, web, desktop | PDF, PPTX, JPEG/PNG poster, MP4 shared from WhatsApp | Does the tool receive a working `download_url`? On which surfaces? Size limit? |
| Claude, custom connector, code execution on | iOS, Android, web | The same | Is the attached file in the sandbox? Can it reach the church server with egress "All domains", and with a Team allowed domain? |

Also check, per assistant:

- which file types the phone app accepts when sharing from WhatsApp (slide decks and videos in particular);
- whether it tells the person when a tool received no file.

## 7. Options not taken

- **An upload link the person opens in a browser:** works everywhere. But it is a second step, and someone willing to take it can use the Worship Q app instead (the owner's view, 29 November 2026).
- **A widget with a file picker inside the chat (MCP Apps):** `window.openai.uploadFile` is ChatGPT-only and the shared MCP Apps standard has no upload. It would also make the person pick the file again.
- **One published Worship Q connector for every church:** a single ChatGPT app and Claude Directory listing on a Worship Q domain, signing people in to their own church's server. It is the only route to Claude's file transfers, and it may avoid ChatGPT's developer-mode limits. It is also a large project: multi-church sign-in and routing, OpenAI and Anthropic review, and every church's files passing through a service the project runs. Reconsider only if §3 and §4.2 stay unreliable.

## 8. Sources

- OpenAI Apps SDK reference, file params: https://developers.openai.com/plugins/reference (not reachable from this environment; facts taken from the developer reports below)
- Mobile uploads send incomplete references: https://github.com/openai/openai-apps-sdk-examples/issues/185
- File argument missing on some calls: https://github.com/openai/openai-apps-sdk-examples/issues/237
- Developer-mode connector not receiving files on ChatGPT web, but on desktop: https://github.com/thaynes43/cigar-journal/issues/202
- Community thread on file inputs: https://community.openai.com/t/file-input-parameters-to-tools/1371839
- Claude file transfers (beta): https://claude.com/docs/connectors/building/files
- Custom connectors and file transfers: https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
- Code execution and file creation, plans and mobile: https://support.claude.com/en/articles/12111783-create-and-edit-files-with-claude
- Cowork network access and upload blocks: https://claude.com/docs/cowork/guide/network-access
- Egress proxy bug reports: https://github.com/anthropics/claude-code/issues/93562, https://github.com/anthropics/claude-code/issues/34690
- Draft MCP file uploads extension: https://github.com/modelcontextprotocol/experimental-ext-file-uploads
