import {
  PROTOCOL_VERSION,
  type CoordinatorToFollower,
  type DesktopToRelay,
  type FollowerToCoordinator,
  type HostToRemote,
  type LivePresence,
  type LiveSnapshot,
  type RelayToDesktop,
  type RelayToOutput,
} from '@worship-q/protocol';
import { createLiveState } from '@worship-q/live-state';
import { RemoteHost } from '@worship-q/remote';
import { Session } from '@worship-q/session';
import { createTestStore } from '@worship-q/store/testing';
import { describe, expect, it, vi } from 'vitest';
import { openDatabase } from './db';
import { Instance } from './instance';
import { Relay, type RelayOptions, type Socket } from '@worship-q/relay';

class FakeSocket implements Socket {
  received: unknown[] = [];
  closed: number | null = null;
  send(data: string) {
    this.received.push(JSON.parse(data));
  }
  close(code?: number) {
    this.closed = code ?? 1000;
  }
  last<T>(): T {
    return this.received[this.received.length - 1] as T;
  }
  ofType<T extends { type: string }>(type: T['type']): T[] {
    return this.received.filter((m) => (m as T).type === type) as T[];
  }
}

const settle = () => new Promise((done) => setTimeout(done, 120));

const snapshot = (revision: number, coordinatorId: string): LiveSnapshot => ({
  revision,
  coordinatorId,
  state: createLiveState('rs1', '2026-10-11T09:00:00.000Z'),
  date: '2026-10-11',
  items: [],
  presented: null,
  devices: [],
});

async function setup(relayOptions?: RelayOptions) {
  const instance = new Instance(openDatabase(':memory:'));
  const { workspace, code } = instance.createWorkspace('North Branch');
  const relay = new Relay(instance, undefined, undefined, relayOptions);
  const { store, env } = await createTestStore();
  const { session } = await Session.open(store, { now: () => env.date() }, 'Europe/London');
  const song = await session.createSong({ title: 'Song', lyrics: 'one\ntwo\n\nthree' });
  await session.addSong(session.openDate, song.id);
  const host = new RemoteHost(session, () => 'North Branch');

  /** Connects a desktop the way the app does, wiring relay messages into the host. */
  function desktop(
    name: string,
    options: {
      token?: string;
      role?: 'operator' | 'viewer';
      withHost?: boolean;
      live?: LivePresence;
      /** Takes video items (protocol version 5). */
      videos?: boolean;
      /** Takes passage items (protocol version 6). */
      passages?: boolean;
      /** Takes live audio (protocol version 7). */
      audio?: boolean;
      /** Takes a phone's website by its address (protocol version 8). */
      websites?: boolean;
    } = {},
  ) {
    const token = options.token ?? instance.enroll(code, name)!.token;
    const socket = new FakeSocket();
    const handlers = relay.desktop(socket);
    const say = (message: DesktopToRelay) => handlers.message(JSON.stringify(message));
    if (options.withHost !== false) {
      const original = socket.send.bind(socket);
      socket.send = (data: string) => {
        original(data);
        const message = JSON.parse(data) as RelayToDesktop;
        if (message.type === 'message') void host.message(message.from, message.data);
        if (message.type === 'left') host.left(message.from);
      };
      host.attach({
        send: (to, data) => say({ type: 'send', to, data }),
        drop: (to) => say({ type: 'drop', to }),
      });
    }
    say({
      type: 'hello',
      protocolVersion: PROTOCOL_VERSION,
      token,
      role: options.role,
      capabilities: {
        roles: ['coordinator'],
        appVersion: 'test',
        fonts: true,
        screens: true,
        media: true,
        transparency: true,
        ...(options.videos ? { videos: true } : {}),
        ...(options.passages ? { passages: true } : {}),
        ...(options.audio ? { audio: true } : {}),
        ...(options.websites ? { websites: true } : {}),
      },
      live: options.live,
    });
    const ready = socket.last<Extract<RelayToDesktop, { type: 'ready' }>>();
    return { socket, handlers, token, say, deviceId: ready.deviceId };
  }

  function phone(fields: Record<string, unknown>) {
    const socket = new FakeSocket();
    const handlers = relay.remote(socket);
    const say = (message: unknown) => handlers.message(JSON.stringify(message));
    say({
      type: 'hello',
      protocolVersion: PROTOCOL_VERSION,
      workspace: workspace.id,
      name: 'Phone',
      ...fields,
    });
    return { socket, handlers, say };
  }

  function output(token: string) {
    const socket = new FakeSocket();
    const handlers = relay.output(socket);
    const say = (message: unknown) => handlers.message(JSON.stringify(message));
    say({ type: 'hello', protocolVersion: PROTOCOL_VERSION, token });
    return { socket, handlers, say };
  }

  return { instance, relay, session, host, desktop, phone, output, workspace };
}

