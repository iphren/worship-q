import { PROTOCOL_VERSION, type RelayToDesktop } from '@worship-q/protocol';
import { describe, expect, it, vi } from 'vitest';
import { native } from '../platform/native';
import { chooseCoordinator, firstToOpen, LanHost, LanTransport, type KnownPeer } from './lan';

/** The native core's LAN side, with what it found and the connections it makes scripted. */
interface FakeNative {
  calls: string[];
  found: unknown[];
  sent: { id: string; data: string }[];
  /** How the next connection completes; null connects straight away. */
  connect: ((address: string) => Promise<string>) | null;
  handlers: () => {
    open(event: unknown): void;
    message(event: { id: string; data: string }): void;
    close(event: { id: string; reason: string | null }): void;
  };
}

vi.mock('../platform/native', () => {
  let handlers: unknown = null;
  const fake = {
    calls: [] as string[],
    found: [] as unknown[],
    sent: [] as { id: string; data: string }[],
    connect: null as ((address: string) => Promise<string>) | null,
    handlers: () => handlers,
    onLan: async (given: unknown) => {
      handlers = given;
      return () => undefined;
    },
    lanBrowse: async () => fake.found,
    lanConnect: (address: string, _port: number, _fp: string, token: unknown, hello: unknown) => {
      // Nothing is said on a connection before it is chosen (M3.5).
      if (token !== null || hello !== null) fake.calls.push('said too early');
      // One call for each computer tried, whichever of its addresses; `connect` sees each.
      if (fake.connect) {
        if (!fake.calls.includes('connect')) fake.calls.push('connect');
        return fake.connect(address);
      }
      if (address !== '192.168.1.20') return Promise.reject(new Error('unreachable'));
      fake.calls.push('connect');
      return Promise.resolve('c1');
    },
    lanDisconnect: async (id: string) => {
      fake.calls.push(`disconnect ${id}`);
    },
    lanSend: async (id: string, data: string) => void fake.sent.push({ id, data }),
    lanServe: async () => undefined,
    lanStopServing: async () => undefined,
    lanAdvertise: async () => undefined,
    lanDrop: async () => undefined,
  };
  return { native: fake };
});

const known: KnownPeer[] = [
  {
    deviceId: 'A',
    name: 'Projector',
    fingerprint: 'aa:bb',
    addresses: ['192.168.1.10'],
    port: 47311,
  },
  {
    deviceId: 'B',
    name: 'Streaming',
    fingerprint: 'cc:dd',
    addresses: ['192.168.1.11'],
    port: 47311,
  },
];
const found = (deviceId: string, fingerprint: string, addresses = ['192.168.1.20']) => ({
  deviceId,
  name: deviceId,
  fingerprint,
  addresses,
  port: 47311,
});

describe('choosing the coordinator on the LAN (D14, D19, D20)', () => {
  it('takes the device the relay names, when its fingerprint is the one the server gave', () => {
    const chosen = chooseCoordinator([found('B', 'CC:DD'), found('A', 'AA:BB')], known, 'A');
    // Every address it advertises, then those the server knew.
    expect(chosen).toMatchObject({
      deviceId: 'A',
      addresses: ['192.168.1.20', '192.168.1.10'],
    });
  });

  it('refuses a device announcing a fingerprint nobody vouched for', () => {
    expect(chooseCoordinator([found('A', '11:22')], known, 'A')).toBeNull();
    expect(chooseCoordinator([found('X', 'aa:bb')], known, null)).toBeNull();
  });

  it('accepts any trusted coordinator when the server cannot say who it is', () => {
    expect(chooseCoordinator([found('B', 'cc:dd')], known, null)?.deviceId).toBe('B');
  });

  it('falls back to the address the server knew when mDNS gives none', () => {
    expect(chooseCoordinator([found('A', 'aa:bb', [])], known, 'A')?.addresses).toEqual([
      '192.168.1.10',
    ]);
  });
});

