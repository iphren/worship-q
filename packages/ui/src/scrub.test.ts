import { describe, expect, it } from 'vitest';
import { scrubStep, type ScrubEvent } from './scrub';

/** Where the scrubber is left after these events, and the positions the video was moved to. */
function play(...events: ScrubEvent[]) {
  let dragging: number | null = null;
  const seeks: number[] = [];
  for (const event of events) {
    const step = scrubStep(dragging, event);
    dragging = step.dragging;
    if (step.seek !== null) seeks.push(step.seek);
  }
  return { dragging, seeks };
}

describe('a video’s scrubber', () => {
  it('follows the video again after a click on a playing one', () => {
    // As Chromium sends them when the video has played on while the button was down.
    const events: ScrubEvent[] = [
      { type: 'input', value: 51.8 },
      { type: 'release' },
      { type: 'change', value: 12.8 },
    ];
    expect(play(...events)).toEqual({ dragging: null, seeks: [51.8] });
    // Clicked again, it moves once more and is not left behind either.
    expect(play(...events, ...events)).toEqual({ dragging: null, seeks: [51.8, 51.8] });
  });

  it('shows where it is dragged, and moves the video only once released', () => {
    expect(play({ type: 'input', value: 20 }, { type: 'input', value: 30 })).toEqual({
      dragging: 30,
      seeks: [],
    });
    expect(
      play({ type: 'input', value: 20 }, { type: 'input', value: 30 }, { type: 'release' }),
    ).toEqual({ dragging: null, seeks: [30] });
  });

  it('moves the video with a key, whose change comes before its release', () => {
    expect(
      play({ type: 'input', value: 12.9 }, { type: 'change', value: 12.9 }, { type: 'release' }),
    ).toEqual({ dragging: null, seeks: [12.9] });
  });

  it('moves nothing when only released, or when the drag is cancelled', () => {
    expect(play({ type: 'release' })).toEqual({ dragging: null, seeks: [] });
    expect(play({ type: 'input', value: 20 }, { type: 'cancel' })).toEqual({
      dragging: null,
      seeks: [],
    });
  });
});
