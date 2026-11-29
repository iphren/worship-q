/** Client ID Metadata Documents (MCP plan, C11): which ids are URLs, the fetch's limits, the document's checks and caching. */
import { describe, expect, it } from 'vitest';
import {
  cacheLifetime,
  ClientMetadata,
  ClientMetadataError,
  DEFAULT_CACHE_MS,
  fetchDocument,
  isMetadataClientId,
  isPrivateAddress,
  MAX_CACHE_MS,
  MAX_DOCUMENT_BYTES,
  MIN_CACHE_MS,
  parseDocument,
  type FetchedDocument,
} from './clientMetadata';

const ID = 'https://assistant.example.com/oauth/client.json';
const doc = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    client_id: ID,
    client_name: 'Example Assistant',
    redirect_uris: ['https://assistant.example.com/callback'],
    token_endpoint_auth_method: 'none',
    ...extra,
  });

describe('which client ids are metadata URLs', () => {
  it('takes https URLs with a path', () => {
    expect(isMetadataClientId(ID)).toBe(true);
    expect(isMetadataClientId('https://claude.ai/oauth/mcp-oauth-client-metadata')).toBe(true);
    expect(isMetadataClientId('https://example.com:8443/client')).toBe(true);
    expect(isMetadataClientId('https://example.com/client?v=1')).toBe(true);
  });

  it('refuses everything else, including registered clients’ UUIDs', () => {
    for (const id of [
      'b6c4f1a2-0d6e-4c37-9c4e-5e2f1d0b7a11',
      'http://example.com/client.json',
      'https://example.com',
      'https://example.com/',
      'https://example.com/client#frag',
      'https://user:pw@example.com/client',
      'https://user@example.com/client',
      'https://example.com/a/../client',
      'https://example.com/./client',
      'https://example.com/a/%2e%2e/client',
      'https://',
      '',
      `https://example.com/${'x'.repeat(2000)}`,
    ]) {
      expect(isMetadataClientId(id), id).toBe(false);
    }
  });
});

describe('private addresses', () => {
  it('refuses loopback, private, link-local and other special addresses', () => {
    for (const address of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      'not an address',
    ]) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
  });

  it('allows public addresses', () => {
    for (const address of [
      '93.184.216.34',
      '1.1.1.1',
      '172.32.0.1',
      '2606:4700::1111',
      '::ffff:8.8.8.8',
    ]) {
      expect(isPrivateAddress(address), address).toBe(false);
    }
  });

  it('never connects to a private address, whether written or looked up', async () => {
    await expect(fetchDocument(new URL('https://127.0.0.1/client'))).rejects.toThrow(/not public/);
    await expect(fetchDocument(new URL('https://[::1]/client'))).rejects.toThrow(/not public/);
    await expect(fetchDocument(new URL('https://169.254.169.254/latest'))).rejects.toThrow(
      /not public/,
    );
    // `localhost` resolves to loopback, which the lookup refuses before any connection.
    await expect(fetchDocument(new URL('https://localhost/client'))).rejects.toThrow(
      /no public address/,
    );
  });
});

describe('the document', () => {
  it('gives the client it describes', () => {
    expect(parseDocument(ID, doc())).toEqual({
      id: ID,
      name: 'Example Assistant',
      redirectUris: ['https://assistant.example.com/callback'],
      host: 'assistant.example.com',
    });
    // No auth method named means a public client too.
    expect(parseDocument(ID, doc({ token_endpoint_auth_method: undefined })).name).toBe(
      'Example Assistant',
    );
    expect(
      parseDocument(ID, doc({ redirect_uris: ['http://localhost:3000/cb', 'http://127.0.0.1/cb'] }))
        .redirectUris,
    ).toHaveLength(2);
  });

  it('refuses one that is not its own, malformed or too large', () => {
    const refused = (body: string) => () => parseDocument(ID, body);
    expect(refused('not json')).toThrow(/not JSON/);
    expect(refused('[]')).toThrow(/not a JSON object/);
    expect(refused(doc({ client_id: 'https://other.example.com/client.json' }))).toThrow(
      /not its own address/,
    );
    expect(refused(doc({ client_id: `${ID}/` }))).toThrow(/not its own address/);
    expect(refused(doc({ client_name: '  ' }))).toThrow(/client_name/);
    expect(refused(doc({ redirect_uris: [] }))).toThrow(/redirect_uris/);
    expect(refused(doc({ redirect_uris: 'https://a.example/cb' }))).toThrow(/redirect_uris/);
    expect(refused(doc({ redirect_uris: ['http://assistant.example.com/cb'] }))).toThrow(/https/);
    expect(refused(doc({ redirect_uris: ['http://[::1]:3000/cb'] }))).toThrow(/https/);
    expect(refused(doc({ redirect_uris: ['https://a.example/cb#x'] }))).toThrow(/https/);
    expect(refused(doc({ padding: 'x'.repeat(MAX_DOCUMENT_BYTES) }))).toThrow(/5 KB/);
  });

  it('refuses a confidential client: no secret can be shared with a document', () => {
    const refused = (extra: Record<string, unknown>) => () => parseDocument(ID, doc(extra));
    expect(refused({ client_secret: 's' })).toThrow(/secret/);
    expect(refused({ client_secret_expires_at: 0 })).toThrow(/secret/);
    expect(refused({ token_endpoint_auth_method: 'client_secret_basic' })).toThrow(/"none"/);
    expect(refused({ token_endpoint_auth_method: 'private_key_jwt' })).toThrow(/"none"/);
    expect(refused({ grant_types: ['client_credentials'] })).toThrow(/authorization_code/);
    expect(refused({ response_types: ['token'] })).toThrow(/code response/);
  });
});

