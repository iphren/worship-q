import { describe, expect, it, vi } from 'vitest';
import { FirewallWatch, needsAllowing, shouldRelisten, type FirewallStatus } from './firewall';

const PRIVATE = 2;
const PUBLIC = 4;
const status = (coverage: FirewallStatus['coverage'], profiles = PRIVATE): FirewallStatus => ({
  supported: true,
  coverage,
  profiles,
});

describe('the Windows firewall (native apps M3.4)', () => {
  it('warns only where Windows keeps phones out', () => {
    expect(needsAllowing(null)).toBe(false);
    expect(needsAllowing({ supported: false, coverage: null, profiles: 0 })).toBe(false);
    expect(needsAllowing(status('allowed'))).toBe(false);
    expect(needsAllowing(status('not-allowed'))).toBe(true);
    expect(needsAllowing(status('blocked'))).toBe(true);
  });

  it('listens again when the network type changes, or once allowed', () => {
    expect(shouldRelisten(null, status('allowed'))).toBe(false);
    expect(shouldRelisten(status('allowed'), status('allowed'))).toBe(false);
    expect(shouldRelisten(status('allowed', PUBLIC), status('not-allowed', PRIVATE))).toBe(true);
    expect(shouldRelisten(status('not-allowed'), status('allowed'))).toBe(true);
    expect(shouldRelisten(status('blocked'), status('allowed'))).toBe(true);
    expect(shouldRelisten(status('allowed'), status('blocked'))).toBe(false);
  });

  it('allows with one prompt, then listens again', async () => {
    let reading = status('not-allowed');
    const relisten = vi.fn();
    const allow = vi.fn(async () => {
      reading = status('allowed');
      return true;
    });
    const watch = new FirewallWatch({ read: async () => reading, allow, relisten });
    await watch.refresh();
    expect(needsAllowing(watch.status)).toBe(true);
    await watch.allow();
    expect(allow).toHaveBeenCalledTimes(1);
    expect(relisten).toHaveBeenCalledTimes(1);
    expect(watch.allowState).toBe('idle');
    expect(needsAllowing(watch.status)).toBe(false);
  });

  it('says so when the prompt is declined, and changes nothing', async () => {
    const relisten = vi.fn();
    const watch = new FirewallWatch({
      read: async () => status('blocked'),
      allow: async () => false,
      relisten,
    });
    await watch.refresh();
    await watch.allow();
    expect(watch.allowState).toBe('refused');
    expect(relisten).not.toHaveBeenCalled();
    const failing = new FirewallWatch({
      read: async () => status('blocked'),
      allow: async () => Promise.reject(new Error('netsh-1')),
      relisten,
    });
    await failing.allow();
    expect(failing.allowState).toBe('failed');
  });

  it('reads once and stops away from Windows', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => ({ supported: false, coverage: null, profiles: 0 }));
    const watch = new FirewallWatch({ read, allow: async () => false, relisten: vi.fn() });
    await watch.start();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(read).toHaveBeenCalledTimes(1);
    watch.stop();
    vi.useRealTimers();
  });
});