describe('following the coordinator on the LAN (D14, D21)', () => {
  const fake = native as unknown as FakeNative;
  const flush = () => new Promise((done) => setTimeout(done, 5));
  const ready = (coordinatorId: string): RelayToDesktop => ({
    type: 'ready',
    workspaceId: 'ws',
    deviceId: 'me',
    coordinator: false,
    coordinatorName: coordinatorId,
    coordinatorId,
    peers: [],
  });

  function transport(coordinatorId: () => string | null, enabled: () => boolean = () => true) {
    const log: string[] = [];
    const unreachable: (string | null)[] = [];
    const lan = new LanTransport({
      workspaceId: () => 'ws',
      token: () => 'token',
      hello: () => ({
        type: 'hello',
        protocolVersion: PROTOCOL_VERSION,
        token: 'token',
        capabilities: {
          roles: ['coordinator'],
          appVersion: 'test',
          fonts: true,
          screens: true,
          media: true,
          transparency: true,
        },
      }),
      knownPeers: () => known,
      coordinatorId,
      enabled,
      unreachable: (name) => unreachable.push(name),
      events: {
        open: (kind) => log.push(`open ${kind}`),
        close: (kind) => log.push(`close ${kind}`),
        message: (kind, message) => log.push(`${kind} ${message.type}`),
      },
    });
    return { lan, log, unreachable };
  }

  it('drops its connection when the server names another coordinator, or this device', async () => {
    fake.calls.length = 0;
    fake.connect = null;
    fake.found = [found('A', 'aa:bb')];
    let coordinator: string | null = 'A';
    const { lan, log } = transport(() => coordinator);
    lan.start();
    await flush();
    expect(fake.calls).toEqual(['connect']);
    fake.handlers().message({ id: 'c1', data: JSON.stringify(ready('A')) });
    expect(log).toEqual(['open lan', 'lan ready']);
    expect(lan.open).toBe(true);

    // The server names the device this one is connected to, then nobody: nothing changes.
    lan.follow('A', false);
    coordinator = null;
    lan.follow(null, false);
    expect(fake.calls).toEqual(['connect']);
    expect(lan.open).toBe(true);

    // Another operator took over on the server: a connection to A would carry A's live
    // state here, and this device's commands to A, against the server's word.
    coordinator = 'B';
    lan.follow('B', false);
    expect(fake.calls).toEqual(['connect', 'disconnect c1']);
    expect(lan.open).toBe(false);
    expect(log.at(-1)).toBe('close lan');
    // Nothing more is heard from the dropped connection.
    fake.handlers().message({ id: 'c1', data: JSON.stringify(ready('A')) });
    expect(log.at(-1)).toBe('close lan');
    lan.close();

    // Becoming coordinator drops the connection too, whoever it is to.
    fake.calls.length = 0;
    const second = transport(() => 'A');
    second.lan.start();
    await flush();
    fake.handlers().message({ id: 'c1', data: JSON.stringify(ready('A')) });
    second.lan.follow('me', true);
    expect(fake.calls).toEqual(['connect', 'disconnect c1']);
    expect(second.log.at(-1)).toBe('close lan');
    second.lan.close();
  });

  it('says hello only on the connection it keeps', async () => {
    fake.calls.length = 0;
    fake.sent.length = 0;
    fake.found = [found('A', 'aa:bb', ['10.0.0.1', '192.168.1.20'])];
    fake.connect = (address) => Promise.resolve(`to ${address}`);
    const { lan, unreachable } = transport(() => 'A');
    lan.start();
    await flush();
    expect(fake.calls).toEqual([
      'connect',
      'disconnect to 192.168.1.20',
      'disconnect to 192.168.1.10',
    ]);
    expect(fake.sent.map(({ id }) => id)).toEqual(['to 10.0.0.1']);
    expect(JSON.parse(fake.sent[0]!.data)).toMatchObject({ type: 'hello', token: 'token' });
    expect(unreachable).toEqual([]);
    lan.close();
    fake.connect = null;
  });

  it('says when a trusted computer is found but cannot be reached, until that is over', async () => {
    fake.found = [found('A', 'aa:bb')];
    fake.connect = () => Promise.reject(new Error('timed out'));
    const { lan, unreachable } = transport(() => 'A');
    lan.start();
    await flush();
    expect(unreachable).toEqual(['A']);
    lan.lookNow();
    await flush();
    expect(unreachable).toEqual(['A']);
    // Its firewall lets this computer in now.
    fake.connect = null;
    lan.lookNow();
    await flush();
    expect(unreachable).toEqual(['A', null]);
    lan.close();

    // A device nobody vouched for is not said to be there.
    fake.found = [found('A', '99:99')];
    const other = transport(() => 'A');
    other.lan.start();
    await flush();
    expect(other.unreachable).toEqual([]);
    other.lan.close();
  });

  it('does not keep a connection that completed as this device became coordinator', async () => {
    fake.calls.length = 0;
    fake.found = [found('A', 'aa:bb')];
    let enabled = true;
    let complete: (id: string) => void = () => undefined;
    fake.connect = (address) =>
      address === '192.168.1.20'
        ? new Promise((resolve) => (complete = resolve))
        : Promise.reject(new Error('unreachable'));
    const { lan, log } = transport(
      () => 'A',
      () => enabled,
    );
    lan.start();
    await flush();
    expect(fake.calls).toEqual(['connect']);
    // Carry on here was chosen while the native core was still connecting.
    enabled = false;
    complete('c2');
    await flush();
    expect(fake.calls).toEqual(['connect', 'disconnect c2']);
    expect(log).toEqual([]);
    expect(lan.open).toBe(false);
    lan.close();
    fake.connect = null;
  });
});

