/**
 * Reading and applying synchronized records (see `SyncRecord` in the protocol).
 *
 * Records carry their device-generated identifiers and revisions (decision D3). Both the
 * instance and every device keep a record only when it wins under `syncWins`, so all of
 * them settle on the same content. Run sheets are one per date: two devices that each
 * created one for the same date agree on the instance's identifier, and the device's
 * own is replaced by it.
 */
import {
  DeckSchema,
  syncWins,
  WebsiteSchema,
  type Deck,
  type SyncKind,
  type SyncRecord,
  type LibraryType,
  type Website,
} from '@worship-q/protocol';
import type { SqlValue, Statement } from './driver';
import { passageOf, videoOf, type Store } from './store';

type Row = Record<string, SqlValue>;

/** The order records are applied in, so that what a record refers to exists first. */
const KIND_ORDER: SyncKind[] = [
  'workspace',
  'background',
  'song',
  'songRevision',
  'runSheet',
  'setting',
];

/** This device's connection to a church instance. */
export interface SyncState {
  server: string | null;
  deviceId: string | null;
  deviceToken: string | null;
  /** The instance's own identifier for the workspace. */
  workspaceServerId: string | null;
  /** This computer's name at the instance, as other devices see it. */
  deviceName: string | null;
  workspaceName: string | null;
  /** When the local workspace became part of the church workspace; null until then. */
  joinedAt: string | null;
  /** Position in the instance's change feed reached by the last pull. */
  cursor: number;
  /**
   * The protocol version of the build that last pulled to the end of the feed. A build with a
   * newer one pulls everything again first, so records saved by an older build get the fields
   * it did not know. Null before the first such pull.
   */
  pulledProtocol: number | null;
  /** Local changes up to this instant have been pushed. */
  pushedThrough: string | null;
  lastSyncAt: string | null;
  lastBackupAt: string | null;
  lastError: string | null;
  /**
   * When this device registered its earlier phone approvals with the coordinator (plan
   * M2.9), so that runs once; null until then.
   */
  grantsRegisteredAt: string | null;
  /**
   * Live snapshot revisions this device may number up to as coordinator, reserved ahead of
   * use; it numbers past this after a restart, so nothing it sent before outranks what it
   * sends next. Null before it first coordinated.
   */
  revisionCeiling: number | null;
  /**
   * Where the device token is kept: in the system keychain, or still in this database when
   * the keychain refused (decision D23). Null before the move was tried.
   */
  tokenStorage: 'keychain' | 'database' | null;
  /** The workspace's devices by token hash, for the venue network without the server (M5.3). */
  lanCredentials: { deviceId: string; name: string; tokenHash: string }[] | null;
  /** Where the workspace's devices were last reachable on the venue network (D19, D20). */
  lanPeers:
    | { deviceId: string; name: string; fingerprint: string; addresses: string[]; port: number }[]
    | null;
  /**
   * Whether the workspace manages the Church Library, as the instance last said (phase 3,
   * D31). Null until a version 3 instance has said.
   */
  manageLibrary: boolean | null;
  /** The Church Library types the workspace manages, as the instance last said. */
  manageLibraryTypes: LibraryType[] | null;
  /**
   * The connection is to the Worship Q public server, not a church's (public server plan):
   * `server` and `deviceToken` are the public server's, and `joinedAt` stays null, since
   * nothing is synchronized there.
   */
  publicServer: boolean;
  /**
   * This computer's identifier on the venue network while the workspace has no church
   * server and no public server's either (native apps M3.1): made here once, so phones can
   * reach it with no internet. Null until first needed.
   */
  localDeviceId: string | null;
}

export const EMPTY_SYNC_STATE: SyncState = {
  server: null,
  deviceId: null,
  deviceToken: null,
  workspaceServerId: null,
  deviceName: null,
  workspaceName: null,
  joinedAt: null,
  cursor: 0,
  pulledProtocol: null,
  pushedThrough: null,
  lastSyncAt: null,
  lastBackupAt: null,
  lastError: null,
  grantsRegisteredAt: null,
  revisionCeiling: null,
  tokenStorage: null,
  lanCredentials: null,
  lanPeers: null,
  manageLibrary: null,
  manageLibraryTypes: null,
  publicServer: false,
  localDeviceId: null,
};

export interface AppliedChanges {
  /** Songs whose content changed. */
  songs: Set<string>;
  /** Run sheets whose items changed, by their identifier after any remapping. */
  runSheets: Set<string>;
  /** Local run sheet identifiers replaced by the instance's: local → instance. */
  remapped: Map<string, string>;
  /** Background files this device does not have yet. */
  backgroundFiles: string[];
  workspace: boolean;
  settings: boolean;
}