describe('remote control through the relay', () => {
  it('needs an operator’s approval before a phone can navigate', async () => {
    const { host, desktop, phone, session } = await setup();
    const first = desktop('Branch laptop');
    expect(first.socket.received[0]).toMatchObject({ type: 'ready', coordinator: true });

    const remote = phone({ invite: host.invite() });
    await settle();
    const pending = remote.socket.last<HostToRemote>();
    expect(pending).toMatchObject({ type: 'pending' });
    expect(host.pending[0]?.code).toBe((pending as { code: string }).code);

    // Commands before approval are ignored.
    remote.say({ type: 'command', id: 'c0', command: { type: 'next' } });
    await settle();
    expect(session.live?.presented).toBeNull();

    await host.approve(host.pending[0]!.connection);
    await settle();
    const approved = remote.socket.received.find(
      (m) => (m as HostToRemote).type === 'approved',
    ) as { grant: string };
    expect(approved.grant).toContain('.');
    const view = remote.socket.last<Extract<HostToRemote, { type: 'view' }>>();
    expect(view.view.items[0]?.pieces.map((p) => [p.lines, p.block])).toEqual([
      [['one', 'two'], 0],
      [['three'], 1],
    ]);

    remote.say({ type: 'command', id: 'c1', command: { type: 'next' } });
    // Sent twice after a reconnection, it is applied once.
    remote.say({ type: 'command', id: 'c1', command: { type: 'next' } });
    await settle();
    expect(session.live?.presented?.pieceId).toBe(view.view.items[0]!.pieces[0]!.id);
    expect(remote.socket.received).toContainEqual({ type: 'ack', id: 'c1', applied: true });
    const shown = remote.socket.last<Extract<HostToRemote, { type: 'view' }>>();
    expect(shown.view.presented?.pieceId).toBe(view.view.items[0]!.pieces[0]!.id);

    // The grant lets the phone back in without another approval, until it is revoked.
    const again = phone({ grant: approved.grant });
    await settle();
    expect(again.socket.received).toContainEqual({ type: 'approved', grant: approved.grant });
    await host.disconnectAll();
    const third = phone({ grant: approved.grant });
    await settle();
    expect(third.socket.last()).toEqual({ type: 'denied', reason: 'revoked' });
  });

  it('turns away a phone without a valid invitation', async () => {
    const { desktop, phone } = await setup();
    desktop('Branch laptop');
    const remote = phone({ invite: 'made-up' });
    await settle();
    expect(remote.socket.last()).toEqual({ type: 'denied', reason: 'invalid-invite' });
  });

  it('keeps one coordinator until another device takes over', async () => {
    const { desktop, phone, host } = await setup();
    const first = desktop('Branch laptop');
    const second = desktop('Home laptop');
    expect(second.socket.last()).toMatchObject({
      type: 'ready',
      coordinator: false,
      coordinatorName: 'Branch laptop',
      coordinatorId: first.deviceId,
    });
    second.say({ type: 'claim' });
    expect(first.socket.last()).toMatchObject({ type: 'ready', coordinator: false });
    expect(second.socket.last()).toMatchObject({ type: 'ready', coordinator: true });

    second.handlers.close();
    first.handlers.close();
    const remote = phone({ invite: host.invite() });
    await settle();
    expect(remote.socket.last()).toEqual({ type: 'unavailable', reason: 'presentation-offline' });
  });

  it('refuses claims where it is told to, as the room a coordinator serves on the LAN', async () => {
    const { desktop } = await setup({ claims: false });
    const first = desktop('Branch laptop');
    const second = desktop('Home laptop');
    const before = second.socket.received.length;
    second.say({ type: 'claim' });
    expect(second.socket.received.length).toBe(before);
    expect(second.socket.last()).toMatchObject({ type: 'ready', coordinator: false });
    expect(first.socket.last()).toMatchObject({
      type: 'ready',
      coordinator: true,
      coordinatorId: first.deviceId,
    });
  });

  describe('after an outage (D14)', () => {
    type Ready = Extract<RelayToDesktop, { type: 'ready' }>;
    const EARLY = '2026-10-11T08:00:00.000Z';
    const LATE = '2026-10-11T09:00:00.000Z';
    const presenting = (startedAt: string, updatedAt = startedAt): LivePresence => ({
      kind: 'coordinating',
      startedAt,
      updatedAt,
    });
    const following = (deviceId: string, name = 'Projector'): LivePresence => ({
      kind: 'following',
      deviceId,
      name,
      startedAt: EARLY,
      updatedAt: EARLY,
    });

    it('keeps the role for the presenter its followers still reach on the LAN', async () => {
      const { desktop } = await setup();
      const projector = desktop('Projector', { withHost: false });
      const projectorToken = projector.token;
      projector.handlers.close();

      // The follower comes back first, still following the projector over the LAN.
      const follower = desktop('Streaming', {
        withHost: false,
        live: {
          kind: 'following',
          deviceId: projector.deviceId,
          name: 'Projector',
          startedAt: EARLY,
          updatedAt: EARLY,
        },
      });
      expect(follower.socket.last()).toMatchObject({
        type: 'ready',
        coordinator: false,
        coordinatorId: projector.deviceId,
        coordinatorName: 'Projector',
      });
      // Another computer opening now does not take the role either.
      const office = desktop('Office', { withHost: false });
      expect(office.socket.last()).toMatchObject({
        coordinator: false,
        coordinatorName: 'Projector',
      });

      const back = desktop('Projector', {
        token: projectorToken,
        withHost: false,
        live: presenting(EARLY),
      });
      expect(back.socket.last()).toMatchObject({ type: 'ready', coordinator: true });
      expect(follower.socket.last()).toMatchObject({
        coordinator: false,
        coordinatorName: 'Projector',
      });

      // An operator can still take over by hand while waiting.
      back.handlers.close();
      office.say({ type: 'claim' });
      expect(office.socket.last()).toMatchObject({ coordinator: true });
    });

    it('lets the first operator take the role once nobody follows the awaited presenter', async () => {
      const { desktop } = await setup();
      const projector = desktop('Projector', { withHost: false });
      projector.handlers.close();
      const follower = desktop('Streaming', {
        withHost: false,
        live: {
          kind: 'following',
          deviceId: projector.deviceId,
          name: 'Projector',
          startedAt: EARLY,
          updatedAt: EARLY,
        },
      });
      follower.handlers.close();
      const office = desktop('Office', { withHost: false });
      expect(office.socket.last()).toMatchObject({ coordinator: true });
    });

    it('keeps the older of two live states presented apart, whichever returns first', async () => {
      for (const olderFirst of [true, false]) {
        const { desktop } = await setup();
        const connect = (name: string, startedAt: string) =>
          desktop(name, { withHost: false, live: presenting(startedAt) });
        const first = olderFirst ? connect('Older', EARLY) : connect('Newer', LATE);
        const second = olderFirst ? connect('Newer', LATE) : connect('Older', EARLY);
        const older = olderFirst ? first : second;
        const newer = olderFirst ? second : first;
        expect(older.socket.last<Ready>()).toMatchObject({ coordinator: true });
        expect(newer.socket.last<Ready>()).toMatchObject({
          coordinator: false,
          coordinatorName: 'Older',
          // The newer live state is dropped, not handed over to be merged in.
          handover: false,
        });
      }
    });

    it('keeps the more recently changed copy of one live state, and the standing one on a tie', async () => {
      const { desktop } = await setup();
      const church = desktop('Church', { withHost: false, live: presenting(EARLY, LATE) });
      // A laptop that dropped off and presented alone for a moment, with nothing newer.
      const laptop = desktop('Laptop', { withHost: false, live: presenting(EARLY, EARLY) });
      expect(laptop.socket.last<Ready>()).toMatchObject({ coordinator: false, handover: false });
      const twin = desktop('Twin', { withHost: false, live: presenting(EARLY, LATE) });
      expect(twin.socket.last<Ready>()).toMatchObject({ coordinator: false, handover: false });
      expect(church.socket.last<Ready>()).toMatchObject({ coordinator: true });
      expect(church.socket.last<Ready>().handover).toBeUndefined();

      const later = '2026-10-11T10:00:00.000Z';
      const fresh = desktop('Fresh', { withHost: false, live: presenting(EARLY, later) });
      expect(fresh.socket.last<Ready>()).toMatchObject({ coordinator: true });
      expect(church.socket.last<Ready>()).toMatchObject({ coordinator: false, handover: false });
    });

    it('judges the coordinator by its latest snapshot', async () => {
      const { desktop } = await setup();
      const church = desktop('Church', { withHost: false });
      const latest = snapshot(5, church.deviceId);
      latest.state = { ...latest.state, startedAt: EARLY, updatedAt: LATE };
      church.say({ type: 'toFollower', data: { type: 'snapshot', snapshot: latest } });
      const stale = desktop('Laptop', { withHost: false, live: presenting(EARLY, EARLY) });
      expect(stale.socket.last<Ready>()).toMatchObject({ coordinator: false, handover: false });
      expect(church.socket.last<Ready>()).toMatchObject({ coordinator: true });
    });

    it('moves no role in the room a coordinator serves on the LAN', async () => {
      const { desktop } = await setup({ claims: false });
      const host = desktop('Projector', { withHost: false, live: presenting(LATE) });
      const older = desktop('Laptop', { withHost: false, live: presenting(EARLY) });
      expect(host.socket.last<Ready>()).toMatchObject({ coordinator: true });
      expect(older.socket.last<Ready>()).toMatchObject({ coordinator: false });
      expect(older.socket.last<Ready>().handover).toBeUndefined();
    });

    it('does not await a device that is connected here, whatever a stale hello says it follows', async () => {
      const { desktop } = await setup();
      const projector = desktop('Projector', { withHost: false });
      const laptop = desktop('Laptop', { withHost: false });
      projector.handlers.close();
      expect(laptop.socket.last<Ready>()).toMatchObject({
        coordinator: false,
        coordinatorId: null,
      });
      // Streaming last followed the laptop over the LAN; the laptop is here and not coordinator,
      // so it is not presenting. Awaiting it would name it coordinator to itself. Nobody is
      // seated by itself after a coordinator is lost (D18); an operator carries on by hand.
      const streaming = desktop('Streaming', {
        withHost: false,
        live: following(laptop.deviceId, 'Laptop'),
      });
      expect(streaming.socket.last<Ready>()).toMatchObject({
        coordinator: false,
        coordinatorId: null,
      });
      expect(laptop.socket.last<Ready>()).toMatchObject({
        coordinator: false,
        coordinatorId: null,
      });
      laptop.say({ type: 'claim' });
      expect(laptop.socket.last<Ready>()).toMatchObject({ coordinator: true });
      expect(streaming.socket.last<Ready>()).toMatchObject({ coordinatorId: laptop.deviceId });
    });

    it('keeps the role for a coordinator that drops from the server while followers reach it on the LAN', async () => {
      const { desktop, output, instance, workspace } = await setup();
      const projector = desktop('Projector', { withHost: false });
      const { token } = instance.createOutputLink(workspace.id, 'slideshow', 'Foyer');
      const page = output(token);
      const streaming = desktop('Streaming', { withHost: false });
      // Streaming found the projector on the LAN after connecting here, and says so.
      streaming.say({ type: 'presence', live: following(projector.deviceId) });
      const before = streaming.socket.received.length;

      // The projector's internet drops; the server loses it, but Streaming has not.
      projector.handlers.close();
      expect(streaming.socket.last<Ready>()).toMatchObject({
        coordinator: false,
        coordinatorId: projector.deviceId,
        coordinatorName: 'Projector',
      });
      expect(streaming.socket.received.length).toBe(before + 1);
      expect(page.socket.last()).toEqual({ type: 'waiting' });
      // A computer opening now follows too, rather than starting a second presentation.
      const office = desktop('Office', { withHost: false });
      expect(office.socket.last<Ready>()).toMatchObject({
        coordinator: false,
        coordinatorId: projector.deviceId,
      });
      // Saying so again changes nothing; a presence never seats anyone, not even its own.
      streaming.say({ type: 'presence', live: following(projector.deviceId) });
      office.say({ type: 'presence', live: presenting(EARLY) });
      expect(office.socket.last<Ready>()).toMatchObject({ coordinator: false });
      expect(streaming.socket.last<Ready>()).toMatchObject({ coordinatorId: projector.deviceId });

      // The projector's internet is back: it takes its role back from those awaiting it.
      const back = desktop('Projector', {
        token: projector.token,
        withHost: false,
        live: presenting(EARLY, LATE),
      });
      expect(back.socket.received[0]).toMatchObject({ type: 'ready', coordinator: true });
      expect(back.socket.last()).toMatchObject({ type: 'peer', data: { type: 'resync' } });
      expect(office.socket.last<Ready>()).toMatchObject({
        coordinator: false,
        coordinatorId: projector.deviceId,
      });
    });

    it('stops keeping the role once its followers lose the coordinator on the LAN too', async () => {
      const { desktop } = await setup();
      const projector = desktop('Projector', { withHost: false });
      const streaming = desktop('Streaming', { withHost: false });
      streaming.say({ type: 'presence', live: following(projector.deviceId) });
      projector.handlers.close();
      const office = desktop('Office', { withHost: false });
      expect(office.socket.last<Ready>()).toMatchObject({ coordinatorId: projector.deviceId });

      // Streaming's LAN connection to the projector ends: it follows nobody now.
      streaming.say({ type: 'presence', live: null });
      expect(streaming.socket.last<Ready>()).toMatchObject({ coordinatorId: null });
      expect(office.socket.last<Ready>()).toMatchObject({ coordinatorId: null });
      // Nobody is seated by itself (D18); Carry on here is on offer.
      office.say({ type: 'claim' });
      expect(office.socket.last<Ready>()).toMatchObject({ coordinator: true });
      expect(streaming.socket.last<Ready>()).toMatchObject({ coordinatorId: office.deviceId });
    });

    it('awaits another presenter once the first one’s followers are gone', async () => {
      const { desktop } = await setup();
      const connect = (name: string, follows: string) =>
        desktop(name, { withHost: false, live: following(follows, follows) });
      // Two LAN islands presented apart during the outage; their followers return first.
      const first = connect('Hall', 'projector-a');
      const second = connect('Vestry', 'laptop-b');
      expect(second.socket.last<Ready>()).toMatchObject({ coordinatorId: 'projector-a' });
      first.handlers.close();
      expect(second.socket.last<Ready>()).toMatchObject({
        coordinator: false,
        coordinatorId: 'laptop-b',
        coordinatorName: 'laptop-b',
      });
    });

    it('stops awaiting a presenter that comes back as a viewer (M3.2)', async () => {
      const { desktop } = await setup();
      const projector = desktop('Projector', { withHost: false });
      const token = projector.token;
      projector.handlers.close();
      const follower = desktop('Streaming', {
        withHost: false,
        live: following(projector.deviceId),
      });
      expect(follower.socket.last<Ready>()).toMatchObject({ coordinatorId: projector.deviceId });
      const viewer = desktop('Projector', {
        token,
        withHost: false,
        role: 'viewer',
        live: presenting(EARLY),
      });
      expect(viewer.socket.last<Ready>()).toMatchObject({
        coordinator: false,
        coordinatorId: null,
      });
      expect(follower.socket.last<Ready>()).toMatchObject({
        coordinator: false,
        coordinatorId: null,
      });
      const office = desktop('Office', { withHost: false });
      expect(office.socket.last<Ready>()).toMatchObject({ coordinator: true });
      expect(viewer.socket.last<Ready>()).toMatchObject({
        coordinator: false,
        coordinatorId: office.deviceId,
      });
    });

    it('forgets what a replaced connection said it was following', async () => {
      const { desktop } = await setup();
      const projector = desktop('Projector', { withHost: false });
      projector.handlers.close();
      const follower = desktop('Streaming', {
        withHost: false,
        live: following(projector.deviceId),
      });
      expect(follower.socket.last<Ready>()).toMatchObject({ coordinatorId: projector.deviceId });
      // The same computer connects again before its old connection timed out here, no longer
      // following anyone over the LAN: nobody vouches for the projector now.
      const again = desktop('Streaming', { token: follower.token, withHost: false });
      expect(follower.socket.closed).toBe(4002);
      expect(again.socket.last<Ready>()).toMatchObject({
        coordinator: true,
        coordinatorId: again.deviceId,
      });
    });
  });

  it('gives the role back to a coordinator that reconnects before its old connection ends', async () => {
    const { desktop, phone, host } = await setup();
    const asleep = desktop('Branch laptop');
    const awake = desktop('Branch laptop', { token: asleep.token });
    expect(awake.socket.last()).toMatchObject({ type: 'ready', coordinator: true });
    expect(asleep.socket.closed).toBe(4002);

    // The old connection times out later; phones still reach the new one.
    asleep.handlers.close();
    const remote = phone({ invite: host.invite() });
    await settle();
    expect(remote.socket.last()).toMatchObject({ type: 'pending' });
  });

  it('does not seat a coordinator that reconnects as a viewer before its old connection ends (M3.2)', async () => {
    const { desktop, output, instance, workspace } = await setup();
    const asleep = desktop('Projector PC', { withHost: false });
    const { token } = instance.createOutputLink(workspace.id, 'slideshow', 'Foyer');
    const page = output(token);
    // The app was reopened in viewer mode while the server still held the old connection.
    const viewer = desktop('Projector PC', {
      token: asleep.token,
      withHost: false,
      role: 'viewer',
    });
    expect(asleep.socket.closed).toBe(4002);
    expect(viewer.socket.last()).toMatchObject({
      type: 'ready',
      coordinator: false,
      coordinatorId: null,
    });
    expect(page.socket.last()).toEqual({ type: 'waiting' });
    const laptop = desktop('Laptop', { withHost: false });
    // Seated, and asked for the output page's snapshot straight away.
    expect(laptop.socket.received[0]).toMatchObject({ type: 'ready', coordinator: true });
    expect(laptop.socket.last()).toMatchObject({ type: 'peer', data: { type: 'resync' } });
    const seated = laptop.socket.received[0] as Extract<RelayToDesktop, { type: 'ready' }>;
    expect(viewer.socket.last()).toMatchObject({
      coordinator: false,
      coordinatorId: seated.deviceId,
    });
  });

  it('answers pings from desktops and phones', async () => {
    const { desktop, phone } = await setup();
    const laptop = desktop('Branch laptop');
    laptop.say({ type: 'ping' });
    expect(laptop.socket.last()).toEqual({ type: 'pong' });
    const remote = phone({ invite: 'made-up' });
    remote.say({ type: 'ping' });
    expect(remote.socket.last()).toEqual({ type: 'pong' });
  });

  it('tells an outdated phone to update', async () => {
    const { phone, desktop } = await setup();
    desktop('Branch laptop');
    const remote = phone({ protocolVersion: 999 });
    expect(remote.socket.last()).toEqual({ type: 'update-needed' });
  });

  it('tells a version 1 desktop to update (M1.1)', async () => {
    const { relay } = await setup();
    const socket = new FakeSocket();
    relay.desktop(socket).message(
      JSON.stringify({
        type: 'hello',
        protocolVersion: 1,
        token: 'anything',
        capabilities: { roles: [], appVersion: '0.4.0' },
      }),
    );
    expect(socket.last()).toEqual({ type: 'update-needed' });
    expect(socket.closed).toBe(4000);
  });

  it('rejects a desktop without a valid token', async () => {
    const { relay } = await setup();
    const socket = new FakeSocket();
    relay.desktop(socket).message(
      JSON.stringify({
        type: 'hello',
        protocolVersion: PROTOCOL_VERSION,
        token: 'nope',
        capabilities: { roles: [], appVersion: 'x' },
      }),
    );
    expect(socket.last()).toEqual({ type: 'rejected', reason: 'unauthorized' });
    expect(socket.closed).toBe(4001);
  });
});

