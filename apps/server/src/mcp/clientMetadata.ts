/**
 * Client ID Metadata Documents (MCP plan, C11; draft-ietf-oauth-client-id-metadata-document):
 * an assistant uses an HTTPS URL as its `client_id`, and this server fetches the JSON
 * document there to learn its name and redirect addresses, so it needs no registration.
 * MCP prefers this to dynamic registration since revision 2026-07-28.
 *
 * Fetching a URL a stranger chose is a request forgery risk, so the fetch connects only to
 * public addresses (checked on the address actually connected to, not a second lookup),
 * follows no redirects, waits at most a few seconds and reads at most 5 KB.
 */
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { acceptableRedirect } from './redirects';

/** The draft's recommended largest document. */
export const MAX_DOCUMENT_BYTES = 5 * 1024;
export const FETCH_TIMEOUT_MS = 5000;
/** How long a document is kept when its response says nothing; and the bounds on any. */
export const DEFAULT_CACHE_MS = 60 * 60 * 1000;
export const MIN_CACHE_MS = 5 * 60 * 1000;
export const MAX_CACHE_MS = 24 * 60 * 60 * 1000;
/** Documents kept at most, the oldest dropped first. */
export const MAX_CACHED = 200;

export interface MetadataClient {
  id: string;
  name: string;
  redirectUris: string[];
  /** The host the document came from, to show the person who is asking. */
  host: string;
}

/** What a fetch of a document returned. */
export interface FetchedDocument {
  status: number;
  cacheControl: string | null;
  body: string;
}

export type FetchDocument = (url: URL) => Promise<FetchedDocument>;

export class ClientMetadataError extends Error {}

/**
 * Whether a `client_id` is a metadata document's URL: `https`, a path, no fragment, no user
 * or password, and no `.` or `..` segments (draft §3). Ids issued by dynamic registration
 * are UUIDs, so the two never collide.
 */
export function isMetadataClientId(clientId: string): boolean {
  if (!clientId.startsWith('https://') || clientId.length > 2000) return false;
  if (clientId.includes('#')) return false;
  const rest = clientId.slice('https://'.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return false;
  if (rest.slice(0, slash).includes('@')) return false;
  const path = rest.slice(slash).split('?')[0]!;
  if (path === '/') return false;
  // `new URL` would resolve dot segments away, so look at what was written.
  const dots = ['.', '..', '%2e', '%2e%2e', '.%2e', '%2e.'];
  if (path.split('/').some((segment) => dots.includes(segment.toLowerCase()))) return false;
  try {
    return new URL(clientId).hostname !== '';
  } catch {
    return false;
  }
}

const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], // this network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, cloud metadata
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, broadcast
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['64:ff9b:1::', 48], // local NAT64
  ['100::', 64], // discard
  ['2001:db8::', 32], // documentation
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6');
}

/** Whether an address is one the server must not be made to connect to. */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blocked.check(address, 'ipv4');
  if (family !== 6) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return blocked.check(mapped[1]!, 'ipv4');
  return blocked.check(address, 'ipv6');
}

