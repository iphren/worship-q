import { describe, expect, it, vi } from 'vitest';
import type { CopiedFiles, SavedImage } from '../platform/native';
import {
  IMAGE_LIMIT_MS,
  MediaPaste,
  PASTE_LIMIT_MS,
  isTextField,
  pasteKind,
  pastePlan,
  pasteResult,
  type PasteResult,
  type PasteTarget,
} from './mediaPaste';

const FIELD = { tagName: 'INPUT' };
const BODY = { tagName: 'BODY' };

describe('pasteKind', () => {
  // The type lists M0 recorded (docs/spikes/media-paste.md).
  it('takes files from Finder and Explorer, folders and images included', () => {
    expect(pasteKind(['Files'], false)).toBe('files');
    expect(pasteKind(['Files'], true)).toBe('files');
  });

  it('keeps text with files beside it, as Excel copies', () => {
    expect(pasteKind(['Files', 'text/html', 'text/plain'], false)).toBe('files-with-text');
    expect(pasteKind(['text/plain', 'text/html', 'text/rtf', 'Files'], true)).toBe(
      'files-with-text',
    );
  });

  it('takes an image with only HTML beside it, as a browser copies one', () => {
    // A plain field takes only text/plain, so nothing it would have typed is lost (M2.3).
    expect(pasteKind(['text/html', 'Files'], false)).toBe('files');
    expect(pasteKind(['Files', 'text/html'], true)).toBe('files');
  });

  it('leaves text, HTML and nothing alone', () => {
    expect(pasteKind(['text/plain'], false)).toBe('other');
    expect(pasteKind(['text/plain', 'text/html', 'text/rtf'], true)).toBe('other');
    expect(pasteKind([], false)).toBe('other');
    expect(pasteKind([], true)).toBe('other');
  });

  it('asks about a lone text/uri-list on Windows only', () => {
    expect(pasteKind(['text/uri-list'], true)).toBe('maybe-files');
    expect(pasteKind(['text/uri-list'], false)).toBe('other');
    expect(pasteKind(['text/uri-list', 'text/plain'], true)).toBe('other');
    expect(pasteKind(['text/uri-list', 'text/html'], true)).toBe('other');
    expect(pasteKind(['text/uri-list', 'Files'], true)).toBe('files');
    expect(pasteKind(['text/uri-list', 'Files'], false)).toBe('files');
  });
});