describe('caching', () => {
  it('follows Cache-Control within bounds', () => {
    expect(cacheLifetime(null)).toBe(DEFAULT_CACHE_MS);
    expect(cacheLifetime('public, max-age=7200')).toBe(7200 * 1000);
    expect(cacheLifetime('max-age=1')).toBe(MIN_CACHE_MS);
    expect(cacheLifetime('max-age=99999999')).toBe(MAX_CACHE_MS);
    expect(cacheLifetime('no-store')).toBe(0);
    expect(cacheLifetime('no-cache, max-age=600')).toBe(0);
    expect(cacheLifetime('private')).toBe(DEFAULT_CACHE_MS);
  });

  function source(answers: (FetchedDocument | Error)[]) {
    let now = 0;
    const calls: string[] = [];
    const metadata = new ClientMetadata(
      async (url) => {
        calls.push(url.href);
        const answer = answers.shift() ?? new Error('no more answers');
        if (answer instanceof Error) throw answer;
        return answer;
      },
      () => now,
    );
    return { metadata, calls, advance: (ms: number) => (now += ms) };
  }

  it('keeps a good document until it goes stale, then fetches it again', async () => {
    const { metadata, calls, advance } = source([
      { status: 200, cacheControl: 'max-age=600', body: doc() },
      { status: 200, cacheControl: null, body: doc({ client_name: 'Renamed' }) },
    ]);
    expect((await metadata.resolve(ID)).name).toBe('Example Assistant');
    expect((await metadata.resolve(ID)).name).toBe('Example Assistant');
    expect(metadata.peek(ID)?.name).toBe('Example Assistant');
    expect(calls).toHaveLength(1);
    advance(600 * 1000 + 1);
    expect(metadata.peek(ID)).toBeNull();
    expect((await metadata.resolve(ID)).name).toBe('Renamed');
    expect(calls).toHaveLength(2);
  });

  it('never keeps errors, redirects, bad documents or no-store answers', async () => {
    const { metadata, calls } = source([
      { status: 404, cacheControl: 'max-age=600', body: '' },
      { status: 302, cacheControl: null, body: '' },
      { status: 200, cacheControl: null, body: doc({ client_id: 'https://elsewhere.example/x' }) },
      new Error('connection reset'),
      { status: 200, cacheControl: 'no-store', body: doc() },
      { status: 200, cacheControl: null, body: doc() },
    ]);
    await expect(metadata.resolve(ID)).rejects.toThrow(/answered 404/);
    await expect(metadata.resolve(ID)).rejects.toThrow(/answered 302/);
    await expect(metadata.resolve(ID)).rejects.toThrow(/not its own address/);
    await expect(metadata.resolve(ID)).rejects.toThrow(ClientMetadataError);
    expect((await metadata.resolve(ID)).name).toBe('Example Assistant');
    expect(metadata.peek(ID)).toBeNull();
    expect((await metadata.resolve(ID)).name).toBe('Example Assistant');
    expect(metadata.peek(ID)).not.toBeNull();
    expect(calls).toHaveLength(6);
  });

  it('refuses a client id that is not a metadata URL without fetching', async () => {
    const { metadata, calls } = source([]);
    await expect(metadata.resolve('http://example.com/client')).rejects.toThrow(
      /Not a metadata URL/,
    );
    expect(calls).toEqual([]);
  });
});
