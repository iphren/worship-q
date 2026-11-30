import { OFFER_WAIT_MS } from '@worship-q/audio';
import type { IceServer } from '@worship-q/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IceServers } from './iceServers';

const servers = [{ urls: 'stun:stun.example.org' }] as unknown as IceServer[];

describe('the connection servers for live audio (M3.7, C)', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('answers well before a listener gives up, when the server never does', async () => {
    const ice = new IceServers(() => new Promise(() => undefined));
    const got = vi.fn();
    void ice.get().then(got);
    await vi.advanceTimersByTimeAsync(OFFER_WAIT_MS / 2);
    expect(got).toHaveBeenCalledWith([]);
  });

  it('keeps an answer that comes late for the next connection', async () => {
    let answer = (_: { iceServers: IceServer[] }) => undefined as void;
    const fetchList = vi.fn(
      () => new Promise<{ iceServers: IceServer[] }>((done) => (answer = done)),
    );
    const ice = new IceServers(fetchList);
    const first = ice.get();
    await vi.advanceTimersByTimeAsync(OFFER_WAIT_MS / 2);
    expect(await first).toEqual([]);
    answer({ iceServers: servers });
    await vi.advanceTimersByTimeAsync(0);
    expect(await ice.get()).toEqual(servers);
    expect(fetchList).toHaveBeenCalledTimes(1);
  });

  it('reuses an answer, and gives none when the server fails', async () => {
    const fetchList = vi.fn(async () => ({ iceServers: servers }));
    const ice = new IceServers(fetchList);
    expect(await ice.get()).toEqual(servers);
    expect(await ice.get()).toEqual(servers);
    expect(fetchList).toHaveBeenCalledTimes(1);
    expect(await new IceServers(async () => Promise.reject(new Error('off'))).get()).toEqual([]);
  });
});