/** A DNS lookup that fails for private addresses, so the connection can only go public. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0);
    const list = (addresses as LookupAddress[]).filter((a) => !isPrivateAddress(a.address));
    if (list.length === 0) {
      return callback(
        Object.assign(new Error(`${hostname} has no public address`), { code: 'ENOTFOUND' }),
        '',
        0,
      );
    }
    if (options.all) return callback(null, list as never, 0);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

/** Fetches a document over HTTPS from a public address, within the size and time limits. */
export const fetchDocument: FetchDocument = (url) =>
  new Promise((resolve, reject) => {
    // An address written as a number skips the lookup, so it is checked here.
    const literal = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(literal) && isPrivateAddress(literal)) {
      reject(new ClientMetadataError('The address is not public'));
      return;
    }
    const req = httpsRequest(
      url,
      {
        method: 'GET',
        lookup: publicLookup,
        timeout: FETCH_TIMEOUT_MS,
        headers: { accept: 'application/json', 'user-agent': 'worship-q' },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_DOCUMENT_BYTES) {
            req.destroy(new ClientMetadataError('The document is larger than 5 KB'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            cacheControl:
              typeof res.headers['cache-control'] === 'string'
                ? res.headers['cache-control']
                : null,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new ClientMetadataError('The document took too long')));
    req.on('error', reject);
    req.end();
  });

/** How long a response may be kept, from its `Cache-Control`; 0 when not at all. */
export function cacheLifetime(cacheControl: string | null): number {
  if (!cacheControl) return DEFAULT_CACHE_MS;
  const directives = cacheControl.toLowerCase();
  if (/\b(no-store|no-cache)\b/.test(directives)) return 0;
  const maxAge = /\bmax-age=(\d+)/.exec(directives);
  if (!maxAge) return DEFAULT_CACHE_MS;
  return Math.min(MAX_CACHE_MS, Math.max(MIN_CACHE_MS, Number(maxAge[1]) * 1000));
}

/** Checks a fetched document as the draft and MCP require; the client it describes. */
export function parseDocument(clientId: string, body: string): MetadataClient {
  if (Buffer.byteLength(body) > MAX_DOCUMENT_BYTES) {
    throw new ClientMetadataError('The document is larger than 5 KB');
  }
  let doc: unknown;
  try {
    doc = JSON.parse(body);
  } catch {
    throw new ClientMetadataError('The document is not JSON');
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new ClientMetadataError('The document is not a JSON object');
  }
  const d = doc as Record<string, unknown>;
  if (d.client_id !== clientId) {
    throw new ClientMetadataError('The document’s client_id is not its own address');
  }
  const name = typeof d.client_name === 'string' ? d.client_name.trim().slice(0, 100) : '';
  if (!name) throw new ClientMetadataError('The document has no client_name');
  const uris = d.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 20) {
    throw new ClientMetadataError('The document has no redirect_uris');
  }
  if (!uris.every((u) => typeof u === 'string' && acceptableRedirect(u))) {
    throw new ClientMetadataError(
      'Redirect addresses must be https, or http to localhost or 127.0.0.1',
    );
  }
  // No secret can be shared with a document, and this server takes no client keys, so only
  // public clients are accepted.
  if (d.client_secret !== undefined || d.client_secret_expires_at !== undefined) {
    throw new ClientMetadataError('A metadata document must not carry a client secret');
  }
  if (d.token_endpoint_auth_method !== undefined && d.token_endpoint_auth_method !== 'none') {
    throw new ClientMetadataError('Only token_endpoint_auth_method "none" is supported');
  }
  const grants = d.grant_types;
  if (
    grants !== undefined &&
    (!Array.isArray(grants) ||
      !grants.every((g) => g === 'authorization_code' || g === 'refresh_token'))
  ) {
    throw new ClientMetadataError('Only authorization_code and refresh_token are supported');
  }
  const types = d.response_types;
  if (types !== undefined && (!Array.isArray(types) || !types.every((t) => t === 'code'))) {
    throw new ClientMetadataError('Only the code response type is supported');
  }
  return { id: clientId, name, redirectUris: uris as string[], host: new URL(clientId).host };
}

/** Resolves metadata-document client ids, keeping good documents as their responses allow. */
export class ClientMetadata {
  private readonly cache = new Map<string, { client: MetadataClient; until: number }>();

  constructor(
    private readonly fetch: FetchDocument = fetchDocument,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** The client a document describes, fetched unless a good copy is still fresh. */
  async resolve(clientId: string): Promise<MetadataClient> {
    if (!isMetadataClientId(clientId)) throw new ClientMetadataError('Not a metadata URL');
    const cached = this.cache.get(clientId);
    if (cached && cached.until > this.now()) return cached.client;
    this.cache.delete(clientId);
    let fetched: FetchedDocument;
    try {
      fetched = await this.fetch(new URL(clientId));
    } catch (error) {
      if (error instanceof ClientMetadataError) throw error;
      throw new ClientMetadataError('The document could not be fetched');
    }
    // Errors, redirects and bad documents are never kept (draft §4.4).
    if (fetched.status !== 200) {
      throw new ClientMetadataError(`The document answered ${fetched.status}`);
    }
    const client = parseDocument(clientId, fetched.body);
    const lifetime = cacheLifetime(fetched.cacheControl);
    if (lifetime > 0) {
      if (this.cache.size >= MAX_CACHED) {
        this.cache.delete(this.cache.keys().next().value!);
      }
      this.cache.set(clientId, { client, until: this.now() + lifetime });
    }
    return client;
  }

  /** A fresh cached copy, without fetching; for showing a name. */
  peek(clientId: string): MetadataClient | null {
    const cached = this.cache.get(clientId);
    return cached && cached.until > this.now() ? cached.client : null;
  }
}
