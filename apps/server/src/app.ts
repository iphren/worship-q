/** The instance's HTTP and WebSocket interface. */
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, rename } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform, type Readable } from 'node:stream';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import {
  AudioStateSchema,
  isCompatibleProtocol,
  LiveSnapshotSchema,
  LogBatchSchema,
  MIN_PROTOCOL_VERSION,
  ObsSnapshotSchema,
  ObsStateSchema,
  OutputKindSchema,
  PROTOCOL_HEADER,
  PROTOCOL_VERSION,
  PushRequestSchema,
  RECORDING_CHUNK_MAX_BYTES,
  RECORDING_ID,
  RecordingCompleteSchema,
  RecordingOpenSchema,
  INSTALL_HEADER,
  TOO_LARGE,
  UPDATE_NEEDED,
  VIDEO_FILE,
  WorkspaceGrantSchema,
  backgroundLimit,
  type Deck,
  type MediaLimits,
  type LibraryType,
  type EnrollResponse,
  type OutputLink,
  type PairingStartResponse,
  type PublicJoinResponse,
  type PullResponse,
  type PushResponse,
  type RecordingChunkResponse,
  type RestoreResponse,
  type ServerInfo,
  type BiblePassageResponse,
  type BibleTocResponse,
  type BibleVersionsResponse,
  fromUsfm,
  toUsfm,
} from '@worship-q/protocol';
import { z } from 'zod';
import { registerAdminRoutes } from './admin';
import { registerMcpRoutes } from './mcp/route';
import { resourceUrl } from './mcp/oauth';
import type { ClientMetadata } from './mcp/clientMetadata';
import { BibleError, versionInfo, type Bible } from './bible';
import { DECK_EXTENSIONS, type ConvertedDeck } from './decks/convert';
import { churchFilesDir, findFile, workspaceFilesDir } from './files';
import { convertImage, ImageError, makeThumbnail } from './images';
import {
  attachment,
  DEFAULT_MEDIA_LIMITS,
  HEIC_EXTENSIONS,
  HEIC_MESSAGE,
  IMAGE_EXTENSIONS,
  limiter,
  VIDEO_EXTENSIONS,
} from './media';
import { sendFile } from './ranges';
import { PAIRING_INTERVAL_MS, type DeviceRow, type Instance } from './instance';
import { ObsReports } from './obsReports';
import { AudioReports } from './audioReports';
import { DEFAULT_STUN, iceServers, type IceConfig } from './ice';
import type { RelayHealth } from './relayHealth';
import type { OidcClient } from './oidc';
import { DEFAULT_RETENTION_DAYS, SWEEP_EVERY_MS, sweepDeletedFiles } from './retention';
import { DEFAULT_RECORDING_DAYS, Recordings, type RecordingError } from './recordings';
import { PresentationLog } from './presentationLog';
import {
  findStoredDeck,
  findStoredVideo,
  hashFile,
  rememberDeck,
  rememberVideo,
} from './storedUploads';
import { Relay } from '@worship-q/relay';
import { RateLimiter, takeAll } from './limits';
import {
  PUBLIC_SWEEP_EVERY_MS,
  restrictToPublicRoutes,
  sweepPublic,
  type PublicConfig,
} from './public';

export interface ServerConfig {
  instance: Instance;
  /** Where background files and backups are kept. */
  dataDir: string;
  /** Built remote-control page, served at /remote/; optional in tests. */
  remoteDir?: string;
  /** Built browser output pages, served at /output/; optional in tests. */
  outputDir?: string;
  name: string;
  /** Backups kept per workspace; older ones are removed. */
  keepBackups?: number;
  /**
   * Converts an uploaded slide deck into images in `outDir`; see `convertDeck`. Without it,
   * slide decks cannot be imported.
   */
  convertDeck?: (source: string, outDir: string, workDir: string) => Promise<ConvertedDeck>;
  logger?: boolean;
  /** Where the log is written instead of standard output; for tests. */
  logStream?: { write(line: string): void };
  /** Built admin pages, served at /admin/; optional in tests (phase 3). */
  adminDir?: string;
  /** Administrator sign-in; null or absent when not configured (D27). */
  oidc?: OidcClient | null;
  /**
   * This server's public address, for the pairing link in the QR code (D29). Without it the
   * address the request came in on is used.
   */
  publicUrl?: string;
  /** E-mail addresses made administrators at start, idempotently (D28). */
  administrators?: string[];
  /**
   * Whether AI assistants may connect at `/mcp` (MCP plan). On by default, but only ever
   * when sign-in is configured, and never in public mode.
   */
  mcp?: boolean;
  /** How assistants' Client ID Metadata Documents are fetched; for tests. */
  mcpClientMetadata?: ClientMetadata;
  /** Days a deleted item keeps its files (D34). */
  retentionDays?: number;
  /** Whether the retention sweep runs on a timer; off in tests. */
  sweep?: boolean;
  /** Upload limits per kind of media (U1); see `mediaLimitsFromEnv`. */
  mediaLimits?: Partial<MediaLimits>;
  /** Bible passages through the church's provider keys (B17); absent in most tests. */
  bible?: Bible;
  /** The ICE servers for live audio (A10); see `iceConfigFromEnv`. The public STUN default. */
  ice?: IceConfig;
  /** Whether the relay answers; absent with no relay to check, and in most tests. */
  relayHealth?: Pick<RelayHealth, 'status'> | null;
  /** Days recordings of live audio are kept; 0 for ever (service records R10). */
  recordingDays?: number;
  /**
   * Public mode (public server plan): set, the server serves only what workspaces without a
   * church server need, refuses to be joined as a church server, and keeps nothing.
   */
  public?: PublicConfig | null;
  /**
   * Proxies in front of a church server that add to X-Forwarded-For; 1, the reverse proxy,
   * unless set. See `proxyHopsFromEnv`. A public server uses its own `public.proxyHops`.
   */
  proxyHops?: number;
}

/**
 * `WORSHIP_Q_PROXY_HOPS`: the proxies in front of a church server that add to
 * X-Forwarded-For, the reverse proxy and a CDN if there is one before it. The address before
 * them is the visitor's, and anything earlier the visitor wrote. Too few counts every visitor
 * as the CDN, which shows at once; too many lets visitors choose their address, which does
 * not. So the default is the reverse proxy alone. A value that is not a whole number of at
 * least one stops the server, naming it.
 */
export function proxyHopsFromEnv(env: Record<string, string | undefined>): number {
  const raw = env.WORSHIP_Q_PROXY_HOPS;
  if (raw === undefined || raw === '') return 1;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`WORSHIP_Q_PROXY_HOPS must be a whole number of at least 1, not "${raw}"`);
  }
  return value;
}

const BACKGROUND_NAME = /^[A-Za-z0-9-]{1,80}\.(jpg|jpeg|png|mp4)$/i;
/** A converted slide's image or its small copy; see the decks route. */
const DECK_IMAGE = /^deck-[0-9a-f-]{36}-\d{3,}(-t)?\.jpg$/;
/** Background files and backups, which have no limit of their own. */
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
/** Deck conversions that may wait on a public server before it answers busy (S9). */
const PUBLIC_QUEUE = 5;
/** A copy of the app's identifier, as the install header carries it (S2). */
const INSTALL_ID = /^[A-Za-z0-9-]{8,64}$/;
/** A deck's identifier, as in its images' names. */
const DECK_ID_PARAM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PING_MS = 25_000;

