import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_OUTPUT_EVERY_MS, watchDefaultOutput } from './defaultOutput';

describe('the system’s default audio output', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('is read at once and again as it changes, until stopped', async () => {
    let name: string | null = 'Speakers';
    const read = vi.fn(async () => name);
    const show = vi.fn();
    const stop = watchDefaultOutput(read, show);
    await vi.advanceTimersByTimeAsync(0);
    expect(show).toHaveBeenLastCalledWith('Speakers');
    name = 'Hall';
    await vi.advanceTimersByTimeAsync(DEFAULT_OUTPUT_EVERY_MS);
    expect(show).toHaveBeenLastCalledWith('Hall');
    name = null;
    await vi.advanceTimersByTimeAsync(DEFAULT_OUTPUT_EVERY_MS);
    expect(show).toHaveBeenLastCalledWith(null);
    stop();
    await vi.advanceTimersByTimeAsync(DEFAULT_OUTPUT_EVERY_MS * 3);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('has no name after a read that fails, and recovers', async () => {
    const read = vi.fn<() => Promise<string | null>>();
    read.mockRejectedValueOnce(new Error('no such command')).mockResolvedValue('Hall');
    const show = vi.fn();
    const stop = watchDefaultOutput(read, show);
    await vi.advanceTimersByTimeAsync(0);
    expect(show).toHaveBeenLastCalledWith(null);
    await vi.advanceTimersByTimeAsync(DEFAULT_OUTPUT_EVERY_MS);
    expect(show).toHaveBeenLastCalledWith('Hall');
    stop();
  });

  it('waits for a slow read, and shows nothing that arrives after stopping', async () => {
    let answer: (name: string) => void = () => undefined;
    const read = vi.fn(() => new Promise<string>((resolve) => (answer = resolve)));
    const show = vi.fn();
    const stop = watchDefaultOutput(read, show);
    await vi.advanceTimersByTimeAsync(DEFAULT_OUTPUT_EVERY_MS * 3);
    expect(read).toHaveBeenCalledTimes(1);
    stop();
    answer('Late');
    await vi.advanceTimersByTimeAsync(0);
    expect(show).not.toHaveBeenCalled();
  });
});