describe('one live state across desktops (M1.7)', () => {
  const command = (id: string): FollowerToCoordinator => ({
    type: 'command',
    id,
    origin: { kind: 'operator', deviceId: 'B', name: 'Streaming' },
    command: { type: 'next' },
  });

  it('carries a follower’s commands to the coordinator and its snapshots back', async () => {
    const { desktop } = await setup();
    const a = desktop('Projector', { withHost: false });
    const b = desktop('Streaming', { withHost: false });
    expect(b.socket.last()).toMatchObject({ type: 'ready', coordinator: false });

    b.say({ type: 'toCoordinator', data: command('c1') });
    expect(a.socket.last()).toEqual({ type: 'peer', from: b.deviceId, data: command('c1') });

    const data: CoordinatorToFollower = { type: 'snapshot', snapshot: snapshot(1, a.deviceId) };
    a.say({ type: 'toFollower', data });
    expect(b.socket.last()).toEqual({ type: 'peer', from: a.deviceId, data });
    // The coordinator does not receive its own broadcast.
    expect(a.socket.ofType<RelayToDesktop>('peer')).toHaveLength(1);

    // Answers go to the one follower that asked.
    a.say({ type: 'toFollower', to: b.deviceId, data: { type: 'ack', id: 'c1', applied: true } });
    expect(b.socket.last()).toMatchObject({ type: 'peer', data: { type: 'ack', id: 'c1' } });
  });

  it('drops a malformed snapshot and says why, rather than passing it on', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { desktop } = await setup();
      const a = desktop('Projector', { withHost: false });
      const b = desktop('Streaming', { withHost: false });
      const before = b.socket.received.length;
      // A device with no id, as LAN connections arrived before the native event was fixed.
      const bad = snapshot(1, a.deviceId) as unknown as { devices: unknown[] };
      bad.devices = [{ name: 'Ren Win', role: 'operator', connection: 'lan', lastSeenAt: 'now' }];
      a.say({ type: 'toFollower', data: { type: 'snapshot', snapshot: bad } } as never);
      expect(b.socket.received).toHaveLength(before);
      expect(warn).toHaveBeenCalledWith(
        'Refused a malformed message from the coordinator',
        expect.objectContaining({ from: a.deviceId }),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('only the coordinator may send snapshots, and only followers commands', async () => {
    const { desktop } = await setup();
    const a = desktop('Projector', { withHost: false });
    const b = desktop('Streaming', { withHost: false });
    const before = [a.socket.received.length, b.socket.received.length];
    b.say({ type: 'toFollower', data: { type: 'snapshot', snapshot: snapshot(1, b.deviceId) } });
    a.say({ type: 'toCoordinator', data: command('x') });
    expect([a.socket.received.length, b.socket.received.length]).toEqual(before);
  });

  it('lets a desktop joining later ask the coordinator for the full snapshot', async () => {
    const { desktop } = await setup();
    const a = desktop('Projector', { withHost: false });
    desktop('Streaming', { withHost: false });
    const c = desktop('Third', { withHost: false });
    c.say({ type: 'toCoordinator', data: { type: 'resync', have: 0 } });
    expect(a.socket.last()).toEqual({
      type: 'peer',
      from: c.deviceId,
      data: { type: 'resync', have: 0 },
    });
    a.say({
      type: 'toFollower',
      to: c.deviceId,
      data: { type: 'snapshot', snapshot: snapshot(7, a.deviceId) },
    });
    expect(c.socket.last()).toMatchObject({ type: 'peer', data: { snapshot: { revision: 7 } } });
  });

  it('names every connected desktop to each of them', async () => {
    const { desktop } = await setup();
    const a = desktop('Projector', { withHost: false });
    const b = desktop('Streaming', { withHost: false, role: 'viewer' });
    const ready = b.socket.last<Extract<RelayToDesktop, { type: 'ready' }>>();
    expect(ready.peers.map((p) => [p.name, p.role])).toEqual([
      ['Projector', 'operator'],
      ['Streaming', 'viewer'],
    ]);
    b.handlers.close();
    const after = a.socket.last<Extract<RelayToDesktop, { type: 'ready' }>>();
    expect(after.peers.map((p) => p.name)).toEqual(['Projector']);
  });

  it('a viewer never becomes coordinator (M3.2)', async () => {
    const { desktop } = await setup();
    const viewer = desktop('Projector PC', { withHost: false, role: 'viewer' });
    expect(viewer.socket.last()).toMatchObject({
      type: 'ready',
      coordinator: false,
      coordinatorId: null,
    });
    viewer.say({ type: 'claim' });
    expect(viewer.socket.last()).toMatchObject({ type: 'ready', coordinator: false });
    const operator = desktop('Laptop', { withHost: false });
    expect(operator.socket.last()).toMatchObject({ type: 'ready', coordinator: true });
    operator.handlers.close();
    expect(viewer.socket.last()).toMatchObject({
      type: 'ready',
      coordinator: false,
      coordinatorId: null,
    });
  });
});

describe('OBS control through the relay (OBS plan M2.5)', () => {
  const idle = { active: false, phase: null, durationMs: null, paused: false };
  const obsState = (ownerId: string) => ({
    ownerId,
    ownerName: 'Streaming',
    activatedAt: '2026-11-08T09:00:00.000Z',
    revision: 1,
    active: true,
    status: 'connected' as const,
    scenes: ['Lyrics', 'Camera'],
    currentScene: 'Lyrics',
    favourites: ['Lyrics', 'Camera'] as [string, string],
    stream: idle,
    record: idle,
    virtualCam: idle,
  });

  it('carries the OBS computer’s state to the coordinator, a viewer’s included', async () => {
    const { desktop } = await setup();
    const a = desktop('Projector', { withHost: false });
    const streaming = desktop('Streaming', { withHost: false, role: 'viewer' });
    const data: FollowerToCoordinator = { type: 'obsState', state: obsState(streaming.deviceId) };
    streaming.say({ type: 'toCoordinator', data });
    expect(a.socket.last()).toEqual({ type: 'peer', from: streaming.deviceId, data });
  });

  it('delivers OBS messages addressed to one device to that device only', async () => {
    const { desktop } = await setup();
    const a = desktop('Projector', { withHost: false });
    const b = desktop('Laptop', { withHost: false });
    const c = desktop('Old desktop', { withHost: false });
    const before = c.socket.received.length;
    const image: CoordinatorToFollower = {
      type: 'obsSnapshot',
      image: 'data:image/webp;base64,UklGRoY=',
      takenAt: '2026-11-08T09:00:01.000Z',
    };
    a.say({ type: 'toFollower', to: b.deviceId, data: image });
    expect(b.socket.last()).toEqual({ type: 'peer', from: a.deviceId, data: image });
    expect(c.socket.received).toHaveLength(before);
    a.say({
      type: 'toFollower',
      to: b.deviceId,
      data: { type: 'obsCommand', id: 'o1', command: { type: 'setScene', scene: 'Camera' } },
    });
    expect(b.socket.last()).toMatchObject({ data: { type: 'obsCommand', id: 'o1' } });
  });

  it('keeps OBS messages from browser output pages, which only ever see snapshots', async () => {
    const { desktop, instance, workspace, output } = await setup();
    const a = desktop('Projector', { withHost: false });
    const link = instance.createOutputLink(workspace.id, 'slideshow', 'Foyer');
    const page = output(link.token);
    const before = page.socket.received.length;
    a.say({ type: 'toFollower', data: { type: 'obsState', state: obsState(a.deviceId) } });
    expect(page.socket.received).toHaveLength(before);
  });

  it('refuses a malformed OBS message and says why', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { desktop } = await setup();
      const a = desktop('Projector', { withHost: false });
      const b = desktop('Laptop', { withHost: false });
      const before = a.socket.received.length;
      b.say({
        type: 'toCoordinator',
        data: { type: 'obsSnapshot', image: 'javascript:alert(1)', takenAt: 't' },
      } as never);
      expect(a.socket.received).toHaveLength(before);
      expect(warn).toHaveBeenCalledWith(
        'Refused a malformed message to the coordinator',
        expect.objectContaining({ from: b.deviceId }),
      );
    } finally {
      warn.mockRestore();
    }
  });
});

