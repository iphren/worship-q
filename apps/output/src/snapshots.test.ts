import type { LiveSnapshot, RelayToOutput } from '@worship-q/protocol';
import { buildFrame, videoTarget } from '@worship-q/renderer';
import { describe, expect, it } from 'vitest';
import { SnapshotReader } from './snapshots';

const START = Date.parse('2026-12-20T10:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

/** What the coordinator sends at `sentAt`, by its own clock, of a video started at START. */
function message(
  kind: 'video' | 'youtube',
  sentAt: number | null,
  changes: { coordinatorId?: string; video?: Record<string, unknown> } = {},
) {
  const presented =
    kind === 'video'
      ? { kind, pieces: [{ id: 'p1', lines: [], video: { file: 'video-1.mp4' } }] }
      : {
          kind: 'website',
          websiteUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          pieces: [{ id: 'p1', lines: [] }],
        };
  return {
    type: 'snapshot',
    ...(sentAt === null ? {} : { sentAt: iso(sentAt) }),
    snapshot: {
      revision: 1,
      coordinatorId: changes.coordinatorId ?? 'A',
      state: {
        status: 'live',
        blank: false,
        video: {
          itemId: 'v1',
          playing: true,
          position: 40,
          at: iso(START),
          durationSeconds: 200,
          ...changes.video,
        },
      },
      presented: { itemId: 'v1', pieceId: 'p1', songId: 's1', title: 'Clip', ...presented },
    } as unknown as LiveSnapshot,
  } as Extract<RelayToOutput, { type: 'snapshot' }>;
}

/** Where the page plays the video at `now`, by the page's clock. */
function playedAt(snapshot: LiveSnapshot, now: number): number {
  const frame = buildFrame({
    kind: 'slideshow',
    snapshot,
    look: null,
    fontAvailable: false,
    fileUrl: (name) => name,
  });
  return videoTarget((frame.video ?? frame.website?.video)!, now);
}

describe.each(['video', 'youtube'] as const)('a %s on a page whose clock is off', (kind) => {
  it.each([
    ['20 s ahead', 20_000],
    ['20 s behind', -20_000],
    ['the same', 0],
  ])('plays where the coordinator has it, opened mid-video with a clock %s', (_name, skew) => {
    const reader = new SnapshotReader();
    // Opened 30 s in, so its first snapshot is of a clock taken long before.
    const sent = START + 30_000;
    const arrived = sent + 40 + skew;
    const snapshot = reader.read(message(kind, sent), arrived);
    expect(Math.abs(playedAt(snapshot, arrived) - 70.04)).toBeLessThan(0.5);
    expect(Math.abs(playedAt(snapshot, arrived + 10_000) - 80.04)).toBeLessThan(0.5);
  });
});

describe('the coordinator’s clock on a page', () => {
  it('is not held back by one slow snapshot', () => {
    const reader = new SnapshotReader();
    const skew = 20_000;
    reader.read(message('video', START), START + 40 + skew);
    const arrived = START + 5000 + 3000 + skew;
    const snapshot = reader.read(message('video', START + 5000), arrived);
    expect(playedAt(snapshot, arrived)).toBeCloseTo(47.96);
  });

  it('is learned again from another coordinator', () => {
    const reader = new SnapshotReader();
    reader.read(message('video', START), START - 20_000);
    // This one's clock is the page's.
    const later = START + 1000;
    const snapshot = reader.read(message('video', later, { coordinatorId: 'B' }), later);
    expect(playedAt(snapshot, later)).toBeCloseTo(41);
  });

  it('is taken as the page’s own from an older desktop, as before', () => {
    const sent = message('video', null);
    expect(new SnapshotReader().read(sent, START + 5000)).toBe(sent.snapshot);
  });
});
