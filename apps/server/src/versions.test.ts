/** Record origins and shadows for two-version songs (D26, D31, D32, D36). */
import {
  LIBRARY_TYPES,
  PROTOCOL_HEADER,
  PROTOCOL_VERSION,
  type SyncRecord,
} from '@worship-q/protocol';
import { describe, expect, it } from 'vitest';
import { buildServer } from './app';
import { openDatabase } from './db';
import { Instance } from './instance';

function clock(start = '2026-11-02T09:00:00.000Z') {
  let now = Date.parse(start);
  return { now: () => new Date(now).toISOString(), advance: (ms = 1000) => (now += ms) };
}

const song = (
  id: string,
  title: string,
  updatedAt: string,
  extra: Record<string, unknown> = {},
): SyncRecord => ({
  kind: 'song',
  id,
  key: id,
  revision: 1,
  updatedAt,
  data: { title, lyrics: 'la', removedAt: null, ...extra },
});

async function setup() {
  const time = clock();
  const instance = new Instance(openDatabase(':memory:'), time.now);
  const { workspace: managing, code: codeA } = instance.createWorkspace('Managing');
  const { workspace: north, code: codeB } = instance.createWorkspace('North');
  const { workspace: south, code: codeC } = instance.createWorkspace('South');
  instance.setManageLibrary(managing.id, true);
  const a = instance.enroll(codeA, 'A')!;
  const b1 = instance.enroll(codeB, 'B1')!;
  const b2 = instance.enroll(codeB, 'B2')!;
  const c = instance.enroll(codeC, 'C')!;
  const { app } = await buildServer({
    instance,
    dataDir: '/nonexistent',
    name: 'Test',
    sweep: false,
  });
  const headers = (token: string, protocol = PROTOCOL_VERSION) => ({
    authorization: `Bearer ${token}`,
    [PROTOCOL_HEADER]: String(protocol),
    'content-type': 'application/json',
  });
  // The church's song, then North's own version of it.
  instance.push(managing.id, a.device.id, [song('s1', 'Holy (church)', time.now())]);
  time.advance();
  instance.push(north.id, b1.device.id, [
    { ...song('s1', 'Holy (North)', time.now()), revision: 2 },
  ]);
  return { time, instance, app, headers, managing, north, south, a, b1, b2, c };
}

