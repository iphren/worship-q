import type { AdminLiveView } from '@worship-q/protocol';
import { buildFrame, videoTarget } from '@worship-q/renderer';
import { describe, expect, it } from 'vitest';
import { LiveViewReader } from './liveView';

type LiveOn = Extract<AdminLiveView, { live: true }>;

const START = Date.parse('2026-12-20T10:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

/** What the server answers at `sentAt`, by its own clock, of a video started at START. */
function view(sentAt: number | null): LiveOn {
  return {
    live: true,
    ...(sentAt === null ? {} : { sentAt: iso(sentAt) }),
    snapshot: {
      coordinatorId: 'A',
      state: {
        status: 'live',
        blank: false,
        video: { itemId: 'v1', playing: true, position: 40, at: iso(START), durationSeconds: 200 },
      },
      presented: {
        itemId: 'v1',
        pieceId: 'p1',
        kind: 'video',
        pieces: [{ id: 'p1', lines: [], video: { file: 'video-1.mp4' } }],
      },
    },
  } as unknown as LiveOn;
}

/** Where the preview plays the video at `now`, by the browser's clock. */
function playedAt(shown: AdminLiveView, now: number): number {
  const frame = buildFrame({
    kind: 'slideshow',
    snapshot: (shown as LiveOn).snapshot,
    look: null,
    fontAvailable: false,
    fileUrl: (name) => name,
  });
  return videoTarget(frame.video!, now);
}

describe('the live preview’s video in a browser whose clock is off', () => {
  it.each([
    ['20 s ahead', 20_000],
    ['20 s behind', -20_000],
    ['the same', 0],
  ])('plays where the server has it with a clock %s', (_name, skew) => {
    const reader = new LiveViewReader();
    const arrived = START + 30_000 + 40 + skew;
    const shown = reader.read(view(START + 30_000), arrived);
    expect(Math.abs(playedAt(shown, arrived) - 70.04)).toBeLessThan(0.5);
  });

  it('leaves a view with no video, or from an older server, as it is', () => {
    const reader = new LiveViewReader();
    const none: AdminLiveView = { live: false };
    expect(reader.read(none, START)).toBe(none);
    const older = view(null);
    expect(reader.read(older, START)).toBe(older);
  });
});
