/**
 * The admin web app's view of the instance (phase 3). These routes live under
 * `/api/v1/admin/` and `/auth/`, are authenticated by the administrator's session cookie
 * rather than a device token, and are refused without the `ADMIN_HEADER` (decision D35).
 */
import type { AudioStatus } from './audio';
import type { ObsSnapshot, ObsState } from './obs';
import type { ItemBadge } from './badges';
import type { BackgroundKind, IsoDate, LibraryType, OutputKind } from './records';
import type { LiveSnapshot, OutputView, SyncKind } from './wire';
import type { LocalLogEntry, RecordingView } from './serviceRecords';

/** Every admin request carries this header, so a cross-site form cannot reach the routes. */
export const ADMIN_HEADER = 'x-worship-q-admin';

/** `GET /api/v1/admin/me`: whether sign-in is configured, and who is signed in. */
export interface AdminMe {
  /** The instance has an OIDC provider configured (D27). */
  configured: boolean;
  /** At least one administrator exists, so connection codes are off unless turned on (D30). */
  hasAdministrators: boolean;
  admin: { id: string; email: string; name: string | null } | null;
  /** The instance's name, for the page title. */
  name: string;
  /**
   * Whether AI assistants can connect (MCP plan): on when sign-in and the server's public
   * address are configured. `url` is the address people give their assistant.
   */
  mcp?: { enabled: boolean; url: string | null };
}

/**
 * Someone who may connect an AI assistant (ChatGPT, Claude) to the server's run sheets
 * (MCP plan). Separate from administrators: an administrator is not an MCP user unless
 * added here too.
 */
export interface AdminMcpUser {
  id: string;
  email: string;
  name: string | null;
  /** Every workspace, including those created later. */
  allWorkspaces: boolean;
  /** The workspaces reached when not all of them. */
  workspaceIds: string[];
  /** E-mail of the administrator who added this one; null when added on the command line. */
  addedBy: string | null;
  createdAt: string;
  lastSignInAt: string | null;
  lastUsedAt: string | null;
  /** Assistants signed in now. */
  connections: number;
}

export interface AdminAdministrator {
  id: string;
  email: string;
  name: string | null;
  /** E-mail of the administrator who added this one; null when added at deployment. */
  addedBy: string | null;
  createdAt: string;
  lastSignInAt: string | null;
}

export interface AdminWorkspace {
  id: string;
  name: string;
  /** Null until a device uploaded content. */
  contentId: string | null;
  /** The Church Library types it manages; empty when it manages none. */
  libraryTypes: LibraryType[];
  /** Whether its connection code works although administrators exist (D30). */
  codesEnabled: boolean;
  devices: number;
  createdAt: string;
  /** A live state is kept for it right now. */
  live: boolean;
}

export type EnrolledBy = 'code' | 'pairing';

export interface AdminDevice {
  id: string;
  workspaceId: string;
  workspaceName: string;
  name: string;
  createdAt: string;
  lastSeenAt: string;
  revokedAt: string | null;
  enrolledBy: EnrolledBy;
  /** E-mail of the administrator who approved the pairing, when it was one. */
  approvedBy: string | null;
  /** Connected to the relay right now. */
  connected: boolean;
}

export interface AdminPairingRequest {
  code: string;
  deviceName: string;
  createdAt: string;
  expiresAt: string;
}

/** What turning on management of some Church Library types would do (D36). */
export interface AdminLibraryPlan {
  /** Titles of the workspace's own items that become the church's, by type. */
  songs: string[];
  slides: string[];
  websites: string[];
  backgrounds: string[];
  overrides: {
    title: string;
    /** The church's song changed after the workspace made its version. */
    churchChangedSince: boolean;
    /** The workspace chose the church's version (D32); its own is dropped, not promoted. */
    usesChurchVersion: boolean;
  }[];
  hidden: string[];
}

/**
 * `GET /api/v1/admin/workspaces/:id/run-sheets`: what the view-only calendar needs, the dates
 * that have a run sheet with items, and what marks days on the calendar.
 */
export interface AdminRunSheetDays {
  dates: { date: IsoDate; items: number }[];
  meetingDays: number[];
  /** The date of the run sheet being presented right now, when one is. */
  liveDate: IsoDate | null;
}

/** `GET /api/v1/admin/workspaces/:id/run-sheets/:date`: one run sheet, in order. */
export interface AdminRunSheet {
  date: IsoDate;
  items: {
    id: string;
    title: string;
    badge: ItemBadge | null;
    /** The song is deleted from its library, so the item is skipped when presenting. */
    removed: boolean;
  }[];
}

/** A workspace's live state as the server last heard of it (D38). */
export type AdminLiveView =
  | { live: false }
  | {
      live: true;
      /** With the video's clock on the server's, as `sentAt` is. */
      snapshot: LiveSnapshot;
      /** When the server answered; absent from older servers. */
      sentAt?: string;
      coordinator: { deviceId: string; name: string | null; connected: boolean };
      /** When the snapshot last arrived. */
      updatedAt: string;
      /** When the live state expires with no operator device connected (D6). */
      expiresAt: string;
      /** The workspace's output looks, so the page draws the outputs as the screens do. */
      looks: Record<OutputKind, OutputView['look']>;
      /** The file of the presented song's own background, when it has one. */
      songBackground: { kind: BackgroundKind; fileName: string } | null;
    };

