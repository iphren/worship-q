/**
 * A workspace session on one operator device: the start rules, live commands, run-sheet
 * editing and live lyric edits, tied to the local database.
 *
 * The session holds no interface code. It is what the desktop app's screens call, and the
 * point at which later phases attach other devices.
 */
import { dateInTimeZone, nextMeetingDate } from '@worship-q/calendar';
import {
  applyCommand,
  applyVideoCommand,
  COORDINATOR_SILENCE_MS,
  createLiveState,
  DEFAULT_EXPIRY_MS,
  isExpired,
  isKeptTooLong,
  isPresentingPreviousContent,
  relocatePresented,
  resolveStart,
  resumePosition,
  songsInLiveState,
  touch,
  type CommandInput,
  type CommandResult,
  type PlayablePiece,
  type SnapshotBody,
  type VideoInfo,
  forgetVideoPosition,
  videoPosition,
} from '@worship-q/live-state';
import { buildPieces, type Piece } from '@worship-q/lyrics';
import {
  align,
  budgetFor,
  builtinBackground,
  catalogueVersion,
  formatReference,
  passagePieces,
  passagePlainText,
  passageReference,
  songBadge,
  typedWebsiteUrl,
  youtubeVideo,
  type AddPassageCommand,
  type AddWebsiteCommand,
  type Passage,
  type PassageColumn,
  type PassagePiece,
} from '@worship-q/protocol';
import type {
  BackgroundAsset,
  Command,
  CommandOrigin,
  ConnectedDevice,
  DeviceRole,
  IsoDate,
  LiveSnapshot,
  LiveState,
  OperatorCommand,
  OutputFrame,
  OutputKind,
  OutputProfile,
  PresentationSettings,
  RemoteEditCommand,
  RemoteNavigationCommand,
  RunSheet,
  RunSheetItem,
  SnapshotItem,
  SnapshotPiece,
  SnapshotPresented,
  Song,
  SongBackground,
  SongFields,
  Workspace,
} from '@worship-q/protocol';
import type { AppliedChanges, CopyMode, OutputProfilePatch, Store } from '@worship-q/store';

export interface SessionClock {
  now(): Date;
}

export interface SessionOptions {
  /** How long a live state survives with the app closed. */
  expiryMs?: number;
  /**
   * A viewer (spec §7, decision D16) never starts, keeps alive or coordinates a live state:
   * it only shows the one it is sent. Defaults to an operator device.
   */
  role?: DeviceRole;
  /**
   * Reports API.Bible usage tokens of a passage item when it is first presented in a live
   * session (B25), with an identifier for that live session. Called on the coordinator only.
   */
  reportUsage?: (tokens: string[], liveSession: string) => void;
}

/**
 * Where a follower's live commands go: to the coordinator, which applies them and sends a
 * snapshot back (plan M1). The session never edits the live state itself while following.
 */
export interface LiveRelay {
  /** Sends a command; returns the identifier it is sent with, when known. */
  send(command: OperatorCommand): string | void;
}

/** What applying another device's command came to, with the run-sheet change for notices. */
export interface OperatorCommandOutcome {
  result: CommandResult;
  change?: RunSheetChange;
}

/** How the session began, following the start rules. */
export type StartKind =
  /** An unexpired live state was resumed. */
  | 'resumed'
  /**
   * A new live state began with nothing presented: from today's run sheet, else from the
   * current or next meeting day.
   */
  | 'started';

/** Identifier of a website's one piece, which shows its address as its text. */
export const WEBSITE_PIECE_ID = 'website';

/**
 * A YouTube video's website piece, to the live state a video (YouTube control D2): its
 * length, or 0 while unknown (D4), playing at once, from the link's start time (D5), with
 * captions that can be turned on.
 */
function websiteVideo(song: Pick<Song, 'website'>): { video?: VideoInfo } {
  const youtube = song.website ? youtubeVideo(song.website.url) : null;
  if (!youtube) return {};
  return {
    video: {
      durationSeconds: song.website?.durationSeconds ?? 0,
      autoplay: true,
      captions: false,
      ...(youtube.startSeconds > 0 ? { startSeconds: youtube.startSeconds } : {}),
    },
  };
}
/** Identifier of a video item's one piece (U14). */
export const VIDEO_PIECE_ID = 'video';

const slidesOf = new WeakMap<Passage, PassagePiece[]>();
const bigSlidesOf = new WeakMap<Passage, PassagePiece[]>();

/**
 * A passage's slides (B10, B24): its versions aligned and split by the text budget, the same
 * on every device. Big text shows a verse at a time. Worked out once per passage object.
 */
export function passageSlides(passage: Passage, bigText = false): PassagePiece[] {
  const cache = bigText ? bigSlidesOf : slidesOf;
  let slides = cache.get(passage);
  if (!slides) {
    const aligned = align(passage);
    slides = passagePieces(aligned, budgetFor(aligned.versions.length, bigText));
    cache.set(passage, slides);
  }
  return slides;
}

/**
 * Identifiers for a passage slide's lines, as `passageSlideLines` gives them: from each
 * verse's row and the line's place in it, so they stay the same however the passage is split
 * and the presented slide can follow a change to big text.
 */
function passageLineIds(slide: PassagePiece): string[] {
  return slide.rows.flatMap((row) =>
    (row.cells[0] ?? []).flatMap((unit) => unit.lines).map((_, i) => `${row.key}:${i}`),
  );
}

function zipLines(ids: readonly string[], texts: readonly string[]) {
  return texts.map((text, i) => ({ id: ids[i] ?? `line-${i}`, text }));
}

/** A passage slide's text as lines, from its first version, for devices that show lyrics. */
export function passageSlideLines(columns: readonly PassageColumn[]): string[] {
  return (columns[0]?.units ?? []).flatMap((unit) =>
    unit.lines.map((line, i) => (i === 0 && unit.label ? `${unit.label} ${line.text}` : line.text)),
  );
}

/**
 * The fields of the song holding a passage (B23): the reference as its title, in the first
 * version's language, and the text as lyrics for devices older than passages.
 */
export function passageSongFields(
  passage: Passage,
): Pick<SongFields, 'title' | 'lyrics' | 'passage'> {
  const reference = passageReference(passage);
  const language = catalogueVersion(passage.texts[0]?.version ?? '')?.language ?? 'en';
  return {
    title: reference ? formatReference(reference, language) : passage.reference,
    lyrics: passagePlainText(passage),
    passage,
  };
}

/**
 * The whole passage's reference in each version's language, one per column, for the slide's
 * header: `Mark 15:5–6` above an English column, `马可福音 15:5-6` above a Chinese one.
 */
export function passageHeaders(passage: Passage): string[] {
  const reference = passageReference(passage);
  return passage.texts.map((text) =>
    reference
      ? formatReference(reference, catalogueVersion(text.version)?.language ?? 'en')
      : passage.reference,
  );
}

/** The API.Bible usage tokens a passage carries (B25). */
export function passageTokens(passage: Passage): string[] {
  return passage.texts.flatMap((text) => (text.fumsToken ? [text.fumsToken] : []));
}

type PieceSource = Pick<Song, 'lyrics' | 'lineIds' | 'deck' | 'website'> & {
  video?: Song['video'];
  passage?: Song['passage'];
};

/** The presentation settings that decide how a song is split into pieces. */
export interface PieceSettings {
  linesPerPiece: number;
  /** Big text shows a passage a verse at a time. */
  bigText?: boolean;
}

/**
 * A song's pieces: its lyrics in groups of lines, one per image of an imported deck, a
 * single one for a website, or a passage's slides. A deck's pieces count each slide as a
 * block, so the clicks of one slide read as a group.
 */
export function songPieces(song: PieceSource, settings: PieceSettings): Piece[] {
  if (song.passage) {
    // One block: a passage's slides are not shaded in turn as a song's verses are.
    return passageSlides(song.passage, settings.bigText).map((slide, indexInBlock) => ({
      id: slide.id,
      blockIndex: 0,
      indexInBlock,
      lines: zipLines(passageLineIds(slide), passageSlideLines(slide.columns)),
    }));
  }
  if (song.video) return [{ id: VIDEO_PIECE_ID, blockIndex: 0, indexInBlock: 0, lines: [] }];
  if (song.website) {
    const { url } = song.website;
    return [
      {
        id: WEBSITE_PIECE_ID,
        blockIndex: 0,
        indexInBlock: 0,
        lines: [{ id: `${WEBSITE_PIECE_ID}:0`, text: url }],
      },
    ];
  }
  if (!song.deck) return buildPieces(song.lyrics, song.lineIds, settings.linesPerPiece);
  let blockIndex = -1;
  let lastSlide: number | null = null;
  let indexInBlock = 0;
  return song.deck.pages.map((page) => {
    if (page.slide !== lastSlide) {
      blockIndex++;
      indexInBlock = 0;
      lastSlide = page.slide;
    }
    return {
      id: page.image,
      blockIndex,
      indexInBlock: indexInBlock++,
      lines: page.text.map((text, i) => ({ id: `${page.image}:${i}`, text })),
      image: page.image,
    };
  });
}

/** How a song is presented: as lyrics, imported slides, a web page, a video or a passage. */
export function songKind(
  song: Pick<Song, 'deck' | 'website'> & { video?: Song['video']; passage?: Song['passage'] },
): SnapshotItem['kind'] {
  if (song.passage) return 'passage';
  return song.video ? 'video' : song.website ? 'website' : song.deck ? 'deck' : 'lyrics';
}

/** A duration as `m:ss`, or `h:mm:ss` from an hour. */
export function formatDuration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