const text = (value: SqlValue | undefined) => String(value ?? '');
const optional = (value: SqlValue | undefined) => (value == null ? null : String(value));
const str = (value: unknown) => (typeof value === 'string' ? value : '');
const strOrNull = (value: unknown) => (typeof value === 'string' ? value : null);
const numOrNull = (value: unknown) => (typeof value === 'number' ? value : null);
const parse = (value: SqlValue | undefined): unknown => {
  try {
    return value == null ? null : JSON.parse(String(value));
  } catch {
    return null;
  }
};

export class SyncStore {
  /** The device token when it lives in the system keychain rather than here (D23). */
  private memoryToken: string | null = null;
  /** True while a refreshing pull is applied; see `applyRemote`. */
  private refreshing = false;

  constructor(private readonly store: Store) {}

  private get db() {
    return this.store.db;
  }

  // ── Connection state ─────────────────────────────────────────────────────

  async getState(): Promise<SyncState> {
    const rows = await this.db.select<{ key: string; value: string }>(
      'SELECT key, value FROM sync_state',
    );
    const state: Record<string, unknown> = { ...EMPTY_SYNC_STATE };
    for (const row of rows) {
      if (row.key in EMPTY_SYNC_STATE) state[row.key] = parse(row.value);
    }
    if (!state.deviceToken && this.memoryToken) state.deviceToken = this.memoryToken;
    return state as unknown as SyncState;
  }

  /** Supplies the token kept in the keychain, so the connection works without it in the database. */
  setMemoryToken(token: string | null): void {
    this.memoryToken = token;
  }

