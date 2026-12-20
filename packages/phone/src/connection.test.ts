import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FOUND_UNREACHABLE,
  RemoteConnection,
  remoteVideoPosition,
  SEEK_WAIT_MS,
  type PhoneLink,
  type PhoneSocket,
} from './connection';

/** A connection the test drives: what the phone sent, and answers from the relay. */
class FakeSocket implements PhoneSocket {
  static all: FakeSocket[] = [];
  open = false;
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((data: string) => void) | null = null;
  onclose: PhoneSocket['onclose'] = null;
  constructor(readonly via: 'lan' | 'relay') {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close() {
    this.open = false;
  }
  opened() {
    this.open = true;
    this.onopen?.();
  }
  receive(message: unknown) {
    this.onmessage?.(JSON.stringify(message));
  }
  asked(): string[] {
    return this.sent.filter((m) => m.type === 'thumbnail').map((m) => String(m.name));
  }
}

/** A phone named Sam, invited to `ws-1`, keeping its grant in memory. */
function fakeLink(changes: Partial<PhoneLink> = {}): PhoneLink & { grant: string | null } {
  const link: PhoneLink & { grant: string | null } = {
    grant: null,
    workspace: 'ws-1',
    invite: 'dev.secret',
    lan: null,
    connect: () => new FakeSocket('relay'),
    store: {
      name: () => 'Sam',
      setName: () => undefined,
      grant: () => link.grant,
      setGrant: (grant) => void (link.grant = grant),
    },
    fileUrl: (name: string) => `/files/${name}`,
    ...changes,
  };
  return link;
}

const name = (n: number) =>
  `deck-0f8fad5b-d9cb-469f-a165-70867728950e-${String(n).padStart(3, '0')}-t.jpg`;

beforeEach(() => {
  FakeSocket.all = [];
  let urls = 0;
  vi.stubGlobal('URL', { ...URL, createObjectURL: () => `blob:${++urls}` });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function connect(changes: Partial<PhoneLink> = {}) {
  const connection = new RemoteConnection(fakeLink(changes));
  connection.start();
  const socket = FakeSocket.all.at(-1)!;
  socket.opened();
  socket.receive({ type: 'approved', grant: 'g.1' });
  return { connection, socket };
}

describe('the phone when the workspace is full (S3)', () => {
  it('says how many phones the public server allows', () => {
    const connection = new RemoteConnection(fakeLink());
    connection.start();
    const socket = FakeSocket.all.at(-1)!;
    socket.opened();
    socket.receive({ type: 'unavailable', reason: 'full', limit: 2 });
    expect(connection.state).toEqual({ kind: 'full', limit: 2 });
    connection.stop();
  });
});

describe('thumbnails from the desktop (S7, S8)', () => {
  it('asks four at a time, and the next as each answer comes', async () => {
    const { connection, socket } = connect();
    const answers = [1, 2, 3, 4, 5, 6].map((n) => connection.thumbnail(name(n)));
    expect(socket.asked()).toEqual([name(1), name(2), name(3), name(4)]);
    socket.receive({ type: 'thumbnail', name: name(1), data: 'aGk=' });
    expect(socket.asked()).toHaveLength(5);
    expect(await answers[0]).toBe('blob:1');
    connection.stop();
  });

  it('asks once per name, and keeps the answer for the page’s life', async () => {
    const { connection, socket } = connect();
    const first = connection.thumbnail(name(1));
    const again = connection.thumbnail(name(1));
    expect(socket.asked()).toEqual([name(1)]);
    socket.receive({ type: 'thumbnail', name: name(1), data: 'aGk=' });
    expect(await first).toBe(await again);
    expect(await connection.thumbnail(name(1))).toBe('blob:1');
    expect(socket.asked()).toEqual([name(1)]);
    connection.stop();
  });

  it('loads a slide the desktop does not have from the server (native apps M2.8)', async () => {
    const { connection, socket } = connect();
    const answer = connection.thumbnail(name(1));
    socket.receive({ type: 'thumbnail', name: name(1), missing: true });
    expect(await answer).toBe(`/files/${name(1)}`);
    connection.stop();
  });

  it('gives null when neither the desktop nor a server has it', async () => {
    const { connection, socket } = connect({ fileUrl: () => null });
    const answer = connection.thumbnail(name(1));
    socket.receive({ type: 'thumbnail', name: name(1), missing: true });
    expect(await answer).toBeNull();
    connection.stop();
  });

  it('asks again, after reconnecting, for what the lost connection took', () => {
    const { connection, socket } = connect();
    void connection.thumbnail(name(1));
    socket.receive({ type: 'approved', grant: 'g.1' });
    // The answer never came; being let in again asks once more.
    expect(socket.asked()).toEqual([name(1), name(1)]);
    connection.stop();
  });
});

describe('what the link decides (native apps M2.5)', () => {
  it('keeps the grant where the link keeps it, and says the invitation was used', () => {
    const inviteUsed = vi.fn();
    const link = fakeLink({ inviteUsed });
    const connection = new RemoteConnection(link);
    connection.start();
    const socket = FakeSocket.all.at(-1)!;
    socket.opened();
    expect(socket.sent[0]).toMatchObject({
      type: 'hello',
      workspace: 'ws-1',
      invite: 'dev.secret',
    });
    socket.receive({ type: 'approved', grant: 'g.1' });
    expect(link.grant).toBe('g.1');
    expect(inviteUsed).toHaveBeenCalledOnce();
    connection.stop();
  });

  it('comes back with the grant, not the used invitation', () => {
    const link = fakeLink();
    const first = new RemoteConnection(link);
    first.start();
    FakeSocket.all.at(-1)!.opened();
    FakeSocket.all.at(-1)!.receive({ type: 'approved', grant: 'g.1' });
    first.stop();
    const again = new RemoteConnection({ ...link, invite: null });
    again.start();
    const socket = FakeSocket.all.at(-1)!;
    socket.opened();
    expect(socket.sent[0]).toMatchObject({ grant: 'g.1' });
    expect(socket.sent[0]).not.toHaveProperty('invite');
    again.stop();
  });

  it('forgets a revoked grant', () => {
    const link = fakeLink();
    link.grant = 'g.1';
    const connection = new RemoteConnection({ ...link, invite: null });
    connection.start();
    const socket = FakeSocket.all.at(-1)!;
    socket.opened();
    socket.receive({ type: 'denied', reason: 'revoked' });
    expect(link.grant).toBeNull();
    expect(connection.state).toEqual({ kind: 'denied', reason: 'revoked' });
    connection.stop();
  });

  it('says whether it reached the coordinator on the venue network', () => {
    const connection = new RemoteConnection(fakeLink({ connect: () => new FakeSocket('lan') }));
    expect(connection.via).toBe('relay');
    connection.start();
    FakeSocket.all.at(-1)!.opened();
    expect(connection.via).toBe('lan');
    connection.stop();
  });

  it('loads server files at the address the link gives', () => {
    expect(new RemoteConnection(fakeLink()).fileUrl('a.jpg')).toBe('/files/a.jpg');
  });
});

describe('the name offered when a device first joins (native apps M2.17)', () => {
  it('offers the name the app found', async () => {
    const connection = new RemoteConnection(
      fakeLink({ suggestedName: () => Promise.resolve('Sound desk iPad') }),
    );
    expect(await connection.suggestedName()).toBe('Sound desk iPad');
  });

  it('offers none in a browser, or when asking fails', async () => {
    expect(await new RemoteConnection(fakeLink()).suggestedName()).toBeNull();
    const failing = new RemoteConnection(
      fakeLink({ suggestedName: () => Promise.reject(new Error('no command')) }),
    );
    expect(await failing.suggestedName()).toBeNull();
  });
});

describe('seeking a video before the desktop shows it', () => {
  const START = '2026-11-29T10:00:00.000Z';
  beforeEach(() => void vi.useFakeTimers({ now: new Date(START) }));
  afterEach(() => void vi.useRealTimers());

  /** A phone shown a playing video, 40 seconds in. */
  function watching(changes: Record<string, unknown> = {}) {
    const { connection, socket } = connect();
    const view = (video: Record<string, unknown> | null, to = socket) =>
      to.receive({
        type: 'view',
        view: {
          video: video && {
            itemId: 'v1',
            playing: true,
            position: 40,
            at: START,
            durationSeconds: 200,
            commandIds: [],
            ...changes,
            ...video,
          },
        },
      });
    view({});
    const seeks = () =>
      socket.sent.filter((m) => m.type === 'command') as {
        id: string;
        command: { seconds: number };
      }[];
    const shown = () => remoteVideoPosition(connection.video!, Date.now());
    return { connection, socket, view, seeks, shown };
  }

  it('shows the new position at once, playing on from it, and tells the screen', () => {
    const { connection, shown } = watching();
    const before = connection.state;
    connection.videoSeek({ seconds: 100 });
    expect(connection.state).not.toBe(before);
    expect(shown()).toBe(100);
    vi.advanceTimersByTime(2000);
    expect(shown()).toBe(102);
    connection.stop();
  });

  it('jumps on from the position shown', () => {
    const { connection, seeks, shown } = watching();
    connection.videoSeek({ by: 10 });
    connection.videoSeek({ by: 10 });
    connection.videoSeek({ by: -10 });
    expect(seeks().map((m) => m.command.seconds)).toEqual([50, 60, 50]);
    expect(shown()).toBe(50);
    connection.stop();
  });

  it('keeps it through acks and earlier views until a view includes the last seek', () => {
    const { connection, socket, view, seeks, shown } = watching();
    connection.videoSeek({ by: 10 });
    connection.videoSeek({ by: 10 });
    const [first, last] = seeks().map((m) => m.id);
    socket.receive({ type: 'ack', id: last, applied: true });
    view({});
    expect(shown()).toBe(60);
    view({ position: 50, commandIds: [first] });
    expect(shown()).toBe(60);
    view({ position: 61, commandIds: [first, last] });
    expect(shown()).toBe(61);
    // Answered: another operator's move shows at once.
    view({ position: 5, commandIds: [first, last, 'other'] });
    expect(shown()).toBe(5);
    connection.stop();
  });

  it('takes a changed clock as the answer of a desktop that does not list its commands', () => {
    const { connection, view, shown } = watching({ commandIds: undefined });
    connection.videoSeek({ seconds: 100 });
    view({});
    expect(shown()).toBe(100);
    view({ position: 99, at: new Date().toISOString() });
    // Its clock has the same time here, so it has not changed yet.
    expect(shown()).toBe(100);
    vi.advanceTimersByTime(1000);
    view({ position: 99, at: new Date().toISOString() });
    expect(shown()).toBe(99);
    connection.stop();
  });

  it('goes back when the seek is refused, or not shown in time', () => {
    const { connection, socket, seeks, shown } = watching({ playing: false });
    connection.videoSeek({ seconds: 100 });
    socket.receive({ type: 'ack', id: 'another', applied: false });
    expect(shown()).toBe(100);
    socket.receive({ type: 'ack', id: seeks()[0]!.id, applied: false });
    expect(shown()).toBe(40);

    connection.videoSeek({ seconds: 100 });
    const before = connection.state;
    vi.advanceTimersByTime(SEEK_WAIT_MS - 1);
    expect(shown()).toBe(100);
    vi.advanceTimersByTime(1);
    expect(shown()).toBe(40);
    // A paused video's bar does not tick, so the screen is told.
    expect(connection.state).not.toBe(before);
    connection.stop();
  });

  it('stays within the video, and stops at its end', () => {
    const { connection, seeks, shown } = watching();
    connection.videoSeek({ by: -60 });
    expect(shown()).toBe(0);
    connection.videoSeek({ seconds: 500 });
    vi.advanceTimersByTime(1000);
    expect(shown()).toBe(200);
    expect(connection.video?.playing).toBe(false);
    expect(seeks().map((m) => m.command.seconds)).toEqual([0, 200]);
    connection.stop();
  });

  it('is dropped with another video, and after connecting again', () => {
    const { connection, socket, view, shown } = watching({ playing: false });
    connection.videoSeek({ seconds: 100 });
    view({ itemId: 'v2', position: 3 });
    expect(shown()).toBe(3);
    view({});
    expect(shown()).toBe(40);

    connection.videoSeek({ seconds: 100 });
    view(null);
    expect(connection.video).toBeNull();
    view({});
    expect(shown()).toBe(40);

    connection.videoSeek({ seconds: 100 });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    socket.close();
    socket.onclose?.({});
    connection.videoSeek({ seconds: 150 });
    expect(shown()).toBe(100);
    vi.advanceTimersByTime(1000);
    const again = FakeSocket.all.at(-1)!;
    expect(again).not.toBe(socket);
    again.opened();
    again.receive({ type: 'approved', grant: 'g.1' });
    expect(shown()).toBe(100);
    view({}, again);
    expect(shown()).toBe(40);
    connection.stop();
  });
});

describe('a video on a phone whose clock differs from the desktop’s', () => {
  const DESKTOP = Date.parse('2026-12-20T10:00:00.000Z');
  afterEach(() => void vi.useRealTimers());

  /**
   * A phone whose clock is `skew` ms ahead of the desktop's. `view` is sent by the desktop
   * now, of a video started at 40 seconds when the test began, and arrives `delay` ms later.
   */
  function phone(skew: number) {
    vi.useFakeTimers({ now: DESKTOP + skew });
    const { connection, socket } = connect();
    const view = (video: Record<string, unknown> = {}, delay = 0, to = socket) => {
      const sentAt = new Date(Date.now() - skew).toISOString();
      vi.advanceTimersByTime(delay);
      to.receive({
        type: 'view',
        view: {
          sentAt,
          video: {
            itemId: 'v1',
            playing: true,
            position: 40,
            at: new Date(DESKTOP).toISOString(),
            durationSeconds: 200,
            commandIds: [],
            ...video,
          },
        },
      });
    };
    const shown = () => remoteVideoPosition(connection.video!, Date.now());
    return { connection, socket, view, shown };
  }

  it.each([
    ['20 s ahead', 20_000],
    ['20 s behind', -20_000],
    ['the same', 0],
  ])('shows where it is with a clock %s, and jumps from there', (_name, skew) => {
    const { connection, socket, view, shown } = phone(skew);
    vi.advanceTimersByTime(5000);
    view();
    expect(shown()).toBeCloseTo(45);
    vi.advanceTimersByTime(3000);
    expect(shown()).toBeCloseTo(48);

    connection.videoSeek({ by: 10 });
    const seek = socket.sent.at(-1) as { id: string; command: { seconds: number } };
    expect(seek.command.seconds).toBeCloseTo(58);
    expect(shown()).toBeCloseTo(58);
    // Still there once the desktop has made the seek, by its own clock.
    const at = new Date(Date.now() - skew).toISOString();
    view({ position: 58, at, commandIds: [seek.id] });
    expect(shown()).toBeCloseTo(58);
    connection.stop();
  });

  it('is not held back by one slow view', () => {
    const { connection, view, shown } = phone(20_000);
    view({}, 50);
    view({}, 3000);
    expect(shown()).toBeCloseTo(43.05, 1);
    connection.stop();
  });

  it('learns the clock again from another desktop', () => {
    const { connection, socket, view, shown } = phone(-20_000);
    view();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    socket.close();
    socket.onclose?.({});
    vi.advanceTimersByTime(1000);
    const again = FakeSocket.all.at(-1)!;
    expect(again).not.toBe(socket);
    again.opened();
    again.receive({ type: 'approved', grant: 'g.1' });
    // Until it sends a view, the last one is still right.
    expect(shown()).toBeCloseTo(41);
    // This one's clock is the phone's.
    const now = new Date().toISOString();
    again.receive({
      type: 'view',
      view: {
        sentAt: now,
        video: { itemId: 'v1', playing: true, position: 60, at: now, durationSeconds: 200 },
      },
    });
    expect(shown()).toBeCloseTo(60);
    connection.stop();
  });
});

describe('a computer found but not reached (native apps M3.5)', () => {
  it('is said until an attempt opens, or ends another way', () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const connection = new RemoteConnection(fakeLink());
    let told = 0;
    connection.subscribe(() => void told++);
    connection.start();
    expect(connection.foundUnreachable).toBe(false);
    const before = told;
    FakeSocket.all.at(-1)!.onclose?.({ reason: FOUND_UNREACHABLE });
    expect(connection.foundUnreachable).toBe(true);
    expect(told).toBeGreaterThan(before);
    // Still said while the next attempt is under way.
    vi.advanceTimersByTime(1000);
    expect(connection.state.kind).toBe('connecting');
    expect(connection.foundUnreachable).toBe(true);
    FakeSocket.all.at(-1)!.onclose?.({ reason: 'unreachable' });
    expect(connection.foundUnreachable).toBe(false);
    vi.advanceTimersByTime(2000);
    FakeSocket.all.at(-1)!.onclose?.({ reason: FOUND_UNREACHABLE });
    vi.advanceTimersByTime(4000);
    FakeSocket.all.at(-1)!.opened();
    expect(connection.foundUnreachable).toBe(false);
    connection.stop();
    vi.useRealTimers();
  });
});