describe('live audio through the relay (live audio M1.7, M5.6)', () => {
  const audioState = (ownerId: string) => ({
    ownerId,
    ownerName: 'Sound desk',
    activatedAt: '2026-11-13T09:00:00.000Z',
    revision: 1,
    active: true,
    status: 'live' as const,
    inputName: null,
    listeners: 0,
  });

  it('carries the broadcaster’s audio state to the coordinator', async () => {
    const { desktop } = await setup();
    const a = desktop('Projector', { withHost: false, audio: true });
    const b = desktop('Sound desk', { withHost: false, audio: true, role: 'viewer' });
    const data: FollowerToCoordinator = { type: 'audioState', state: audioState(b.deviceId) };
    b.say({ type: 'toCoordinator', data });
    expect(a.socket.last()).toEqual({ type: 'peer', from: b.deviceId, data });
  });

  it('carries a signal between two followers through the coordinator to its addressee only', async () => {
    const { desktop } = await setup();
    const a = desktop('Projector', { withHost: false, audio: true });
    const b = desktop('Sound desk', { withHost: false, audio: true });
    const c = desktop('Booth', { withHost: false, audio: true });
    const d = desktop('Laptop', { withHost: false, audio: true });
    const up: FollowerToCoordinator = {
      type: 'audioSignal',
      to: b.deviceId,
      signal: { kind: 'listen', session: 's1' },
    };
    c.say({ type: 'toCoordinator', data: up });
    expect(a.socket.last()).toEqual({ type: 'peer', from: c.deviceId, data: up });
    // The coordinator passes it on to the broadcaster alone.
    const before = d.socket.received.length;
    const down: CoordinatorToFollower = {
      type: 'audioSignal',
      from: c.deviceId,
      listener: { kind: 'desktop', deviceId: c.deviceId, name: 'Booth' },
      signal: { kind: 'listen', session: 's1' },
    };
    a.say({ type: 'toFollower', to: b.deviceId, data: down });
    expect(b.socket.last()).toEqual({ type: 'peer', from: a.deviceId, data: down });
    expect(d.socket.received).toHaveLength(before);
  });

  it('refuses a 17 KB description, keeps the socket open, and passes the next one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { desktop } = await setup();
      const a = desktop('Projector', { withHost: false, audio: true });
      const b = desktop('Sound desk', { withHost: false, audio: true });
      const before = a.socket.received.length;
      const offer = (sdp: string) =>
        ({
          type: 'toCoordinator',
          data: {
            type: 'audioSignal',
            to: a.deviceId,
            signal: { kind: 'offer', session: 's', sdp },
          },
        }) as DesktopToRelay;
      b.say(offer('x'.repeat(17 * 1024)));
      expect(a.socket.received).toHaveLength(before);
      expect(b.socket.closed).toBeNull();
      b.say(offer('v=0'));
      expect(a.socket.received).toHaveLength(before + 1);
    } finally {
      warn.mockRestore();
    }
  });

  it('hands an administrator’s signal to the broadcaster only, and its answer to the server', async () => {
    const answers: unknown[] = [];
    const { desktop, relay, workspace } = await setup({
      adminAudio: (workspaceId, deviceId, signal) =>
        answers.push({ workspaceId, deviceId, signal }),
    });
    const a = desktop('Projector', { withHost: false, audio: true });
    const b = desktop('Sound desk', { withHost: false, audio: true });
    const before = a.socket.received.length;
    expect(
      relay.adminAudioSignal(workspace.id, b.deviceId, 'Pastor', {
        kind: 'listen',
        session: 'adm-1',
      }),
    ).toBe(true);
    expect(b.socket.last()).toEqual({
      type: 'adminAudioSignal',
      name: 'Pastor',
      signal: { kind: 'listen', session: 'adm-1' },
    });
    expect(a.socket.received).toHaveLength(before);
    // With the listener the server names for the administrator's page (A20).
    relay.adminAudioSignal(
      workspace.id,
      b.deviceId,
      'Pastor',
      { kind: 'listen', session: 'adm-2' },
      'pastor:page-1',
    );
    expect(b.socket.last()).toEqual({
      type: 'adminAudioSignal',
      name: 'Pastor',
      signal: { kind: 'listen', session: 'adm-2' },
      listener: 'pastor:page-1',
    });
    b.say({ type: 'adminAudioSignal', signal: { kind: 'offer', session: 'adm-1', sdp: 'v=0' } });
    expect(answers).toEqual([
      {
        workspaceId: workspace.id,
        deviceId: b.deviceId,
        signal: { kind: 'offer', session: 'adm-1', sdp: 'v=0' },
      },
    ]);
  });

  it('tells the server at once when the broadcaster is not connected, or takes no audio', async () => {
    const { desktop, relay, workspace } = await setup();
    const old = desktop('Old desktop', { withHost: false });
    expect(
      relay.adminAudioSignal(workspace.id, old.deviceId, 'x', { kind: 'listen', session: 's' }),
    ).toBe(false);
    expect(
      relay.adminAudioSignal(workspace.id, 'nobody', 'x', { kind: 'listen', session: 's' }),
    ).toBe(false);
  });
});

