/**
 * Remote control, on every operator device: approves phones and other browsers, gives them
 * the live presentation to navigate, and applies their commands or forwards them to the
 * coordinator (decision D25).
 *
 * Scanning an invitation requests access; it never grants control by itself. An operator
 * approves each request after checking that the code on the phone matches the one shown
 * here. An approval gives the phone a grant it uses to reconnect, until an operator
 * disconnects it. The grant belongs to the workspace: it is registered with the coordinator,
 * which shares the list with every operator device, so the phone can later connect to any
 * of them. Remote controllers navigate the live run sheet and add, remove and reorder its
 * items, finding songs with the operator's search. They cannot edit songs, go live with
 * another date, or change settings. Each edit is shown to the operators, with a way to undo
 * it on the coordinator.
 */
import {
  isCompatibleProtocol,
  isRemoteEdit,
  OBS_ERRORS,
  RemoteToHostSchema,
  songBadge,
  type AudioPhone,
  type AudioSignal,
  type CommandOrigin,
  type HostToRemote,
  type RemoteAudioView,
  type ObsCommand,
  type ObsResult,
  type ObsSnapshot,
  type RemoteObsView,
  type RemoteCommand,
  type RemoteDevice,
  type RemoteSongResult,
  type RemoteView,
  type RemoteToHost,
  type Song,
  type WorkspaceGrant,
  fromUsfm,
  type BibleAnswerError,
  type BibleSearchResponse,
  type BibleVersionInfo,
  type Passage,
  type Reference,
  type Toc,
} from '@worship-q/protocol';
import type { RunSheetChange, Session } from '@worship-q/session';

/**
 * The Bible as this desktop has it, for phones (B26): the church's versions through the
 * church server, and the contents saved here.
 */
export interface RemoteBible {
  /** The versions the church offers, and the workspace's in order. */
  versions(): Promise<{ offered: BibleVersionInfo[]; versions: string[] }>;
  setVersions(versions: string[]): Promise<void>;
  toc(version: string, chapter?: { book: string; chapter: number }): Promise<Toc | null>;
  passage(versions: string[], reference: Reference): Promise<Passage>;
  search(version: string, query: string): Promise<BibleSearchResponse>;
}

/** The code of a Bible error, for a phone's answer. */
function bibleError(error: unknown): BibleAnswerError {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'not-offered' ||
    code === 'not-found' ||
    code === 'too-large' ||
    code === 'unavailable' ||
    code === 'offline'
    ? code
    : 'unavailable';
}

/** How the host reaches remote connections: through the instance relay, or the venue network. */
export interface RemoteLink {
  /** Sends to one connection, or to every connection when `to` is omitted. */
  send(to: string | undefined, message: HostToRemote): void;
  drop(to: string): void;
  /**
   * True for a phone that reached this device directly on the venue network (native apps
   * plan M2.8), which may have no internet to load files from the server.
   */
  local?(to: string): boolean;
}

export interface RemoteRequest {
  connection: string;
  name: string;
  /** Shown on both screens, so the operator approves the phone they can see. */
  code: string;
  at: number;
}

export interface RemoteController {
  connection: string;
  grantId: string;
  name: string;
}

/** A run-sheet edit made from a phone or another computer, shown until dismissed or expired. */
export interface RemoteNotice {
  id: string;
  /** The controller's or the computer's name. */
  name: string;
  change: RunSheetChange;
  at: number;
  /** False for an edit applied elsewhere, which only the coordinator can undo (D24). */
  undoable: boolean;
}

/**
 * How this device takes part in the workspace's shared live state (plan M2). Absent when
 * it presents alone.
 */
export interface RemoteCoordination {
  /** True while this device holds the live state and applies phone commands itself. */
  readonly coordinating: boolean;
  /** Sends a phone's command to the coordinator; resolves with whether it was applied. */
  forward(id: string, origin: CommandOrigin, command: RemoteCommand): Promise<boolean>;
  /** Tells the coordinator about a new approval, so every operator device accepts it. */
  registerGrant(grant: WorkspaceGrant): void;
  /** Tells the coordinator a grant, or every grant when null, was revoked. */
  revokeGrant(id: string | null): void;
  /** Tells the coordinator which phones are connected through this device. */
  phones(phones: { grantId: string; name: string }[]): void;
}