describe('pulling with origins (D31)', () => {
  it('gives a version 3 device the workspace’s version and the church’s as a shadow', async () => {
    const { app, headers, b1 } = await setup();
    const pulled = await app.inject({
      method: 'GET',
      url: '/api/v1/sync/pull?since=0',
      headers: headers(b1.token),
    });
    const records = pulled.json().records as SyncRecord[];
    expect(records.map((r) => [r.id, r.origin, r.shadow ?? false, r.data.title])).toEqual([
      ['s1', 'church', true, 'Holy (church)'],
      ['s1', 'workspace', false, 'Holy (North)'],
    ]);
    expect(pulled.json().manageLibrary).toBe(false);
  });

  it('sends the church’s record beside the workspace’s version, even on a later page', async () => {
    const { instance, north } = await setup();
    // One record a page: the church's comes first in the feed, the workspace's after.
    const first = instance.pull(north.id, 0, 1, PROTOCOL_VERSION);
    expect(first.records.map((r) => [r.origin, r.shadow ?? false])).toEqual([['church', true]]);
    const second = instance.pull(north.id, first.cursor, 1, PROTOCOL_VERSION);
    // A device that passed the shadow before it held the song gets it again with the song.
    expect(second.records.map((r) => [r.origin, r.shadow ?? false, r.data.title])).toEqual([
      ['workspace', false, 'Holy (North)'],
      ['church', true, 'Holy (church)'],
    ]);
    expect(second.cursor).toBeGreaterThan(first.cursor);
    expect(second.more).toBe(false);
    // Not twice when the page already has it.
    const all = instance.pull(north.id, 0, 500, PROTOCOL_VERSION);
    expect(all.records.filter((r) => r.shadow)).toHaveLength(1);
    // And never to a version 2 device.
    expect(instance.pull(north.id, first.cursor, 1, 2).records.some((r) => r.shadow)).toBe(false);
  });

  it('sends the church’s record as deleted while it is, and as it is again after a restore (D34)', async () => {
    const { time, instance, north, south } = await setup();
    time.advance();
    instance.deleteChurch('song', 's1');
    const deleted = instance.pull(north.id, 0, 500, PROTOCOL_VERSION).records.find((r) => r.shadow);
    expect(deleted?.data.removedAt).toBe(time.now());
    time.advance();
    expect(instance.restoreChurch('song', 's1')).toBe('restored');
    const restored = instance
      .pull(north.id, 0, 500, PROTOCOL_VERSION)
      .records.filter((r) => r.shadow);
    expect(restored).toHaveLength(1);
    expect(restored[0]!.data.removedAt).toBeNull();
    // A workspace without a version of its own has the song back.
    const forSouth = instance.pull(south.id, 0, 500, PROTOCOL_VERSION).records;
    expect(forSouth.map((r) => [r.origin, r.shadow ?? false, r.data.removedAt])).toEqual([
      ['church', false, null],
    ]);
  });

  it('gives a version 2 device exactly what it received before: the workspace’s version only', async () => {
    const { app, headers, b1 } = await setup();
    const pulled = await app.inject({
      method: 'GET',
      url: '/api/v1/sync/pull?since=0',
      headers: headers(b1.token, 2),
    });
    const records = pulled.json().records as SyncRecord[];
    expect(records).toHaveLength(1);
    expect(records[0]).not.toHaveProperty('origin');
    expect(records[0]).not.toHaveProperty('shadow');
    expect(records[0]!.data.title).toBe('Holy (North)');
  });

  it('gives version 3 to 11 devices what a version 12 device gets, after the OBS, video, passage, audio, website, thumbnail, website length, captions and big text bumps', async () => {
    const { app, headers, b1 } = await setup();
    const pull = (protocol: number) =>
      app.inject({
        method: 'GET',
        url: '/api/v1/sync/pull?since=0',
        headers: headers(b1.token, protocol),
      });
    const three = await pull(3);
    const four = await pull(4);
    const five = await pull(5);
    const six = await pull(6);
    const seven = await pull(7);
    const eight = await pull(8);
    const nine = await pull(9);
    const ten = await pull(10);
    const eleven = await pull(11);
    const twelve = await pull(12);
    expect(PROTOCOL_VERSION).toBe(12);
    expect(three.statusCode).toBe(200);
    expect(four.statusCode).toBe(200);
    expect(three.json().records).toEqual(four.json().records);
    expect(four.json().records).toEqual(five.json().records);
    expect(five.json().records).toEqual(six.json().records);
    expect(six.json().records).toEqual(seven.json().records);
    expect(seven.json().records).toEqual(eight.json().records);
    expect(eight.json().records).toEqual(nine.json().records);
    expect(nine.json().records).toEqual(ten.json().records);
    expect(ten.json().records).toEqual(eleven.json().records);
    expect(eleven.json().records).toEqual(twelve.json().records);
    const info = await app.inject({ method: 'GET', url: '/api/v1/info' });
    expect(info.json()).toMatchObject({ protocolVersion: 12, minProtocolVersion: 2 });
  });

  it('marks the church’s record as the church’s, without a shadow, for a workspace with no version', async () => {
    const { app, headers, c, a } = await setup();
    const pulled = await app.inject({
      method: 'GET',
      url: '/api/v1/sync/pull?since=0',
      headers: headers(c.token),
    });
    const records = pulled.json().records as SyncRecord[];
    expect(records.map((r) => [r.origin, r.shadow])).toEqual([['church', undefined]]);
    const managing = await app.inject({
      method: 'GET',
      url: '/api/v1/sync/pull?since=0',
      headers: headers(a.token),
    });
    expect(managing.json().manageLibrary).toBe(true);
    expect(managing.json().records[0].origin).toBe('church');
  });

  it('never shadows backgrounds: a hidden church background stays hidden', async () => {
    const { instance, managing, north, a, b1 } = await setup();
    const stamp = instance.now();
    instance.push(managing.id, a.device.id, [
      {
        kind: 'background',
        id: 'bg',
        key: 'bg',
        revision: 1,
        updatedAt: stamp,
        data: { kind: 'image', fileName: 'bg.jpg', originalName: 'x', removedAt: null },
      },
    ]);
    instance.push(north.id, b1.device.id, [
      {
        kind: 'background',
        id: 'bg',
        key: 'bg',
        revision: 2,
        updatedAt: stamp,
        data: { kind: 'image', fileName: 'bg.jpg', originalName: 'x', removedAt: stamp },
      },
    ]);
    const records = instance
      .pull(north.id, 0, 500, 3)
      .records.filter((r) => r.kind === 'background');
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ origin: 'workspace', data: { removedAt: stamp } });
  });

  it('keeps the church’s choice-free: useChurchVersion never enters the Church Library', async () => {
    const { instance, managing, a } = await setup();
    instance.push(managing.id, a.device.id, [
      song('s2', 'New', instance.now(), { useChurchVersion: true }),
    ]);
    const church = instance.pull(managing.id, 0, 500, 3).records.find((r) => r.id === 's2');
    expect(church?.data).not.toHaveProperty('useChurchVersion');
  });
});