describe('video items through the relay (media uploads U20, U21)', () => {
  const withVideo = (revision: number, coordinatorId: string): LiveSnapshot => {
    const item = {
      itemId: 'i1',
      songId: 's1',
      title: 'Welcome',
      removed: false,
      kind: 'video' as const,
      pieces: [
        {
          id: 'video',
          lines: ['1:30'],
          block: 0,
          textless: true,
          video: {
            file: 'video-0f8fad5b-d9cb-469f-a165-70867728950e.mp4',
            durationSeconds: 90,
            width: 1920,
            height: 1080,
            autoplay: false,
          },
        },
      ],
    };
    return {
      ...snapshot(revision, coordinatorId),
      items: [item],
      presented: {
        itemId: 'i1',
        pieceId: 'video',
        songId: 's1',
        title: 'Welcome',
        kind: 'video',
        pieces: item.pieces,
        background: null,
        websiteUrl: null,
        previous: false,
      },
    };
  };

  it('passes video items to desktops that take them, and as empty decks to older ones', async () => {
    const { desktop, instance, workspace, output } = await setup();
    const a = desktop('Projector', { withHost: false, videos: true });
    const b = desktop('New laptop', { withHost: false, videos: true });
    const c = desktop('Old laptop', { withHost: false });
    const link = instance.createOutputLink(workspace.id, 'slideshow', 'Foyer');
    const page = output(link.token);
    const data: CoordinatorToFollower = { type: 'snapshot', snapshot: withVideo(1, a.deviceId) };
    a.say({ type: 'toFollower', data });
    expect(b.socket.last()).toEqual({ type: 'peer', from: a.deviceId, data });
    const old = c.socket.last<{ data: { snapshot: LiveSnapshot } }>().data.snapshot;
    expect(old.items[0]).toMatchObject({ kind: 'deck', pieces: [], title: 'Welcome' });
    expect(old.presented).toMatchObject({ kind: 'deck', pieces: [] });
    // Browser output pages come from this server, so they take them.
    expect(page.socket.last<{ snapshot: LiveSnapshot }>().snapshot.items[0]!.kind).toBe('video');
  });
});