/**
 * `GET /api/v1/admin/workspaces/:id/obs`: the workspace's OBS state as its OBS computer last
 * reported it (`PUT /api/v1/obs`), or null when none has since the server started.
 */
export interface AdminObsView {
  obs: {
    state: ObsState;
    owner: { deviceId: string; name: string | null; connected: boolean };
    /** When the report arrived. */
    receivedAt: string;
    /** How long ago it arrived, on the server's clock, so the browser's clock does not matter. */
    ageMs: number;
    /**
     * The latest image of the program, taken with each heartbeat and soon after the scene
     * changes; null until one arrives.
     */
    snapshot: (ObsSnapshot & { ageMs: number }) | null;
  } | null;
}

/** A workspace's live audio broadcast in the admin app (live audio A14, A21). */
export interface AdminAudioView {
  audio: {
    ownerName: string;
    status: AudioStatus;
    listeners: number;
    inputName: string | null;
    /** The broadcaster is connected to this server, so an administrator can listen. */
    connected: boolean;
    /** The server's relay is set up and is not answering. */
    relayDown?: boolean;
  } | null;
}

/**
 * `GET /api/v1/admin/workspaces/:id/records?from&to`: a workspace's service records for a
 * day (service records R11, R19). The log's links point at the admin app's file route.
 */
export interface AdminRecords {
  /** The church records live audio now (R3). */
  recordingOn: boolean;
  recordings: RecordingView[];
  log: LocalLogEntry[];
}

/** The OBS computer reports its state at least this often while its link is on. */
export const OBS_REPORT_EVERY_MS = 30_000;

export type LibraryKind = Extract<SyncKind, 'song' | 'background'>;

/** A song or background of the Church Library as the admin app lists it. */
export interface AdminLibraryItem {
  kind: LibraryKind;
  id: string;
  title: string;
  revision: number;
  updatedAt: string;
  removedAt: string | null;
  /** Set once the retention sweep removed its files (D34); null while they can be restored. */
  filesRemovedAt: string | null;
  /** Where the record last came from. */
  fromWorkspace: { id: string; name: string } | null;
  /**
   * Who deleted it: an administrator in the app, or a workspace that manages the Church
   * Library (D34). Null while not deleted, or when not known.
   */
  deletedBy: { administrator: string } | { workspace: { id: string; name: string } } | null;
  /** Shown by a background's file name or a deck's; null for a lyrics song. */
  fileName: string | null;
  /** What the item is: a song of lyrics, imported slides, a website, or a background. */
  type: AdminLibraryType;
  /**
   * Set when the item is listed for one workspace: how the workspace's content differs from
   * the Church Library's. Its own item has no church record (or the church's was deleted); a
   * version of its own replaces a church item there; a hidden church item was removed in the
   * workspace only, and is shown as the church has it, `updatedAt` saying when it was hidden.
   */
  change?:
    | { type: 'own' }
    | {
        type: 'override';
        churchId: string;
        /** The church's item changed after the workspace last edited its version. */
        churchChangedSince: boolean;
        /** The workspace chose the church's version for now, keeping its own (D32). */
        usesChurchVersion: boolean;
      }
    | { type: 'hidden'; churchId: string };
}

/**
 * A song of lyrics, imported slides, an image item (a deck made from an image, U13), a video
 * item (U14), a website, or a background image or video.
 */
export type AdminLibraryType =
  'lyrics' | 'deck' | 'imageItem' | 'videoItem' | 'website' | 'image' | 'video';

/**
 * What a Church Library item shows, for the admin app's preview. Files are fetched from
 * `GET /api/v1/admin/files/:name`.
 */
export type AdminLibraryContent =
  | {
      type: 'lyrics' | 'deck' | 'imageItem' | 'website';
      lyrics: string;
      author: string;
      copyright: string;
      ccli: string | null;
      year: number | null;
      /** Slide images, for imported slides. */
      deck: {
        width: number;
        height: number;
        pages: { image: string; thumbnail: string | null; slide: number; step: number }[];
      } | null;
      /** The page a website song shows. */
      websiteUrl: string | null;
    }
  | { type: 'image' | 'video' | 'videoItem'; fileName: string };

/** Which workspaces' run sheets use an item (D37). */
export interface AdminLibraryUsage {
  workspaces: { id: string; name: string; dates: string[] }[];
}

export type StorageType =
  | 'deckImages'
  | 'deckOriginals'
  /** Image items: their one-page decks and kept originals (U13). */
  | 'images'
  /** Video items' files (U14). */
  | 'videos'
  | 'backgroundImages'
  | 'backgroundVideos'
  | 'backups'
  /** Recordings of live audio broadcasts (service records R10). */
  | 'recordings'
  | 'database'
  | 'other';

export interface StorageTotal {
  bytes: number;
  files: number;
}

/** `GET /api/v1/admin/storage` (media plan U11). */
export interface AdminStorage {
  /** Free and total space on the data volume. */
  volume: { freeBytes: number; totalBytes: number };
  totals: Record<StorageType, StorageTotal>;
  /** The Church Library's files are listed under `church`. */
  workspaces: { id: string; name: string; totals: Record<StorageType, StorageTotal> }[];
  /** Deck originals of songs removed or not used in six months (media plan U5). */
  prunableDeckOriginals: StorageTotal;
}
