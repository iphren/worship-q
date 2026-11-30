import { readScanned, routerView } from '@worship-q/protocol';
import { describe, expect, it } from 'vitest';
import { ROUTER_LINKS, inviteLink, remoteInvite, type InviteLinkFields } from './inviteLink';

const LAN = { fingerprint: 'ab:cd', addresses: ['10.0.0.2', '10.0.0.3'], port: 47311 };

describe('inviteLink', () => {
  it('is switched off until the phone apps are released (N15)', () => {
    expect(ROUTER_LINKS).toBe(false);
    expect(
      inviteLink({ server: 'https://church.org', workspace: 'w', invite: 'd.s', lan: null }),
    ).toBe('https://church.org/remote/?w=w#i=d.s');
  });

  it('keeps the direct link unchanged, with venue network hints', () => {
    expect(
      inviteLink(
        { server: 'https://church.org', workspace: 'ws 1', invite: 'd.s', lan: LAN },
        false,
      ),
    ).toBe('https://church.org/remote/?w=ws%201#i=d.s&f=ab%3Acd&a=10.0.0.2%2C10.0.0.3&p=47311');
  });

  it('goes through the router when switched on', () => {
    expect(
      inviteLink(
        { server: 'https://church.org:8443', workspace: 'w', invite: 'd.s', lan: LAN },
        true,
      ),
    ).toBe(
      'https://app.worship-q.com/j#s=church.org:8443&w=w&i=d.s&f=ab:cd&a=10.0.0.2,10.0.0.3&p=47311',
    );
  });

  it('keeps a direct link for addresses the router does not carry (N31)', () => {
    for (const server of [
      'http://church.org',
      'https://10.0.0.9:8443',
      'https://church.org/wq',
      'https://worship:8443',
    ]) {
      expect(inviteLink({ server, workspace: 'w', invite: 'd.s', lan: null }, true)).toBe(
        `${server}/remote/?w=w#i=d.s`,
      );
    }
  });

  it('reaches the same phone page through the router as directly', () => {
    const cases: InviteLinkFields[] = [
      { server: 'https://church.org', workspace: 'ws-1', invite: 'd.s', lan: null },
      { server: 'https://Church.org:443', workspace: 'ws 1', invite: 'd.s', lan: LAN },
      {
        server: 'https://church.org:8443',
        workspace: 'w&x=1',
        invite: 'dev-1.abc_DEF',
        lan: { fingerprint: 'AB:CD:EF', addresses: ['10.0.0.2', 'fd00::1'], port: 47311 },
      },
    ];
    for (const fields of cases) {
      const direct = inviteLink(fields, false);
      const view = routerView(new URL(inviteLink(fields, true)).hash);
      if (view.kind !== 'continue') throw new Error(`router page shows ${view.kind}`);
      expect(phonePageReads(view.href), fields.server).toEqual(phonePageReads(direct));
    }
  });
});

/** What the phone page takes from its address (`apps/remote`'s `RemoteConnection`). */
function phonePageReads(link: string) {
  const url = new URL(link);
  const hash = new URLSearchParams(url.hash.slice(1));
  return {
    origin: url.origin,
    path: url.pathname,
    workspace: url.searchParams.get('w'),
    invite: hash.get('i'),
    fingerprint: hash.get('f'),
    addresses: hash.get('a'),
    port: hash.get('p'),
  };
}

describe('remoteInvite (native apps M3.3)', () => {
  const base = { local: 'record-1', invite: 'd.s', lan: LAN };

  it('a church workspace: its server and workspace, with the hints, online or not', () => {
    const fields = {
      ...base,
      kind: 'church' as const,
      server: 'https://church.org',
      workspace: 'ws-1',
    };
    expect(remoteInvite({ ...fields, online: true }, false)).toEqual({
      link: 'https://church.org/remote/?w=ws-1#i=d.s&f=ab%3Acd&a=10.0.0.2%2C10.0.0.3&p=47311',
      appOnly: false,
    });
    // The church server is out: the same link, which only the app can use now.
    expect(remoteInvite({ ...fields, online: false }, false)).toEqual({
      link: 'https://church.org/remote/?w=ws-1#i=d.s&f=ab%3Acd&a=10.0.0.2%2C10.0.0.3&p=47311',
      appOnly: true,
    });
    // Out, and nothing known on the venue network: no phone could use one.
    expect(remoteInvite({ ...fields, online: false, lan: null }, false)).toBeNull();
    // Never the permanent identifier: a church workspace is not local.
    expect(remoteInvite({ ...fields, online: true }, true)?.link).not.toContain('l=');
  });

  it('a local workspace online: the public server, with its permanent identifier', () => {
    const fields = {
      ...base,
      kind: 'local' as const,
      server: 'https://public.worship-q.com',
      workspace: 'pub-1',
      online: true,
    };
    expect(remoteInvite(fields, false)).toEqual({
      link: 'https://public.worship-q.com/remote/?w=pub-1#i=d.s&l=record-1&f=ab%3Acd&a=10.0.0.2%2C10.0.0.3&p=47311',
      appOnly: false,
    });
    expect(remoteInvite(fields, true)?.link).toBe(
      'https://app.worship-q.com/j#s=public.worship-q.com&w=pub-1&l=record-1&i=d.s&f=ab:cd&a=10.0.0.2,10.0.0.3&p=47311',
    );
    const scanned = readScanned(remoteInvite(fields, false)!.link);
    expect(scanned).toMatchObject({ workspace: 'pub-1', local: 'record-1', invite: 'd.s' });
  });

  it('a local workspace with no relay: a router link the app reads, even with router links off', () => {
    const expected = {
      link: 'https://app.worship-q.com/j#l=record-1&i=d.s&f=ab:cd&a=10.0.0.2,10.0.0.3&p=47311',
      appOnly: true,
    };
    // It never joined the public server.
    expect(
      remoteInvite({ ...base, kind: 'local', server: null, workspace: null, online: false }, false),
    ).toEqual(expected);
    // It did, but the public server cannot be reached now.
    expect(
      remoteInvite(
        {
          ...base,
          kind: 'local',
          server: 'https://public.worship-q.com',
          workspace: 'pub-1',
          online: false,
        },
        false,
      ),
    ).toEqual(expected);
    expect(readScanned(expected.link)).toMatchObject({ local: 'record-1', lan: LAN });
    expect(routerView(expected.link.split('#')[1]!)).toEqual({ kind: 'app-only' });
    // Not serving the venue network: nothing to show.
    expect(
      remoteInvite(
        { ...base, kind: 'local', server: null, workspace: null, online: false, lan: null },
        false,
      ),
    ).toBeNull();
  });
});