describe('passage items through the relay (Bible passages P3.5)', () => {
  const withPassage = (revision: number, coordinatorId: string): LiveSnapshot => {
    const columns = [
      {
        version: 'NIVUK',
        credit: 'NIVUK',
        units: [{ label: '16', lines: [{ text: 'For God', indent: 0 }] }],
      },
    ];
    const item = {
      itemId: 'i1',
      songId: 's1',
      title: 'John 3:16',
      removed: false,
      kind: 'passage' as const,
      badge: 'bible' as const,
      pieces: [{ id: 'v3:16', lines: ['16 For God'], block: 0, passage: { columns } }],
    };
    return {
      ...snapshot(revision, coordinatorId),
      items: [item],
      presented: {
        itemId: 'i1',
        pieceId: 'v3:16',
        songId: 's1',
        title: 'John 3:16',
        kind: 'passage',
        pieces: item.pieces,
        background: null,
        websiteUrl: null,
        previous: false,
      },
    };
  };

  const passage = {
    reference: 'JHN.3.16',
    texts: [
      {
        version: 'NIVUK',
        credit: 'NIVUK',
        provider: 'youversion',
        copyright: '',
        units: [{ chapter: 3, verses: [16], label: '16', lines: [{ text: 'For God', indent: 0 }] }],
        fumsToken: null,
      },
    ],
  };

  it('forwards a phone’s passage and Bible requests to a desktop that takes them (P7.2)', async () => {
    const { desktop, phone } = await setup();
    const a = desktop('Projector', { withHost: false, videos: true, passages: true });
    const remote = phone({ invite: `${a.deviceId}.secret` });
    remote.say({
      type: 'command',
      id: 'c1',
      command: { type: 'addPassage', passage, present: true },
    });
    expect(a.socket.last()).toMatchObject({
      type: 'message',
      data: { type: 'command', id: 'c1', command: { type: 'addPassage', present: true } },
    });
    remote.say({ type: 'bibleToc', id: 't1', version: 'NIVUK' });
    expect(a.socket.last()).toMatchObject({
      type: 'message',
      data: { type: 'bibleToc', id: 't1' },
    });
    expect(remote.socket.received).toEqual([]);
  });

  it('refuses a phone’s passage, and answers its Bible requests as offline, for a desktop below protocol 6', async () => {
    const { desktop, phone } = await setup();
    const a = desktop('Version 5 laptop', { withHost: false, videos: true });
    const remote = phone({ invite: `${a.deviceId}.secret` });
    const before = a.socket.received.length;
    remote.say({ type: 'command', id: 'c1', command: { type: 'addPassage', passage } });
    expect(remote.socket.last()).toEqual({ type: 'ack', id: 'c1', applied: false });
    remote.say({ type: 'biblePassage', id: 'p1', reference: 'JHN.3.16', versions: ['NIVUK'] });
    expect(remote.socket.last()).toEqual({
      type: 'biblePassage',
      id: 'p1',
      passage: null,
      error: 'offline',
    });
    expect(a.socket.received.length).toBe(before);
    // Its other commands still go through.
    remote.say({ type: 'command', id: 'c2', command: { type: 'next' } });
    expect(a.socket.last()).toMatchObject({ type: 'message', data: { id: 'c2' } });
  });

  it('refuses a follower’s passage for a coordinator below protocol 6', async () => {
    const { desktop } = await setup();
    const a = desktop('Version 5 coordinator', { withHost: false, videos: true });
    const b = desktop('New laptop', { withHost: false, videos: true, passages: true });
    const command = {
      type: 'command',
      id: 'c1',
      origin: { kind: 'operator', deviceId: b.deviceId, name: 'New laptop' },
      command: { type: 'addPassage', passage },
    } as unknown as FollowerToCoordinator;
    const before = a.socket.received.length;
    b.say({ type: 'toCoordinator', data: command });
    expect(a.socket.received.length).toBe(before);
    expect(b.socket.last()).toEqual({
      type: 'peer',
      from: a.deviceId,
      data: { type: 'ack', id: 'c1', applied: false },
    });
  });

  it('passes a phone’s website to a desktop that takes them, and refuses it below protocol 8', async () => {
    const { desktop, phone } = await setup();
    const a = desktop('New laptop', {
      withHost: false,
      videos: true,
      passages: true,
      websites: true,
    });
    const b = desktop('Version 7 laptop', { withHost: false, videos: true, passages: true });
    const command = { type: 'addWebsite', url: 'example.org' } as const;
    const toNew = phone({ invite: `${a.deviceId}.secret` });
    toNew.say({ type: 'command', id: 'c1', command });
    expect(a.socket.last()).toMatchObject({
      type: 'message',
      data: { type: 'command', id: 'c1', command },
    });
    const toOld = phone({ invite: `${b.deviceId}.secret` });
    const before = b.socket.received.length;
    toOld.say({ type: 'command', id: 'c2', command });
    expect(toOld.socket.last()).toEqual({ type: 'ack', id: 'c2', applied: false });
    expect(b.socket.received.length).toBe(before);
  });

  it('refuses a follower’s website for a coordinator below protocol 8', async () => {
    const { desktop } = await setup();
    const a = desktop('Version 7 coordinator', { withHost: false, videos: true, passages: true });
    const b = desktop('New laptop', {
      withHost: false,
      videos: true,
      passages: true,
      websites: true,
    });
    const command = {
      type: 'command',
      id: 'c1',
      origin: { kind: 'operator', deviceId: b.deviceId, name: 'New laptop' },
      command: { type: 'addWebsite', url: 'example.org' },
    } as unknown as FollowerToCoordinator;
    const before = a.socket.received.length;
    b.say({ type: 'toCoordinator', data: command });
    expect(a.socket.received.length).toBe(before);
    expect(b.socket.last()).toEqual({
      type: 'peer',
      from: a.deviceId,
      data: { type: 'ack', id: 'c1', applied: false },
    });
  });

  it('passes passage items to desktops that take them, and as lyrics to older ones', async () => {
    const { desktop } = await setup();
    const a = desktop('Projector', { withHost: false, videos: true, passages: true });
    const b = desktop('New laptop', { withHost: false, videos: true, passages: true });
    const c = desktop('Version 5 laptop', { withHost: false, videos: true });
    const data: CoordinatorToFollower = { type: 'snapshot', snapshot: withPassage(1, a.deviceId) };
    a.say({ type: 'toFollower', data });
    expect(b.socket.last()).toEqual({ type: 'peer', from: a.deviceId, data });
    const old = c.socket.last<{ data: { snapshot: LiveSnapshot } }>().data.snapshot;
    expect(old.items[0]).toMatchObject({ kind: 'lyrics', title: 'John 3:16' });
    expect(old.items[0]!.badge).toBeUndefined();
    expect(old.items[0]!.pieces).toEqual([{ id: 'v3:16', lines: ['16 For God'], block: 0 }]);
    expect(old.presented).toMatchObject({ kind: 'lyrics', pieceId: 'v3:16' });
  });
});