declare module 'fastify' {
  interface FastifyRequest {
    device?: DeviceRow;
  }
}

export async function buildServer(config: ServerConfig) {
  const { instance } = config;
  const publicMode = config.public ?? null;
  const proxyHops = publicMode ? publicMode.proxyHops : (config.proxyHops ?? 1);
  // `app` is made below; the relay only warns once connections arrive, by when it exists.
  const relay = new Relay(instance, undefined, (message, detail) => app.log.warn(detail, message), {
    note: (message, detail) => app.log.info(detail, message),
    ...(publicMode
      ? { maxPhones: publicMode.limits.phones, maxListeners: publicMode.limits.listeners }
      : {}),
    // A broadcaster's answer to an administrator listening in the admin app (A22).
    adminAudio: (workspaceId, deviceId, signal) =>
      audioReports.fromBroadcaster(workspaceId, deviceId, signal),
  });
  const obsReports = new ObsReports(instance.now);
  const ice: IceConfig = config.ice ?? { stun: [DEFAULT_STUN], turn: null };
  const audioReports = new AudioReports(
    () => Date.parse(instance.now()),
    (workspaceId, deviceId, name, signal, listener) =>
      relay.adminAudioSignal(workspaceId, deviceId, name, signal, listener),
  );
  const audioSweeper = setInterval(() => audioReports.sweep(), 10_000);
  audioSweeper.unref();
  const sweeper = setInterval(() => relay.sweep(), 30_000);
  sweeper.unref();
  for (const email of config.administrators ?? []) {
    if (email.trim()) instance.seedAdministrator(email);
  }
  const retentionDays = config.retentionDays ?? DEFAULT_RETENTION_DAYS;
  const recordingDays = config.recordingDays ?? DEFAULT_RECORDING_DAYS;
  const recordings = new Recordings(instance, config.dataDir);
  const presentationLog = new PresentationLog(instance);
  const retention =
    config.sweep === false || publicMode
      ? null
      : setInterval(() => {
          try {
            const swept = sweepDeletedFiles(instance, config.dataDir, retentionDays);
            if (swept.files > 0) app.log.info(`Retention sweep removed ${swept.files} files`);
            const removed = recordings.sweep(recordingDays);
            if (removed > 0) app.log.info(`Retention sweep removed ${removed} recordings`);
          } catch (error) {
            app.log.error(error);
          }
        }, SWEEP_EVERY_MS);
  retention?.unref();
  // A public server keeps no file over a day, and forgets workspaces left unseen (plan §3, S4).
  const publicSweeper =
    config.sweep === false || !publicMode
      ? null
      : setInterval(() => {
          try {
            const swept = sweepPublic(instance, config.dataDir, publicMode.idleDays);
            if (swept.files || swept.workspaces) {
              app.log.info(
                `Public sweep removed ${swept.files} files and ${swept.workspaces} idle workspaces`,
              );
            }
          } catch (error) {
            app.log.error(error);
          }
        }, PUBLIC_SWEEP_EVERY_MS);
  publicSweeper?.unref();
  // Log entries left open by a coordinator that went away (service records R18).
  const logSweeper =
    config.sweep === false
      ? null
      : setInterval(() => {
          try {
            presentationLog.closeExpired();
          } catch (error) {
            app.log.error(error);
          }
        }, 5 * 60_000);
  logSweeper?.unref();
  const app = Fastify({
    // A public server logs no query string: Bible searches and references are the visitor's.
    // Nor the address, except on a request refused for a limit (`refuseForLimit`).
    logger:
      config.logger && publicMode
        ? {
            ...(config.logStream && { stream: config.logStream }),
            serializers: {
              req: (request: { method: string; url: string }) => ({
                method: request.method,
                url: request.url.split('?')[0],
              }),
            },
          }
        : config.logger && config.logStream
          ? { stream: config.logStream }
          : (config.logger ?? false),
    bodyLimit: 16 * 1024 * 1024,
    // Behind a reverse proxy, and perhaps a CDN. Limits count by address (pairing on a church
    // server, joins and more on a public one), so only those hops are trusted: a client's own
    // X-Forwarded-For never names who it is. `hop` counts from the connection itself, 0, back
    // towards the visitor.
    trustProxy: (_address: string, hop: number) => hop < proxyHops,
  });
  // New files of a type the workspace manages in the Church Library are the church's.
  const uploadDir = (workspaceId: string, type: LibraryType) =>
    instance.getWorkspace(workspaceId)?.libraryTypes.includes(type)
      ? churchFilesDir(config.dataDir)
      : workspaceFilesDir(config.dataDir, workspaceId);
  const manages = (workspaceId: string) => {
    const types = instance.getWorkspace(workspaceId)?.libraryTypes ?? [];
    return { manageLibrary: types.includes('songs'), manageLibraryTypes: types };
  };
  if (publicMode) restrictToPublicRoutes(app);
  /**
   * The church settings the Bible is offered by. A public server with no versions chosen
   * offers every version a provider serves with no key, which are the only ones it has (S6).
   */
  const bibleChurch = () => {
    const church = instance.churchSettings();
    if (!publicMode || (church.bibleVersions ?? []).length > 0) return church;
    return { ...church, bibleVersions: config.bible?.availability.catalogue.map((v) => v.id) };
  };
  // One conversion at a time: LibreOffice is heavy, and its settings folder is shared.
  let conversions: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  const queued = <T>(task: () => Promise<T>): Promise<T> => {
    waiting++;
    const run = () => {
      waiting--;
      return task();
    };
    const result = conversions.then(run, run);
    conversions = result.catch(() => undefined);
    return result;
  };
  /** A public server answers busy rather than queue more than a few conversions (S9). */
  const queueFull = () => !!publicMode && waiting >= PUBLIC_QUEUE;

  // ── The public server's limits (S3), counted in memory ────────────────────
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;
  const limiters = publicMode && {
    joins: new RateLimiter(publicMode.joinsPerHour, hour),
    media: new RateLimiter(publicMode.limits.mediaPerDay, day),
    mediaIp: new RateLimiter(publicMode.limits.mediaPerDay * publicMode.ipFactor, day),
    bible: new RateLimiter(publicMode.biblePerHour, hour),
    bibleIp: new RateLimiter(publicMode.biblePerHour * publicMode.ipFactor, hour),
  };
  const installOf = (request: FastifyRequest): string | null => {
    const value = String(request.headers[INSTALL_HEADER] ?? '');
    return INSTALL_ID.test(value) ? value : null;
  };
  /**
   * Answers 429 for one of the public server's limits. The only log line with the address:
   * many from one address mean abuse, or a church that should run its own server.
   */
  const refuseForLimit = (
    request: FastifyRequest,
    reply: FastifyReply,
    limit: 'join' | 'bible' | 'media',
    retryAfter: number,
  ) => {
    request.log.warn({ ip: request.ip, limit }, 'Refused for a limit');
    reply.header('retry-after', String(retryAfter));
    return reply.code(429).send({ error: 'rate-limited', retryAfter });
  };
  /** Counts a use against a copy of the app and its IP address; true when it was refused. */
  const limited = (
    request: FastifyRequest,
    reply: FastifyReply,
    limit: 'bible' | 'media',
    perInstall: RateLimiter,
    perIp: RateLimiter,
  ): boolean => {
    const retryAfter = takeAll([
      { limiter: perInstall, key: installOf(request) },
      { limiter: perIp, key: request.ip },
    ]);
    if (retryAfter === null) return false;
    void refuseForLimit(request, reply, limit, retryAfter);
    return true;
  };
  const backupsDir = (workspaceId: string) => join(config.dataDir, 'backups', workspaceId);
  const limits: MediaLimits = { ...DEFAULT_MEDIA_LIMITS, ...config.mediaLimits };
  // Resizing an image is quick but takes memory; two at once (U13).
  const imageSlots = limiter(2);

  /**
   * Turns a file into a deck kept with the workspace's files, under a new identifier, with
   * the file itself kept beside the images as the deck's original (U4). An image is reduced
   * to one page (U13); anything else is converted as slides. `hash` is the file's, by which
   * the deck is found when the same file is uploaded again (U28).
   */
  const makeDeck = async (
    workspaceId: string,
    upload: string,
    source: string,
    work: string,
    hash: string,
  ): Promise<Deck> => {
    const extension = extname(upload).toLowerCase();
    const isImage = IMAGE_EXTENSIONS.includes(extension);
    const out = join(work, 'out');
    mkdirSync(out, { recursive: true });
    const converted = isImage
      ? await imageSlots(() => convertImage(upload, out))
      : await queued(() => config.convertDeck!(upload, out, join(work, 'convert')));
    const id = randomUUID();
    const dir = uploadDir(workspaceId, 'slides');
    mkdirSync(dir, { recursive: true });
    const pages: Deck['pages'] = [];
    for (const page of converted.pages) {
      const image = `deck-${id}-${page.image}`;
      const thumbnail = `deck-${id}-${page.image.replace(/\.jpg$/, '-t.jpg')}`;
      await rename(join(out, page.image), join(dir, image));
      await rename(join(out, page.thumbnail), join(dir, thumbnail));
      pages.push({ image, thumbnail, slide: page.slide, step: page.step, text: page.text });
    }
    // Kept so the deck can be converted again and downloaded later. Its name holds the same
    // identifier as the deck's images; only the original route serves it. A public server
    // keeps no original (plan §5).
    if (!publicMode) await rename(upload, join(dir, `deck-${id}-original${extension}`));
    const deck: Deck = {
      source,
      ...(isImage ? { kind: 'image' as const } : {}),
      width: converted.width,
      height: converted.height,
      pages,
    };
    // A public server deletes what it made once fetched, so it remembers no upload (U28).
    if (!publicMode) rememberDeck(instance, hash, deck);
    return deck;
  };

  /** Where a workspace's new song may name files: where its uploads go, and the church's. */
  const storedDirs = (workspaceId: string) => [
    ...new Set([uploadDir(workspaceId, 'slides'), churchFilesDir(config.dataDir)]),
  ];

  /**
   * The deck already made from a file with this content, under the name it was uploaded
   * with this time (U28); null when the file is new, or its deck can no longer be used.
   */
  const storedDeck = (
    workspaceId: string,
    kind: 'deck' | 'image',
    hash: string,
    extension: string,
    source: string,
  ): Deck | null => {
    if (publicMode) return null;
    const deck = findStoredDeck(
      instance,
      storedDirs(workspaceId),
      workspaceId,
      kind,
      hash,
      extension,
    );
    return deck && { ...deck, source };
  };

  /** A deck's kept original, from the workspace's files or the Church Library's. */
  const findOriginal = (workspaceId: string, deckId: string): string | null => {
    if (!DECK_ID_PARAM.test(deckId)) return null;
    const prefix = `deck-${deckId}-original.`;
    for (const dir of [
      workspaceFilesDir(config.dataDir, workspaceId),
      churchFilesDir(config.dataDir),
    ]) {
      if (!existsSync(dir)) continue;
      const name = readdirSync(dir).find(
        (file) => file.startsWith(prefix) && !file.endsWith('.partial'),
      );
      if (name) return join(dir, name);
    }
    return null;
  };

  /** Answers an upload that failed while arriving: too large, empty, or broken off. */
  const uploadRefused = (reply: FastifyReply, error: unknown) => {
    if (error instanceof UploadError) {
      return reply.code(error.status).send({ error: error.code, ...error.detail });
    }
    throw error;
  };

  // Devices authenticate with a bearer token, never cookies, so any origin may call the API.
  await app.register(cors, {
    origin: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    // The install header goes to the public server only (S2); allowed everywhere, as harmless.
    // MCP clients in a browser send their protocol version, and read why a token failed.
    allowedHeaders: [
      'authorization',
      'content-type',
      PROTOCOL_HEADER,
      INSTALL_HEADER,
      'mcp-protocol-version',
    ],
    exposedHeaders: ['www-authenticate'],
    maxAge: 600,
  });
  await app.register(websocket, { options: { maxPayload: 4 * 1024 * 1024 } });

  // Files and backups arrive as a raw stream.
  app.addContentTypeParser('application/octet-stream', (_request, payload, done) =>
    done(null, payload),
  );

  const requireDevice = async (request: FastifyRequest, reply: FastifyReply) => {
    const version = Number(request.headers[PROTOCOL_HEADER]);
    if (!isCompatibleProtocol(version)) {
      return reply.code(426).send({ error: UPDATE_NEEDED, protocolVersion: PROTOCOL_VERSION });
    }
    const header = request.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const device = token ? instance.authenticate(token) : null;
    if (!device) return reply.code(401).send({ error: 'unauthorized' });
    request.device = device;
  };

  app.get('/api/v1/info', async () => {
    const info: ServerInfo = {
      name: config.name,
      protocolVersion: PROTOCOL_VERSION,
      minProtocolVersion: MIN_PROTOCOL_VERSION,
      decks: config.convertDeck !== undefined,
      outputs: config.outputDir !== undefined,
      pairing: true,
      admin: !!config.oidc,
      codes: !instance.hasAdministrators(),
      media: { images: true, videos: true, limits },
      bible: config.bible ? config.bible.offered(bibleChurch()).length > 0 : false,
      audioRelay: ice.turn !== null,
      ...(config.relayHealth && config.relayHealth.status !== 'checking'
        ? { audioRelayAnswering: config.relayHealth.status === 'ok' }
        : {}),
      records: { audio: recordings.enabled(), log: true },
    };
    if (publicMode) {
      return {
        ...info,
        pairing: false,
        admin: false,
        codes: false,
        outputs: false,
        media: { images: true, videos: false, limits },
        audioRelay: ice.turn !== null,
        records: { audio: false, log: false },
        public: true,
        limits: publicMode.limits,
      } satisfies ServerInfo;
    }
    return info;
  });

  // ── The public server's join (public server M2.5) ────────────────────────

  if (publicMode) {
    app.post<{ Body: { protocolVersion?: number } }>(
      '/api/v1/public/join',
      async (request, reply) => {
        if (!isCompatibleProtocol(request.body?.protocolVersion)) {
          return reply.code(426).send({ error: UPDATE_NEEDED, protocolVersion: PROTOCOL_VERSION });
        }
        const retryAfter = limiters && limiters.joins.take(request.ip);
        if (retryAfter) return refuseForLimit(request, reply, 'join', retryAfter);
        const { device, token, workspace } = instance.joinPublic();
        return {
          deviceId: device.id,
          deviceToken: token,
          workspace: { id: workspace.id },
        } satisfies PublicJoinResponse;
      },
    );
  }

  // ── Pairing (D29): a device asks, shows the code, and polls ──────────────

  const publicUrl = (request: FastifyRequest) =>
    config.publicUrl ?? `${request.protocol}://${request.host}`;

  app.post<{ Body: { protocolVersion?: number; deviceName?: string } }>(
    '/api/v1/pair',
    async (request, reply) => {
      const { protocolVersion, deviceName } = request.body ?? {};
      if (!isCompatibleProtocol(protocolVersion)) {
        return reply.code(426).send({ error: UPDATE_NEEDED, protocolVersion: PROTOCOL_VERSION });
      }
      const started = instance.startPairing(String(deviceName ?? ''), request.ip);
      if (!started) return reply.code(429).send({ error: 'too-many-requests' });
      const { secret, code, expiresAt } = started;
      return {
        secret,
        code,
        url: `${publicUrl(request)}/admin/pair?code=${encodeURIComponent(code)}`,
        expiresAt,
        intervalMs: PAIRING_INTERVAL_MS,
      } satisfies PairingStartResponse;
    },
  );

  app.post<{ Body: { secret?: string } }>('/api/v1/pair/poll', async (request) => {
    return instance.pollPairing(String(request.body?.secret ?? ''));
  });

  // What a browser output page is to look like, before it connects (M7.2, M7.4).
  app.get<{ Querystring: { t?: string } }>('/api/v1/output/look', async (request, reply) => {
    const link = instance.authenticateOutputLink(String(request.query.t ?? ''));
    if (!link) return reply.code(401).send({ error: 'unauthorized' });
    reply.header('cache-control', 'no-store');
    return { kind: link.kind, look: instance.outputLook(link.workspaceId, link.kind) };
  });

  // Background files for browser output pages, which hold an output token rather than a
  // device token. File names carry a random identifier, and the files never change, so the
  // browser may keep them.
  app.get<{ Params: { name: string }; Querystring: { t?: string } }>(
    '/api/v1/output/files/:name',
    async (request, reply) => {
      const { name } = request.params;
      const link = instance.authenticateOutputLink(String(request.query.t ?? ''));
      if (!link) return reply.code(401).send({ error: 'unauthorized' });
      if (!BACKGROUND_NAME.test(name) && !DECK_IMAGE.test(name) && !VIDEO_FILE.test(name)) {
        return reply.code(404).send({ error: 'not-found' });
      }
      if (name.includes('-original.')) return reply.code(404).send({ error: 'not-found' });
      const path = findFile(config.dataDir, link.workspaceId, name);
      if (!path) return reply.code(404).send({ error: 'not-found' });
      const etag = `"${name}"`;
      reply.header('cache-control', 'private, max-age=31536000, immutable');
      reply.header('etag', etag);
      if (request.headers['if-none-match'] === etag) return reply.code(304).send();
      return sendFile(request, reply, path, name);
    },
  );

  // Slide images for phones, which have no device token. A deck image's name holds a random
  // identifier, so only someone shown the slides can name one.
  app.get<{ Params: { workspace: string; name: string } }>(
    '/api/v1/remote/files/:workspace/:name',
    async (request, reply) => {
      const { workspace, name } = request.params;
      if (!/^[0-9a-f-]{36}$/.test(workspace) || !DECK_IMAGE.test(name)) {
        return reply.code(404).send({ error: 'not-found' });
      }
      const path = findFile(config.dataDir, workspace, name);
      if (!path) return reply.code(404).send({ error: 'not-found' });
      reply.header('cache-control', 'public, max-age=31536000, immutable');
      reply.header('content-length', statSync(path).size);
      reply.type('image/jpeg');
      return reply.send(createReadStream(path));
    },
  );

  app.post<{ Body: { protocolVersion?: number; code?: string; deviceName?: string } }>(
    '/api/v1/enroll',
    async (request, reply) => {
      const { protocolVersion, code, deviceName } = request.body ?? {};
      if (!isCompatibleProtocol(protocolVersion)) {
        return reply.code(426).send({ error: UPDATE_NEEDED, protocolVersion: PROTOCOL_VERSION });
      }
      const enrolled = instance.enroll(String(code ?? ''), String(deviceName ?? ''));
      if (!enrolled) {
        // Slows down guessing. A code that is off (D30) is told apart, so the device can
        // say that an administrator must approve it instead.
        await new Promise((done) => setTimeout(done, 1000));
        return reply.code(403).send({ error: instance.codeRefusal(String(code ?? '')) });
      }
      const workspace = instance.getWorkspace(enrolled.device.workspaceId)!;
      return {
        deviceId: enrolled.device.id,
        deviceToken: enrolled.token,
        workspace: { id: workspace.id, name: workspace.name, contentId: workspace.contentId },
      } satisfies EnrollResponse;
    },
  );

  app.register(async (api) => {
    api.addHook('preHandler', requireDevice);
    // The public server's limits, after the device is known (S3, S9).
    if (limiters) {
      api.addHook('preHandler', async (request, reply) => {
        const url = request.routeOptions.url ?? '';
        const refuse = () => {
          // An upload's body has not been read: let it drain rather than hold the socket.
          (request.body as Readable | undefined)?.resume?.();
          return reply;
        };
        if (url.startsWith('/api/v1/bible/')) {
          if (limited(request, reply, 'bible', limiters.bible, limiters.bibleIp)) return refuse();
        } else if (
          request.method === 'POST' &&
          (url === '/api/v1/decks' || url === '/api/v1/images')
        ) {
          if (url === '/api/v1/decks' && queueFull()) {
            reply.header('retry-after', '30');
            void reply.code(503).send({ error: 'busy', retryAfter: 30 });
            return refuse();
          }
          if (limited(request, reply, 'media', limiters.media, limiters.mediaIp)) return refuse();
        }
      });
    }

    api.get('/api/v1/workspace', async (request) => {
      const workspace = instance.getWorkspace(request.device!.workspaceId)!;
      return {
        id: workspace.id,
        name: workspace.name,
        contentId: workspace.contentId,
        deviceName: request.device!.name,
        ...manages(workspace.id),
      };
    });

    /** The workspace's devices by token hash, for accepting them on the LAN (plan M5.3). */
    api.get('/api/v1/workspace/lan-credentials', async (request) => ({
      devices: instance.lanCredentials(request.device!.workspaceId),
    }));

    /** Every desktop and output of the workspace connected to the relay (D20). */
    api.get('/api/v1/workspace/peers', async (request) => ({
      peers: relay.peers(request.device!.workspaceId),
      coordinatorName: relay.coordinatorName(request.device!.workspaceId),
    }));

    // ── The Bible (B17–B26) ────────────────────────────────────────────────

    const bibleStatus: Record<BibleError['kind'], number> = {
      'not-offered': 403,
      'not-found': 404,
      'too-large': 413,
      unavailable: 503,
    };
    /** Runs a Bible request for a version the church offers, mapping its errors. */
    const bibleAnswer = async <T>(
      version: string,
      reply: FastifyReply,
      answer: (bible: Bible) => Promise<T>,
    ): Promise<T | FastifyReply> => {
      const bible = config.bible;
      if (!bible || !bible.isOffered(version, bibleChurch())) {
        return reply.code(403).send({ error: 'not-offered' });
      }
      try {
        return await answer(bible);
      } catch (error) {
        if (error instanceof BibleError) {
          return reply
            .code(bibleStatus[error.kind])
            .send({ error: error.kind, reason: error.message });
        }
        // Never pass a provider's answer on: it might echo a request with its key.
        app.log.warn({ version, error: (error as Error).message }, 'Bible request failed');
        return reply.code(503).send({ error: 'unavailable' });
      }
    };

    api.get(
      '/api/v1/bible/versions',
      async () =>
        ({
          versions: (config.bible?.offered(bibleChurch()) ?? []).map((version) => {
            const tocHash = config.bible!.tocs.peekHash(version.id);
            return { ...versionInfo(version), ...(tocHash ? { tocHash } : {}) };
          }),
        }) satisfies BibleVersionsResponse,
    );

    api.get<{ Params: { version: string }; Querystring: { book?: string; chapter?: string } }>(
      '/api/v1/bible/:version/toc',
      async (request, reply) =>
        bibleAnswer(request.params.version, reply, async (bible) => {
          const { book, chapter } = request.query;
          // A chapter whose verses are not known yet is fetched first (B20).
          if (book && chapter && /^\d+$/.test(chapter)) {
            await bible.tocs.ensureChapter(request.params.version, book, Number(chapter));
          }
          return (await bible.tocs.get(request.params.version)) satisfies BibleTocResponse;
        }),
    );

    api.get<{
      Params: { version: string };
      Querystring: { ref?: string; device?: string; session?: string };
    }>('/api/v1/bible/:version/passage', async (request, reply) =>
      bibleAnswer(request.params.version, reply, async (bible) => {
        const reference = fromUsfm(String(request.query.ref ?? ''));
        if (!reference) throw new BibleError('not-found', 'Not a reference');
        const text = await bible.passages.get(request.params.version, reference);
        // Every API.Bible passage served is reported (B25).
        if (text.fumsToken) {
          bible.fums.report(
            [text.fumsToken],
            String(request.query.device ?? request.device!.id),
            String(request.query.session ?? ''),
          );
        }
        return { reference: toUsfm(reference), text } satisfies BiblePassageResponse;
      }),
    );

    api.get<{ Params: { version: string }; Querystring: { q?: string } }>(
      '/api/v1/bible/:version/search',
      async (request, reply) =>
        bibleAnswer(request.params.version, reply, async (bible) =>
          bible.search(request.params.version, String(request.query.q ?? '').slice(0, 200)),
        ),
    );

    /** A saved item's tokens, sent by the coordinator when it is first presented (B25). */
    api.post<{ Body: { tokens?: unknown; device?: unknown; session?: unknown } }>(
      '/api/v1/bible/fums',
      async (request, reply) => {
        const parsed = z
          .object({
            tokens: z.array(z.string().min(1).max(2000)).min(1).max(100),
            device: z.string().max(100),
            session: z.string().max(100),
          })
          .safeParse(request.body);
        if (!parsed.success) return reply.code(400).send({ error: 'invalid' });
        config.bible?.fums.report(parsed.data.tokens, parsed.data.device, parsed.data.session);
        return reply.code(204).send();
      },
    );

    // ── Live state backup (D17, D18) ───────────────────────────────────────

    api.put('/api/v1/live', async (request, reply) => {
      const parsed = z
        .object({
          snapshot: LiveSnapshotSchema,
          grants: z.array(WorkspaceGrantSchema).default([]),
          /** When it was sent, by the coordinator's clock; absent from older desktops. */
          sentAt: z.string().optional(),
        })
        .safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: 'invalid-snapshot' });
      const device = request.device!;
      const stored = instance.putLive(
        device.workspaceId,
        device.id,
        parsed.data.snapshot,
        parsed.data.grants,
        parsed.data.sentAt,
      );
      return { stored };
    });

    api.get('/api/v1/live', async (request) => {
      const live = instance.getLive(request.device!.workspaceId);
      return live ?? { snapshot: null, grants: [], deviceId: null, updatedAt: null };
    });

    // ── OBS state for the admin app ────────────────────────────────────────

    /** The OBS computer's own state, kept for the admin app; see `ObsReports`. */
    api.put('/api/v1/obs', async (request, reply) => {
      const parsed = z
        .object({ state: ObsStateSchema, snapshot: ObsSnapshotSchema.nullish() })
        .safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: 'invalid-state' });
      const device = request.device!;
      // A computer speaks only for its own OBS link.
      if (parsed.data.state.ownerId !== device.id) {
        return reply.code(403).send({ error: 'not-owner' });
      }
      const { state, snapshot } = parsed.data;
      return { stored: obsReports.put(device.workspaceId, device.id, state, snapshot ?? null) };
    });

    // ── Live audio (live audio plan A10, A21) ──────────────────────────────

    /** The ICE servers, with a fresh ten-minute relay credential when one is configured. */
    api.get('/api/v1/ice', async (_request, reply) => {
      reply.header('cache-control', 'no-store');
      return { iceServers: iceServers(ice, Date.parse(instance.now())) };
    });

    /** The broadcaster's own audio state, kept for the admin app; see `AudioReports`. */
    api.put('/api/v1/audio', async (request, reply) => {
      const parsed = z.object({ state: AudioStateSchema }).safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: 'invalid-state' });
      const device = request.device!;
      // A computer speaks only for its own broadcast.
      if (parsed.data.state.ownerId !== device.id) {
        return reply.code(403).send({ error: 'not-owner' });
      }
      return { stored: audioReports.put(device.workspaceId, device.id, parsed.data.state) };
    });

    // ── Live audio recordings (service records R8) ─────────────────────────

    /** Answers a refused recording request; refusals for good name the reason. */
    const recordingRefused = (reply: FastifyReply, error: RecordingError) => {
      if (typeof error === 'object') {
        return reply.code(409).send({ error: 'gap', expected: error.expected });
      }
      const status = error === 'not-found' ? 404 : error === 'conflict' ? 409 : 403;
      return reply.code(status).send({ error });
    };

    api.post('/api/v1/audio/recordings', async (request, reply) => {
      const parsed = RecordingOpenSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: 'invalid-recording' });
      const result = recordings.open(request.device!, parsed.data);
      if ('error' in result) return recordingRefused(reply, result.error);
      return { recording: result.recording };
    });

    api.put<{ Params: { id: string; seq: string } }>(
      '/api/v1/audio/recordings/:id/chunks/:seq',
      async (request, reply) => {
        const { id } = request.params;
        const seq = Number(request.params.seq);
        if (!RECORDING_ID.test(id) || !Number.isInteger(seq) || seq < 0) {
          return reply.code(400).send({ error: 'invalid-chunk' });
        }
        let bytes: Buffer;
        try {
          bytes = await readBody(request, RECORDING_CHUNK_MAX_BYTES);
        } catch (error) {
          return uploadRefused(reply, error);
        }
        const result = recordings.append(request.device!, id, seq, bytes);
        if ('error' in result) return recordingRefused(reply, result.error);
        return {
          stored: true,
          ...(result.duplicate ? { duplicate: true as const } : {}),
          next: result.next,
        } satisfies RecordingChunkResponse;
      },
    );

    api.post<{ Params: { id: string } }>(
      '/api/v1/audio/recordings/:id/complete',
      async (request, reply) => {
        const parsed = RecordingCompleteSchema.safeParse(request.body);
        if (!parsed.success || !RECORDING_ID.test(request.params.id)) {
          return reply.code(400).send({ error: 'invalid-recording' });
        }
        const result = recordings.complete(request.device!, request.params.id, parsed.data);
        if ('error' in result) return recordingRefused(reply, result.error);
        return { recording: result.recording };
      },
    );

    // ── The presentation log (service records R17) ─────────────────────────

    api.post('/api/v1/presentation-log', async (request, reply) => {
      const parsed = LogBatchSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: 'invalid-log' });
      return { stored: presentationLog.put(request.device!, parsed.data) };
    });

    // ── Browser output links (D22) ─────────────────────────────────────────

    const outputUrl = (request: FastifyRequest, kind: string, token: string) =>
      `${request.protocol}://${request.host}/output/${kind}?t=${encodeURIComponent(token)}`;

    api.get('/api/v1/outputs', async (request) => ({
      links: instance
        .listOutputLinks(request.device!.workspaceId)
        .map(
          ({ id, kind, name, createdAt }) => ({ id, kind, name, createdAt }) satisfies OutputLink,
        ),
    }));

    api.post<{ Body: { kind?: string; name?: string } }>(
      '/api/v1/outputs',
      async (request, reply) => {
        const kind = OutputKindSchema.safeParse(request.body?.kind);
        if (!kind.success) return reply.code(400).send({ error: 'invalid-kind' });
        const { link, token } = instance.createOutputLink(
          request.device!.workspaceId,
          kind.data,
          String(request.body?.name ?? ''),
        );
        return {
          id: link.id,
          kind: link.kind,
          name: link.name,
          createdAt: link.createdAt,
          url: outputUrl(request, link.kind, token),
        } satisfies OutputLink;
      },
    );

    api.delete<{ Params: { id: string } }>('/api/v1/outputs/:id', async (request) => {
      const revoked = instance.revokeOutputLinks(
        request.device!.workspaceId,
        request.params.id === 'all' ? undefined : request.params.id,
      );
      for (const id of revoked) relay.outputRevoked(id);
      return { revoked };
    });

    api.post<{ Body: { contentId?: string } }>('/api/v1/claim', async (request, reply) => {
      const contentId = String(request.body?.contentId ?? '');
      if (!contentId) return reply.code(400).send({ error: 'missing-content-id' });
      return { contentId: instance.claimContent(request.device!.workspaceId, contentId) };
    });

    api.post('/api/v1/sync/push', async (request, reply) => {
      const parsed = PushRequestSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: 'invalid-records' });
      const device = request.device!;
      const { remap, stored, central } = instance.push(
        device.workspaceId,
        device.id,
        parsed.data.records,
        Number(request.headers[PROTOCOL_HEADER]),
      );
      // The Church Library reaches every workspace.
      if (central > 0) relay.contentChangedAll(device.id);
      else if (stored > 0) relay.contentChanged(device.workspaceId, device.id);
      return { remap } satisfies PushResponse;
    });

    api.get<{ Querystring: { since?: string } }>('/api/v1/sync/pull', async (request) => {
      const since = Math.max(0, Number(request.query.since ?? 0) || 0);
      const protocol = Number(request.headers[PROTOCOL_HEADER]);
      const page = instance.pull(request.device!.workspaceId, since, 500, protocol);
      return {
        ...page,
        church: instance.churchSettings(),
        ...manages(request.device!.workspaceId),
      } satisfies PullResponse;
    });

    /** Drops the workspace's own version of a church song or background (D32). */
    api.post<{ Body: { kind?: string; key?: string } }>(
      '/api/v1/sync/restore',
      async (request, reply) => {
        const kind = request.body?.kind;
        const key = String(request.body?.key ?? '');
        if ((kind !== 'song' && kind !== 'background') || !key) {
          return reply.code(400).send({ error: 'invalid-request' });
        }
        const device = request.device!;
        const record = instance.dropOwnVersion(device.workspaceId, kind, key);
        if (!record) return reply.code(409).send({ error: 'no-church-version' });
        relay.contentChanged(device.workspaceId, device.id);
        return { record } satisfies RestoreResponse;
      },
    );

    api.put<{ Params: { name: string } }>('/api/v1/files/:name', async (request, reply) => {
      const { name } = request.params;
      // A slide image, its small copy, or a video, from a computer joining with media it made
      // without a church server (public server M8): kept with the workspace's slides.
      const deckImage = DECK_IMAGE.test(name);
      const video = VIDEO_FILE.test(name);
      if (!deckImage && !video && !BACKGROUND_NAME.test(name)) {
        return reply.code(400).send({ error: 'invalid-name' });
      }
      const { workspaceId } = request.device!;
      const dir = uploadDir(workspaceId, deckImage || video ? 'slides' : 'backgrounds');
      mkdirSync(dir, { recursive: true });
      const limit = video ? limits.video : deckImage ? limits.image : backgroundLimit(name);
      try {
        await receive(request, join(dir, name), limit);
      } catch (error) {
        return uploadRefused(reply, error);
      }
      // A slide arriving without its small copy gets one, so phones can show it (M8.3).
      if (deckImage && !name.endsWith('-t.jpg')) {
        const thumbnail = name.replace(/\.jpg$/, '-t.jpg');
        if (!findFile(config.dataDir, workspaceId, thumbnail)) {
          await makeThumbnail(join(dir, name), join(dir, thumbnail)).catch((error: unknown) =>
            request.log.warn({ name, error: String(error) }, 'No small copy made'),
          );
        }
      }
      return { stored: true };
    });

    api.get<{ Params: { name: string } }>('/api/v1/files/:name', async (request, reply) => {
      const { name } = request.params;
      const video = VIDEO_FILE.test(name);
      // A deck's original is served only by its own route.
      if ((!BACKGROUND_NAME.test(name) && !video) || name.includes('-original.')) {
        return reply.code(400).send({ error: 'invalid-name' });
      }
      const path = findFile(config.dataDir, request.device!.workspaceId, name);
      if (!path) return reply.code(404).send({ error: 'not-found' });
      // Videos are fetched in parts when a download resumes or a page plays one.
      if (video) return sendFile(request, reply, path, name);
      reply.header('content-length', statSync(path).size);
      reply.type('application/octet-stream');
      return reply.send(createReadStream(path));
    });

    /** Stores a video as uploaded (U10, U14); the device then saves it as a song. */
    api.post<{ Querystring: { name?: string } }>('/api/v1/videos', async (request, reply) => {
      const source = basename(String(request.query.name ?? ''));
      const extension = extname(source).toLowerCase();
      if (!VIDEO_EXTENSIONS.includes(extension) || source === extension) {
        return reply.code(400).send({ error: 'unsupported-format' });
      }
      const file = `video-${randomUUID()}${extension}`;
      const { workspaceId } = request.device!;
      const dir = uploadDir(workspaceId, 'slides');
      mkdirSync(dir, { recursive: true });
      try {
        const { bytes, hash } = await receive(request, join(dir, file), limits.video);
        // The same video uploaded again is kept once (U28).
        const stored = findStoredVideo(
          instance,
          storedDirs(workspaceId),
          workspaceId,
          hash,
          extension,
        );
        if (stored) {
          rmSync(join(dir, file), { force: true });
          return { file: stored.file, source, bytes: stored.bytes };
        }
        rememberVideo(instance, hash, file);
        return { file, source, bytes };
      } catch (error) {
        return uploadRefused(reply, error);
      }
    });

    /** Makes an uploaded image a deck of one page (U13). */
    api.post<{ Querystring: { name?: string } }>('/api/v1/images', async (request, reply) => {
      const source = basename(String(request.query.name ?? '')) || 'image.jpg';
      const extension = extname(source).toLowerCase();
      if (HEIC_EXTENSIONS.includes(extension)) {
        return reply.code(400).send({ error: 'heic-unsupported', message: HEIC_MESSAGE });
      }
      if (!IMAGE_EXTENSIONS.includes(extension)) {
        return reply.code(400).send({ error: 'unsupported-format' });
      }
      const work = join(config.dataDir, 'work', randomUUID());
      mkdirSync(work, { recursive: true });
      try {
        const upload = join(work, `upload${extension}`);
        const { hash } = await receive(request, upload, limits.image);
        const { workspaceId } = request.device!;
        return (
          storedDeck(workspaceId, 'image', hash, extension, source) ??
          (await makeDeck(workspaceId, upload, source, work, hash))
        );
      } catch (error) {
        if (error instanceof ImageError) {
          return reply
            .code(422)
            .send({ error: 'conversion-failed', reason: error.reason, message: error.message });
        }
        return uploadRefused(reply, error);
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    });

    /**
     * A deck's kept original (U18), named after `name` with the original's own extension, so
     * a photo converted from HEIC on a Mac downloads as `.jpg`.
     */
    api.get<{ Params: { id: string }; Querystring: { name?: string } }>(
      '/api/v1/decks/:id/original',
      async (request, reply) => {
        const path = findOriginal(request.device!.workspaceId, request.params.id);
        if (!path) return reply.code(404).send({ error: 'no-original' });
        const extension = extname(path);
        const asked = basename(String(request.query.name ?? ''));
        const stem = asked ? asked.slice(0, asked.length - extname(asked).length) : '';
        reply.header('content-disposition', attachment(`${stem || 'original'}${extension}`));
        reply.header('content-length', statSync(path).size);
        reply.type('application/octet-stream');
        return reply.send(createReadStream(path));
      },
    );

    /**
     * Converts a deck's kept original again, under a new identifier (U4). The old images stay
     * until the retention sweep finds no record using them.
     */
    api.post<{ Params: { id: string }; Querystring: { name?: string } }>(
      '/api/v1/decks/:id/reconvert',
      async (request, reply) => {
        const original = findOriginal(request.device!.workspaceId, request.params.id);
        if (!original) return reply.code(404).send({ error: 'no-original' });
        const extension = extname(original).toLowerCase();
        const isImage = IMAGE_EXTENSIONS.includes(extension);
        if (!isImage && !config.convertDeck) {
          return reply.code(501).send({ error: 'decks-unavailable' });
        }
        const source = basename(String(request.query.name ?? '')) || `original${extension}`;
        const work = join(config.dataDir, 'work', randomUUID());
        mkdirSync(work, { recursive: true });
        try {
          const upload = join(work, `upload${extension}`);
          await copyFile(original, upload);
          // The same file uploaded again is answered with this newest conversion (U28).
          const hash = await hashFile(upload);
          return await makeDeck(request.device!.workspaceId, upload, source, work, hash);
        } catch (error) {
          request.log.error(error);
          return reply.code(422).send({
            error: 'conversion-failed',
            message: error instanceof Error ? error.message : String(error),
          });
        } finally {
          rmSync(work, { recursive: true, force: true });
        }
      },
    );

    // Converts a slide deck into images kept with the workspace's files, and describes them.
    // The device then fetches the images and saves the deck as a song.
    api.post<{ Querystring: { name?: string } }>('/api/v1/decks', async (request, reply) => {
      if (!config.convertDeck) return reply.code(501).send({ error: 'decks-unavailable' });
      const source = basename(String(request.query.name ?? '')) || 'slides.pptx';
      const extension = extname(source).toLowerCase();
      if (!DECK_EXTENSIONS.includes(extension)) {
        return reply.code(400).send({ error: 'unsupported-format' });
      }
      const work = join(config.dataDir, 'work', randomUUID());
      mkdirSync(work, { recursive: true });
      try {
        const upload = join(work, `upload${extension}`);
        let hash: string;
        try {
          ({ hash } = await receive(request, upload, limits.deck));
        } catch (error) {
          return uploadRefused(reply, error);
        }
        const { workspaceId } = request.device!;
        return (
          storedDeck(workspaceId, 'deck', hash, extension, source) ??
          (await makeDeck(workspaceId, upload, source, work, hash))
        );
      } catch (error) {
        request.log.error(error);
        return reply.code(422).send({
          error: 'conversion-failed',
          message: error instanceof Error ? error.message : String(error),
        });
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    });

    /**
     * The desktop has fetched a deck's images and small copies: a public server deletes them
     * (plan §3). Only this workspace's files of that deck; nothing when there are none.
     */
    if (publicMode) {
      api.delete<{ Params: { id: string } }>('/api/v1/decks/:id', async (request, reply) => {
        const { id } = request.params;
        if (!DECK_ID_PARAM.test(id)) return reply.code(400).send({ error: 'invalid-id' });
        const dir = workspaceFilesDir(config.dataDir, request.device!.workspaceId);
        if (existsSync(dir)) {
          const prefix = `deck-${id}-`;
          for (const name of readdirSync(dir)) {
            if (name.startsWith(prefix)) rmSync(join(dir, name), { force: true });
          }
        }
        return reply.code(204).send();
      });
    }

    api.put('/api/v1/backups', async (request, reply) => {
      const device = request.device!;
      const dir = backupsDir(device.workspaceId);
      mkdirSync(dir, { recursive: true });
      const file = `${new Date().toISOString().replace(/[:.]/g, '-')}-${device.id}.worshipq`;
      try {
        await receive(request, join(dir, file), MAX_FILE_BYTES);
      } catch (error) {
        return uploadRefused(reply, error);
      }
      const id = instance.addBackup(
        device.workspaceId,
        device.id,
        file,
        statSync(join(dir, file)).size,
      );
      // Keep the most recent ones.
      for (const old of instance.listBackups(device.workspaceId).slice(config.keepBackups ?? 30)) {
        rmSync(join(dir, old.file), { force: true });
        instance.removeBackup(old.id);
      }
      return { id };
    });

    api.get('/api/v1/backups', async (request) =>
      instance
        .listBackups(request.device!.workspaceId)
        .map(({ id, size, createdAt, deviceId }) => ({
          id,
          size,
          createdAt,
          deviceId,
        })),
    );

    api.get<{ Params: { id: string } }>('/api/v1/backups/:id', async (request, reply) => {
      const backup = instance
        .listBackups(request.device!.workspaceId)
        .find((b) => b.id === request.params.id);
      const path = backup ? join(backupsDir(request.device!.workspaceId), backup.file) : '';
      if (!backup || !existsSync(path)) return reply.code(404).send({ error: 'not-found' });
      reply.header('content-length', statSync(path).size);
      reply.type('application/octet-stream');
      return reply.send(createReadStream(path));
    });
  });

  // ── Live connections ─────────────────────────────────────────────────────

  /**
   * Pings the socket and ends it when a ping goes unanswered. Every closing is logged with
   * its code (and, on a church server, the address), so a dropped phone or desktop can be traced to the side that dropped it.
   */
  const keepAlive = (
    socket: import('ws').WebSocket,
    kind: string,
    request: import('fastify').FastifyRequest,
  ) => {
    // A public server keeps no visitor's address in its log.
    const wsIp = publicMode ? undefined : request.ip;
    const openedAt = Date.now();
    let lastMessageAt = openedAt;
    let alive = true;
    let terminated = false;
    socket.on('pong', () => (alive = true));
    socket.on('message', () => (lastMessageAt = Date.now()));
    const timer = setInterval(() => {
      if (!alive) {
        terminated = true;
        return socket.terminate();
      }
      alive = false;
      socket.ping();
    }, PING_MS);
    socket.on('error', (error) =>
      app.log.info({ kind, ip: wsIp, error: error.message }, 'WebSocket error'),
    );
    socket.on('close', (code, reason) => {
      clearInterval(timer);
      const now = Date.now();
      app.log.info(
        {
          kind,
          ip: wsIp,
          code,
          reason: reason.toString(),
          unansweredPing: terminated,
          openForMs: now - openedAt,
          sinceLastMessageMs: now - lastMessageAt,
        },
        'WebSocket closed',
      );
    });
  };

  app.get('/api/v1/coordinator', { websocket: true }, (socket, request) => {
    keepAlive(socket, 'coordinator', request);
    const handlers = relay.desktop(socket);
    socket.on('message', (raw) => handlers.message(raw));
    socket.on('close', () => handlers.close());
  });

  app.get('/api/v1/remote', { websocket: true }, (socket, request) => {
    keepAlive(socket, 'remote', request);
    const handlers = relay.remote(socket);
    socket.on('message', (raw) => handlers.message(raw));
    socket.on('close', () => handlers.close());
  });

  app.get('/api/v1/output', { websocket: true }, (socket, request) => {
    keepAlive(socket, 'output', request);
    const handlers = relay.output(socket);
    socket.on('message', (raw) => handlers.message(raw));
    socket.on('close', () => handlers.close());
  });

  // ── Remote-control page ──────────────────────────────────────────────────

  if (config.remoteDir && existsSync(config.remoteDir)) {
    await app.register(fastifyStatic, {
      root: resolve(config.remoteDir),
      prefix: '/remote/',
      // Hashed assets never change; the page itself is checked every time.
      setHeaders: (reply, path) =>
        reply.header(
          'cache-control',
          path.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable',
        ),
    });
    app.get('/remote', (_request, reply) => reply.redirect('/remote/'));
  }
  // ── Browser output pages ─────────────────────────────────────────────────

  if (config.outputDir && existsSync(config.outputDir)) {
    await app.register(fastifyStatic, {
      root: resolve(config.outputDir),
      prefix: '/output/',
      decorateReply: false,
      setHeaders: (reply, path) =>
        reply.header(
          'cache-control',
          path.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable',
        ),
    });
    // One page for both outputs; the path says which (D22).
    const page = join(resolve(config.outputDir), 'index.html');
    for (const kind of ['slideshow', 'subtitle']) {
      app.get(`/output/${kind}`, (_request, reply) => {
        reply.header('cache-control', 'no-cache');
        reply.type('text/html');
        return reply.send(createReadStream(page));
      });
    }
  }
  // AI assistants (MCP plan): only with sign-in, which is how people prove who they are.
  const mcpOAuth =
    config.oidc && config.mcp !== false && !publicMode
      ? await registerMcpRoutes(app, {
          instance,
          relay,
          bible: config.bible ?? null,
          oidc: config.oidc,
          publicUrl: config.oidc.config.publicUrl,
          name: config.name,
          clientMetadata: config.mcpClientMetadata,
        })
      : null;
  await registerAdminRoutes(app, {
    instance,
    mcpOAuth,
    mcpUrl: mcpOAuth && config.oidc ? resourceUrl(config.oidc.config.publicUrl) : null,
    relay,
    obsReports,
    audioReports,
    ice,
    relayHealth: config.relayHealth,
    recordings,
    presentationLog,
    recordingDays,
    oidc: config.oidc ?? null,
    dataDir: config.dataDir,
    name: config.name,
    adminDir: config.adminDir,
    bible: config.bible,
  });

  app.get('/', async () =>
    publicMode
      ? {
          name: config.name,
          app: 'worship-q',
          public: true,
          about:
            'The Worship Q public server. Worship Q uses it by itself for workspaces without a church server; there is nothing to connect, and nothing is kept here.',
        }
      : { name: config.name, app: 'worship-q' },
  );
  app.addHook('onClose', async () => {
    config.bible?.stop();
    clearInterval(sweeper);
    clearInterval(audioSweeper);
    if (retention) clearInterval(retention);
    if (publicSweeper) clearInterval(publicSweeper);
    if (logSweeper) clearInterval(logSweeper);
  });

  return { app, relay, recordings, presentationLog };
}

