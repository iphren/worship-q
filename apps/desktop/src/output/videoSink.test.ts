import { describe, expect, it, vi } from 'vitest';
import { VideoSink } from './videoSink';

describe('the slideshow videos’ audio output (U24)', () => {
  it('applies the chosen output again for every video shown, without listing devices', async () => {
    const find = vi.fn(async () => 'hall');
    const apply = vi.fn(async () => undefined);
    const sink = new VideoSink(find, apply);
    await sink.chosen();
    // A video, another item, and the video again: a new element each time.
    await sink.videoShown();
    await sink.videoShown();
    expect(apply.mock.calls).toEqual([['hall'], ['hall'], ['hall']]);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it('gives a video shown after a change the new output, or leaves it on the default', async () => {
    let id = 'hall';
    const apply = vi.fn(async () => undefined);
    const sink = new VideoSink(async () => id, apply);
    await sink.chosen();
    id = 'desk';
    await sink.chosen();
    await sink.videoShown();
    expect(apply).toHaveBeenLastCalledWith('desk');
    id = '';
    await sink.chosen();
    expect(apply).toHaveBeenLastCalledWith('');
    apply.mockClear();
    await sink.videoShown();
    expect(apply).not.toHaveBeenCalled();
  });

  it('moves a video shown before the output is found once it is', async () => {
    let found: (id: string) => void = () => undefined;
    const apply = vi.fn(async () => undefined);
    const sink = new VideoSink(() => new Promise((resolve) => (found = resolve)), apply);
    const opening = sink.chosen();
    await sink.videoShown();
    expect(apply).not.toHaveBeenCalled();
    found('hall');
    await opening;
    expect(apply.mock.calls).toEqual([['hall']]);
  });

  it('keeps the later of two choices, whichever is found first', async () => {
    const found: Array<(id: string) => void> = [];
    const apply = vi.fn(async () => undefined);
    const sink = new VideoSink(() => new Promise((resolve) => found.push(resolve)), apply);
    const choices = [sink.chosen(), sink.chosen()];
    found[1]!('desk');
    found[0]!('hall');
    await Promise.all(choices);
    await sink.videoShown();
    expect(apply.mock.calls).toEqual([['desk'], ['desk']]);
  });
});