/** A song's pieces as the snapshot and the phones' view carry them (plan M1.6). */
export function snapshotPieces(
  song: Song,
  pieces: readonly Piece[],
  bigText = false,
): SnapshotPiece[] {
  if (song.passage) {
    // Each slide carries both columns, so phones and followers show what the screen does.
    const slides = passageSlides(song.passage, bigText);
    const headers = passageHeaders(song.passage);
    return pieces.map((piece) => {
      const columns = slides.find((slide) => slide.id === piece.id)?.columns ?? [];
      return {
        id: piece.id,
        lines: piece.lines.map((line) => line.text),
        block: piece.blockIndex,
        passage: { columns, headers },
      };
    });
  }
  if (song.video) {
    // Phones show the title and duration in place of a slide (M5.5).
    const { file, durationSeconds, width, height, autoplay } = song.video;
    return [
      {
        id: VIDEO_PIECE_ID,
        lines: [formatDuration(durationSeconds)],
        block: 0,
        textless: true,
        video: { file, durationSeconds, width, height, autoplay },
      },
    ];
  }
  return pieces.map((piece) => ({
    id: piece.id,
    lines:
      piece.lines.length > 0 || !piece.image
        ? piece.lines.map((line) => line.text)
        : // An imported slide without text, such as a photo, is named by its place.
          [
            `Slide ${piece.blockIndex + 1}` +
              (piece.indexInBlock > 0 ? ` · ${piece.indexInBlock + 1}` : ''),
          ],
    block: piece.blockIndex,
    ...(piece.image ? { image: piece.image } : {}),
    ...(piece.image && piece.lines.length === 0 ? { textless: true } : {}),
    ...(song.deck?.pages.find((page) => page.image === piece.image)?.thumbnail
      ? { thumbnail: song.deck.pages.find((page) => page.image === piece.image)!.thumbnail }
      : {}),
  }));
}

/** A run-sheet entry made from a snapshot, for a follower whose content is behind. */
function entryFromSnapshot(
  item: SnapshotItem,
  runSheetId: string,
  position: number,
  now: string,
): RunSheetEntry {
  const lines = item.pieces.flatMap((piece) => piece.lines);
  const song: Song = {
    id: item.songId,
    workspaceId: '',
    title: item.title,
    lyrics: lines.join('\n'),
    author: '',
    copyright: '',
    ccli: null,
    year: null,
    background: null,
    deck:
      item.kind === 'deck'
        ? {
            source: '',
            width: 16,
            height: 9,
            pages: item.pieces.map((piece, index) => ({
              image: piece.image ?? piece.id,
              ...(piece.thumbnail ? { thumbnail: piece.thumbnail } : {}),
              slide: (piece.block ?? index) + 1,
              step: 0,
              text: piece.lines,
            })),
          }
        : null,
    website: item.kind === 'website' ? { url: item.pieces[0]?.lines[0] ?? 'https://' } : null,
    video:
      item.kind === 'video' && item.pieces[0]?.video
        ? {
            ...item.pieces[0].video,
            source: '',
            bytes: 0,
          }
        : null,
    // A passage arrives with its slides' columns, which the frame draws from the snapshot.
    passage: null,
    lineIds: [],
    revision: 1,
    createdAt: now,
    updatedAt: now,
    removedAt: item.removed ? now : null,
    origin: null,
    useChurchVersion: false,
    versions: null,
  };
  const counts = new Map<number, number>();
  const pieces: Piece[] = item.pieces.map((piece) => {
    const blockIndex = piece.block ?? 0;
    const indexInBlock = counts.get(blockIndex) ?? 0;
    counts.set(blockIndex, indexInBlock + 1);
    return {
      id: piece.id,
      blockIndex,
      indexInBlock,
      lines: piece.lines.map((text, i) => ({ id: `${piece.id}:${i}`, text })),
      ...(piece.image ? { image: piece.image } : {}),
    };
  });
  return {
    item: {
      id: item.itemId,
      runSheetId,
      songId: item.songId,
      position,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    },
    song,
    pieces,
  };
}

export interface RunSheetEntry {
  item: RunSheetItem;
  /** The song, also when it has since been removed from the library. */
  song: Song;
  pieces: Piece[];
}

export interface RunSheetView {
  date: IsoDate;
  /** Null when nothing was ever planned for the date. */
  runSheet: RunSheet | null;
  entries: RunSheetEntry[];
}

export type CopyResult =
  | { status: 'copied'; count: number }
  /** The target already has items: the operator must pick Append or Replace. */
  | { status: 'choose' }
  | { status: 'nothing-to-copy' };

/** A run-sheet edit made by a remote controller, with what is needed to undo it. */
export type RunSheetChange =
  | { kind: 'added'; item: RunSheetItem; title: string }
  | { kind: 'removed'; item: RunSheetItem; title: string }
  | { kind: 'moved'; item: RunSheetItem; title: string; fromIndex: number; toIndex: number };

/** How many remote edit identifiers are remembered, so a repeated one is applied once. */
const REMOTE_EDIT_MEMORY = 100;

export class ReadOnlyDateError extends Error {
  constructor(readonly date: IsoDate) {
    super(`The run sheet for ${date} is not open for editing.`);
  }
}

export class Session {
  private live_: LiveState | null = null;
  private liveDate_: IsoDate | null = null;
  /** A date the operator chose to edit instead of the default one. */
  private chosenDate_: IsoDate | null = null;
  /** The item the operator moved to without presenting it, on this device only. */
  private browsedItemId_: string | null = null;
  /** The day the interface was last told about, to notice the date changing. */
  private day_: IsoDate;
  private version_ = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();
  private readonly addingListeners = new Set<(itemId: string) => void>();
  private readonly expiryMs: number;
  private readonly remoteEditIds: string[] = [];
  readonly role: DeviceRole;
  /** How this session began; null until the start rules have run. */
  private startKind_: StartKind | null = null;
  /** Set while another device coordinates the live state; commands go through it. */
  private relay_: LiveRelay | null = null;
  /** The coordinator's last snapshot while following, for rendering content not here yet. */
  private snapshot_: LiveSnapshot | null = null;
  /** Passage items whose usage was reported, by live session and item (B25). */
  private readonly reported = new Set<string>();
  private readonly reportUsage: SessionOptions['reportUsage'];

  private constructor(
    readonly store: Store,
    private readonly clock: SessionClock,
    private workspace_: Workspace,
    options: SessionOptions,
  ) {
    this.expiryMs = options.expiryMs ?? DEFAULT_EXPIRY_MS;
    this.role = options.role ?? 'operator';
    this.reportUsage = options.reportUsage;
    this.day_ = this.today();
  }

  /**
   * Opens the local workspace, creating it on first run, and applies the start rules.
   * `timezone` is used only when the workspace is created.
   */
  static async open(
    store: Store,
    clock: SessionClock,
    timezone: string,
    options: SessionOptions = {},
  ): Promise<{ session: Session; start: StartKind }> {
    const workspace = await store.ensureWorkspace(timezone);
    const session = new Session(store, clock, workspace, options);
    const start = await session.start();
    session.startKind_ = start;
    return { session, start };
  }

  // ── State ────────────────────────────────────────────────────────────────

  get workspace(): Workspace {
    return this.workspace_;
  }

  /** The shared live state, or null when there is none. */
  get live(): LiveState | null {
    return this.live_;
  }

  get isLive(): boolean {
    return this.live_?.status === 'live';
  }

  /** Whether an earlier live state was resumed when the app opened, or a new one started. */
  get startKind(): StartKind | null {
    return this.startKind_;
  }

  /** True while another device holds the live state and this one follows it. */
  get following(): boolean {
    return this.relay_ !== null;
  }

  /** A viewer only shows the presentation (decision D16). */
  get isViewer(): boolean {
    return this.role === 'viewer';
  }

  /** The coordinator's last snapshot while following, else null. */
  get snapshot(): LiveSnapshot | null {
    return this.snapshot_;
  }

  /** Date of the live run sheet while live. */
  get liveDate(): IsoDate | null {
    return this.isLive ? this.liveDate_ : null;
  }

  /**
   * The date whose run sheet is open for editing on this device, and the target of copies:
   * the date the operator chose to edit, else the live date, else the current or next
   * meeting day. The last is worked out afresh each time, so it moves on with the calendar.
   */
  get openDate(): IsoDate {
    return (
      this.chosenDate_ ??
      this.liveDate ??
      nextMeetingDate(this.today(), this.workspace_.meetingDays)
    );
  }