describe('reaching a computer at any of its addresses (native apps M3.5)', () => {
  it('keeps the first that answers and closes the others', async () => {
    const opens = new Map<string, (connection: string) => void>();
    const discarded: string[] = [];
    const result = firstToOpen(
      ['a', 'b', 'c'],
      (address) =>
        address === 'a'
          ? Promise.reject(new Error('refused'))
          : new Promise((resolve) => opens.set(address, resolve)),
      (connection) => discarded.push(connection),
    );
    expect([...opens.keys()]).toEqual(['b', 'c']);
    opens.get('c')!('via c');
    expect(await result).toBe('via c');
    opens.get('b')!('via b');
    await Promise.resolve();
    expect(discarded).toEqual(['via b']);
  });

  it('gives up when none answers, or none in time', async () => {
    const refuse = () => Promise.reject(new Error('refused'));
    expect(await firstToOpen(['a', 'b'], refuse, () => undefined)).toBeNull();
    expect(await firstToOpen([], refuse, () => undefined)).toBeNull();
    const discarded: string[] = [];
    let late: (connection: string) => void = () => undefined;
    const hanging = firstToOpen(
      ['a'],
      () => new Promise((resolve) => (late = resolve)),
      (connection) => discarded.push(connection),
      5,
    );
    expect(await hanging).toBeNull();
    late('late');
    await Promise.resolve();
    expect(discarded).toEqual(['late']);
  });
});

describe('OBS messages on the venue network (OBS plan M2.7)', () => {
  const fake = native as unknown as FakeNative;
  const capabilities = {
    roles: ['coordinator' as const],
    appVersion: 'test',
    fonts: true,
    screens: true,
    media: true,
    transparency: true,
    obs: true,
  };

  it('carries them between the coordinator and a follower on the LAN unchanged', async () => {
    const heard: RelayToDesktop[] = [];
    const host = new LanHost({
      workspaceId: () => 'ws',
      deviceId: () => 'A',
      deviceName: () => 'Projector',
      hello: () => ({ type: 'hello', protocolVersion: PROTOCOL_VERSION, token: '', capabilities }),
      onMessage: (message) => heard.push(message),
    });
    await host.start();
    await host.setCoordinating(true);
    fake.handlers().open({
      kind: 'desktop',
      id: 'x1',
      deviceId: 'S',
      name: 'Streaming',
      hello: { protocolVersion: PROTOCOL_VERSION, capabilities, role: 'viewer' },
    });
    expect(host.peers.find((peer) => peer.deviceId === 'S')?.capabilities?.obs).toBe(true);

    const idle = { active: false, phase: null, durationMs: null, paused: false };
    const state = {
      ownerId: 'S',
      ownerName: 'Streaming',
      activatedAt: '2026-11-08T09:00:00.000Z',
      revision: 1,
      active: true,
      status: 'connected',
      scenes: ['Lyrics'],
      currentScene: 'Lyrics',
      favourites: ['Lyrics', null],
      stream: idle,
      record: idle,
      virtualCam: idle,
    };
    fake.handlers().message({
      id: 'x1',
      data: JSON.stringify({ type: 'toCoordinator', data: { type: 'obsState', state } }),
    });
    expect(heard.at(-1)).toEqual({ type: 'peer', from: 'S', data: { type: 'obsState', state } });

    const image = { type: 'obsSnapshot', image: 'data:image/webp;base64,UklGRoY=', takenAt: 't' };
    host.send({ type: 'toFollower', to: 'S', data: image as never });
    await new Promise((done) => setTimeout(done, 5));
    expect(JSON.parse(fake.sent.at(-1)!.data)).toEqual({ type: 'peer', from: 'A', data: image });
    expect(fake.sent.at(-1)!.id).toBe('x1');
    host.stop();
  });
});