describe('phones on every operator device (M2.5, M2.8)', () => {
  it('routes a phone to the desktop whose invitation it holds', async () => {
    const { desktop, phone } = await setup();
    const a = desktop('Projector', { withHost: false });
    const b = desktop('Streaming', { withHost: false });
    const remote = phone({ invite: `${b.deviceId}.secret` });
    expect(b.socket.last()).toMatchObject({
      type: 'message',
      data: { invite: `${b.deviceId}.secret` },
    });
    expect(a.socket.ofType<RelayToDesktop>('message')).toHaveLength(0);
    remote.say({ type: 'command', id: 'c1', command: { type: 'next' } });
    expect(b.socket.last()).toMatchObject({ type: 'message', data: { type: 'command', id: 'c1' } });
    // Only that desktop may answer it.
    const from = (b.socket.last() as { from: string }).from;
    a.say({ type: 'send', to: from, data: { type: 'ack', id: 'c1', applied: true } });
    expect(remote.socket.received).toEqual([]);
    b.say({ type: 'send', to: from, data: { type: 'ack', id: 'c1', applied: true } });
    expect(remote.socket.last()).toEqual({ type: 'ack', id: 'c1', applied: true });
  });

  it('sends a phone back with its grant to the coordinator when its desktop closes', async () => {
    const { desktop, phone } = await setup();
    const a = desktop('Projector', { withHost: false });
    const b = desktop('Streaming', { withHost: false });
    const remote = phone({ invite: `${b.deviceId}.secret` });
    b.handlers.close();
    expect(remote.socket.last()).toEqual({ type: 'unavailable', reason: 'reconnect' });
    expect(remote.socket.closed).toBe(4005);
    const again = phone({ grant: 'g1.secret' });
    expect(a.socket.last()).toMatchObject({ type: 'message', data: { grant: 'g1.secret' } });
    expect(again.socket.received).toEqual([]);
  });

  it('routes a phone whose desktop is gone to the coordinator', async () => {
    const { desktop, phone } = await setup();
    const a = desktop('Projector', { withHost: false });
    phone({ invite: 'not-here.secret' });
    expect(a.socket.last()).toMatchObject({ type: 'message', data: { invite: 'not-here.secret' } });
  });
});

describe('handover (M2.3)', () => {
  it('flips the roles and carries the old coordinator’s final snapshot to the new one', async () => {
    const { desktop } = await setup();
    const a = desktop('Projector', { withHost: false });
    const b = desktop('Streaming', { withHost: false });
    b.say({ type: 'claim' });
    expect(a.socket.last()).toMatchObject({
      type: 'ready',
      coordinator: false,
      coordinatorId: b.deviceId,
    });
    expect(b.socket.last()).toMatchObject({ type: 'ready', coordinator: true });
    const handover: FollowerToCoordinator = {
      type: 'handover',
      snapshot: snapshot(12, a.deviceId),
    };
    a.say({ type: 'toCoordinator', data: handover });
    expect(b.socket.last()).toEqual({ type: 'peer', from: a.deviceId, data: handover });
    b.say({ type: 'toFollower', data: { type: 'snapshot', snapshot: snapshot(13, b.deviceId) } });
    expect(a.socket.last()).toMatchObject({ type: 'peer', data: { snapshot: { revision: 13 } } });
  });
});

describe('browser outputs (M7.3, M7.8)', () => {
  it('feeds an output page snapshots and drops one that tries to send anything', async () => {
    const { desktop, output, instance, workspace } = await setup();
    const a = desktop('Projector', { withHost: false });
    const { token } = instance.createOutputLink(workspace.id, 'subtitle', 'OBS');
    const page = output(token);
    expect(page.socket.received[0]).toMatchObject({ type: 'ready', kind: 'subtitle' });
    // The relay asks the coordinator for the current snapshot for it.
    const ask = a.socket.last<Extract<RelayToDesktop, { type: 'peer' }>>();
    expect(ask).toMatchObject({ type: 'peer', data: { type: 'resync', have: 0 } });
    expect(ask.from.startsWith('output:')).toBe(true);
    a.say({
      type: 'toFollower',
      to: ask.from,
      data: { type: 'snapshot', snapshot: snapshot(3, a.deviceId) },
    });
    expect(page.socket.last()).toMatchObject({ type: 'snapshot', snapshot: { revision: 3 } });
    // Broadcasts reach it; acks and grant lists do not.
    a.say({ type: 'toFollower', data: { type: 'snapshot', snapshot: snapshot(4, a.deviceId) } });
    a.say({ type: 'toFollower', data: { type: 'grantList', grants: [] } });
    expect(page.socket.last()).toMatchObject({ type: 'snapshot', snapshot: { revision: 4 } });
    expect(page.socket.ofType<RelayToOutput>('snapshot')).toHaveLength(2);
    // The coordinator sees it among the peers.
    const ready = a.socket.ofType<Extract<RelayToDesktop, { type: 'ready' }>>('ready').at(-1)!;
    expect(ready.peers.map((p) => [p.name, p.role])).toContainEqual(['OBS', 'output']);

    page.say({ type: 'command', id: 'x', command: { type: 'next' } });
    expect(page.socket.closed).toBe(4006);
  });

  it('passes on when the coordinator sent each snapshot, for its clock', async () => {
    const { desktop, output, instance, workspace } = await setup();
    const a = desktop('Projector', { withHost: false });
    const { token } = instance.createOutputLink(workspace.id, 'slideshow', 'Foyer');
    const page = output(token);
    const ask = a.socket.last<Extract<RelayToDesktop, { type: 'peer' }>>();
    const say = (revision: number, sentAt: string, to?: string) =>
      a.say({
        type: 'toFollower',
        to,
        data: { type: 'snapshot', sentAt, snapshot: snapshot(revision, a.deviceId) },
      });
    say(3, '2026-10-11T09:00:20.000Z', ask.from);
    expect(page.socket.last()).toMatchObject({ sentAt: '2026-10-11T09:00:20.000Z' });
    say(4, '2026-10-11T09:00:25.000Z');
    expect(page.socket.last()).toMatchObject({ sentAt: '2026-10-11T09:00:25.000Z' });
  });

  it('refuses a wrong or revoked token', async () => {
    const { output, instance, workspace } = await setup();
    const wrong = output('nope');
    expect(wrong.socket.last()).toEqual({ type: 'rejected', reason: 'unauthorized' });
    const { link, token } = instance.createOutputLink(workspace.id, 'slideshow', 'Foyer');
    instance.revokeOutputLinks(workspace.id, link.id);
    const revoked = output(token);
    expect(revoked.socket.last()).toEqual({ type: 'rejected', reason: 'unauthorized' });
  });

  it('keeps an output fed across a handover and tells it to wait when the coordinator is gone', async () => {
    const { desktop, output, instance, workspace, relay } = await setup();
    const a = desktop('Projector', { withHost: false });
    const b = desktop('Streaming', { withHost: false });
    const { link, token } = instance.createOutputLink(workspace.id, 'slideshow', 'Foyer');
    const page = output(token);
    b.say({ type: 'claim' });
    b.say({ type: 'toFollower', data: { type: 'snapshot', snapshot: snapshot(9, b.deviceId) } });
    expect(page.socket.last()).toMatchObject({ type: 'snapshot', snapshot: { revision: 9 } });
    b.handlers.close();
    expect(page.socket.last()).toEqual({ type: 'waiting' });
    // Another coordinator picks it up again.
    a.say({ type: 'claim' });
    expect(a.socket.last()).toMatchObject({ type: 'peer', data: { type: 'resync' } });
    instance.revokeOutputLinks(workspace.id, link.id);
    relay.outputRevoked(link.id);
    expect(page.socket.last()).toEqual({ type: 'rejected', reason: 'revoked' });
    expect(page.socket.closed).toBe(4001);
  });
});