  /** Increases whenever anything the interface shows may have changed. */
  get version(): number {
    return this.version_;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Tells `listener` the identifier of each item added on this device, before the item is in
   * any run sheet, including one a follower asks the coordinator to add. Items added by
   * other devices, phones included, and removed items put back are not told.
   */
  onAdding(listener: (itemId: string) => void): () => void {
    this.addingListeners.add(listener);
    return () => this.addingListeners.delete(listener);
  }

  private adding(itemId: string): void {
    for (const listener of [...this.addingListeners]) listener(itemId);
  }

  /** Today in the workspace timezone. */
  today(): IsoDate {
    return dateInTimeZone(this.clock.now(), this.workspace_.timezone);
  }

  /** A date can be edited when it is the open date or the live date; others are read-only. */
  canEdit(date: IsoDate): boolean {
    return date === this.openDate || date === this.liveDate;
  }

  /**
   * The run sheet item the operator moved to with `browseItem`, until another slide is
   * presented. The slide keys act on it instead of the presented item.
   */
  get browsedItemId(): string | null {
    return this.browsedItemId_;
  }

  get presentingPreviousContent(): boolean {
    return this.live_ !== null && this.isLive && isPresentingPreviousContent(this.live_);
  }

  /** True once the live run sheet's date has passed; the operator is offered to end it. */
  get keptTooLong(): boolean {
    return (
      this.live_ !== null &&
      this.liveDate_ !== null &&
      isKeptTooLong(this.live_, this.liveDate_, this.today())
    );
  }

  private nowIso(): string {
    return this.clock.now().toISOString();
  }

  private changed(): void {
    this.version_++;
    for (const listener of [...this.listeners]) listener();
  }

  /** Runs operations one at a time, in the order they were requested. */
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private mutate<T>(operation: () => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      try {
        return await operation();
      } finally {
        this.changed();
      }
    });
  }

  /** A removed video item's remembered position goes with it (U22). */
  private async forgetVideo(itemId: string): Promise<void> {
    if (!this.live_ || this.relay_) return;
    await this.setLive(forgetVideoPosition(this.live_, itemId, this.nowIso()));
  }

  private async setLive(state: LiveState | null): Promise<void> {
    if (state === this.live_) return;
    if (state?.presented !== this.live_?.presented) {
      this.browsedItemId_ = null;
      if (state?.presented) await this.reportPassage(state);
    }
    this.live_ = state;
    if (state) {
      await this.store.saveLiveState(this.workspace_.id, state);
      this.liveDate_ =
        (await this.store.getRunSheet(state.runSheetId))?.date ?? this.snapshot_?.date ?? null;
    } else {
      await this.store.clearLiveState(this.workspace_.id);
      this.liveDate_ = null;
    }
  }

  /**
   * On the coordinator, a passage item first presented in a live session has its stored
   * API.Bible tokens reported through the server, once per item per session (B25).
   */
  private async reportPassage(state: LiveState): Promise<void> {
    const presented = state.presented;
    if (!presented || !this.reportUsage || this.relay_ || this.isViewer) return;
    if (state.status !== 'live') return;
    const key = `${state.startedAt}|${presented.itemId}`;
    if (this.reported.has(key)) return;
    const song = await this.store.getSong(presented.songId);
    const tokens = song?.passage ? passageTokens(song.passage) : [];
    if (tokens.length === 0) return;
    this.reported.add(key);
    this.reportUsage(tokens, `live-${Date.parse(state.startedAt)}`);
  }

  // ── Start, heartbeat ─────────────────────────────────────────────────────

  private async start(): Promise<StartKind> {
    const today = this.today();
    let saved = await this.store.loadLiveState(this.workspace_.id);
    if (this.isViewer) {
      // A viewer shows what it last followed until that expires, and starts nothing itself.
      if (saved && !isExpired(saved, this.nowIso(), this.expiryMs)) {
        this.live_ = saved;
        this.liveDate_ = (await this.store.getRunSheet(saved.runSheetId))?.date ?? null;
        return 'resumed';
      }
      if (saved) await this.store.clearLiveState(this.workspace_.id);
      return 'started';
    }
    if (saved && !(await this.store.getRunSheet(saved.runSheetId))) saved = null;
    const planned = await this.store.getPlannedRunSheet(this.workspace_.id, today);
    const decision = resolveStart({
      saved,
      now: this.nowIso(),
      todayRunSheetId: planned?.id ?? null,
      expiryMs: this.expiryMs,
    });

    switch (decision.kind) {
      case 'resume':
        await this.setLive(decision.state);
        return 'resumed';
      case 'start':
        await this.setLive(decision.state);
        return 'started';
      // The app never opens with nothing live, also when the presentation was ended earlier.
      case 'ended':
      case 'none': {
        const date = nextMeetingDate(today, this.workspace_.meetingDays);
        const sheet = await this.store.ensureRunSheet(this.workspace_.id, date);
        await this.setLive(createLiveState(sheet.id, this.nowIso()));
        return 'started';
      }
    }
  }

  /**
   * Records that this operator device is still connected, which holds off expiry, and tells
   * the interface when the date has changed since it last looked.
   */
  heartbeat(): Promise<void> {
    return this.enqueue(async () => {
      if (this.live_ && this.isViewer) {
        // A viewer never keeps a live state alive (spec §7 rule 3); it lets go once expired.
        if (isExpired(this.live_, this.nowIso(), this.expiryMs)) {
          this.live_ = null;
          this.liveDate_ = null;
          this.snapshot_ = null;
          await this.store.clearLiveState(this.workspace_.id);
          this.changed();
        }
      } else if (this.live_) {
        // Every operator device keeps the live state alive, also a follower whose
        // coordinator has gone; the coordinator's snapshots carry its own stamp meanwhile.
        await this.setLive(touch(this.live_, this.nowIso()));
      }
      const today = this.today();
      if (today !== this.day_) {
        this.day_ = today;
        this.changed();
      }
    });
  }

  // ── Reading run sheets ───────────────────────────────────────────────────

  private async entries(runSheetId: string, settings: PieceSettings): Promise<RunSheetEntry[]> {
    const items = await this.store.listItems(runSheetId);
    const entries: RunSheetEntry[] = [];
    const songs = new Map<string, Song | null>();
    for (const item of items) {
      if (!songs.has(item.songId)) songs.set(item.songId, await this.store.getSong(item.songId));
      const song = songs.get(item.songId);
      if (!song) continue;
      entries.push({ item, song, pieces: songPieces(song, settings) });
    }
    return entries;
  }

  /**
   * The last service: the latest date before today whose run sheet has items, whether or not
   * it is a meeting day. Null when there is none.
   */
  lastServiceDate(): Promise<IsoDate | null> {
    return this.store.lastDateWithItems(this.workspace_.id, this.today());
  }

  /** The plan for a date, with each song's pieces. */
  async viewDate(date: IsoDate): Promise<RunSheetView> {
    const snapshot = this.snapshot_;
    if (snapshot && this.live_ && date === this.liveDate_ && this.isLive) {
      // A coordinator that took the snapshot over keeps its items only until its own copy of
      // the run sheet has arrived by content synchronization.
      if (this.relay_ || !(await this.hasLocalItems(this.live_.runSheetId))) {
        return this.viewSnapshot(snapshot, date);
      }
      this.snapshot_ = null;
    }
    const runSheet = await this.store.getRunSheetByDate(this.workspace_.id, date);
    if (!runSheet) return { date, runSheet: null, entries: [] };
    const settings = await this.store.getPresentationSettings(this.workspace_.id);
    return { date, runSheet, entries: await this.entries(runSheet.id, settings) };
  }

  private async hasLocalItems(runSheetId: string): Promise<boolean> {
    return (await this.store.listItems(runSheetId)).length > 0;
  }

  /**
   * The live run sheet as the coordinator's snapshot has it, which is authoritative for what
   * is live. Songs this device already holds are read from here, so their edits show; the
   * rest are made from the snapshot until content synchronization brings them.
   */
  private async viewSnapshot(snapshot: LiveSnapshot, date: IsoDate): Promise<RunSheetView> {
    const runSheet =
      (await this.store.getRunSheet(snapshot.state.runSheetId)) ??
      (await this.store.getRunSheetByDate(this.workspace_.id, date));
    const settings = await this.store.getPresentationSettings(this.workspace_.id);
    const now = this.nowIso();
    const entries: RunSheetEntry[] = [];
    for (const [position, item] of snapshot.items.entries()) {
      const entry = entryFromSnapshot(item, snapshot.state.runSheetId, position, now);
      const song = await this.store.getSong(item.songId);
      if (song && song.removedAt === null) {
        entry.song = song;
        const pieces = songPieces(song, settings);
        // The local copy is used only while it has the same pieces as the live one.
        if (pieces.map((p) => p.id).join(' ') === entry.pieces.map((p) => p.id).join(' '))
          entry.pieces = pieces;
      }
      entries.push(entry);
    }
    return { date, runSheet, entries };
  }

  /** The live run sheet, or null when nothing is live. */
  async viewLive(): Promise<RunSheetView | null> {
    const date = this.liveDate;
    return date ? this.viewDate(date) : null;
  }

  private async sequence(): Promise<PlayablePiece[]> {
    if (!this.live_) return [];
    const settings = await this.store.getPresentationSettings(this.workspace_.id);
    const entries =
      this.snapshot_ && this.liveDate_ && this.isLive
        ? (await this.viewDate(this.liveDate_)).entries
        : await this.entries(this.live_.runSheetId, settings);
    return entries.flatMap((entry) =>
      entry.pieces.map((piece) => ({
        itemId: entry.item.id,
        songId: entry.song.id,
        pieceId: piece.id,
        ...(entry.song.video
          ? {
              video: {
                durationSeconds: entry.song.video.durationSeconds,
                autoplay: entry.song.video.autoplay,
              },
            }
          : websiteVideo(entry.song)),
      })),
    );
  }

  // ── Live commands ────────────────────────────────────────────────────────

  private async apply(command: CommandInput, id = this.store.newId()): Promise<boolean> {
    return (await this.applyWithResult(command, id)) === 'applied';
  }

  private async applyWithResult(command: CommandInput, id: string): Promise<CommandResult> {
    if (this.relay_) {
      // The coordinator applies it and sends the result back as a snapshot.
      if (command.type === 'goLive') return 'rejected';
      this.relay_.send(command as OperatorCommand);
      return 'applied';
    }
    if (!this.live_ || this.isViewer) return 'rejected';
    const outcome = applyCommand(this.live_, { ...command, id } as Command, {
      now: this.nowIso(),
      sequence: await this.sequence(),
    });
    if (outcome.result !== 'applied') return outcome.result;
    await this.setLive(outcome.state);
    return 'applied';
  }

  /**
   * How far this computer's clock is ahead of the coordinator's, in milliseconds, learned
   * from the changes it sends: the smallest gap seen lately, which is the clock difference
   * plus the quickest delivery (§3.10). Zero until a change arrives, and while coordinating.
   */
  private clockOffsetMs = 0;
  private clockSamples: number[] = [];

  private learnClock(sample: number): void {
    if (!Number.isFinite(sample)) return;
    this.clockSamples = [...this.clockSamples, sample].slice(-20);
    this.clockOffsetMs = Math.min(...this.clockSamples);
  }

  /** A video clock taken by the coordinator, moved onto this computer's clock. */
  private localVideo(video: LiveState['video']): LiveState['video'] {
    if (!video || !this.relay_ || this.clockOffsetMs === 0) return video;
    return { ...video, at: new Date(Date.parse(video.at) + this.clockOffsetMs).toISOString() };
  }

  /** The presented video's playback as the coordinator has it, which the screens follow. */
  private get coordinatedVideo(): LiveState['video'] {
    return this.isLive ? this.localVideo(this.live_?.video ?? null) : null;
  }

  /**
   * The last seek sent while following, until a snapshot includes it. On a slow connection
   * that takes a while, and the controls would meanwhile show the position from before it
   * and jump from there.
   */
  private pendingSeek: { id: string; itemId: string; seconds: number; at: string } | null = null;

  /**
   * The presented video's playback for the controls (U21). While following, it is already
   * where the last seek sent will put it; with no answer for as long as a silent coordinator
   * is given, it is the coordinator's again.
   */
  get video(): LiveState['video'] {
    const video = this.coordinatedVideo;
    const seek = this.pendingSeek;
    if (!video || !this.live_ || !this.relay_ || !seek) return video;
    if (Date.parse(this.nowIso()) - Date.parse(seek.at) > COORDINATOR_SILENCE_MS) return video;
    const { itemId, seconds, at } = seek;
    return (
      applyVideoCommand({ ...this.live_, video }, { type: 'videoSeek', itemId, seconds }, at) ??
      video
    );
  }

  /** Plays or pauses the presented video item. */
  videoPlay(playing: boolean): Promise<boolean> {
    return this.mutate(async () => {
      const itemId = this.video?.itemId;
      if (!itemId) return false;
      return this.apply({ type: playing ? 'videoPlay' : 'videoPause', itemId });
    });
  }

  /** Turns the presented YouTube video's captions on or off. */
  videoCaptions(on: boolean): Promise<boolean> {
    return this.mutate(async () => {
      const video = this.video;
      if (!video || video.captions === undefined) return false;
      return this.apply({ type: 'videoCaptions', itemId: video.itemId, on });
    });
  }

  /** Moves the presented video item to `seconds`, or by `by` seconds from where it is. */
  videoSeek(to: { seconds: number } | { by: number }): Promise<boolean> {
    return this.mutate(async () => {
      const video = this.video;
      if (!video) return false;
      const seconds = 'seconds' in to ? to.seconds : videoPosition(video, this.nowIso()) + to.by;
      const { itemId } = video;
      if (!this.relay_) return this.apply({ type: 'videoSeek', itemId, seconds });
      const id = this.relay_.send({ type: 'videoSeek', itemId, seconds });
      this.pendingSeek = id ? { id, itemId, seconds, at: this.nowIso() } : null;
      return true;
    });
  }

  /** Presents any piece of the live run sheet. */
  play(itemId: string, pieceId: string): Promise<boolean> {
    return this.mutate(() => this.apply({ type: 'playPiece', itemId, pieceId }));
  }

  /**
   * The next slide of the run sheet. After moving to another item it presents that item's
   * first slide instead.
   */
  next(): Promise<boolean> {
    return this.mutate(async () => (await this.playBrowsed(1)) ?? this.apply({ type: 'next' }));
  }

  /**
   * Shows the lyrics again while blank, otherwise the same as `next`. After moving to
   * another item it presents that item's first slide instead.
   */
  unblankOrNext(): Promise<boolean> {
    return this.mutate(
      async () =>
        (await this.playBrowsed(1)) ?? this.apply({ type: this.live_?.blank ? 'unblank' : 'next' }),
    );
  }

  previous(): Promise<boolean> {
    return this.mutate(() => this.apply({ type: 'previous' }));
  }

  /**
   * Steps to another slide of the presented item, never leaving it. After moving to another
   * item it presents that item's first slide, or its last when stepping back.
   */
  stepInItem(by: 1 | -1): Promise<boolean> {
    return this.mutate(
      async () =>
        (await this.playBrowsed(by)) ??
        this.apply({ type: by === 1 ? 'nextInItem' : 'previousInItem' }),
    );
  }

  /**
   * Presents the first or the last slide of the browsed item when it is not the presented
   * one; null when there is no such item, so the caller acts on the presented item.
   */
  private async playBrowsed(by: 1 | -1): Promise<boolean | null> {
    const browsed = this.browsedItemId_;
    const presented = this.live_?.presented;
    if (!this.live_ || !browsed) return null;
    if (presented?.runSheetId === this.live_.runSheetId && presented.itemId === browsed) {
      return null;
    }
    const pieces = (await this.sequence()).filter((entry) => entry.itemId === browsed);
    const piece = by === 1 ? pieces[0] : pieces[pieces.length - 1];
    if (!piece) return null;
    return this.apply({ type: 'playPiece', itemId: piece.itemId, pieceId: piece.pieceId });
  }

  /**
   * The item the slide keys act on: the browsed one, else the presented one, else the first
   * item when nothing is presented from this run sheet.
   */
  private keyedItemId(sequence: readonly PlayablePiece[]): string | undefined {
    const browsed = this.browsedItemId_;
    if (browsed && sequence.some((entry) => entry.itemId === browsed)) return browsed;
    const presented = this.live_?.presented;
    return presented && presented.runSheetId === this.live_?.runSheetId
      ? presented.itemId
      : sequence[0]?.itemId;
  }

  /**
   * Presents a slide of the keyed item by its position, counted from zero. False when there
   * is no such slide.
   */
  playSlide(slide: number): Promise<boolean> {
    return this.mutate(async () => {
      if (!this.live_) return false;
      const sequence = await this.sequence();
      const itemId = this.keyedItemId(sequence);
      const piece = sequence.filter((entry) => entry.itemId === itemId)[slide];
      if (!piece) return false;
      return this.apply({ type: 'playPiece', itemId: piece.itemId, pieceId: piece.pieceId });
    });
  }

  /**
   * Moves the slide keys to the next or the previous run sheet item with slides, leaving the
   * screen as it is. False at either end of the run sheet.
   */
  browseItem(by: 1 | -1): Promise<boolean> {
    return this.mutate(async () => {
      if (!this.live_) return false;
      const sequence = await this.sequence();
      const items = [...new Set(sequence.map((entry) => entry.itemId))];
      const current = items.indexOf(this.keyedItemId(sequence) ?? '');
      const target = items[current < 0 ? (by === 1 ? 0 : -1) : current + by];
      if (!target) return false;
      this.browsedItemId_ = target;
      return true;
    });
  }

  /** Moves the slide keys to a run sheet item, leaving the screen as it is. */
  browseTo(itemId: string): Promise<boolean> {
    return this.mutate(async () => {
      if (!this.live_) return false;
      if (!(await this.sequence()).some((entry) => entry.itemId === itemId)) return false;
      this.browsedItemId_ = itemId;
      return true;
    });
  }

  /**
   * A navigation command from a remote controller. Its identifier comes with it, so a
   * command sent again after a reconnection is applied once. Edits go to `remoteEdit`.
   */
  remoteCommand(id: string, command: RemoteNavigationCommand): Promise<boolean> {
    return this.mutate(() => this.apply(command, id));
  }

  /**
   * A run-sheet edit from a remote controller, made to the live run sheet only. Null when it
   * cannot be applied, or when the same identifier was applied before. Like the operator's
   * edits, it never changes what is on screen. An added item takes `itemId` when given.
   */
  remoteEdit(
    id: string,
    command: RemoteEditCommand,
    itemId?: string,
  ): Promise<RunSheetChange | null> {
    return this.mutate(async () => {
      if (!this.isLive || !this.live_ || this.remoteEditIds.includes(id)) return null;
      const runSheetId = this.live_.runSheetId;
      const items = await this.store.listItems(runSheetId);
      const index = (itemId: string) => items.findIndex((item) => item.id === itemId);
      const titleOf = async (songId: string) => (await this.store.getSong(songId))?.title ?? '';
      let change: RunSheetChange;

      if (command.type === 'addItem') {
        const song = await this.store.getSong(command.songId);
        if (!song || song.workspaceId !== this.workspace_.id || song.removedAt) return null;
        const after = command.afterItemId;
        const at =
          after === undefined || (after !== null && index(after) < 0)
            ? items.length
            : after === null
              ? 0
              : index(after) + 1;
        const item = await this.store.addItem(runSheetId, song.id, at, itemId);
        change = { kind: 'added', item, title: song.title };
      } else if (command.type === 'removeItem') {
        const item = items[index(command.itemId)];
        if (!item) return null;
        await this.store.removeItem(item.id);
        await this.forgetVideo(item.id);
        change = { kind: 'removed', item, title: await titleOf(item.songId) };
      } else {
        const from = index(command.itemId);
        const item = items[from];
        if (!item || command.afterItemId === item.id) return null;
        // Positions counted without the moved item, as the store's move counts them.
        const others = items.filter((other) => other.id !== item.id);
        const after = command.afterItemId;
        const afterIndex = after === null ? -1 : others.findIndex((other) => other.id === after);
        if (after !== null && afterIndex < 0) return null;
        if (afterIndex + 1 === from) return null;
        const to = afterIndex + 1;
        await this.store.moveItem(item.id, to);
        change = {
          kind: 'moved',
          item,
          title: await titleOf(item.songId),
          fromIndex: from,
          toIndex: to,
        };
      }

      this.remoteEditIds.push(id);
      if (this.remoteEditIds.length > REMOTE_EDIT_MEMORY) this.remoteEditIds.shift();
      return change;
    });
  }

  /** Undoes a remote controller's edit, while its run sheet is still the live one. */
  undoRemoteEdit(change: RunSheetChange): Promise<boolean> {
    return this.mutate(async () => {
      const { item } = change;
      if (!this.isLive || this.live_?.runSheetId !== item.runSheetId) return false;
      const items = await this.store.listItems(item.runSheetId);
      const present = items.some((other) => other.id === item.id);
      switch (change.kind) {
        case 'added':
          if (!present) return false;
          await this.store.removeItem(item.id);
          return true;
        case 'removed':
          return this.store.restoreItem(item);
        case 'moved':
          if (!present) return false;
          await this.store.moveItem(item.id, change.fromIndex);
          return true;
      }
    });
  }

  setBlank(blank: boolean): Promise<boolean> {
    return this.mutate(() => this.apply({ type: blank ? 'blank' : 'unblank' }));
  }

  /** Takes whatever is presented off the screen, staying live with the same run sheet. */
  clear(): Promise<boolean> {
    return this.mutate(() => this.apply({ type: 'clear' }));
  }

  /**
   * Makes a date's run sheet the live one and opens it on this device. What is on screen
   * stays until another piece is played.
   */
  goLive(date: IsoDate): Promise<void> {
    return this.mutate(async () => {
      if (this.relay_) {
        // The coordinator finds or makes the run sheet for the date on its side.
        this.relay_.send({ type: 'goLive', date });
        this.chosenDate_ = null;
        return;
      }
      await this.makeLive(await this.store.ensureRunSheet(this.workspace_.id, date));
    });
  }

  private async makeLive(sheet: RunSheet): Promise<void> {
    if (this.relay_) this.relay_.send({ type: 'goLive', date: sheet.date });
    else if (this.isViewer) return;
    else if (this.live_) await this.apply({ type: 'goLive', runSheetId: sheet.id });
    else await this.setLive(createLiveState(sheet.id, this.nowIso()));
    this.chosenDate_ = null;
  }

  /** With nothing live, the run sheet being edited becomes the live one. */
  private async liveWhenEdited(sheet: RunSheet): Promise<void> {
    if (!this.isLive) await this.makeLive(sheet);
  }

  /**
   * Ends the presentation: the output is cleared and the current or next meeting day opens
   * for editing. Returns that date.
   */
  endPresentation(): Promise<IsoDate> {
    return this.mutate(async () => {
      if (this.isLive && (await this.apply({ type: 'end' }))) this.chosenDate_ = null;
      return this.openDate;
    });
  }

  // ── Calendar and run-sheet editing ───────────────────────────────────────

  /**
   * Opens a date's run sheet for editing on this device. Nothing live changes, unless
   * nothing is live: then the date goes live.
   */
  editRunSheet(date: IsoDate): Promise<void> {
    return this.mutate(async () => {
      if (this.isLive) this.chosenDate_ = date;
      else await this.makeLive(await this.store.ensureRunSheet(this.workspace_.id, date));
    });
  }

  private async editable(date: IsoDate): Promise<RunSheet> {
    if (!this.canEdit(date)) throw new ReadOnlyDateError(date);
    return this.store.ensureRunSheet(this.workspace_.id, date);
  }

  private async editableItem(itemId: string): Promise<RunSheet> {
    const editable = [this.openDate, this.liveDate].filter((date): date is IsoDate => !!date);
    for (const date of editable) {
      const sheet = await this.store.getRunSheetByDate(this.workspace_.id, date);
      if (sheet && (await this.store.listItems(sheet.id)).some((item) => item.id === itemId))
        return sheet;
    }
    throw new ReadOnlyDateError(this.openDate);
  }

  /**
   * Adds a song to a date's run sheet: after `afterItemId`, first when it is null, and at
   * the end when it is left out or no longer in the run sheet (U16, U17). Edits never change
   * what is on screen; with nothing live, an edit makes its run sheet the live one.
   */
  addSong(date: IsoDate, songId: string, afterItemId?: string | null): Promise<RunSheetItem> {
    return this.mutate(async () => {
      const sheet = await this.editable(date);
      if (this.relay_ && date === this.liveDate) {
        // A live run-sheet edit from a follower goes to the coordinator (decision D24), which
        // places it the same way, under the identifier the command was sent with.
        const sent = this.relay_.send(
          afterItemId === undefined
            ? { type: 'addItem', songId }
            : { type: 'addItem', songId, afterItemId },
        );
        if (sent) this.adding(sent);
        const now = this.nowIso();
        return {
          id: sent || this.store.newId(),
          runSheetId: sheet.id,
          songId,
          position: this.snapshot_?.items.length ?? 0,
          revision: 1,
          createdAt: now,
          updatedAt: now,
        };
      }
      await this.liveWhenEdited(sheet);
      let at: number | undefined;
      if (afterItemId === null) at = 0;
      else if (afterItemId !== undefined) {
        const index = (await this.store.listItems(sheet.id)).findIndex(
          (item) => item.id === afterItemId,
        );
        if (index >= 0) at = index + 1;
      }
      const id = this.store.newId();
      this.adding(id);
      return this.store.addItem(sheet.id, songId, at, id);
    });
  }

  /**
   * Adds a Bible passage to a date's run sheet as a new item (B6, B7). In the live run sheet,
   * without `afterItemId` it goes right after the item being presented, or at the end when
   * none is; elsewhere at the end. `present` presents its first slide. From a follower it is
   * sent to the coordinator, which makes the item under the identifier the command was sent
   * with, and nothing is returned.
   */
  addPassage(
    date: IsoDate,
    passage: Passage,
    options: { afterItemId?: string | null; present?: boolean } = {},
  ): Promise<RunSheetItem | null> {
    return this.mutate(async () => {
      const sheet = await this.editable(date);
      if (this.relay_ && date === this.liveDate) {
        const sent = this.relay_.send({
          type: 'addPassage',
          passage,
          ...(options.afterItemId !== undefined ? { afterItemId: options.afterItemId } : {}),
          ...(options.present ? { present: true } : {}),
        });
        if (sent) this.adding(sent);
        return null;
      }
      await this.liveWhenEdited(sheet);
      const itemId = this.store.newId();
      this.adding(itemId);
      return (await this.placePassage(sheet, passage, { ...options, itemId })).item;
    });
  }

  /** Makes a passage's song and item, places it, and presents it when asked. */
  private async placePassage(
    sheet: RunSheet,
    passage: Passage,
    options: { afterItemId?: string | null; present?: boolean; itemId?: string },
  ): Promise<{ item: RunSheetItem; title: string }> {
    const live = this.isLive && this.live_?.runSheetId === sheet.id ? this.live_ : null;
    const at = await this.placeFor(sheet, options.afterItemId);
    const song = await this.store.createSong(this.workspace_.id, passageSongFields(passage));
    const item = await this.store.addItem(sheet.id, song.id, at, options.itemId);
    if (options.present && live) {
      const settings = await this.store.getPresentationSettings(this.workspace_.id);
      const first = songPieces(song, settings)[0];
      if (first) await this.apply({ type: 'playPiece', itemId: item.id, pieceId: first.id });
    }
    return { item, title: song.title };
  }

  /**
   * Where an item added after `afterItemId` goes: null is the top. Without it, right after
   * the item being presented, or at the end when none is or it has gone (B6).
   */
  private async placeFor(sheet: RunSheet, afterItemId: string | null | undefined): Promise<number> {
    const items = await this.store.listItems(sheet.id);
    const index = (itemId: string) => items.findIndex((item) => item.id === itemId);
    const live = this.isLive && this.live_?.runSheetId === sheet.id ? this.live_ : null;
    if (afterItemId === null) return 0;
    if (afterItemId !== undefined) {
      return index(afterItemId) >= 0 ? index(afterItemId) + 1 : items.length;
    }
    if (live?.presented && live.presented.runSheetId === sheet.id) {
      const presented = index(live.presented.itemId);
      if (presented >= 0) return presented + 1;
    }
    return items.length;
  }

  /**
   * A website from a phone or another operator device, by its address, added to the live
   * run sheet by the coordinator (protocol version 8). The library's website at that
   * address is used when there is one; otherwise one is made, named by the page's title, or
   * by its host when the title could not be read. Null when nothing is live, the address is
   * not a web address, or the same identifier was applied.
   */
  remoteWebsite(id: string, command: AddWebsiteCommand): Promise<RunSheetChange | null> {
    return this.mutate(async () => {
      if (!this.isLive || !this.live_ || this.relay_ || this.remoteEditIds.includes(id)) {
        return null;
      }
      const url = typedWebsiteUrl(command.url);
      const sheet = await this.store.getRunSheet(this.live_.runSheetId);
      if (!url || !sheet) return null;
      const library = await this.store.listSongs(this.workspace_.id);
      const song =
        library.find((song) => song.website?.url === url && !song.removedAt) ??
        (await this.store.createSong(this.workspace_.id, {
          title: command.title?.trim() || new URL(url).hostname,
          website: { url },
        }));
      const at = await this.placeFor(sheet, command.afterItemId);
      const item = await this.store.addItem(sheet.id, song.id, at);
      this.remoteEditIds.push(id);
      if (this.remoteEditIds.length > REMOTE_EDIT_MEMORY) this.remoteEditIds.shift();
      return { kind: 'added', item, title: song.title };
    });
  }

  /**
   * A passage from a phone or another operator device, added to the live run sheet by the
   * coordinator (B15, B26). Null when nothing is live, or the same identifier was applied.
   * The item takes `itemId` when given.
   */
  remotePassage(
    id: string,
    command: AddPassageCommand,
    itemId?: string,
  ): Promise<RunSheetChange | null> {
    return this.mutate(async () => {
      if (!this.isLive || !this.live_ || this.relay_ || this.remoteEditIds.includes(id)) {
        return null;
      }
      const sheet = await this.store.getRunSheet(this.live_.runSheetId);
      if (!sheet) return null;
      const { item, title } = await this.placePassage(sheet, command.passage, {
        afterItemId: command.afterItemId,
        present: command.present,
        itemId,
      });
      this.remoteEditIds.push(id);
      if (this.remoteEditIds.length > REMOTE_EDIT_MEMORY) this.remoteEditIds.shift();
      return { kind: 'added', item, title };
    });
  }

  /**
   * Saves an edited passage into its item's song, as the song's next revision; the item
   * keeps its place (B11). The presented slide follows as for any edit.
   */
  savePassage(songId: string, passage: Passage): Promise<Song> {
    return this.saveSong(songId, passageSongFields(passage));
  }

  moveItem(itemId: string, toIndex: number): Promise<void> {
    return this.mutate(async () => {
      const liveItems = this.liveSnapshotItems(itemId);
      if (this.relay_ && liveItems) {
        const others = liveItems.filter((item) => item.itemId !== itemId);
        const after = toIndex <= 0 ? null : (others[toIndex - 1]?.itemId ?? null);
        this.relay_.send({ type: 'moveItem', itemId, afterItemId: after });
        return;
      }
      await this.liveWhenEdited(await this.editableItem(itemId));
      await this.store.moveItem(itemId, toIndex);
    });
  }

  removeItem(itemId: string): Promise<void> {
    return this.mutate(async () => {
      if (this.relay_ && this.liveSnapshotItems(itemId)) {
        this.relay_.send({ type: 'removeItem', itemId });
        return;
      }
      await this.liveWhenEdited(await this.editableItem(itemId));
      await this.store.removeItem(itemId);
      await this.forgetVideo(itemId);
    });
  }

  /**
   * Undoes `removeItem`: the item comes back in its place, as it was. On a follower, the
   * live run sheet belongs to the coordinator, which gets the song again after `afterItemId`
   * (null for first), the item it followed when it was removed.
   */
  restoreItem(item: RunSheetItem, afterItemId: string | null): Promise<void> {
    return this.mutate(async () => {
      const sheet = await this.store.getRunSheet(item.runSheetId);
      if (!sheet) return;
      if (this.relay_ && sheet.date === this.liveDate) {
        this.relay_.send({ type: 'addItem', songId: item.songId, afterItemId });
        return;
      }
      await this.liveWhenEdited(await this.editable(sheet.date));
      await this.store.restoreItem(item);
    });
  }

  /** The live run sheet's items when `itemId` is one of them and this device follows. */
  private liveSnapshotItems(itemId: string): SnapshotItem[] | null {
    const items = this.snapshot_?.items ?? null;
    return items?.some((item) => item.itemId === itemId) ? items : null;
  }

  /**
   * Copies the items of `sourceDate` into the open run sheet. Into an empty run sheet the
   * copy is immediate; into one with items a mode must be given, otherwise the result asks
   * for a choice.
   */
  copyFrom(sourceDate: IsoDate, mode?: CopyMode): Promise<CopyResult> {
    return this.mutate(async (): Promise<CopyResult> => {
      const source = await this.store.getRunSheetByDate(this.workspace_.id, sourceDate);
      if (!source || sourceDate === this.openDate) return { status: 'nothing-to-copy' };
      if ((await this.store.listItems(source.id)).length === 0)
        return { status: 'nothing-to-copy' };
      const target = await this.store.ensureRunSheet(this.workspace_.id, this.openDate);
      if (this.relay_ && this.openDate === this.liveDate) {
        // Into the live run sheet from a follower: as single edits through the coordinator.
        const items = this.snapshot_?.items ?? [];
        if (items.length > 0 && !mode) return { status: 'choose' };
        if (mode === 'replace') {
          for (const item of items) this.relay_.send({ type: 'removeItem', itemId: item.itemId });
        }
        const copied = await this.store.listItems(source.id);
        for (const item of copied) this.relay_.send({ type: 'addItem', songId: item.songId });
        return { status: 'copied', count: copied.length };
      }
      const occupied = (await this.store.listItems(target.id)).length > 0;
      if (occupied && !mode) return { status: 'choose' };
      await this.liveWhenEdited(target);
      const copies = await this.store.copyItems(source.id, target.id, mode ?? 'append');
      return { status: 'copied', count: copies.length };
    });
  }

  /** Names a workspace kept only on this computer; once joined, the church names it. */
  setWorkspaceName(name: string): Promise<void> {
    return this.mutate(async () => {
      this.workspace_ = await this.store.setWorkspaceName(this.workspace_.id, name.trim());
    });
  }

  setMeetingDays(days: readonly number[]): Promise<void> {
    return this.mutate(async () => {
      this.workspace_ = await this.store.setMeetingDays(this.workspace_.id, days);
    });
  }

  // ── Songs ────────────────────────────────────────────────────────────────

  createSong(fields: Partial<SongFields>): Promise<Song> {
    return this.mutate(() => this.store.createSong(this.workspace_.id, fields));
  }

  /**
   * Records a YouTube video's length on the website showing it (YouTube control D3), as the
   * slideshow's player reported it: when the website has none, or one more than a second and
   * a half out. Nothing changes for a website at another address since, a viewer, or a live
   * stream, whose player reports a length that only grows. True when it was saved.
   */
  async setWebsiteLength(songId: string, url: string, seconds: number): Promise<boolean> {
    if (this.isViewer || !Number.isFinite(seconds) || seconds <= 0) return false;
    const song = await this.store.getSong(songId);
    const website = song?.website;
    if (!website || website.url !== url || !youtubeVideo(url)) return false;
    const known = website.durationSeconds;
    if (known !== undefined && Math.abs(known - seconds) <= 1.5) return false;
    await this.saveSong(songId, { website: { ...website, durationSeconds: seconds } });
    return true;
  }

  /**
   * Saves an edit to a song. If the song is on screen, the output shows the edit and the
   * presented position follows the edited lyrics.
   */
  saveSong(id: string, fields: Partial<SongFields>): Promise<Song> {
    return this.mutate(async () => {
      const before = await this.store.getSong(id);
      const after = await this.store.updateSong(id, fields);
      if (before && this.live_ && songsInLiveState(this.live_).has(id)) {
        const settings = await this.store.getPresentationSettings(this.workspace_.id);
        await this.setLive(
          relocatePresented(
            this.live_,
            id,
            songPieces(before, settings),
            songPieces(after, settings),
            this.nowIso(),
          ),
        );
      }
      // A new version of a video starts from the beginning next time; the one live keeps
      // playing the old file until then (U26).
      if (this.live_ && !this.relay_ && before?.video && after.video?.file !== before.video.file) {
        let state = this.live_;
        for (const [itemId, shown] of Object.entries(state.lastShown)) {
          if (shown.songId === id) state = forgetVideoPosition(state, itemId, this.nowIso());
        }
        await this.setLive(state);
      }
      return after;
    });
  }

  /** Removes a song from the library. Run sheets keep their items; see `Store.removeSong`. */
  removeSong(id: string): Promise<void> {
    return this.mutate(() => this.store.removeSong(id));
  }

  /** Pins a song to the top of the library, or unpins it, for the whole workspace. */
  setSongPinned(id: string, pinned: boolean): Promise<void> {
    return this.mutate(() => this.store.setSongPinned(this.workspace_.id, id, pinned));
  }

  /**
   * On a song with two versions, chooses which one this workspace presents (D32). If the
   * song is on screen, the presented position follows into the chosen version's lyrics, as
   * for an edit.
   */
  setUseChurchVersion(id: string, useChurchVersion: boolean): Promise<Song> {
    return this.mutate(async () => {
      const before = await this.store.getSong(id);
      const after = await this.store.setUseChurchVersion(id, useChurchVersion);
      if (before && this.live_ && songsInLiveState(this.live_).has(id)) {
        const settings = await this.store.getPresentationSettings(this.workspace_.id);
        await this.setLive(
          relocatePresented(
            this.live_,
            id,
            songPieces(before, settings),
            songPieces(after, settings),
            this.nowIso(),
          ),
        );
      }
      return after;
    });
  }

  // ── Settings ─────────────────────────────────────────────────────────────

  /**
   * Changes presentation settings. When the number of lines per piece changes while a song
   * is on screen, the presentation moves to the piece holding the first line that was shown.
   */
  /** A null value goes back to the church default. */
  updatePresentationSettings(patch: {
    [K in keyof PresentationSettings]?: PresentationSettings[K] | null;
  }): Promise<PresentationSettings> {
    return this.mutate(async () => {
      const before = await this.store.getPresentationSettings(this.workspace_.id);
      const after = await this.store.updatePresentationSettings(this.workspace_.id, patch);
      if (
        this.live_ &&
        (before.linesPerPiece !== after.linesPerPiece || before.bigText !== after.bigText)
      ) {
        let live = this.live_;
        for (const songId of songsInLiveState(live)) {
          const song = await this.store.getSong(songId);
          if (!song) continue;
          live = relocatePresented(
            live,
            song.id,
            songPieces(song, before),
            songPieces(song, after),
            this.nowIso(),
          );
        }
        if (live !== this.live_) await this.setLive(live);
      }
      return after;
    });
  }

  /**
   * Chooses a song's background for this workspace; null is the slideshow background. A
   * setting rather than an edit, so a church song keeps a single version.
   */
  setSongBackground(songId: string, background: SongBackground | null): Promise<void> {
    return this.mutate(() => this.store.setSongBackground(this.workspace_.id, songId, background));
  }

  /** Chooses the workspace's Bible versions, for every computer of the workspace (B4). */
  setBibleVersions(versions: readonly string[]): Promise<string[]> {
    return this.mutate(() => this.store.setBibleVersions(this.workspace_.id, versions));
  }

  /** Chooses the background of every Bible passage, apart from songs'; null is the slideshow's. */
  setBibleBackground(background: SongBackground | null): Promise<void> {
    return this.mutate(() => this.store.setBibleBackground(this.workspace_.id, background));
  }

  updateOutputProfile(
    patch: OutputProfilePatch,
    kind: OutputKind = 'slideshow',
  ): Promise<OutputProfile> {
    return this.mutate(() => this.store.updateOutputProfile(this.workspace_.id, patch, kind));
  }

  /** The font an output uses: its own choice, else the church default, else the system's. */
  async fontFamily(kind: OutputKind): Promise<string | null> {
    const profile = await this.store.getOutputProfile(this.workspace_.id, kind);
    if (profile.fontFamily) return profile.fontFamily;
    const church = await this.store.getChurchSettings();
    return (kind === 'slideshow' ? church.slideshowFontFamily : church.subtitleFontFamily) ?? null;
  }

  // ── Shared live state (plan M1, M2) ──────────────────────────────────────

  /**
   * Follows another device's live state: commands go to it through `relay`, and snapshots
   * come back through `applySnapshot`. Null makes this device hold the live state itself
   * again; what it last followed stays as its starting point.
   */
  follow(relay: LiveRelay | null): void {
    if (relay === this.relay_) return;
    this.relay_ = relay;
    // Connecting again also comes here, and sends what was not answered again: a seek stays.
    if (!relay) {
      this.snapshot_ = null;
      this.pendingSeek = null;
    }
    this.changed();
  }

  /** Takes the coordinator's snapshot as the live state. */
  applySnapshot(snapshot: LiveSnapshot): Promise<void> {
    return this.mutate(async () => {
      const before = this.live_;
      // A change the coordinator just made tells how far its clock is from this one's.
      if (before && snapshot.state.updatedAt !== before.updatedAt) {
        this.learnClock(Date.parse(this.nowIso()) - Date.parse(snapshot.state.updatedAt));
      }
      this.snapshot_ = snapshot;
      if (before?.presented !== snapshot.state.presented) {
        const same =
          before?.presented &&
          before.presented.itemId === snapshot.state.presented?.itemId &&
          before.presented.pieceId === snapshot.state.presented.pieceId;
        if (!same) this.browsedItemId_ = null;
      }
      this.live_ = snapshot.state;
      // The coordinator has made the seek, or the video is no longer presented.
      const seek = this.pendingSeek;
      if (
        seek &&
        (snapshot.state.appliedCommandIds.includes(seek.id) ||
          snapshot.state.video?.itemId !== seek.itemId)
      ) {
        this.pendingSeek = null;
      }
      this.liveDate_ = snapshot.date;
      // The synchronized copy, from which this device can carry on (decision D18).
      await this.store.saveLiveState(this.workspace_.id, snapshot.state);
    });
  }

  /**
   * Takes a snapshot as this device's own live state, to carry on from it as coordinator
   * (decisions D14, D18): after a handover, a recovery, or the start rules across devices.
   * The run sheet is matched by date when the snapshot's identifier is not known here yet.
   */
  adoptSnapshot(snapshot: LiveSnapshot): Promise<void> {
    return this.mutate(async () => {
      // A video carries on from where it was, by this computer's clock (U22).
      let state = { ...snapshot.state, video: this.localVideo(snapshot.state.video) };
      if (!(await this.store.getRunSheet(state.runSheetId))) {
        const local = await this.store.ensureRunSheet(this.workspace_.id, snapshot.date);
        const presented =
          state.presented && state.presented.runSheetId === state.runSheetId
            ? { ...state.presented, runSheetId: local.id }
            : state.presented;
        state = { ...state, runSheetId: local.id, presented };
      }
      // Its items and presented content stand in until this device's own copy arrives.
      this.snapshot_ = { ...snapshot, state };
      this.relay_ = null;
      this.pendingSeek = null;
      this.browsedItemId_ = null;
      this.live_ = state;
      this.liveDate_ = snapshot.date;
      await this.store.saveLiveState(this.workspace_.id, state);
    });
  }

  /** The live run sheet's items as the snapshot and the phones' view carry them. */
  async snapshotItems(): Promise<SnapshotItem[]> {
    const view = await this.viewLive();
    const entries = view?.entries ?? [];
    // Only a passage's slides depend on big text.
    const bigText = entries.some((entry) => entry.song.passage)
      ? (await this.store.getPresentationSettings(this.workspace_.id)).bigText
      : false;
    return entries.map((entry) => {
      const badge = songBadge(entry.song);
      return {
        itemId: entry.item.id,
        songId: entry.song.id,
        title: entry.song.title,
        removed: entry.song.removedAt !== null,
        kind: songKind(entry.song),
        ...(badge ? { badge } : {}),
        pieces: snapshotPieces(entry.song, entry.pieces, bigText),
      };
    });
  }

  /** What is on screen, carried for followers whose content is behind. */
  private async snapshotPresented(): Promise<SnapshotPresented | null> {
    const presented = this.isLive ? this.live_?.presented : null;
    if (!presented) return null;
    const song = await this.store.getSong(presented.songId);
    if (!song) {
      // Following, with a song this device does not have yet: pass on what the coordinator sent.
      const kept = this.snapshot_?.presented;
      return kept && kept.itemId === presented.itemId && kept.pieceId === presented.pieceId
        ? kept
        : null;
    }
    const settings = await this.store.getPresentationSettings(this.workspace_.id);
    const pieces = songPieces(song, settings);
    return {
      itemId: presented.itemId,
      pieceId: presented.pieceId,
      songId: song.id,
      title: song.title,
      kind: songKind(song),
      pieces: snapshotPieces(song, pieces, settings.bigText),
      background: await this.store.getSongBackground(song),
      websiteUrl: song.website?.url ?? null,
      previous: this.presentingPreviousContent,
    };
  }

  /**
   * The live state for followers, without a revision (plan M1.6). Null when nothing is live
   * here, which only a viewer or a follower can have.
   */
  async buildSnapshot(
    coordinatorId: string,
    devices: ConnectedDevice[] = [],
  ): Promise<SnapshotBody | null> {
    const live = this.live_;
    const date = this.liveDate_;
    if (!live || !date) return null;
    return {
      coordinatorId,
      state: live,
      date,
      items: live.status === 'live' ? await this.snapshotItems() : [],
      presented: await this.snapshotPresented(),
      devices,
    };
  }

  /**
   * A command from another operator device or a phone, applied here as the coordinator
   * (decisions D24, D25). Its identifier comes with it, so one sent again after a
   * reconnection is applied once. Run-sheet edits report the change for the notice. A song or
   * passage another operator device adds takes the command's identifier, which is how that
   * device knows its own item when the snapshot brings it.
   */
  applyOperatorCommand(
    id: string,
    command: OperatorCommand,
    origin: CommandOrigin,
  ): Promise<OperatorCommandOutcome> {
    if (this.relay_ || this.isViewer) return Promise.resolve({ result: 'rejected' });
    const itemId = origin.kind === 'operator' ? id : undefined;
    switch (command.type) {
      case 'addItem':
      case 'removeItem':
      case 'moveItem':
        return this.remoteEdit(id, command, itemId).then((change) =>
          change ? { result: 'applied', change } : { result: 'rejected' },
        );
      case 'addPassage':
        return this.remotePassage(id, command, itemId).then((change) =>
          change ? { result: 'applied', change } : { result: 'rejected' },
        );
      case 'addWebsite':
        return this.remoteWebsite(id, command).then((change) =>
          change ? { result: 'applied', change } : { result: 'rejected' },
        );
      case 'goLive':
        return this.mutate(async () => {
          if (this.live_?.appliedCommandIds.includes(id)) return { result: 'duplicate' };
          const sheet = await this.store.ensureRunSheet(this.workspace_.id, command.date);
          if (!this.live_) {
            await this.setLive(createLiveState(sheet.id, this.nowIso()));
            return { result: 'applied' };
          }
          return {
            result: await this.applyWithResult({ type: 'goLive', runSheetId: sheet.id }, id),
          };
        });
      default:
        return this.mutate(async () => ({ result: await this.applyWithResult(command, id) }));
    }
  }

  // ── Changes from other devices ───────────────────────────────────────────

  /**
   * Runs a change made outside this session, such as content received from the church
   * instance, in turn with the session's own operations. Afterwards the workspace and the
   * live state are read again; when a song on screen or left off at changed, the live state
   * follows it as it does for a local edit.
   */
  external<T>(change: () => Promise<T>): Promise<T> {
    return this.mutate(async () => {
      const befores: Song[] = [];
      for (const songId of this.live_ ? songsInLiveState(this.live_) : []) {
        const song = await this.store.getSong(songId);
        if (song) befores.push(song);
      }
      const settingsBefore = await this.store.getPresentationSettings(this.workspace_.id);
      const result = await change();

      this.workspace_ = (await this.store.getWorkspace()) ?? this.workspace_;
      const saved = await this.store.loadLiveState(this.workspace_.id);
      let live = saved && this.live_ ? { ...this.live_, ...pickIds(saved) } : (saved ?? this.live_);
      const settingsAfter = await this.store.getPresentationSettings(this.workspace_.id);
      for (const before of befores) {
        const after = await this.store.getSong(before.id);
        if (!live || !after) continue;
        live = relocatePresented(
          live,
          before.id,
          songPieces(before, settingsBefore),
          songPieces(after, settingsAfter),
          this.nowIso(),
        );
      }
      if (this.snapshot_) {
        // The coordinator's state stands while following; only lyrics edits are followed.
        if (live && live !== this.live_) {
          this.live_ = live;
          await this.store.saveLiveState(this.workspace_.id, live);
        }
        return result;
      }
      if (live && !(await this.store.getRunSheet(live.runSheetId))) live = null;
      if (live !== this.live_ || live) await this.setLive(live);
      return result;
    });
  }

  /** Applies content received from the church instance. */
  applyRemote(apply: () => Promise<AppliedChanges>): Promise<AppliedChanges> {
    return this.external(apply);
  }

  addBackground(asset: Parameters<Store['addBackground']>[1]): Promise<BackgroundAsset> {
    return this.mutate(() => this.store.addBackground(this.workspace_.id, asset));
  }

  removeBackground(id: string): Promise<void> {
    return this.mutate(() => this.store.removeBackground(id));
  }

  // ── Output ───────────────────────────────────────────────────────────────

  /**
   * What the output should show right now. Lyrics and settings are read fresh, so a saved
   * edit or a changed setting reaches the screen without replaying the piece.
   */
  async frame(
    mediaUrl: (fileName: string) => string,
    kind: OutputKind = 'slideshow',
  ): Promise<OutputFrame> {
    const presented = this.isLive ? this.live_!.presented : null;
    let song = presented ? await this.store.getSong(presented.songId) : null;
    // While following, a presented song not synchronized here yet is drawn from the snapshot:
    // its text on the default background, until content synchronization brings the rest.
    const carried = this.snapshot_?.presented;
    let carriedPieces: SnapshotPiece[] | null = null;
    if (presented && !song && carried && carried.itemId === presented.itemId) {
      song = entryFromSnapshot(
        {
          itemId: carried.itemId,
          songId: carried.songId,
          title: carried.title,
          removed: false,
          kind: carried.kind,
          pieces: carried.pieces,
        },
        presented.runSheetId,
        0,
        this.nowIso(),
      ).song;
      song.background = carried.background;
      carriedPieces = carried.pieces;
    }
    return this.drawFrame(mediaUrl, kind, {
      presented,
      song,
      carriedPieces,
      carriedPassage: carriedPieces !== null && carried?.kind === 'passage',
      blank: this.isLive && this.live_!.blank,
      clock: this.coordinatedVideo,
    });
  }

  /**
   * A slide of the live run sheet as the slideshow would show it, for the hover preview. Only
   * reads: it neither presents the slide nor changes the live state, is never blank, and has
   * no video clock (`videoClock` and `videoResumesAt` are for those). Null when the item is
   * not in the live run sheet.
   */
  async previewFrame(
    itemId: string,
    pieceId: string,
    mediaUrl: (fileName: string) => string,
  ): Promise<OutputFrame | null> {
    const entry = (await this.viewLive())?.entries.find((e) => e.item.id === itemId);
    if (!entry) return null;
    const stored = await this.store.getSong(entry.song.id);
    // Not synchronized here yet: drawn from the snapshot, as when it is presented.
    const carried = stored ? undefined : this.snapshot_?.items.find((i) => i.itemId === itemId);
    return this.drawFrame(mediaUrl, 'slideshow', {
      presented: { itemId, songId: entry.song.id, pieceId },
      song: stored ?? entry.song,
      carriedPieces: carried?.pieces ?? null,
      carriedPassage: carried?.kind === 'passage',
      blank: false,
      clock: null,
    });
  }

  /** The playback every screen follows while this item's video is presented, else null. */
  videoClock(itemId: string): LiveState['video'] {
    const clock = this.coordinatedVideo;
    return clock?.itemId === itemId ? clock : null;
  }

  /** Where this item's video would start if it were presented now, in seconds. Only reads. */
  videoResumesAt(itemId: string, durationSeconds: number): number {
    const left = this.isLive ? (this.live_!.videoPositions[itemId] ?? 0) : 0;
    return resumePosition(left, durationSeconds);
  }

  /** Draws a slide, the presented one or one to preview, with the output's look. */
  private async drawFrame(
    mediaUrl: (fileName: string) => string,
    kind: OutputKind,
    slide: {
      presented: { itemId: string; songId: string; pieceId: string } | null;
      song: Song | null;
      /** The slides as the coordinator sent them, for a song not synchronized here yet. */
      carriedPieces: SnapshotPiece[] | null;
      carriedPassage: boolean;
      blank: boolean;
      clock: LiveState['video'];
    },
  ): Promise<OutputFrame> {
    const { presented, song, carriedPieces, carriedPassage, clock } = slide;
    const workspaceId = this.workspace_.id;
    const settings = await this.store.getPresentationSettings(workspaceId);
    const profile = await this.store.getOutputProfile(workspaceId, kind);
    const fontFamily = await this.fontFamily(kind);
    // The presented song's own background, if it has one, replaces the slideshow's. Slides
    // are shown whole, on black where their shape differs from the screen's, and a website
    // is on black while it loads.
    const songBackground = !song
      ? null
      : carriedPieces
        ? song.background
        : await this.store.getSongBackground(song);
    const background =
      song?.deck || song?.website || song?.video
        ? { color: '#000000', assetId: null }
        : (songBackground ?? {
            color: profile.backgroundColor,
            assetId: profile.backgroundAssetId,
          });
    const builtin = builtinBackground(background.assetId);
    const asset =
      background.assetId && !builtin
        ? (await this.store.listBackgrounds(workspaceId)).find((b) => b.id === background.assetId)
        : undefined;

    const frame: OutputFrame = {
      layout: kind,
      blank: slide.blank,
      fontFamily,
      scale: profile.scale,
      // Subtitles keep source-line boundaries and are never wrapped.
      wrap: kind === 'slideshow' && settings.wrapLongLines,
      bigText: kind === 'slideshow' && settings.bigText,
      hideCursor: profile.hideCursor,
      background: {
        color: background.color,
        media: asset ? { kind: asset.kind, url: mediaUrl(asset.fileName) } : null,
        builtin,
      },
      song: null,
      pieceId: null,
      picture: null,
      website: null,
    };

    if (presented && song?.video) {
      // Played by the slideshow window only, on black; a subtitle overlay shows nothing. The
      // live state's clock says where it is (U22).
      frame.pieceId = VIDEO_PIECE_ID;
      if (kind === 'slideshow' && clock && clock.itemId === presented.itemId) {
        frame.video = {
          url: mediaUrl(song.video.file),
          playing: clock.playing,
          position: clock.position,
          at: clock.at,
          durationSeconds: clock.durationSeconds,
        };
      }
    } else if (presented && song && (song.passage || carriedPassage)) {
      // Drawn on the slideshow only: the subtitle overlay stays empty while a passage is live,
      // as the words are not being spoken or sung at that moment (B12).
      const carriedPiece = carriedPieces?.find((piece) => piece.id === presented.pieceId);
      const slideIds = song.passage
        ? passageSlides(song.passage, settings.bigText).map((slide) => slide.id)
        : (carriedPieces ?? []).map((piece) => piece.id);
      const columns = song.passage
        ? passageSlides(song.passage, settings.bigText).find(
            (slide) => slide.id === presented.pieceId,
          )?.columns
        : carriedPiece?.passage?.columns;
      const page = { number: slideIds.indexOf(presented.pieceId) + 1, count: slideIds.length };
      const headers = song.passage
        ? passageHeaders(song.passage)
        : (carriedPiece?.passage?.headers ?? [song.title]);
      frame.pieceId = columns ? presented.pieceId : null;
      if (columns && kind === 'slideshow' && !frame.blank) {
        frame.passage = { columns, headers, page };
      }
    } else if (presented && song?.website) {
      // The page is shown by the slideshow window only; a subtitle overlay shows nothing. A
      // YouTube video's player follows the live state's clock (YouTube control D2).
      if (presented.pieceId === WEBSITE_PIECE_ID) {
        if (kind === 'slideshow' && !frame.blank) {
          frame.website = { url: song.website.url };
          if (clock && clock.itemId === presented.itemId && youtubeVideo(song.website.url)) {
            frame.website.video = {
              playing: clock.playing,
              position: clock.position,
              at: clock.at,
              durationSeconds: clock.durationSeconds,
              ...(clock.captions !== undefined ? { captions: clock.captions } : {}),
            };
          }
        }
        frame.pieceId = WEBSITE_PIECE_ID;
      }
    } else if (presented && song?.deck) {
      // A subtitle overlay has no lyrics to show for slides.
      const page = song.deck.pages.find((p) => p.image === presented.pieceId);
      if (page && kind === 'slideshow' && !frame.blank)
        frame.picture = { url: mediaUrl(page.image) };
      frame.pieceId = page ? page.image : null;
    } else if (presented && song) {
      const pieces = carriedPieces
        ? carriedPieces.map((piece) => ({ id: piece.id, lines: piece.lines }))
        : songPieces(song, settings).map((piece) => ({
            id: piece.id,
            lines: piece.lines.map((l) => l.text),
          }));
      frame.song = { id: song.id, pieces };
      frame.pieceId = pieces.some((piece) => piece.id === presented.pieceId)
        ? presented.pieceId
        : null;
    }
    return frame;
  }
}

export type { CopyMode };

/** The parts of a saved live state that refer to run sheets, after they were remapped. */
function pickIds(saved: LiveState): Pick<LiveState, 'runSheetId' | 'presented'> {
  return { runSheetId: saved.runSheetId, presented: saved.presented };
}