describe('isTextField', () => {
  it('finds fields and editable content', () => {
    expect(isTextField({ tagName: 'INPUT' })).toBe(true);
    expect(isTextField({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTextField({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });

  it('leaves the rest of the page', () => {
    expect(isTextField({ tagName: 'BODY' })).toBe(false);
    expect(isTextField({ tagName: 'BUTTON' })).toBe(false);
    expect(isTextField(null)).toBe(false);
  });
});

describe('pastePlan', () => {
  const free = { inField: false, dialogOpen: false, reading: false, canAdd: true };

  it('stops the names of copied files and reads them, in fields too', () => {
    expect(pastePlan('files', free)).toEqual({ cancel: true, read: true });
    expect(pastePlan('files', { ...free, inField: true })).toEqual({ cancel: true, read: true });
  });

  it('stops the names but reads nothing when files cannot be added now', () => {
    for (const state of [
      { ...free, dialogOpen: true },
      { ...free, canAdd: false },
      { ...free, reading: true },
      { ...free, inField: true, dialogOpen: true },
      { ...free, inField: true, canAdd: false },
    ]) {
      expect(pastePlan('files', state)).toEqual({ cancel: true, read: false });
    }
  });

  it('pastes text with files beside it as usual, reading only outside fields', () => {
    expect(pastePlan('files-with-text', free)).toEqual({ cancel: false, read: true });
    expect(pastePlan('files-with-text', { ...free, inField: true })).toEqual({
      cancel: false,
      read: false,
    });
    expect(pastePlan('files-with-text', { ...free, canAdd: false })).toEqual({
      cancel: false,
      read: false,
    });
  });

  it('asks about a lone text/uri-list without cancelling it, in fields too', () => {
    expect(pastePlan('maybe-files', free)).toEqual({ cancel: false, read: true });
    expect(pastePlan('maybe-files', { ...free, inField: true })).toEqual({
      cancel: false,
      read: true,
    });
    expect(pastePlan('maybe-files', { ...free, reading: true })).toEqual({
      cancel: false,
      read: false,
    });
  });

  it('leaves text alone everywhere', () => {
    for (const state of [free, { ...free, inField: true }, { ...free, reading: true }]) {
      expect(pastePlan('other', state)).toEqual({ cancel: false, read: false });
    }
  });
});

describe('pasteResult', () => {
  const files = (paths: string[], withoutPath = 0) => ({ files: { paths, withoutPath } });

  it('passes on the files that have paths', () => {
    expect(pasteResult('files', files(['/a.pdf', '/b.mp4'], 1))).toEqual({
      kind: 'files',
      paths: ['/a.pdf', '/b.mp4'],
      withoutPath: 1,
    });
    expect(pasteResult('maybe-files', files(['C:\\a.pdf']))?.kind).toBe('files');
  });

  it('says nothing about a clipboard with no files', () => {
    expect(pasteResult('files', files([]))).toBeNull();
    expect(pasteResult('files-with-text', files([]))).toBeNull();
    expect(pasteResult('maybe-files', files([]))).toBeNull();
  });

  it('treats file entries with no path as unreadable', () => {
    expect(pasteResult('files', files([], 2))).toEqual({ kind: 'error', error: 'unreadable' });
  });

  it('passes on blocked access only for a paste that matches C2', () => {
    expect(pasteResult('files', { error: 'blocked' })).toEqual({
      kind: 'error',
      error: 'blocked',
    });
    expect(pasteResult('files-with-text', { error: 'blocked' })).toBeNull();
    expect(pasteResult('maybe-files', { error: 'blocked' })).toBeNull();
  });

  it('passes on files that are listed but cannot be read', () => {
    for (const kind of ['files', 'files-with-text', 'maybe-files'] as const) {
      for (const error of ['unreadable', 'locked', 'timed-out'] as const) {
        expect(pasteResult(kind, { error })).toEqual({ kind: 'error', error });
      }
    }
  });

  it('passes on busy only when files were surely copied', () => {
    expect(pasteResult('files', { error: 'busy' })).toEqual({ kind: 'error', error: 'busy' });
    expect(pasteResult('files-with-text', { error: 'busy' })).toBeNull();
    expect(pasteResult('maybe-files', { error: 'busy' })).toBeNull();
  });

  it('ignores errors that are not about the clipboard', () => {
    expect(pasteResult('files', { error: 'not-main' })).toBeNull();
    expect(pasteResult('files', { error: 'unsupported' })).toBeNull();
    expect(pasteResult('files', { error: 'something else' })).toBeNull();
  });
});

/** A paste that can be held until the test answers it. */
function setup(options: { windows?: boolean } = {}) {
  let dialog = false;
  const reads: { resolve(files: CopiedFiles): void; reject(error: Error): void }[] = [];
  const images: { resolve(image: SavedImage | null): void; reject(error: Error): void }[] = [];
  const discarded: string[] = [];
  const timers: (() => void)[] = [];
  const limits: number[] = [];
  const paste = new MediaPaste({
    windows: options.windows ?? false,
    dialogOpen: () => dialog,
    read: () =>
      new Promise<CopiedFiles>((resolve, reject) => {
        reads.push({ resolve, reject });
      }),
    readImage: () =>
      new Promise<SavedImage | null>((resolve, reject) => {
        images.push({ resolve, reject });
      }),
    discard: (path) => discarded.push(path),
    wait: (ms, done) => {
      timers.push(done);
      limits.push(ms);
      return () => undefined;
    },
  });
  const received: PasteResult[] = [];
  const target = (key = 'calendar 2026-12-06', canAdd = true): PasteTarget => ({
    key,
    canAdd,
    receive: (result) => received.push(result),
  });
  const event = (types: string[], on: object = BODY) => {
    const preventDefault = vi.fn();
    paste.onPaste({ types, target: on, preventDefault });
    return preventDefault;
  };
  return {
    paste,
    reads,
    images,
    discarded,
    limits,
    timers,
    received,
    target,
    event,
    openDialog: () => (dialog = true),
    settle: () => new Promise((resolve) => setTimeout(resolve, 0)),
  };
}

describe('MediaPaste', () => {
  it('reads once and hands the files to the page', async () => {
    const t = setup();
    t.paste.register(t.target());
    const cancel = t.event(['Files'], FIELD);
    expect(cancel).toHaveBeenCalledOnce();
    expect(t.reads).toHaveLength(1);
    t.reads[0]!.resolve({ paths: ['/a.pdf'], withoutPath: 0 });
    await t.settle();
    expect(t.received).toEqual([{ kind: 'files', paths: ['/a.pdf'], withoutPath: 0 }]);
  });

  it('stops names but reads nothing with no page to take files', () => {
    const t = setup();
    expect(t.event(['Files'])).toHaveBeenCalledOnce();
    expect(t.event(['Files'], FIELD)).toHaveBeenCalledOnce();
    expect(t.reads).toHaveLength(0);
  });

  it('stops names but reads nothing for viewers and read-only run sheets', () => {
    const t = setup();
    t.paste.register(t.target('present 2026-12-06', false));
    expect(t.event(['Files'], FIELD)).toHaveBeenCalledOnce();
    expect(t.reads).toHaveLength(0);
  });

  it('stops names but reads nothing while a dialog is open', () => {
    const t = setup();
    t.paste.register(t.target());
    t.openDialog();
    expect(t.event(['Files'], FIELD)).toHaveBeenCalledOnce();
    expect(t.reads).toHaveLength(0);
  });

  it('pastes text as usual, on every page', () => {
    const t = setup({ windows: true });
    for (const target of [null, t.target(), t.target('songs', false)]) {
      if (target) t.paste.register(target);
      expect(t.event(['text/plain'], FIELD)).not.toHaveBeenCalled();
      expect(t.event(['text/plain', 'text/html', 'Files'], FIELD)).not.toHaveBeenCalled();
    }
    expect(t.reads).toHaveLength(0);
  });

  it('reads text with files beside it outside fields, without cancelling it', () => {
    const t = setup();
    t.paste.register(t.target());
    expect(t.event(['Files', 'text/html', 'text/plain'])).not.toHaveBeenCalled();
    expect(t.reads).toHaveLength(1);
  });

  it('cancels another paste of files while one is read, without reading it', async () => {
    const t = setup({ windows: true });
    t.paste.register(t.target());
    t.event(['Files']);
    expect(t.event(['Files'], FIELD)).toHaveBeenCalledOnce();
    expect(t.event(['text/plain'], FIELD)).not.toHaveBeenCalled();
    expect(t.event(['text/uri-list'], FIELD)).not.toHaveBeenCalled();
    expect(t.reads).toHaveLength(1);
    t.reads[0]!.resolve({ paths: [], withoutPath: 0 });
    await t.settle();
    // Still reading: with no files, an image is looked for.
    t.event(['Files']);
    expect(t.reads).toHaveLength(1);
    t.images[0]!.resolve(null);
    await t.settle();
    t.event(['Files']);
    expect(t.reads).toHaveLength(2);
  });

  it('asks about a lone text/uri-list on Windows, in fields too, without cancelling it', async () => {
    const t = setup({ windows: true });
    t.paste.register(t.target());
    expect(t.event(['text/uri-list'], FIELD)).not.toHaveBeenCalled();
    expect(t.reads).toHaveLength(1);
    t.reads[0]!.reject(new Error('locked'));
    await t.settle();
    expect(t.received).toEqual([{ kind: 'error', error: 'locked' }]);
  });

  it('leaves a lone text/uri-list alone on macOS', () => {
    const t = setup();
    t.paste.register(t.target());
    expect(t.event(['text/uri-list'], FIELD)).not.toHaveBeenCalled();
    expect(t.event(['text/uri-list'])).not.toHaveBeenCalled();
    expect(t.reads).toHaveLength(0);
  });

  it('passes on blocked access only for a paste that matches C2', async () => {
    const t = setup();
    t.paste.register(t.target());
    t.event(['Files', 'text/plain']);
    t.reads[0]!.reject(new Error('blocked'));
    await t.settle();
    expect(t.received).toEqual([]);
    t.event(['Files']);
    t.reads[1]!.reject(new Error('blocked'));
    await t.settle();
    expect(t.received).toEqual([{ kind: 'error', error: 'blocked' }]);
  });

  it('drops a late result after the destination changes', async () => {
    const t = setup();
    const remove = t.paste.register(t.target('calendar 2026-12-06'));
    t.event(['Files']);
    remove();
    t.paste.register(t.target('calendar 2026-12-13'));
    t.reads[0]!.resolve({ paths: ['/a.pdf'], withoutPath: 0 });
    await t.settle();
    expect(t.received).toEqual([]);
  });

  it('drops a late result when a dialog has opened', async () => {
    const t = setup();
    t.paste.register(t.target());
    t.event(['Files']);
    t.openDialog();
    t.reads[0]!.resolve({ paths: ['/a.pdf'], withoutPath: 0 });
    await t.settle();
    expect(t.received).toEqual([]);
  });

  it('drops a late result after the page closes', async () => {
    const t = setup();
    const remove = t.paste.register(t.target());
    t.event(['Files']);
    remove();
    t.reads[0]!.resolve({ paths: ['/a.pdf'], withoutPath: 0 });
    await t.settle();
    expect(t.received).toEqual([]);
  });

  it('removes only its own destination', () => {
    const t = setup();
    const removeOld = t.paste.register(t.target('songs'));
    t.paste.register(t.target('calendar 2026-12-06'));
    removeOld();
    t.event(['Files']);
    expect(t.reads).toHaveLength(1);
  });

  it('stops waiting after its limit, says so, and ignores the late answer', async () => {
    const t = setup();
    t.paste.register(t.target());
    t.event(['Files']);
    t.timers[0]!();
    await t.settle();
    expect(t.received).toEqual([{ kind: 'error', error: 'timed-out' }]);
    t.reads[0]!.resolve({ paths: ['/a.pdf'], withoutPath: 0 });
    await t.settle();
    expect(t.received).toHaveLength(1);
    // The next paste is read; the native core says whether it is still busy.
    t.event(['Files']);
    expect(t.reads).toHaveLength(2);
  });
});

describe('pasting a copied image (M2.3, C9)', () => {
  const IMAGE: SavedImage = { path: '/data/pasted/1-0.png', bytes: 1000, width: 64, height: 48 };
  const none = { paths: [], withoutPath: 0 };
  const READING: PasteResult = { kind: 'image-reading', read: 1 };

  /** Pastes `types`, finds no files, and starts reading an image. */
  async function reading(types = ['Files'], on: object = BODY) {
    const t = setup();
    t.paste.register(t.target());
    t.event(types, on);
    t.reads[0]!.resolve(none);
    await t.settle();
    return t;
  }

  it('tells the page an image is being read, then hands it over', async () => {
    const t = await reading();
    expect(t.images).toHaveLength(1);
    expect(t.received).toEqual([READING]);
    t.images[0]!.resolve(IMAGE);
    await t.settle();
    expect(t.received).toEqual([READING, { kind: 'image', image: IMAGE, read: 1 }]);
  });

  it('numbers each read, so the page can tell a late one from the next', async () => {
    const t = await reading();
    t.images[0]!.resolve(null);
    await t.settle();
    t.event(['Files']);
    t.reads[1]!.resolve(none);
    await t.settle();
    expect(t.received.filter((r) => r.kind === 'image-reading')).toEqual([
      READING,
      { kind: 'image-reading', read: 2 },
    ]);
  });

  it('uses copied files before an image', async () => {
    const t = setup();
    t.paste.register(t.target());
    t.event(['Files']);
    t.reads[0]!.resolve({ paths: ['/a.png'], withoutPath: 0 });
    await t.settle();
    expect(t.images).toHaveLength(0);
    expect(t.received.map((r) => r.kind)).toEqual(['files']);
  });

  it('tells the page when there was no image after all', async () => {
    const t = await reading();
    t.images[0]!.resolve(null);
    await t.settle();
    expect(t.received).toEqual([READING, { kind: 'no-image', read: 1 }]);
  });

  it('opens an image with only HTML beside it in a field, cancelling the paste', async () => {
    const t = setup();
    t.paste.register(t.target());
    expect(t.event(['Files', 'text/html'], FIELD)).toHaveBeenCalledOnce();
    t.reads[0]!.resolve(none);
    await t.settle();
    expect(t.images).toHaveLength(1);
  });

  it('pastes an image with text beside it as usual in a field, and opens it outside one', async () => {
    const t = setup();
    t.paste.register(t.target());
    const types = ['Files', 'text/html', 'text/plain'];
    expect(t.event(types, FIELD)).not.toHaveBeenCalled();
    expect(t.reads).toHaveLength(0);
    expect(t.event(types)).not.toHaveBeenCalled();
    t.reads[0]!.resolve(none);
    await t.settle();
    expect(t.images).toHaveLength(1);
  });

  it('opens an image with nothing beside it in a field too, typing nothing', async () => {
    const t = setup();
    t.paste.register(t.target());
    expect(t.event(['Files'], FIELD)).toHaveBeenCalledOnce();
    t.reads[0]!.resolve(none);
    await t.settle();
    expect(t.images).toHaveLength(1);
  });

  it('never looks for an image behind a lone text/uri-list', async () => {
    const t = setup({ windows: true });
    t.paste.register(t.target());
    t.event(['text/uri-list']);
    t.reads[0]!.resolve(none);
    await t.settle();
    expect(t.images).toHaveLength(0);
  });

  it('passes on why an image could not be saved', async () => {
    const cases: [string, PasteResult | null][] = [
      ['image-too-large', { kind: 'error', error: 'image-too-large', read: 1 }],
      ['image-unreadable', { kind: 'error', error: 'image-unreadable', read: 1 }],
      ['unreadable', { kind: 'error', error: 'image-unreadable', read: 1 }],
      [
        'failed:No space left on device',
        { kind: 'error', error: 'image-failed', detail: 'No space left on device', read: 1 },
      ],
      ['locked', { kind: 'error', error: 'image-locked', read: 1 }],
      ['busy', { kind: 'error', error: 'image-slow', read: 1 }],
      ['timed-out', { kind: 'error', error: 'image-slow', read: 1 }],
      ['not-main', { kind: 'no-image', read: 1 }],
    ];
    for (const [code, expected] of cases) {
      const t = await reading();
      t.images[0]!.reject(new Error(code));
      await t.settle();
      expect(t.received).toEqual([READING, expected]);
    }
  });

  it('gives an image 30 s, and removes one that comes later', async () => {
    const t = await reading();
    expect(t.limits).toEqual([PASTE_LIMIT_MS, IMAGE_LIMIT_MS]);
    expect(IMAGE_LIMIT_MS).toBe(30_000);
    t.timers[1]!();
    await t.settle();
    expect(t.received).toEqual([READING, { kind: 'error', error: 'image-slow', read: 1 }]);
    t.images[0]!.resolve(IMAGE);
    await t.settle();
    expect(t.discarded).toEqual([IMAGE.path]);
    expect(t.received).toHaveLength(2);
  });

  it('removes an image that arrives after the destination changed', async () => {
    const t = setup();
    const remove = t.paste.register(t.target('calendar 2026-12-06'));
    t.event(['Files']);
    t.reads[0]!.resolve(none);
    await t.settle();
    remove();
    t.images[0]!.resolve(IMAGE);
    await t.settle();
    expect(t.received).toEqual([READING]);
    expect(t.discarded).toEqual([IMAGE.path]);
  });

  it("still hands an image over once the page's own dialog has opened for it", async () => {
    const t = await reading();
    t.openDialog();
    t.images[0]!.resolve(IMAGE);
    await t.settle();
    expect(t.received).toEqual([READING, { kind: 'image', image: IMAGE, read: 1 }]);
    expect(t.discarded).toEqual([]);
  });

  it('does not look for an image once a dialog has opened before the files were read', async () => {
    const t = setup();
    t.paste.register(t.target());
    t.event(['Files']);
    t.openDialog();
    t.reads[0]!.resolve(none);
    await t.settle();
    expect(t.images).toHaveLength(0);
    expect(t.received).toEqual([]);
  });
});
