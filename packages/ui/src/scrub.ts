import { useState, type ChangeEvent } from 'react';

/** What happened on a video's scrubber: a browser event, or the end of a drag. */
export type ScrubEvent =
  { type: 'input' | 'change'; value: number } | { type: 'release' } | { type: 'cancel' };

/**
 * Where a scrubber is being dragged to after an event, null when it is not and follows the
 * video, and the position to move the video to, if any.
 */
export function scrubStep(
  dragging: number | null,
  event: ScrubEvent,
): { dragging: number | null; seek: number | null } {
  switch (event.type) {
    case 'input':
      return { dragging: event.value, seek: null };
    case 'change':
      // Every move by hand is an `input`. Chromium also sends `change` after the release,
      // when the video played on during the press, with the video's old position: React
      // passes it on, as the position it wrote was rounded to the input's step. Taken as a
      // move, it would leave the scrubber there with nothing to release it.
      return { dragging, seek: null };
    case 'release':
      return { dragging: null, seek: dragging };
    case 'cancel':
      return { dragging: null, seek: null };
  }
}

/**
 * Drags a video's scrubber, a range input: `dragging` is the position to show instead of the
 * video's, and `seek` moves the video once the pointer or key is released.
 */
export function useScrub(seek: (seconds: number) => void) {
  const [dragging, setDragging] = useState<number | null>(null);
  const on = (event: ScrubEvent) => {
    const step = scrubStep(dragging, event);
    if (step.seek !== null) seek(step.seek);
    setDragging(step.dragging);
  };
  return {
    dragging,
    scrubProps: {
      onChange: (event: ChangeEvent<HTMLInputElement>) =>
        on({
          type: event.nativeEvent.type === 'change' ? 'change' : 'input',
          value: Number(event.target.value),
        }),
      onPointerUp: () => on({ type: 'release' }),
      onPointerCancel: () => on({ type: 'cancel' }),
      onKeyUp: () => on({ type: 'release' }),
    },
  };
}