describe('Delete our version (D32)', () => {
  it('drops the workspace’s version, returns the church’s, and brings it to the other devices', async () => {
    const { app, headers, instance, north, b1, b2, time } = await setup();
    // B2 is up to date, so its cursor is past both records.
    const before = instance.pull(north.id, 0, 500, 3);
    expect(before.records).toHaveLength(2);
    time.advance();
    const restored = await app.inject({
      method: 'POST',
      url: '/api/v1/sync/restore',
      headers: headers(b1.token),
      payload: { kind: 'song', key: 's1' },
    });
    expect(restored.json().record).toMatchObject({
      id: 's1',
      origin: 'church',
      data: { title: 'Holy (church)' },
    });
    expect(restored.json().record.shadow).toBeUndefined();
    // B2 pulls from where it was and receives the church's record, no longer a shadow.
    const after = instance.pull(north.id, before.cursor, 500, 3);
    expect(after.records.map((r) => [r.origin, r.shadow, r.data.title])).toEqual([
      ['church', undefined, 'Holy (church)'],
    ]);
    // Another workspace's pull is not disturbed by the re-sequencing: the record it may
    // receive again is the same one.
    const again = await app.inject({
      method: 'POST',
      url: '/api/v1/sync/restore',
      headers: headers(b2.token),
      payload: { kind: 'song', key: 's1' },
    });
    expect(again.statusCode).toBe(409);
  });

  it('refuses when the church has no live record to go back to', async () => {
    const { app, headers, instance, b1 } = await setup();
    instance.deleteChurch('song', 's1');
    const restored = await app.inject({
      method: 'POST',
      url: '/api/v1/sync/restore',
      headers: headers(b1.token),
      payload: { kind: 'song', key: 's1' },
    });
    expect(restored.statusCode).toBe(409);
    const bad = await app.inject({
      method: 'POST',
      url: '/api/v1/sync/restore',
      headers: headers(b1.token),
      payload: { kind: 'runSheet', key: 'x' },
    });
    expect(bad.statusCode).toBe(400);
  });
});

describe('turning Manage Church Library on with two-version songs (D36)', () => {
  it('flags overrides the church changed since, and drops versions set aside for the church’s', async () => {
    const { instance, managing, north, a, b1, time } = await setup();
    // A second church song North made a version of, then chose the church's for.
    instance.push(managing.id, a.device.id, [song('s2', 'Grace (church)', time.now())]);
    time.advance();
    instance.push(north.id, b1.device.id, [
      { ...song('s2', 'Grace (North)', time.now(), { useChurchVersion: true }), revision: 2 },
    ]);
    // The church edits s1 after North's version of it.
    time.advance();
    instance.push(managing.id, a.device.id, [
      { ...song('s1', 'Holy (church, edited)', time.now()), revision: 2 },
    ]);

    expect(instance.libraryPlan(north.id, LIBRARY_TYPES)).toEqual({
      songs: [],
      slides: [],
      websites: [],
      backgrounds: [],
      overrides: [
        { title: 'Holy (North)', churchChangedSince: true, usesChurchVersion: false },
        { title: 'Grace (North)', churchChangedSince: false, usesChurchVersion: true },
      ],
      hidden: [],
    });
    time.advance();
    instance.setManageLibrary(north.id, true);
    const titles = Object.fromEntries(
      instance
        .pull(north.id, 0, 500, 3)
        .records.filter((r) => r.kind === 'song')
        .map((r) => [r.id, r.data.title]),
    );
    expect(titles).toEqual({ s1: 'Holy (North)', s2: 'Grace (church)' });
    expect(instance.pull(north.id, 0, 500, 3).records.every((r) => r.origin === 'church')).toBe(
      true,
    );
  });
});