/**
 * OBS for phones (OBS control plan M2.8, M4): what they are shown, where their commands go,
 * and whether any of them shows the live monitor. Absent where OBS is not available.
 */
export interface RemoteObs {
  view(): RemoteObsView | null;
  command(command: ObsCommand): Promise<ObsResult>;
  /** Whether any phone connected here shows the live monitor. */
  watching(watching: boolean): void;
}

/**
 * Live audio for phones (live audio plan M4): what they are shown, and where their signals
 * go. Absent where live audio is not available.
 */
export interface RemoteAudio {
  view(): RemoteAudioView | null;
  /** A phone's signal for the broadcaster, in its name (D25). */
  signal(phone: AudioPhone, signal: AudioSignal): void;
  /** A phone's grant was revoked: all its sessions are closed at the broadcaster (M4.2). */
  gone(grantId: string): void;
  /**
   * A phone has been away from this desktop for the grace: the sessions it opened through
   * this desktop are closed. It may be listening on through another desktop (§3.9).
   */
  left(grantId: string): void;
}

/** A phone gone this long, without coming back with its grant, has its audio closed. */
export const PHONE_AUDIO_GRACE_MS = 10_000;

/** How long an invitation in a QR code or link stays valid. */
export const INVITE_MS = 15 * 60 * 1000;
/** A request not answered in this time is dropped. */
const REQUEST_MS = 5 * 60 * 1000;
/**
 * Views are sent to phones at most this often. A change after a quiet spell is sent at once,
 * and those that follow it within this time are sent together at its end, so a lone change
 * never waits on a timer, which the system may hold back while the window is out of view.
 */
const VIEW_DELAY_MS = 80;
/** Commands a view lists as included in the video's clock. */
const VIEW_COMMANDS = 32;
/** How long the operator is shown a remote edit, and can undo it from the notice. */
export const NOTICE_MS = 20_000;
/** Songs sent for one search; the phone asks for more by typing more. */
const SEARCH_LIMIT = 50;
const PREVIEW_LINES = 4;

function randomToken(bytes = 18): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...data))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomCode(): string {
  return String(crypto.getRandomValues(new Uint32Array(1))[0]! % 10000).padStart(4, '0');
}

/** The live presentation as a remote controller sees it. */
export async function buildRemoteView(
  session: Session,
  workspaceName: string,
): Promise<RemoteView> {
  const live = session.live;
  const previous = session.presentingPreviousContent;
  // On this computer's clock, also while it follows another: phones only know this one's.
  const video = live?.video ? session.videoClock(live.video.itemId) : null;
  // The same items the coordinator's snapshot carries to other computers (plan M1.6).
  const items = session.isLive ? await session.snapshotItems() : [];
  return {
    workspaceName,
    status: session.isLive ? 'live' : 'ended',
    date: session.liveDate,
    items: items.map((item) => ({
      itemId: item.itemId,
      title: item.title,
      removed: item.removed,
      kind: item.kind,
      ...(item.badge ? { badge: item.badge } : {}),
      pieces: item.pieces.map((piece) => ({
        id: piece.id,
        lines: piece.lines,
        block: piece.block,
        ...(piece.thumbnail ? { thumbnail: piece.thumbnail } : {}),
        ...(piece.textless ? { textless: true } : {}),
        ...(piece.passage ? { passage: piece.passage } : {}),
      })),
    })),
    presented:
      session.isLive && live?.presented && !previous
        ? { itemId: live.presented.itemId, pieceId: live.presented.pieceId }
        : null,
    lastShown:
      session.isLive && live
        ? Object.fromEntries(
            Object.entries(live.lastShown).map(([itemId, shown]) => [itemId, shown.pieceId]),
          )
        : {},
    previousContent: previous,
    blank: session.isLive && (live?.blank ?? false),
    editable: session.isLive,
    // The presented video item's clock, for the phone's control bar (M6.6).
    video:
      live && video && !previous
        ? {
            itemId: video.itemId,
            playing: video.playing,
            position: video.position,
            at: video.at,
            durationSeconds: video.durationSeconds,
            ...(video.captions !== undefined ? { captions: video.captions } : {}),
            commandIds: live.appliedCommandIds.slice(-VIEW_COMMANDS),
          }
        : null,
  };
}