  async setState(patch: Partial<SyncState>): Promise<SyncState> {
    const statements: Statement[] = Object.entries(patch)
      .filter(([key, value]) => key in EMPTY_SYNC_STATE && value !== undefined)
      .map(([key, value]) => ({
        sql: `INSERT INTO sync_state (key, value) VALUES (?, ?)
              ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        params: [key, JSON.stringify(value)],
      }));
    if (statements.length > 0) await this.db.batch(statements);
    return this.getState();
  }

  /**
   * Forgets the connection; the workspace's content stays on this device, and the church's
   * defaults it used stay as its own settings.
   */
  async forget(): Promise<void> {
    this.memoryToken = null;
    await this.db.batch([{ sql: 'DELETE FROM sync_state' }]);
    await this.store.dropChurchSettings();
  }

  // ── Reading local changes ────────────────────────────────────────────────

  /** True when the workspace has songs or planned run sheets worth keeping. */
  async hasContent(workspaceId: string): Promise<boolean> {
    const rows = await this.db.select<{ n: number }>(
      `SELECT (SELECT count(*) FROM song WHERE workspace_id = ? AND removed_at IS NULL)
            + (SELECT count(*) FROM run_sheet_item i JOIN run_sheet r ON r.id = i.run_sheet_id
               WHERE r.workspace_id = ?) AS n`,
      [workspaceId, workspaceId],
    );
    return Number(rows[0]?.n ?? 0) > 0;
  }

  /** Every record changed after `since`, or every record when `since` is null. */
  async localChanges(workspaceId: string, since: string | null): Promise<SyncRecord[]> {
    const after = since ?? '';
    const records: SyncRecord[] = [];

    for (const row of await this.db.select<Row>(
      'SELECT * FROM workspace WHERE id = ? AND updated_at > ?',
      [workspaceId, after],
    )) {
      records.push({
        kind: 'workspace',
        id: text(row.id),
        key: text(row.id),
        revision: Number(row.revision),
        updatedAt: text(row.updated_at),
        data: {
          name: text(row.name),
          timezone: text(row.timezone),
          meetingDays: parse(row.meeting_days) ?? [],
        },
      });
    }

    for (const row of await this.db.select<Row>(
      `SELECT * FROM background_asset WHERE workspace_id = ? AND coalesce(removed_at, created_at) > ?`,
      [workspaceId, after],
    )) {
      const removedAt = optional(row.removed_at);
      records.push({
        kind: 'background',
        id: text(row.id),
        key: text(row.id),
        revision: removedAt ? 2 : 1,
        updatedAt: removedAt ?? text(row.created_at),
        data: {
          kind: text(row.kind),
          fileName: text(row.file_name),
          originalName: text(row.original_name),
          createdAt: text(row.created_at),
          removedAt,
        },
      });
    }

    for (const row of await this.db.select<Row>(
      'SELECT * FROM song WHERE workspace_id = ? AND updated_at > ?',
      [workspaceId, after],
    )) {
      records.push({
        kind: 'song',
        id: text(row.id),
        key: text(row.id),
        revision: Number(row.revision),
        updatedAt: text(row.updated_at),
        // Which version the workspace uses travels with its record (D32).
        data: { ...songData(row), useChurchVersion: Number(row.use_church_version) === 1 },
      });
    }

    for (const row of await this.db.select<Row>(
      `SELECT r.* FROM song_revision r JOIN song s ON s.id = r.song_id
       WHERE s.workspace_id = ? AND r.created_at > ?`,
      [workspaceId, after],
    )) {
      records.push({
        kind: 'songRevision',
        id: text(row.id),
        key: text(row.id),
        revision: 1,
        updatedAt: text(row.created_at),
        data: { ...songData(row), songId: text(row.song_id), revision: Number(row.revision) },
      });
    }

    for (const row of await this.db.select<Row>(
      'SELECT * FROM run_sheet WHERE workspace_id = ? AND updated_at > ?',
      [workspaceId, after],
    )) {
      const items = await this.db.select<Row>(
        'SELECT * FROM run_sheet_item WHERE run_sheet_id = ? ORDER BY position, created_at',
        [text(row.id)],
      );
      // A run sheet only opened here, never edited, would otherwise overwrite the church's.
      if (untouched(Number(row.revision), items.length)) continue;
      records.push({
        kind: 'runSheet',
        id: text(row.id),
        key: text(row.date),
        revision: Number(row.revision),
        updatedAt: text(row.updated_at),
        data: {
          date: text(row.date),
          createdAt: text(row.created_at),
          items: items.map((item) => ({
            id: text(item.id),
            songId: text(item.song_id),
            revision: Number(item.revision),
            createdAt: text(item.created_at),
            updatedAt: text(item.updated_at),
          })),
        },
      });
    }

    for (const row of await this.db.select<Row>(
      'SELECT * FROM setting WHERE workspace_id = ? AND updated_at > ?',
      [workspaceId, after],
    )) {
      records.push({
        kind: 'setting',
        id: text(row.key),
        key: text(row.key),
        revision: Number(row.revision),
        updatedAt: text(row.updated_at),
        data: { value: parse(row.value) },
      });
    }

    return records;
  }

  // ── Applying records from the instance ───────────────────────────────────

  /**
   * Applies records received from the instance to the workspace, keeping only those that
   * win over what is here. Everything is applied in one transaction.
   *
   * With `refresh`, a record the same version as the one here is applied too. A build saves
   * only the fields it knows, so a record pulled by an older build lacks any added since;
   * the instance still has them, and a refreshing pull from the start takes them again.
   */
  async applyRemote(
    workspaceId: string,
    records: readonly SyncRecord[],
    { refresh = false }: { refresh?: boolean } = {},
  ): Promise<AppliedChanges> {
    this.refreshing = refresh;
    try {
      return await this.applyRecords(workspaceId, records);
    } finally {
      this.refreshing = false;
    }
  }

  /**
   * Whether a record from the instance replaces what is here: when it is newer, or, in a
   * refreshing pull, the same version.
   */
  private wins(
    incoming: Pick<SyncRecord, 'revision' | 'updatedAt'>,
    current: Pick<SyncRecord, 'revision' | 'updatedAt'> | null,
  ): boolean {
    return (
      syncWins(incoming, current) ||
      (this.refreshing &&
        current !== null &&
        incoming.updatedAt === current.updatedAt &&
        incoming.revision === current.revision)
    );
  }

  private async applyRecords(
    workspaceId: string,
    records: readonly SyncRecord[],
  ): Promise<AppliedChanges> {
    const changes: AppliedChanges = {
      songs: new Set(),
      runSheets: new Set(),
      remapped: new Map(),
      backgroundFiles: [],
      workspace: false,
      settings: false,
    };
    // Only the latest of several records for the same thing matters. The church's shadow
    // of a two-version song is another thing than the song (D31).
    const latest = new Map<string, SyncRecord>();
    for (const record of records) {
      const id = `${record.kind}:${record.key}${record.shadow ? ':shadow' : ''}`;
      const known = latest.get(id);
      if (!known || syncWins(record, known)) latest.set(id, record);
    }
    // Shadows after the songs themselves, so a song that just became the workspace's own
    // keeps the church's copy before a newer shadow replaces it.
    const ordered = [...latest.values()].sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        Number(a.shadow ?? false) - Number(b.shadow ?? false),
    );

    // Records may refer to songs that never reached the instance; those references are left
    // out rather than failing the whole transaction.
    const incomingSongs = new Set(ordered.filter((r) => r.kind === 'song').map((r) => r.id));
    // The songs themselves in this batch, which a shadow may belong to before they are saved.
    const songsHere = new Map(
      ordered.filter((r) => r.kind === 'song' && !r.shadow).map((r) => [r.id, r]),
    );
    const known = async (songId: string) =>
      incomingSongs.has(songId) ||
      (await this.db.select('SELECT 1 FROM song WHERE id = ?', [songId])).length > 0;

    // Foreign keys are checked when the transaction commits, once everything is in place.
    const statements: Statement[] = [{ sql: 'PRAGMA defer_foreign_keys = ON' }];
    for (const record of ordered) {
      switch (record.kind) {
        case 'workspace':
          statements.push(...(await this.applyWorkspace(workspaceId, record, changes)));
          break;
        case 'background':
          statements.push(...(await this.applyBackground(workspaceId, record, changes)));
          break;
        case 'song':
          statements.push(
            ...(record.shadow
              ? await this.applyShadow(record, changes, songsHere.get(record.id))
              : await this.applySong(workspaceId, record, changes)),
          );
          break;
        case 'songRevision':
          if (await known(str(record.data.songId))) {
            statements.push(...applySongRevision(record, this.refreshing));
          }
          break;
        case 'runSheet':
          statements.push(...(await this.applyRunSheet(workspaceId, record, changes, known)));
          break;
        case 'setting':
          statements.push(...(await this.applySetting(workspaceId, record, changes)));
          break;
      }
    }
    if (statements.length > 1) await this.db.batch(statements);
    return changes;
  }

  private async current(sql: string, params: SqlValue[]) {
    const rows = await this.db.select<Row>(sql, params);
    const row = rows[0];
    return row ? { row, revision: Number(row.revision), updatedAt: text(row.updated_at) } : null;
  }

  private async applyWorkspace(
    workspaceId: string,
    record: SyncRecord,
    changes: AppliedChanges,
  ): Promise<Statement[]> {
    if (record.id !== workspaceId) return [];
    const current = await this.current('SELECT * FROM workspace WHERE id = ?', [workspaceId]);
    if (!this.wins(record, current)) return [];
    changes.workspace = true;
    const { data } = record;
    return [
      {
        sql: `UPDATE workspace SET name = ?, timezone = ?, meeting_days = ?, revision = ?, updated_at = ?
              WHERE id = ?`,
        params: [
          str(data.name),
          str(data.timezone) || 'UTC',
          JSON.stringify(Array.isArray(data.meetingDays) ? data.meetingDays : [0]),
          record.revision,
          record.updatedAt,
          workspaceId,
        ],
      },
    ];
  }

  private async applyBackground(
    workspaceId: string,
    record: SyncRecord,
    changes: AppliedChanges,
  ): Promise<Statement[]> {
    const rows = await this.db.select<Row>('SELECT * FROM background_asset WHERE id = ?', [
      record.id,
    ]);
    const row = rows[0];
    const current = row
      ? {
          revision: row.removed_at ? 2 : 1,
          updatedAt: optional(row.removed_at) ?? text(row.created_at),
        }
      : null;
    const origin = record.origin ?? null;
    if (!this.wins(record, current)) {
      // The same record, but the instance now says whose it is (D31).
      if (row && origin && optional(row.origin) !== origin) {
        return [
          {
            sql: 'UPDATE background_asset SET origin = ? WHERE id = ?',
            params: [origin, record.id],
          },
        ];
      }
      return [];
    }
    const { data } = record;
    const fileName = str(data.fileName);
    const removedAt = strOrNull(data.removedAt);
    if (!row && !removedAt) changes.backgroundFiles.push(fileName);
    return [
      {
        sql: `INSERT INTO background_asset (id, workspace_id, kind, file_name, original_name, created_at, removed_at, origin)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT (id) DO UPDATE SET removed_at = excluded.removed_at,
                origin = coalesce(excluded.origin, background_asset.origin)`,
        params: [
          record.id,
          workspaceId,
          str(data.kind) === 'video' ? 'video' : 'image',
          fileName,
          str(data.originalName),
          str(data.createdAt) || record.updatedAt,
          removedAt,
          origin,
        ],
      },
    ];
  }

  /**
   * A song from the instance. A version 3 instance says whose it is (D31): when that
   * changes, the instance is believed over the usual later-edit-wins rule, because it is
   * the instance that knows whether the workspace has a version of its own.
   */
  private async applySong(
    workspaceId: string,
    record: SyncRecord,
    changes: AppliedChanges,
  ): Promise<Statement[]> {
    const current = await this.current('SELECT * FROM song WHERE id = ?', [record.id]);
    const origin = record.origin ?? null;
    const currentOrigin = current ? optional(current.row.origin) : null;
    // The workspace now has its own version, made on another device: the row here holds the
    // church's content, which is kept beside it. Or the workspace's version is gone (D32,
    // Delete our version elsewhere) and the church's is the song again.
    const becomesOwn = current !== null && origin === 'workspace' && currentOrigin === 'church';
    const becomesChurch = current !== null && origin === 'church' && currentOrigin === 'workspace';
    const statements: Statement[] = [];
    if (!becomesOwn && !becomesChurch && !this.wins(record, current)) {
      // The same record, but the instance now says whose it is.
      if (current && origin && currentOrigin !== origin) {
        statements.push({
          sql: 'UPDATE song SET origin = ? WHERE id = ?',
          params: [origin, record.id],
        });
        if (Number(current.row.use_church_version) === 1 && origin === 'church') {
          statements.push(...(await this.dropChurchVersion(record.id)));
        }
      }
      return statements;
    }
    changes.songs.add(record.id);
    const d = record.data;
    const background = (d.background ?? null) as { color?: unknown; assetId?: unknown } | null;
    const lineIds = Array.isArray(d.lineIds) ? d.lineIds : [];
    const deck = deckOf(d.deck);
    const website = websiteOf(d.website);
    // A video's file is never fetched here: only run sheets dated today or later need it,
    // and the video cache fetches those (U8).
    const video = videoOf(d.video);
    const passage = passageOf(d.passage);
    // A deck's slide images are fetched like background files, also for a deck removed from
    // the library: run sheets that use it still present it.
    if (deck) changes.backgroundFiles.push(...deck.pages.map((page) => page.image));
    if (becomesOwn) statements.push(this.store.keepChurchVersionStatement(record.id));
    if (becomesChurch) statements.push(...(await this.dropChurchVersion(record.id)));
    const useChurchVersion = origin === 'workspace' && d.useChurchVersion === true ? 1 : 0;
    statements.push({
      sql: `INSERT INTO song (id, workspace_id, title, lyrics, line_ids, author, copyright, ccli, year,
              background_color, background_asset_id, deck, website, video, passage, revision,
              created_at, updated_at, removed_at, origin, use_church_version)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (id) DO UPDATE SET title = excluded.title, lyrics = excluded.lyrics,
              line_ids = excluded.line_ids, author = excluded.author, copyright = excluded.copyright,
              ccli = excluded.ccli, year = excluded.year, background_color = excluded.background_color,
              background_asset_id = excluded.background_asset_id, deck = excluded.deck,
              website = excluded.website, video = excluded.video, passage = excluded.passage,
              revision = excluded.revision, updated_at = excluded.updated_at,
              removed_at = excluded.removed_at,
              origin = coalesce(excluded.origin, song.origin),
              use_church_version = excluded.use_church_version`,
      params: [
        record.id,
        workspaceId,
        str(d.title),
        str(d.lyrics),
        JSON.stringify(lineIds),
        str(d.author),
        str(d.copyright),
        strOrNull(d.ccli),
        numOrNull(d.year),
        background ? strOrNull(background.color) : null,
        background ? strOrNull(background.assetId) : null,
        deck ? JSON.stringify(deck) : null,
        website ? JSON.stringify(website) : null,
        video ? JSON.stringify(video) : null,
        passage ? JSON.stringify(passage) : null,
        record.revision,
        str(d.createdAt) || record.updatedAt,
        record.updatedAt,
        strOrNull(d.removedAt),
        origin,
        useChurchVersion,
      ],
    });
    // The search index follows the version in use: the church's when chosen and known here.
    const church = useChurchVersion
      ? await this.db.select<Row>('SELECT title, lyrics FROM church_version WHERE song_id = ?', [
          record.id,
        ])
      : [];
    const indexed = church[0] ?? { title: str(d.title), lyrics: str(d.lyrics) };
    statements.push(
      this.store.searchUpsert({
        id: record.id,
        title: text(indexed.title),
        lyrics: text(indexed.lyrics),
      }),
    );
    return statements;
  }

  /**
   * The church's record for a song the workspace has its own version of (D31): kept beside
   * the song, never shown as it. The church deleting the song ends the two versions: the
   * workspace's own is the song from then on (spec §5), whichever was in use.
   */
  private async applyShadow(
    record: SyncRecord,
    changes: AppliedChanges,
    /** The song itself when it arrived in the same batch, and so is not saved yet. */
    arriving?: SyncRecord,
  ): Promise<Statement[]> {
    // A song the instance now gives as the church's has no second version (D32).
    if (arriving?.origin === 'church') return [];
    const saved = await this.current('SELECT * FROM song WHERE id = ?', [record.id]);
    // What the song will be once the batch is saved: the arriving record when it is taken.
    const taken =
      arriving &&
      (!saved ||
        this.wins(arriving, saved) ||
        (arriving.origin !== undefined && optional(saved.row.origin) !== arriving.origin));
    const own = taken
      ? {
          title: str(arriving.data.title),
          lyrics: str(arriving.data.lyrics),
          inUse: arriving.origin === 'workspace' && arriving.data.useChurchVersion === true,
        }
      : saved
        ? {
            title: text(saved.row.title),
            lyrics: text(saved.row.lyrics),
            inUse: Number(saved.row.use_church_version) === 1,
          }
        : null;
    if (!own) return [];
    const d = record.data;
    const inUse = own.inUse;
    if (strOrNull(d.removedAt)) {
      // Also forgets a church version kept earlier in this batch, so not looked up first.
      const statements: Statement[] = [
        { sql: 'DELETE FROM church_version WHERE song_id = ?', params: [record.id] },
        { sql: 'UPDATE song SET use_church_version = 0 WHERE id = ?', params: [record.id] },
      ];
      if (inUse) {
        changes.songs.add(record.id);
        statements.push(
          this.store.searchUpsert({ id: record.id, title: own.title, lyrics: own.lyrics }),
        );
      }
      return statements;
    }
    const current = await this.current('SELECT * FROM church_version WHERE song_id = ?', [
      record.id,
    ]);
    if (!this.wins(record, current)) return [];
    if (inUse) changes.songs.add(record.id);
    const background = (d.background ?? null) as { color?: unknown; assetId?: unknown } | null;
    const deck = deckOf(d.deck);
    const website = websiteOf(d.website);
    const video = videoOf(d.video);
    const passage = passageOf(d.passage);
    if (deck) changes.backgroundFiles.push(...deck.pages.map((page) => page.image));
    return [
      {
        sql: `INSERT INTO church_version (song_id, title, lyrics, line_ids, author, copyright, ccli, year,
                background_color, background_asset_id, deck, website, video, passage, revision,
                updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT (song_id) DO UPDATE SET title = excluded.title, lyrics = excluded.lyrics,
                line_ids = excluded.line_ids, author = excluded.author, copyright = excluded.copyright,
                ccli = excluded.ccli, year = excluded.year, background_color = excluded.background_color,
                background_asset_id = excluded.background_asset_id, deck = excluded.deck,
                website = excluded.website, video = excluded.video, passage = excluded.passage,
                revision = excluded.revision, updated_at = excluded.updated_at`,
        params: [
          record.id,
          str(d.title),
          str(d.lyrics),
          JSON.stringify(Array.isArray(d.lineIds) ? d.lineIds : []),
          str(d.author),
          str(d.copyright),
          strOrNull(d.ccli),
          numOrNull(d.year),
          background ? strOrNull(background.color) : null,
          background ? strOrNull(background.assetId) : null,
          deck ? JSON.stringify(deck) : null,
          website ? JSON.stringify(website) : null,
          video ? JSON.stringify(video) : null,
          passage ? JSON.stringify(passage) : null,
          record.revision,
          record.updatedAt,
        ],
      },
      ...(inUse
        ? [this.store.searchUpsert({ id: record.id, title: str(d.title), lyrics: str(d.lyrics) })]
        : []),
    ];
  }

  /** Forgets the church's version of a song, and the choice to use it. */
  private async dropChurchVersion(songId: string): Promise<Statement[]> {
    const rows = await this.db.select('SELECT 1 FROM church_version WHERE song_id = ?', [songId]);
    if (rows.length === 0) return [];
    return [
      { sql: 'DELETE FROM church_version WHERE song_id = ?', params: [songId] },
      { sql: 'UPDATE song SET use_church_version = 0 WHERE id = ?', params: [songId] },
    ];
  }

  private async applyRunSheet(
    workspaceId: string,
    record: SyncRecord,
    changes: AppliedChanges,
    known: (songId: string) => Promise<boolean>,
  ): Promise<Statement[]> {
    const date = str(record.data.date);
    const statements: Statement[] = [];
    const current = await this.current(
      'SELECT * FROM run_sheet WHERE workspace_id = ? AND date = ?',
      [workspaceId, date],
    );
    const localId = current ? text(current.row.id) : null;
    if (localId && localId !== record.id) {
      // The instance knows this date's run sheet by another identifier; adopt it.
      statements.push(...remapRunSheetStatements(localId, record.id));
      changes.remapped.set(localId, record.id);
      changes.runSheets.add(record.id);
    }
    // A run sheet only opened here, never edited, gives way to any copy from the instance.
    const opened =
      current &&
      untouched(
        current.revision,
        (
          await this.db.select('SELECT 1 FROM run_sheet_item WHERE run_sheet_id = ? LIMIT 1', [
            text(current.row.id),
          ])
        ).length,
      );
    if (current && !opened && !this.wins(record, current)) return statements;

    changes.runSheets.add(record.id);
    const items: Row[] = [];
    for (const item of Array.isArray(record.data.items) ? (record.data.items as Row[]) : []) {
      if (await known(str(item.songId))) items.push(item);
    }
    statements.push(
      {
        sql: `INSERT INTO run_sheet (id, workspace_id, date, revision, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT (id) DO UPDATE SET revision = excluded.revision, updated_at = excluded.updated_at`,
        params: [
          record.id,
          workspaceId,
          date,
          record.revision,
          str(record.data.createdAt) || record.updatedAt,
          record.updatedAt,
        ],
      },
      { sql: 'DELETE FROM run_sheet_item WHERE run_sheet_id = ?', params: [record.id] },
      ...items.map((item, position) => ({
        sql: `INSERT INTO run_sheet_item (id, run_sheet_id, song_id, position, revision, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT (id) DO UPDATE SET run_sheet_id = excluded.run_sheet_id,
                position = excluded.position, revision = excluded.revision, updated_at = excluded.updated_at`,
        params: [
          str(item.id),
          record.id,
          str(item.songId),
          position,
          Number(item.revision ?? 1),
          str(item.createdAt) || record.updatedAt,
          str(item.updatedAt) || record.updatedAt,
        ],
      })),
    );
    return statements;
  }

  private async applySetting(
    workspaceId: string,
    record: SyncRecord,
    changes: AppliedChanges,
  ): Promise<Statement[]> {
    const current = await this.current('SELECT * FROM setting WHERE workspace_id = ? AND key = ?', [
      workspaceId,
      record.key,
    ]);
    if (!this.wins(record, current)) return [];
    changes.settings = true;
    return [
      {
        sql: `INSERT INTO setting (workspace_id, key, value, revision, updated_at) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT (workspace_id, key) DO UPDATE
              SET value = excluded.value, revision = excluded.revision, updated_at = excluded.updated_at`,
        params: [
          workspaceId,
          record.key,
          JSON.stringify(record.data.value ?? null),
          record.revision,
          record.updatedAt,
        ],
      },
    ];
  }

  /** Gives a run sheet the identifier the instance knows it by. */
  async remapRunSheet(from: string, to: string): Promise<void> {
    if (from === to) return;
    await this.db.batch([
      { sql: 'PRAGMA defer_foreign_keys = ON' },
      ...remapRunSheetStatements(from, to),
    ]);
  }

  // ── Joining a church workspace ───────────────────────────────────────────

  /**
   * Moves everything in the local workspace to the workspace identifier used by the church
   * instance, so this device's content becomes part of it.
   */
  async rehomeWorkspace(fromId: string, toId: string): Promise<void> {
    if (fromId === toId) return;
    const tables = [
      'song',
      'run_sheet',
      'setting',
      'background_asset',
      'output_profile',
      'live_state',
      'remote_grant',
    ];
    await this.db.batch([
      { sql: 'PRAGMA defer_foreign_keys = ON' },
      {
        sql: `INSERT INTO workspace (id, name, timezone, meeting_days, revision, created_at, updated_at)
              SELECT ?, name, timezone, meeting_days, revision, created_at, updated_at
              FROM workspace WHERE id = ?`,
        params: [toId, fromId],
      },
      ...tables.map((table) => ({
        sql: `UPDATE ${table} SET workspace_id = ? WHERE workspace_id = ?`,
        params: [toId, fromId],
      })),
      { sql: 'DELETE FROM workspace WHERE id = ?', params: [fromId] },
    ]);
  }

  /** Makes the workspace's own settings lose to any copy from the instance. */
  async yieldWorkspace(workspaceId: string): Promise<void> {
    await this.db.batch([
      {
        sql: `UPDATE workspace SET revision = 0, updated_at = '' WHERE id = ?`,
        params: [workspaceId],
      },
    ]);
  }

  /**
   * Removes the workspace's songs, run sheets, settings and backgrounds before taking the
   * church's copy instead. Output settings stay: they belong to this device.
   */
  async clearContent(workspaceId: string): Promise<void> {
    await this.db.batch([
      {
        sql: `DELETE FROM run_sheet_item WHERE run_sheet_id IN
              (SELECT id FROM run_sheet WHERE workspace_id = ?)`,
        params: [workspaceId],
      },
      { sql: 'DELETE FROM run_sheet WHERE workspace_id = ?', params: [workspaceId] },
      {
        sql: `DELETE FROM song_search WHERE song_id IN (SELECT id FROM song WHERE workspace_id = ?)`,
        params: [workspaceId],
      },
      {
        sql: `DELETE FROM song_revision WHERE song_id IN (SELECT id FROM song WHERE workspace_id = ?)`,
        params: [workspaceId],
      },
      {
        sql: `DELETE FROM church_version WHERE song_id IN (SELECT id FROM song WHERE workspace_id = ?)`,
        params: [workspaceId],
      },
      { sql: 'DELETE FROM song WHERE workspace_id = ?', params: [workspaceId] },
      { sql: 'DELETE FROM setting WHERE workspace_id = ?', params: [workspaceId] },
      { sql: 'DELETE FROM background_asset WHERE workspace_id = ?', params: [workspaceId] },
      { sql: 'DELETE FROM live_state WHERE workspace_id = ?', params: [workspaceId] },
      {
        sql: `UPDATE output_profile SET background_asset_id = NULL WHERE workspace_id = ?`,
        params: [workspaceId],
      },
    ]);
  }
}

/** A run sheet created when its date was opened, with nothing ever added. */
function untouched(revision: number, itemCount: number): boolean {
  return revision <= 1 && itemCount === 0;
}

function songData(row: Row): Record<string, unknown> {
  return {
    title: text(row.title),
    lyrics: text(row.lyrics),
    lineIds: parse(row.line_ids) ?? [],
    author: text(row.author),
    copyright: text(row.copyright),
    ccli: optional(row.ccli),
    year: row.year == null ? null : Number(row.year),
    background:
      row.background_color == null
        ? null
        : { color: text(row.background_color), assetId: optional(row.background_asset_id) },
    deck: parse(row.deck) ?? null,
    website: parse(row.website) ?? null,
    video: videoOf(row.video),
    passage: passageOf(row.passage),
    createdAt: text(row.created_at),
    removedAt: optional(row.removed_at),
  };
}

/**
 * A song's revision from the instance. Revisions never change, so one already here is kept,
 * except in a refreshing pull, where it is saved again with the fields this build knows.
 */
function applySongRevision(record: SyncRecord, refresh: boolean): Statement[] {
  const d = record.data;
  const background = (d.background ?? null) as { color?: unknown; assetId?: unknown } | null;
  const fields = [
    str(d.title),
    str(d.lyrics),
    JSON.stringify(Array.isArray(d.lineIds) ? d.lineIds : []),
    str(d.author),
    str(d.copyright),
    strOrNull(d.ccli),
    numOrNull(d.year),
    background ? strOrNull(background.color) : null,
    background ? strOrNull(background.assetId) : null,
    deckOf(d.deck) ? JSON.stringify(d.deck) : null,
    websiteOf(d.website) ? JSON.stringify(d.website) : null,
    videoOf(d.video) ? JSON.stringify(videoOf(d.video)) : null,
    passageOf(d.passage) ? JSON.stringify(passageOf(d.passage)) : null,
  ];
  const statements: Statement[] = [];
  if (refresh) {
    statements.push({
      sql: `UPDATE song_revision SET title = ?, lyrics = ?, line_ids = ?, author = ?, copyright = ?,
              ccli = ?, year = ?, background_color = ?, background_asset_id = ?, deck = ?,
              website = ?, video = ?, passage = ?
            WHERE id = ?`,
      params: [...fields, record.id],
    });
  }
  statements.push({
    // A revision another device numbered the same as one here is kept out; the song itself
    // still settles on the winning content.
    sql: `INSERT OR IGNORE INTO song_revision (id, song_id, revision, title, lyrics, line_ids, author,
            copyright, ccli, year, background_color, background_asset_id, deck, website, video, passage,
            created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [record.id, str(d.songId), Number(d.revision ?? 1), ...fields, record.updatedAt],
  });
  return statements;
}

/** A deck received from another device, or null when there is none or it is unreadable. */
function deckOf(value: unknown): Deck | null {
  const parsed = DeckSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** A website received from another device, or null when there is none or it is unreadable. */
function websiteOf(value: unknown): Website | null {
  const parsed = WebsiteSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function remapRunSheetStatements(from: string, to: string): Statement[] {
  return [
    // Make room in case the instance's identifier already exists here under another date.
    {
      sql: 'DELETE FROM run_sheet_item WHERE run_sheet_id = ?',
      params: [to],
    },
    { sql: 'DELETE FROM run_sheet WHERE id = ?', params: [to] },
    { sql: 'UPDATE run_sheet SET id = ? WHERE id = ?', params: [to, from] },
    {
      sql: 'UPDATE run_sheet_item SET run_sheet_id = ? WHERE run_sheet_id = ?',
      params: [to, from],
    },
    {
      // The saved live state refers to run sheets by identifier.
      sql: `UPDATE live_state SET state = replace(state, ?, ?)`,
      params: [`"${from}"`, `"${to}"`],
    },
  ];
}