describe('older desktops and video songs (U20)', () => {
  const video = {
    file: 'video-0f8fad5b-d9cb-469f-a165-70867728950e.mp4',
    source: 'Welcome.mp4',
    width: 1920,
    height: 1080,
    durationSeconds: 30,
    bytes: 1000,
    autoplay: true,
  };
  const push = async (
    context: Awaited<ReturnType<typeof setup>>,
    protocol: number,
    record: SyncRecord,
  ) =>
    context.app.inject({
      method: 'POST',
      url: '/api/v1/sync/push',
      headers: context.headers(context.c.token, protocol),
      payload: { protocolVersion: protocol, records: [record] },
    });
  const stored = (context: Awaited<ReturnType<typeof setup>>) =>
    context.instance
      .pull(context.south.id, 0, 500, PROTOCOL_VERSION)
      .records.find((r) => r.id === 'v1')!.data;

  it('keeps the video when a version 4 device renames the song', async () => {
    const context = await setup();
    const time = context.time;
    await push(context, 5, song('v1', 'Welcome', time.now(), { video }));
    time.advance();
    const renamed = await push(context, 4, {
      ...song('v1', 'Welcome everyone', time.now()),
      revision: 2,
    });
    expect(renamed.statusCode).toBe(200);
    expect(stored(context)).toMatchObject({ title: 'Welcome everyone', video });
  });

  it('lets a version 5 device remove the video', async () => {
    const context = await setup();
    const time = context.time;
    await push(context, 5, song('v1', 'Welcome', time.now(), { video }));
    time.advance();
    await push(context, 5, { ...song('v1', 'Welcome', time.now(), { video: null }), revision: 2 });
    expect(stored(context).video).toBeNull();
  });

  it('adds nothing to a song that never had a video', async () => {
    const context = await setup();
    const time = context.time;
    await push(context, 4, song('v1', 'Grace', time.now()));
    time.advance();
    await push(context, 4, { ...song('v1', 'Amazing grace', time.now()), revision: 2 });
    expect(stored(context)).not.toHaveProperty('video');
  });

  it('keeps the church’s video when a version 4 desktop of a managing workspace renames it', async () => {
    const context = await setup();
    const time = context.time;
    context.instance.setLibraryTypes(context.managing.id, ['slides']);
    await context.app.inject({
      method: 'POST',
      url: '/api/v1/sync/push',
      headers: context.headers(context.a.token, 5),
      payload: { protocolVersion: 5, records: [song('v1', 'Welcome', time.now(), { video })] },
    });
    time.advance();
    await context.app.inject({
      method: 'POST',
      url: '/api/v1/sync/push',
      headers: context.headers(context.a.token, 4),
      payload: {
        protocolVersion: 4,
        records: [{ ...song('v1', 'Welcome all', time.now()), revision: 2 }],
      },
    });
    expect(stored(context)).toMatchObject({ title: 'Welcome all', video });
  });

  it('still accepts version 3 and 4 devices', async () => {
    const context = await setup();
    for (const protocol of [3, 4]) {
      const response = await context.app.inject({
        method: 'GET',
        url: '/api/v1/workspace',
        headers: context.headers(context.c.token, protocol),
      });
      expect(response.statusCode).toBe(200);
    }
  });
});