/** A song as a remote controller's search shows it. */
export function remoteSongResult(song: Song): RemoteSongResult {
  const badge = songBadge(song);
  const preview = song.video
    ? []
    : song.website
      ? [song.website.url]
      : song.deck
        ? (song.deck.pages.find((page) => page.text.length > 0)?.text ?? [])
        : song.lyrics.split('\n').filter((line) => line.trim() !== '');
  return {
    id: song.id,
    title: song.title,
    kind: song.website ? 'website' : song.deck ? 'deck' : 'lyrics',
    ...(badge ? { badge } : {}),
    preview: preview.slice(0, PREVIEW_LINES),
  };
}

/** Websites added by their address from phones, through this desktop (protocol version 8). */
export interface RemoteWebsites {
  /** The church server passes a phone's website on: it speaks protocol 8. */
  available(): boolean;
  /** The page's title, which a phone cannot read; null when it could not be read. */
  title(url: string): Promise<string | null>;
}

/**
 * Slide thumbnails sent from this desktop: to every phone of a server that keeps no files
 * (public server S7), and to phones on the venue network, which may not reach the server
 * (native apps plan M2.8). `read` gives a thumbnail's bytes as base64, or null when this
 * computer lacks it.
 */
export interface RemoteThumbnails {
  read(name: string): Promise<string | null>;
  /** Every phone is sent them, as the server keeps none; otherwise only local phones. */
  everyone: boolean;
}

/** How long a phone's website waits for its page's title before it is named by its host. */
const WEBSITE_TITLE_MS = 3000;

export class RemoteHost {
  private link: RemoteLink | null = null;
  private invites: { secret: string; at: number }[] = [];
  private readonly requests = new Map<string, RemoteRequest>();
  private readonly controllers = new Map<string, RemoteController>();
  private notices_: RemoteNotice[] = [];
  private readonly noticeTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<() => void>();
  private viewTimer: ReturnType<typeof setTimeout> | null = null;
  /** When a view was last sent to phones, by the clock; null before the first. */
  private viewSentAt: number | null = null;
  private unsubscribe: (() => void) | null = null;
  private version_ = 0;
  private coordination: RemoteCoordination | null = null;
  private obs: RemoteObs | null = null;
  private venueName: () => string = () => '';
  private audio: RemoteAudio | null = null;
  /** Phones that left, by grant, until they come back or their audio is closed. */
  private readonly audioGrace = new Map<string, ReturnType<typeof setTimeout>>();
  private bible: RemoteBible | null = null;
  private websites: RemoteWebsites | null = null;
  private thumbnails: RemoteThumbnails | null = null;
  private devices: (() => RemoteDevice[]) | null = null;
  /** Phones showing the live monitor, by connection. */
  private readonly obsWatchers = new Set<string>();

  constructor(
    private readonly session: Session,
    private readonly workspaceName: () => string,
    private readonly clock: () => number = () => Date.now(),
    /** This device's identifier at the instance, put in invitations so the relay routes scans here. */
    private readonly deviceId: () => string | null = () => null,
  ) {}

  /** Gives phones the Bible through this desktop (B26); null when it has none. */
  setBible(bible: RemoteBible | null): void {
    this.bible = bible;
  }

  /** Lets phones add websites by their address; null when this desktop cannot. */
  setWebsites(websites: RemoteWebsites | null): void {
    this.websites = websites;
    this.scheduleView();
  }

  /**
   * Gives phones the workspace's operator devices on the venue network (N30), which the app
   * keeps as the certificates it trusts there; null to give none.
   */
  setDevices(devices: (() => RemoteDevice[]) | null): void {
    this.devices = devices;
    this.scheduleView();
  }

  /** Sends phones slide thumbnails from this desktop rather than the server (S7, M2.8). */
  setThumbnails(thumbnails: RemoteThumbnails | null): void {
    if (this.thumbnails === thumbnails) return;
    this.thumbnails = thumbnails;
    this.scheduleView();
  }