/** An upload refused while it arrived, with the answer to give. */
class UploadError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/** Reads a small body whole; over `limit` bytes it is refused with 413, as `receive` does. */
async function readBody(request: FastifyRequest, limit: number): Promise<Buffer> {
  const body = request.body;
  if (Buffer.isBuffer(body)) {
    if (body.length > limit) throw new UploadError(413, TOO_LARGE, { limitBytes: limit });
    return body;
  }
  const declared = Number(request.headers['content-length'] ?? NaN);
  const stream = body as Readable;
  if (declared > limit) {
    stream.resume();
    throw new UploadError(413, TOO_LARGE, { limitBytes: limit });
  }
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of stream) {
    size += (part as Buffer).length;
    if (size > limit) {
      stream.destroy();
      throw new UploadError(413, TOO_LARGE, { limitBytes: limit });
    }
    parts.push(part as Buffer);
  }
  if (size === 0) throw new UploadError(400, 'empty');
  return Buffer.concat(parts);
}

/**
 * Writes an upload to a temporary file and moves it into place once complete, returning its
 * size. A body over `limit` bytes is refused with 413 and `limitBytes` (U2), already from
 * its declared length when it has one; an empty body, or one shorter than declared, is
 * refused too. Nothing is left behind when it fails.
 */
async function receive(
  request: FastifyRequest,
  target: string,
  limit: number,
): Promise<{ bytes: number; hash: string }> {
  const body = request.body as Readable;
  const declared = request.headers['content-length'];
  const expected = declared === undefined ? null : Number(declared);
  const tooLarge = () => new UploadError(413, TOO_LARGE, { limitBytes: limit });
  if (expected !== null && expected > limit) {
    body.resume();
    throw tooLarge();
  }
  const partial = `${target}.partial`;
  let size = 0;
  let over = false;
  const hash = createHash('sha256');
  // Counts and hashes what arrives, and stops the copy once the limit is passed.
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (size > limit) {
        over = true;
        return done(new Error(TOO_LARGE));
      }
      hash.update(chunk);
      done(null, chunk);
    },
  });
  try {
    await pipeline(body, counter, createWriteStream(partial));
    if (expected !== null && size !== expected) throw new UploadError(400, 'incomplete');
    if (size === 0) throw new UploadError(400, 'empty');
    await rename(partial, target);
    return { bytes: size, hash: hash.digest('hex') };
  } catch (error) {
    rmSync(partial, { force: true });
    if (over) throw tooLarge();
    throw error;
  }
}