describe('the public server’s caps (public server S3)', () => {
  /** A desktop that records what reaches it, and a phone connected straight to it by grant. */
  async function room(options: RelayOptions) {
    const made = await setup(options);
    const a = made.desktop('Projector', { withHost: false, audio: true });
    const phoneWith = (grant: string) => made.phone({ grant });
    return { ...made, a, phoneWith };
  }

  it('lets two phones in and tells a third the workspace is full', async () => {
    const { phoneWith } = await room({ maxPhones: 2 });
    const one = phoneWith('g.1');
    const two = phoneWith('g.2');
    const three = phoneWith('g.3');
    expect(one.socket.closed).toBeNull();
    expect(two.socket.closed).toBeNull();
    expect(three.socket.last()).toEqual({ type: 'unavailable', reason: 'full', limit: 2 });
    expect(three.socket.closed).toBe(4029);
  });

  it('lets a third phone in once one of two leaves', async () => {
    const { phoneWith } = await room({ maxPhones: 2 });
    const one = phoneWith('g.1');
    phoneWith('g.2');
    one.handlers.close();
    const three = phoneWith('g.3');
    expect(three.socket.closed).toBeNull();
  });

  it('never refuses a phone coming back with its grant while its old connection lingers', async () => {
    const { phoneWith } = await room({ maxPhones: 2 });
    const one = phoneWith('g.1');
    phoneWith('g.2');
    const again = phoneWith('g.1');
    expect(again.socket.closed).toBeNull();
    // Nothing was closed to make room.
    expect(one.socket.closed).toBeNull();
  });

  it('counts phones without a grant yet, which are waiting for approval', async () => {
    const { phone } = await room({ maxPhones: 2 });
    phone({ invite: 'x.1' });
    phone({ invite: 'x.2' });
    const third = phone({ invite: 'x.3' });
    expect(third.socket.closed).toBe(4029);
  });

  it('has no limit of phones on a church server', async () => {
    const { phoneWith } = await room({});
    const phones = [1, 2, 3, 4, 5, 6].map((n) => phoneWith(`g.${n}`));
    expect(phones.every((p) => p.socket.closed === null)).toBe(true);
  });

  const listen = (session: string) => ({
    type: 'audioSignal',
    signal: { kind: 'listen', session },
  });

  it('answers a third listener `full` itself, without passing it to the desktop', async () => {
    const { a, phoneWith } = await room({ maxListeners: 2 });
    const phones = ['g.1', 'g.2', 'g.3'].map(phoneWith);
    phones[0]!.say(listen('s1'));
    phones[1]!.say(listen('s2'));
    const before = a.socket.received.length;
    phones[2]!.say(listen('s3'));
    expect(a.socket.received).toHaveLength(before);
    expect(phones[2]!.socket.last()).toEqual({
      type: 'audioSignal',
      signal: { kind: 'full', session: 's3' },
    });
  });

  it('frees a listener’s place when the phone closes its session, or the desktop does', async () => {
    const { a, phoneWith } = await room({ maxListeners: 2 });
    const phones = ['g.1', 'g.2', 'g.3', 'g.4'].map(phoneWith);
    phones[0]!.say(listen('s1'));
    phones[1]!.say(listen('s2'));
    phones[0]!.say({ type: 'audioSignal', signal: { kind: 'close', session: 's1', reason: 'x' } });
    phones[2]!.say(listen('s3'));
    expect(phones[2]!.socket.last()).not.toMatchObject({ signal: { kind: 'full' } });
    // The broadcaster ends the second phone's session.
    const id = (
      a.socket
        .ofType<Extract<RelayToDesktop, { type: 'message' }>>('message')
        .find((m) => (m.data as { signal?: { session: string } }).signal?.session === 's2') as {
        from: string;
      }
    ).from;
    a.say({
      type: 'send',
      to: id,
      data: { type: 'audioSignal', signal: { kind: 'close', session: 's2', reason: 'off' } },
    });
    phones[3]!.say(listen('s4'));
    expect(phones[3]!.socket.last()).not.toMatchObject({ signal: { kind: 'full' } });
  });

  it('frees a listener’s place when the phone disconnects', async () => {
    const { phoneWith } = await room({ maxListeners: 1 });
    const one = phoneWith('g.1');
    const two = phoneWith('g.2');
    one.say(listen('s1'));
    one.handlers.close();
    two.say(listen('s2'));
    expect(two.socket.last()).not.toMatchObject({ signal: { kind: 'full' } });
  });

  it('keeps a listener’s place when it listens afresh with a new session (A17)', async () => {
    const { phoneWith } = await room({ maxListeners: 2 });
    const phones = ['g.1', 'g.2'].map(phoneWith);
    phones[0]!.say(listen('s1'));
    phones[1]!.say(listen('s2'));
    phones[0]!.say(listen('s1b'));
    expect(phones[0]!.socket.last()).not.toMatchObject({ signal: { kind: 'full' } });
  });
});

describe('slide thumbnails through the relay (public server S7)', () => {
  it('carries a phone’s ask to the desktop and its answer back', async () => {
    const { host, desktop, phone } = await setup();
    desktop('Laptop');
    host.setThumbnails({ read: async () => null, everyone: true });
    const remote = phone({ invite: host.invite() });
    await settle();
    await host.approve(host.pending[0]!.connection);
    await settle();
    const name = 'deck-0f8fad5b-d9cb-469f-a165-70867728950e-001-t.jpg';
    remote.say({ type: 'thumbnail', name });
    await settle();
    expect(remote.socket.last()).toEqual({ type: 'thumbnail', name, missing: true });
  });

  it('drops an ask for anything but a thumbnail’s name', async () => {
    const { host, desktop, phone } = await setup();
    const laptop = desktop('Laptop');
    host.setThumbnails({ read: async () => 'x', everyone: true });
    const remote = phone({ invite: host.invite() });
    await settle();
    const before = laptop.socket.received.length;
    remote.say({ type: 'thumbnail', name: '../../instance.db' });
    await settle();
    expect(laptop.socket.received).toHaveLength(before);
  });
});