  /**
   * Answers a phone's thumbnail: only one of a slide in the live run sheet, so a phone can
   * read nothing else on this computer; `missing` otherwise.
   */
  private async answerThumbnail(from: string, name: string): Promise<void> {
    const link = this.link!;
    const missing = () => link.send(from, { type: 'thumbnail', name, missing: true });
    if (!this.thumbnails || !this.session.isLive) return missing();
    const items = await this.session.snapshotItems();
    const shown = items.some((item) => item.pieces.some((piece) => piece.thumbnail === name));
    if (!shown) return missing();
    const data = await this.thumbnails.read(name).catch(() => null);
    if (!data) return missing();
    link.send(from, { type: 'thumbnail', name, data });
  }

  /** A phone's website with its page's title, read here as the phone cannot. */
  private async withTitle(command: RemoteCommand): Promise<RemoteCommand> {
    if (command.type !== 'addWebsite' || command.title || !this.websites) return command;
    const timeout = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), WEBSITE_TITLE_MS),
    );
    const title = await Promise.race([this.websites.title(command.url).catch(() => null), timeout]);
    return title ? { ...command, title: title.slice(0, 200) } : command;
  }

  /** Answers a phone's Bible request (P7.1): a version the church does not offer is refused. */
  private async answerBible(
    from: string,
    message: Extract<RemoteToHost, { type: `bible${string}` }>,
  ): Promise<void> {
    const link = this.link!;
    const bible = this.bible;
    if (message.type === 'bibleSetVersions') {
      if (bible) await bible.setVersions(message.versions).catch(() => undefined);
      return;
    }
    const offered = bible ? await bible.versions().catch(() => null) : null;
    const offeredIds = offered?.offered.map((v) => v.id) ?? [];
    const refuse = (error: BibleAnswerError) => {
      switch (message.type) {
        case 'bibleVersions':
          return link.send(from, {
            type: 'bibleVersions',
            id: message.id,
            offered: [],
            versions: [],
          });
        case 'bibleToc':
          return link.send(from, { type: 'bibleToc', id: message.id, toc: null, error });
        case 'biblePassage':
          return link.send(from, { type: 'biblePassage', id: message.id, passage: null, error });
        case 'bibleSearch':
          return link.send(from, {
            type: 'bibleSearch',
            id: message.id,
            references: [],
            searched: false,
            error,
          });
      }
    };
    if (!bible || !offered) return refuse('offline');
    try {
      switch (message.type) {
        case 'bibleVersions':
          return link.send(from, { type: 'bibleVersions', id: message.id, ...offered });
        case 'bibleToc': {
          if (!offeredIds.includes(message.version)) return refuse('not-offered');
          const toc = await bible.toc(
            message.version,
            message.book && message.chapter
              ? { book: message.book, chapter: message.chapter }
              : undefined,
          );
          return link.send(from, { type: 'bibleToc', id: message.id, toc });
        }
        case 'biblePassage': {
          if (message.versions.some((v) => !offeredIds.includes(v))) return refuse('not-offered');
          const reference = fromUsfm(message.reference);
          if (!reference) return refuse('not-found');
          const passage = await bible.passage(message.versions, reference);
          return link.send(from, { type: 'biblePassage', id: message.id, passage });
        }
        case 'bibleSearch': {
          if (!offeredIds.includes(message.version)) return refuse('not-offered');
          const answer = await bible.search(message.version, message.query);
          return link.send(from, { type: 'bibleSearch', id: message.id, ...answer });
        }
      }
    } catch (error) {
      return refuse(bibleError(error));
    }
  }

  /** Joins or leaves the shared live state. */
  setCoordination(coordination: RemoteCoordination | null): void {
    this.coordination = coordination;
    this.reportPhones();
  }

  /** Gives phones OBS, or takes it away. */
  setObs(obs: RemoteObs | null): void {
    this.obs = obs;
    this.obsWatchers.clear();
    this.scheduleView();
  }

  /**
   * Names a workspace with no name of its own, for phones on the venue network only: it is
   * the computer's, which may hold a person's name and never goes through a server.
   */
  setVenueName(name: () => string): void {
    this.venueName = name;
  }

  /** Gives phones live audio, or takes it away. */
  setAudio(audio: RemoteAudio | null): void {
    this.audio = audio;
    this.scheduleView();
  }

  /** The broadcast's state changed: phones are sent their view again. */
  audioChanged(): void {
    this.scheduleView();
  }

  /** A signal from the broadcaster for one phone, on whichever connection it has here. */
  audioSignal(grantId: string, signal: AudioSignal): void {
    for (const [connection, controller] of this.controllers) {
      if (controller.grantId === grantId)
        this.link?.send(connection, { type: 'audioSignal', signal });
    }
  }

  /** Closes a phone's audio now: its grant was revoked (M4.2). */
  private audioGone(grantId: string): void {
    clearTimeout(this.audioGrace.get(grantId));
    this.audioGrace.delete(grantId);
    this.audio?.gone(grantId);
  }

  /**
   * A phone's connection went: its audio is closed after a grace, so a brief reconnection,
   * here or on another desktop, does not interrupt the sound (§3.9).
   */
  private audioLeft(grantId: string): void {
    if ([...this.controllers.values()].some((c) => c.grantId === grantId)) return;
    if (this.audioGrace.has(grantId)) return;
    this.audioGrace.set(
      grantId,
      setTimeout(() => {
        this.audioGrace.delete(grantId);
        if (![...this.controllers.values()].some((c) => c.grantId === grantId)) {
          this.audio?.left(grantId);
        }
      }, PHONE_AUDIO_GRACE_MS),
    );
  }

  /** OBS's state changed: phones are sent their view again. */
  obsChanged(): void {
    this.scheduleView();
  }

  /** A live monitor image, for the phones showing the monitor. */
  obsSnapshot(snapshot: ObsSnapshot): void {
    for (const connection of this.obsWatchers) {
      this.link?.send(connection, { type: 'obsSnapshot', ...snapshot });
    }
  }

  private setObsWatching(connection: string, watching: boolean): void {
    const before = this.obsWatchers.size > 0;
    if (watching && this.controllers.has(connection)) this.obsWatchers.add(connection);
    else this.obsWatchers.delete(connection);
    const after = this.obsWatchers.size > 0;
    if (before !== after) this.obs?.watching(after);
  }

  private reportPhones(): void {
    this.coordination?.phones(
      [...this.controllers.values()].map(({ grantId, name }) => ({ grantId, name })),
    );
  }

  /** Increases whenever requests or controllers change. */
  get version(): number {
    return this.version_;
  }

  get pending(): RemoteRequest[] {
    this.expireRequests();
    return [...this.requests.values()];
  }

  get connected(): RemoteController[] {
    return [...this.controllers.values()];
  }

  /** Remote edits to show the operator, oldest first. */
  get notices(): RemoteNotice[] {
    return this.notices_;
  }

  /**
   * Shows a removal to the operator; one made on another computer cannot be undone here. Additions
   * and moves are not shown: the run sheet itself shows them, and a removed item is gone from it.
   */
  notify(name: string, change: RunSheetChange, undoable = true): void {
    if (change.kind !== 'removed') return;
    const notice: RemoteNotice = {
      id: randomToken(9),
      name,
      change,
      at: this.clock(),
      undoable,
    };
    this.notices_ = [...this.notices_, notice];
    this.noticeTimers.set(
      notice.id,
      setTimeout(() => this.dismiss(notice.id), NOTICE_MS),
    );
    this.changed();
  }

  dismiss(id: string): void {
    clearTimeout(this.noticeTimers.get(id));
    this.noticeTimers.delete(id);
    const before = this.notices_.length;
    this.notices_ = this.notices_.filter((notice) => notice.id !== id);
    if (this.notices_.length !== before) this.changed();
  }

  /** Undoes the edit a notice reports. False when it can no longer be undone. */
  async undo(id: string): Promise<boolean> {
    const notice = this.notices_.find((candidate) => candidate.id === id);
    if (!notice || !notice.undoable) return false;
    this.dismiss(id);
    return this.session.undoRemoteEdit(notice.change);
  }

  /** True while this device receives phones: through the relay, or on the venue network. */
  get available(): boolean {
    return this.link !== null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    this.version_++;
    for (const listener of [...this.listeners]) listener();
  }

  /** Starts receiving phones: through the relay, and on the venue network. */
  attach(link: RemoteLink): void {
    this.link = link;
    this.unsubscribe ??= this.session.subscribe(() => this.scheduleView());
    this.changed();
  }

  /** Stops receiving phones; they reconnect with their grants when it is back. */
  detach(): void {
    this.link = null;
    this.forget(() => true);
  }

  /**
   * The phones `which` picks lost their way here, as when the relay went away while phones
   * on the venue network stay (M2.8). They reconnect with their grants when they can.
   */
  forget(which: (connection: string) => boolean): void {
    for (const connection of [...this.requests.keys()]) {
      if (which(connection)) this.requests.delete(connection);
    }
    for (const [connection, controller] of [...this.controllers]) {
      if (!which(connection)) continue;
      this.controllers.delete(connection);
      this.audioLeft(controller.grantId);
      this.setObsWatching(connection, false);
    }
    this.reportPhones();
    this.changed();
  }

  dispose(): void {
    this.detach();
    for (const timer of this.audioGrace.values()) clearTimeout(timer);
    this.audioGrace.clear();
    for (const timer of this.noticeTimers.values()) clearTimeout(timer);
    this.noticeTimers.clear();
    this.notices_ = [];
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.viewTimer) clearTimeout(this.viewTimer);
  }

  /**
   * The invitation to put in a QR code or link; a new one is made as each expires. It
   * starts with this device's identifier, so the relay brings the phone that scans it here.
   */
  invite(): string {
    const now = this.clock();
    this.invites = this.invites.filter((invite) => now - invite.at < INVITE_MS);
    const latest = this.invites[this.invites.length - 1];
    // A fresh invitation before the last one runs out, so a scan never just misses.
    if (!latest || now - latest.at > INVITE_MS / 2) {
      this.invites.push({ secret: randomToken(), at: now });
    }
    const secret = this.invites[this.invites.length - 1]!.secret;
    const device = this.deviceId();
    return device ? `${device}.${secret}` : secret;
  }

  private validInvite(invite: string): boolean {
    const now = this.clock();
    const secret = invite.includes('.') ? invite.slice(invite.indexOf('.') + 1) : invite;
    return this.invites.some((each) => each.secret === secret && now - each.at < INVITE_MS);
  }

  private expireRequests(): void {
    const now = this.clock();
    for (const [connection, request] of this.requests) {
      if (now - request.at > REQUEST_MS) {
        this.requests.delete(connection);
        this.link?.drop(connection);
      }
    }
  }

  // ── From the relay ───────────────────────────────────────────────────────

  async message(from: string, data: unknown): Promise<void> {
    const parsed = RemoteToHostSchema.safeParse(data);
    if (!parsed.success || !this.link) return;
    const message = parsed.data;
    const link = this.link;

    if (message.type === 'hello') {
      if (!isCompatibleProtocol(message.protocolVersion)) {
        return link.send(from, { type: 'update-needed' });
      }
      const name = message.name.trim().slice(0, 40) || 'Phone';
      if (message.grant) {
        const [grantId = '', secret = ''] = message.grant.split('.');
        const grant = await this.session.store.useRemoteGrant(this.session.workspace.id, grantId);
        if (grant && grant.secretHash === (await sha256(secret))) {
          this.controllers.set(from, { connection: from, grantId, name: grant.name });
          clearTimeout(this.audioGrace.get(grantId));
          this.audioGrace.delete(grantId);
          this.reportPhones();
          this.changed();
          link.send(from, { type: 'approved', grant: message.grant });
          link.send(from, { type: 'view', view: this.viewFor(await this.view(), from) });
          return;
        }
        if (!message.invite) return link.send(from, { type: 'denied', reason: 'revoked' });
      }
      if (message.invite && this.validInvite(message.invite)) {
        const request: RemoteRequest = {
          connection: from,
          name,
          code: randomCode(),
          at: this.clock(),
        };
        this.requests.set(from, request);
        this.changed();
        return link.send(from, { type: 'pending', code: request.code });
      }
      return link.send(from, { type: 'denied', reason: 'invalid-invite' });
    }

    // Pings are answered by the relay and never reach the coordinator.
    const controller = this.controllers.get(from);
    if (!controller) return;
    if (message.type === 'search') {
      const query = message.query.trim();
      const songs = query
        ? (await this.session.store.listSongs(this.session.workspace.id, query)).slice(
            0,
            SEARCH_LIMIT,
          )
        : [];
      return link.send(from, {
        type: 'searchResults',
        id: message.id,
        songs: songs.map(remoteSongResult),
      });
    }
    if (message.type === 'obsCommand') {
      const result = this.obs
        ? await this.obs.command(message.command)
        : { ok: false, error: OBS_ERRORS.noObs };
      return link.send(from, { type: 'obsAck', id: message.id, ...result });
    }
    if (message.type === 'obsWatch') return this.setObsWatching(from, message.watching);
    if (message.type === 'thumbnail') return this.answerThumbnail(from, message.name);
    if (message.type === 'audioSignal') {
      return this.audio?.signal(
        { grantId: controller.grantId, name: controller.name },
        message.signal,
      );
    }
    if (
      message.type === 'bibleVersions' ||
      message.type === 'bibleSetVersions' ||
      message.type === 'bibleToc' ||
      message.type === 'biblePassage' ||
      message.type === 'bibleSearch'
    ) {
      return this.answerBible(from, message);
    }
    if (message.type !== 'command') return;
    const command = await this.withTitle(message.command);
    let applied: boolean;
    const coordination = this.coordination;
    if (coordination && !coordination.coordinating) {
      // Another computer holds the live state: the command goes there, in the phone's name,
      // and the coordinator tells every operator about any edit (D25).
      applied = await coordination.forward(
        message.id,
        { kind: 'phone', grantId: controller.grantId, name: controller.name },
        command,
      );
    } else if (isRemoteEdit(command)) {
      const change = await this.session.remoteEdit(message.id, command);
      if (change) this.notify(controller.name, change);
      applied = change !== null;
    } else if (command.type === 'addPassage') {
      // The phone's passage becomes an item here, as the coordinator (B15, B26).
      const change = await this.session.remotePassage(message.id, command);
      if (change) this.notify(controller.name, change);
      applied = change !== null;
    } else if (command.type === 'addWebsite') {
      const change = await this.session.remoteWebsite(message.id, command);
      if (change) this.notify(controller.name, change);
      applied = change !== null;
    } else {
      applied = await this.session.remoteCommand(message.id, command);
    }
    link.send(from, { type: 'ack', id: message.id, applied });
  }

  left(from: string): void {
    this.setObsWatching(from, false);
    const grantId = this.controllers.get(from)?.grantId;
    const had = this.requests.delete(from) || this.controllers.delete(from);
    if (grantId) this.audioLeft(grantId);
    if (had) {
      this.reportPhones();
      this.changed();
    }
  }

  /** Accepts a grant approved on another computer, as the coordinator keeping the list. */
  acceptGrant(grant: WorkspaceGrant): Promise<void> {
    return this.session.store.addRemoteGrant(this.session.workspace.id, grant);
  }

  /** The workspace's grants held here, for registering them with the coordinator (M2.9). */
  localGrants(): Promise<WorkspaceGrant[]> {
    return this.session.store.listRemoteGrants(this.session.workspace.id);
  }

  /**
   * Takes the coordinator's grant list (D25): grants approved elsewhere are accepted here,
   * and phones whose grant is gone from the list are disconnected.
   */
  async applyGrantList(grants: readonly WorkspaceGrant[]): Promise<void> {
    const store = this.session.store;
    const workspaceId = this.session.workspace.id;
    const known = new Map((await store.listRemoteGrants(workspaceId)).map((g) => [g.id, g]));
    const listed = new Set(grants.map((grant) => grant.id));
    for (const grant of grants)
      if (!known.has(grant.id)) await store.addRemoteGrant(workspaceId, grant);
    for (const id of known.keys()) {
      if (!listed.has(id)) await store.revokeRemoteGrants(workspaceId, id);
    }
    let changed = false;
    for (const [connection, controller] of this.controllers) {
      if (listed.has(controller.grantId)) continue;
      this.controllers.delete(connection);
      this.audioGone(controller.grantId);
      this.setObsWatching(connection, false);
      this.link?.send(connection, { type: 'denied', reason: 'revoked' });
      this.link?.drop(connection);
      changed = true;
    }
    if (changed) {
      this.reportPhones();
      this.changed();
    }
  }

  // ── Operator decisions ───────────────────────────────────────────────────

  async approve(connection: string): Promise<void> {
    const request = this.requests.get(connection);
    if (!request || !this.link) return;
    this.requests.delete(connection);
    const grantId = randomToken(9);
    const secret = randomToken();
    const grant: WorkspaceGrant = {
      id: grantId,
      secretHash: await sha256(secret),
      name: request.name,
      createdAt: new Date(this.clock()).toISOString(),
    };
    await this.session.store.addRemoteGrant(this.session.workspace.id, grant);
    this.coordination?.registerGrant(grant);
    this.controllers.set(connection, { connection, grantId, name: request.name });
    this.reportPhones();
    this.changed();
    this.link.send(connection, { type: 'approved', grant: `${grantId}.${secret}` });
    this.link.send(connection, { type: 'view', view: this.viewFor(await this.view(), connection) });
  }

  deny(connection: string): void {
    if (!this.requests.delete(connection)) return;
    this.link?.send(connection, { type: 'denied', reason: 'denied' });
    this.link?.drop(connection);
    this.changed();
  }

  /** Ends one controller's access; it needs a new approval to come back. */
  async disconnect(connection: string): Promise<void> {
    const controller = this.controllers.get(connection);
    if (!controller) return;
    await this.revokeGrant(controller.grantId);
  }

  /** Ends a grant's access wherever the phone is connected (D25). */
  async revokeGrant(grantId: string): Promise<void> {
    await this.session.store.revokeRemoteGrants(this.session.workspace.id, grantId);
    this.coordination?.revokeGrant(grantId);
    this.audioGone(grantId);
    for (const [connection, controller] of this.controllers) {
      if (controller.grantId !== grantId) continue;
      this.controllers.delete(connection);
      this.setObsWatching(connection, false);
      this.link?.send(connection, { type: 'denied', reason: 'revoked' });
      this.link?.drop(connection);
    }
    this.reportPhones();
    this.changed();
  }

  /**
   * Ends every remote controller's access, also of phones not connected right now and of
   * phones connected through other computers of the workspace.
   */
  async disconnectAll(): Promise<void> {
    await this.session.store.revokeRemoteGrants(this.session.workspace.id);
    this.coordination?.revokeGrant(null);
    for (const [connection, controller] of this.controllers) {
      this.audioGone(controller.grantId);
      this.link?.send(connection, { type: 'denied', reason: 'revoked' });
      this.link?.drop(connection);
      this.setObsWatching(connection, false);
    }
    this.controllers.clear();
    this.reportPhones();
    this.changed();
  }

  // ── The view sent to controllers ─────────────────────────────────────────

  private async view(): Promise<RemoteView> {
    const view = await buildRemoteView(this.session, this.workspaceName());
    return {
      ...view,
      obs: this.obs?.view() ?? null,
      ...(this.audio ? { audio: this.audio.view() } : {}),
      websites: this.websites?.available() ?? false,
      ...(this.devices ? { devices: this.devices() } : {}),
    };
  }

  /**
   * The view as one phone is sent it now: thumbnails from here for a phone that needs them,
   * and the venue's name for a workspace with none, only on the venue network.
   */
  private viewFor(view: RemoteView, connection: string): RemoteView {
    const fromHere =
      this.thumbnails && (this.thumbnails.everyone || this.link?.local?.(connection) === true);
    const workspaceName =
      view.workspaceName || (this.link?.local?.(connection) === true ? this.venueName() : '');
    return {
      ...view,
      sentAt: new Date(this.clock()).toISOString(),
      workspaceName,
      ...(fromHere ? { thumbnailVia: 'host' as const } : {}),
    };
  }

  private scheduleView(): void {
    if (!this.link || this.controllers.size === 0 || this.viewTimer) return;
    const since = this.viewSentAt === null ? Infinity : this.clock() - this.viewSentAt;
    // A clock that went backwards waits the whole time, as if a view had just been sent.
    const wait = since >= VIEW_DELAY_MS ? 0 : VIEW_DELAY_MS - Math.max(since, 0);
    if (wait === 0) return void this.sendView();
    this.viewTimer = setTimeout(() => {
      this.viewTimer = null;
      void this.sendView();
    }, wait);
  }

  private async sendView(): Promise<void> {
    if (!this.link || this.controllers.size === 0) return;
    this.viewSentAt = this.clock();
    const view = await this.view();
    for (const connection of this.controllers.keys()) {
      this.link?.send(connection, { type: 'view', view: this.viewFor(view, connection) });
    }
  }
}