describe('older desktops and passage songs (P3.5)', () => {
  const passage = {
    reference: 'JHN.3.16',
    texts: [
      {
        version: 'NIVUK',
        credit: 'NIVUK',
        provider: 'youversion',
        copyright: '©',
        units: [{ chapter: 3, verses: [16], label: '16', lines: [{ text: 'For God', indent: 0 }] }],
        fumsToken: null,
      },
    ],
  };
  const push = async (
    context: Awaited<ReturnType<typeof setup>>,
    protocol: number,
    record: SyncRecord,
  ) =>
    context.app.inject({
      method: 'POST',
      url: '/api/v1/sync/push',
      headers: context.headers(context.c.token, protocol),
      payload: { protocolVersion: protocol, records: [record] },
    });
  const stored = (context: Awaited<ReturnType<typeof setup>>) =>
    context.instance
      .pull(context.south.id, 0, 500, PROTOCOL_VERSION)
      .records.find((r) => r.id === 'p1')!.data;

  it('keeps the passage when a version 5 device edits the song', async () => {
    const context = await setup();
    const time = context.time;
    await push(context, 6, song('p1', 'John 3:16', time.now(), { passage }));
    time.advance();
    const edited = await push(context, 5, {
      ...song('p1', 'John 3:16 (read)', time.now()),
      revision: 2,
    });
    expect(edited.statusCode).toBe(200);
    expect(stored(context)).toMatchObject({ title: 'John 3:16 (read)', passage });
  });

  it('lets a version 6 device remove the passage', async () => {
    const context = await setup();
    const time = context.time;
    await push(context, 6, song('p1', 'John 3:16', time.now(), { passage }));
    time.advance();
    await push(context, 6, {
      ...song('p1', 'John 3:16', time.now(), { passage: null }),
      revision: 2,
    });
    expect(stored(context).passage).toBeNull();
  });

  it('never puts a passage song in the Church Library, even from a managing workspace', async () => {
    const context = await setup();
    await context.app.inject({
      method: 'POST',
      url: '/api/v1/sync/push',
      headers: context.headers(context.a.token, 6),
      payload: {
        protocolVersion: 6,
        records: [song('p1', 'John 3:16', context.time.now(), { passage })],
      },
    });
    expect(context.instance.listChurch('song').map((item) => item.id)).not.toContain('p1');
    expect(
      context.instance.listWorkspaceLibrary(context.managing.id, 'song').map((i) => i.id),
    ).not.toContain('p1');
  });

  it('leaves passage songs out of a workspace’s library in the admin app', async () => {
    const context = await setup();
    await push(context, 6, song('p1', 'John 3:16', context.time.now(), { passage }));
    await push(context, 6, song('o1', 'Own song', context.time.now()));
    const ids = context.instance.listWorkspaceLibrary(context.south.id, 'song').map((i) => i.id);
    expect(ids).toContain('o1');
    expect(ids).not.toContain('p1');
  });

  it('still accepts hellos from versions 2 to 5', async () => {
    const context = await setup();
    for (const protocol of [2, 3, 4, 5]) {
      const response = await context.app.inject({
        method: 'GET',
        url: '/api/v1/workspace',
        headers: context.headers(context.c.token, protocol),
      });
      expect(response.statusCode, `version ${protocol}`).toBe(200);
    }
  });
});

describe('live audio and older devices (protocol version 7)', () => {
  it('speaks version 6 to a version 6 server, and its own to a version 7 one', async () => {
    const { negotiateProtocol } = await import('@worship-q/protocol');
    expect(negotiateProtocol(6)).toBe(6);
    expect(negotiateProtocol(7)).toBe(7);
  });

  it('still accepts a version 6 device on a version 7 server', async () => {
    const context = await setup();
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/v1/workspace',
      headers: context.headers(context.c.token, 6),
    });
    expect(response.statusCode).toBe(200);
  });
});

describe('older desktops and YouTube lengths (YouTube control D3)', () => {
  const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const push = async (
    context: Awaited<ReturnType<typeof setup>>,
    protocol: number,
    record: SyncRecord,
  ) =>
    context.app.inject({
      method: 'POST',
      url: '/api/v1/sync/push',
      headers: context.headers(context.c.token, protocol),
      payload: { protocolVersion: protocol, records: [record] },
    });
  const stored = (context: Awaited<ReturnType<typeof setup>>) =>
    context.instance
      .pull(context.south.id, 0, 500, PROTOCOL_VERSION)
      .records.find((r) => r.id === 'w1')!.data;

  it('keeps the length when a version 9 device renames the website', async () => {
    const context = await setup();
    const time = context.time;
    await push(
      context,
      10,
      song('w1', 'Video', time.now(), { website: { url, durationSeconds: 213 } }),
    );
    time.advance();
    const renamed = await push(context, 9, {
      ...song('w1', 'Welcome video', time.now(), { website: { url } }),
      revision: 2,
    });
    expect(renamed.statusCode).toBe(200);
    expect(stored(context)).toMatchObject({
      title: 'Welcome video',
      website: { url, durationSeconds: 213 },
    });
  });

  it('drops the length when a version 9 device changes the address', async () => {
    const context = await setup();
    const time = context.time;
    await push(
      context,
      10,
      song('w1', 'Video', time.now(), { website: { url, durationSeconds: 213 } }),
    );
    time.advance();
    const other = 'https://youtu.be/kJQP7kiw5Fk';
    await push(context, 9, {
      ...song('w1', 'Video', time.now(), { website: { url: other } }),
      revision: 2,
    });
    expect(stored(context).website).toEqual({ url: other });
  });

  it('lets a version 10 device save a website without a length', async () => {
    const context = await setup();
    const time = context.time;
    await push(
      context,
      10,
      song('w1', 'Video', time.now(), { website: { url, durationSeconds: 213 } }),
    );
    time.advance();
    await push(context, 10, {
      ...song('w1', 'Video', time.now(), { website: { url } }),
      revision: 2,
    });
    expect(stored(context).website).toEqual({ url });
  });
});
