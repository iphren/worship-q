import { t } from '@worship-q/i18n/desktop';
import { describe, expect, it } from 'vitest';
import type { PastedFile } from '../platform/native';
import type { MediaOffer } from './media';
import {
  addable,
  addOnce,
  addPasted,
  imageName,
  imageReview,
  namedReview,
  pasteStep,
  suggestedImageName,
  prepareReview,
  reviewFile,
  type Review,
  type ReviewFile,
} from './mediaReview';
import { queueProblem, type QueueChecks } from './uploads';

const MB = 1024 * 1024;

const OFFER: MediaOffer = {
  decks: true,
  images: true,
  videos: true,
  limits: { image: 25 * MB, deck: 100 * MB, video: 2048 * MB },
  current: true,
};

/** A church server that takes everything, on a Mac. */
const CHURCH: QueueChecks = {
  platform: 'macos',
  offer: OFFER,
  localVideos: false,
  connected: true,
};
/** No church server: videos stay here, the rest goes to the public server once joined. */
const PUBLIC: QueueChecks = {
  platform: 'macos',
  offer: { ...OFFER, limits: { ...OFFER.limits, video: Number.MAX_SAFE_INTEGER } },
  localVideos: true,
  connected: true,
};

const file = (path: string, bytes = MB): PastedFile => ({ state: 'file', path, bytes });

describe('reviewFile', () => {
  it('lists a file the queue would take, with its name, kind and size', () => {
    expect(reviewFile(file('/Users/a/诗歌 幻灯片.pptx', 3 * MB), CHURCH)).toEqual({
      path: '/Users/a/诗歌 幻灯片.pptx',
      name: '诗歌 幻灯片.pptx',
      kind: 'slides',
      bytes: 3 * MB,
      problem: null,
    });
    expect(reviewFile(file('C:\\Users\\a\\Song.PDF'), CHURCH).name).toBe('Song.PDF');
  });

  it('gives the reason for a file that cannot be added', () => {
    expect(reviewFile(file('/a/notes.txt'), CHURCH)).toMatchObject({
      kind: null,
      problem: t('media.unsupported'),
    });
    expect(reviewFile({ state: 'folder', path: '/a/photos.png' }, CHURCH)).toMatchObject({
      kind: null,
      bytes: null,
      problem: t('media.folder'),
    });
    expect(reviewFile({ state: 'gone', path: '/a/b.mp4' }, CHURCH).problem).toBe(
      t('media.fileGone', { path: '/a/b.mp4' }),
    );
    expect(reviewFile(file('/a/b.mp4', 0), CHURCH).problem).toBe(t('media.empty'));
  });

  it('lists a file whose check took too long as one that could not be read', () => {
    expect(reviewFile({ state: 'slow', path: 'Z:\\b.mp4' }, CHURCH)).toEqual({
      path: 'Z:\\b.mp4',
      name: 'b.mp4',
      kind: 'video',
      bytes: null,
      problem: t('media.notReadable'),
    });
  });

  it('holds files to their limits, at, under and over', () => {
    const image = (bytes: number) => reviewFile(file('/a/b.png', bytes), CHURCH).problem;
    expect(image(25 * MB)).toBeNull();
    expect(image(25 * MB - 1)).toBeNull();
    expect(image(25 * MB + 1)).toBe(queueProblem('image', '/a/b.png', 25 * MB + 1, CHURCH));
    expect(image(25 * MB + 1)).not.toBeNull();
  });

  it('refuses a kind the server does not take', () => {
    const old = { ...CHURCH, offer: { ...OFFER, images: false, videos: false, current: false } };
    expect(reviewFile(file('/a/b.mp4'), old).problem).toBe(t('media.needsServerUpdate'));
    expect(reviewFile(file('/a/b.pptx'), old).problem).toBeNull();
  });

  it('refuses HEIC on Windows, and lists it on a Mac however large', () => {
    const windows = { ...CHURCH, platform: 'windows' };
    expect(reviewFile(file('C:\\a\\IMG_1.HEIC'), windows).problem).toBe(t('media.heicWindows'));
    // The JPEG made from it is checked against the image limit, by the queue.
    expect(reviewFile(file('/a/IMG_1.heic', 60 * MB), CHURCH).problem).toBeNull();
    expect(reviewFile(file('/a/IMG_1.heic', 0), CHURCH).problem).toBe(t('media.empty'));
  });

  it('keeps videos here with no limit without a church server', () => {
    expect(reviewFile(file('/a/b.mp4', 9000 * MB), PUBLIC).problem).toBeNull();
    const unreached = { ...PUBLIC, connected: false };
    expect(reviewFile(file('/a/b.mp4'), unreached).problem).toBeNull();
    // Decks and images need the public server, which could not be joined.
    expect(reviewFile(file('/a/b.pdf'), unreached).problem).toBe(t('media.publicUnreachable'));
    expect(reviewFile(file('/a/b.pdf', 101 * MB), PUBLIC).problem).not.toBeNull();
  });

  it('says to connect when there is no server at all', () => {
    const none = { ...CHURCH, offer: null, connected: false };
    expect(reviewFile(file('/a/b.mp4'), none).problem).toBe(t('media.needsServer'));
  });
});

describe('queueProblem', () => {
  it('leaves the size out when it is not given', () => {
    expect(queueProblem('image', '/a/b.png', null, CHURCH)).toBeNull();
  });
});

describe('prepareReview', () => {
  const checks = async () => CHURCH;

  it('keeps the clipboard order, the same name from two folders, and counts unreadable files', async () => {
    const paths = ['/b/song.pdf', '/a/notes.txt', '/a/song.pdf'];
    const review = await prepareReview(
      { paths, withoutPath: 2 },
      { check: async (given) => given.map((path) => file(path)), checks },
    );
    expect(review.files.map((f) => f.path)).toEqual(paths);
    expect(review.unreadable).toBe(2);
    expect(addable(review).map((f) => f.path)).toEqual(['/b/song.pdf', '/a/song.pdf']);
  });

  it('lists only files that cannot be added with nothing to add', async () => {
    const review = await prepareReview(
      { paths: ['/a/notes.txt'], withoutPath: 0 },
      { check: async (given) => given.map((path) => file(path)), checks },
    );
    expect(review.files).toHaveLength(1);
    expect(addable(review)).toEqual([]);
  });

  it('uses the paths made long again', async () => {
    const review = await prepareReview(
      { paths: ['C:\\a\\LONGPA~1.MP4'], withoutPath: 0 },
      { check: async () => [file('C:\\a\\a long path.mp4')], checks },
    );
    expect(review.files[0]).toMatchObject({
      path: 'C:\\a\\a long path.mp4',
      name: 'a long path.mp4',
    });
  });

  it('lists every file as unreadable when the check fails, never as an empty clipboard', async () => {
    const review = await prepareReview(
      { paths: ['/a/b.mp4', '/a/c.pdf'], withoutPath: 0 },
      {
        check: async () => {
          throw new Error('no answer');
        },
        checks,
      },
    );
    expect(review.files.map((f) => f.problem)).toEqual([
      t('media.notReadable'),
      t('media.notReadable'),
    ]);
  });
});

describe('addPasted', () => {
  const row = (path: string, problem: string | null = null): ReviewFile => ({
    path,
    name: path.slice(3),
    kind: 'video',
    bytes: MB,
    problem,
  });
  const listed: Review = {
    files: [row('/a/1.mp4'), row('/a/x.txt', 'no'), row('/a/2.mp4')],
    unreadable: 0,
  };

  function deps(
    options: {
      problems?: (string | null)[];
      recheck?: (paths: readonly string[]) => ReviewFile[];
    } = {},
  ) {
    const problems = [...(options.problems ?? [])];
    const queued: string[][] = [];
    const rechecked: string[][] = [];
    return {
      queued,
      rechecked,
      deps: {
        destinationProblem: () => (problems.length > 0 ? problems.shift()! : null),
        recheck: async (paths: readonly string[]) => {
          rechecked.push([...paths]);
          return options.recheck ? options.recheck(paths) : paths.map((path) => row(path));
        },
        queue: (paths: readonly string[]) => queued.push([...paths]),
      },
    };
  }

  it('checks the files that could be added again, then queues them in order', async () => {
    const d = deps();
    expect(await addPasted(listed, d.deps)).toEqual({ kind: 'queued', count: 2 });
    expect(d.rechecked).toEqual([['/a/1.mp4', '/a/2.mp4']]);
    expect(d.queued).toEqual([['/a/1.mp4', '/a/2.mp4']]);
  });

  it('queues nothing when the destination can no longer take files', async () => {
    const d = deps({ problems: ['read-only'] });
    expect(await addPasted(listed, d.deps)).toEqual({ kind: 'refused', reason: 'read-only' });
    expect(d.rechecked).toEqual([]);
    expect(d.queued).toEqual([]);
  });

  it('checks the destination again after the server answers, before queueing', async () => {
    // Editing turned off, or the live date changed, while the server was asked.
    const d = deps({ problems: [null, 'read-only'] });
    expect(await addPasted(listed, d.deps)).toEqual({ kind: 'refused', reason: 'read-only' });
    expect(d.rechecked).toHaveLength(1);
    expect(d.queued).toEqual([]);
  });

  it('updates the list and waits when a file can no longer be added', async () => {
    // A lowered limit, or a file removed before Add.
    const d = deps({
      recheck: (paths) => paths.map((path) => row(path, path === '/a/2.mp4' ? 'gone' : null)),
    });
    const outcome = await addPasted(listed, d.deps);
    expect(outcome.kind).toBe('changed');
    if (outcome.kind !== 'changed') return;
    expect(outcome.review.files.map((file) => file.problem)).toEqual([null, 'no', 'gone']);
    expect(d.queued).toEqual([]);
    // Another Add queues what is left.
    expect(await addPasted(outcome.review, d.deps)).toEqual({ kind: 'queued', count: 1 });
    expect(d.queued).toEqual([['/a/1.mp4']]);
  });
});

describe('addOnce', () => {
  const listed: Review = { files: [], unreadable: 0 };

  it('queues once, however often Add is pressed', async () => {
    let calls = 0;
    const add = addOnce(async () => {
      calls++;
      return { kind: 'queued', count: 1 };
    });
    const [first, second] = await Promise.all([add(listed), add(listed)]);
    expect(first).toEqual({ kind: 'queued', count: 1 });
    expect(second).toBeNull();
    expect(await add(listed)).toBeNull();
    expect(calls).toBe(1);
  });

  it('can try again after Add queued nothing', async () => {
    const outcomes = [
      { kind: 'refused', reason: 'x' } as const,
      { kind: 'queued', count: 1 } as const,
    ];
    const add = addOnce(async () => outcomes.shift()!);
    expect((await add(listed))?.kind).toBe('refused');
    expect((await add(listed))?.kind).toBe('queued');
    expect(await add(listed)).toBeNull();
  });
});

describe('the name chosen for a pasted image (M2.2)', () => {
  it('keeps Chinese names and adds .png', () => {
    expect(imageName('主日 敬拜')).toBe('主日 敬拜.png');
    expect(imageName('Pasted image 2026-11-30 10.42')).toBe('Pasted image 2026-11-30 10.42.png');
  });

  it('does not add .png twice', () => {
    expect(imageName('Welcome.png')).toBe('Welcome.png');
    expect(imageName('Welcome.PNG ')).toBe('Welcome.png');
  });

  it('replaces characters Windows does not allow, and trims', () => {
    expect(imageName('  a/b\\c:d*e?f"g<h>i|j\u0007k  ')).toBe('a b c d e f g h i j k.png');
    expect(imageName('ends with dots...')).toBe('ends with dots.png');
  });

  it('changes names Windows reserves', () => {
    expect(imageName('CON')).toBe('CON_.png');
    expect(imageName('lpt1')).toBe('lpt1_.png');
    expect(imageName('con.notes')).toBe('con_.notes.png');
    expect(imageName('Console')).toBe('Console.png');
  });

  it('refuses an empty name', () => {
    for (const name of ['', '   ', '.png', ' / ', '...']) expect(imageName(name)).toBeNull();
  });

  it('shortens a very long name, by characters', () => {
    const name = imageName('诗'.repeat(300))!;
    expect(name).toBe(`${'诗'.repeat(100)}.png`);
    expect(imageName(`${'a'.repeat(99)} b`)).toBe(`${'a'.repeat(99)}.png`);
  });
});

describe('reviewing a pasted image (M2.3)', () => {
  const IMAGE = { path: '/data/pasted/1-0.png', bytes: 2 * MB, width: 1920, height: 1080 };

  it('lists the saved image under a suggested name, with its size and pixel size', () => {
    const review = imageReview(IMAGE, CHURCH, 'Pasted image 2026-12-08 10.42');
    expect(review).toEqual({
      files: [
        {
          path: IMAGE.path,
          name: 'Pasted image 2026-12-08 10.42',
          kind: 'image',
          bytes: 2 * MB,
          problem: null,
        },
      ],
      unreadable: 0,
      image: { width: 1920, height: 1080 },
    });
  });

  it("gives the queue's reason when an image cannot be added", () => {
    const big = { ...IMAGE, bytes: 30 * MB };
    expect(imageReview(big, CHURCH, 'x').files[0]!.problem).toBe(
      queueProblem('image', big.path, big.bytes, CHURCH),
    );
  });

  it('can be added only with a name that can be used', () => {
    const review = imageReview(IMAGE, CHURCH, 'x');
    expect(namedReview(review, '  主日 / 敬拜 ')?.files[0]!.name).toBe('主日 敬拜.png');
    expect(namedReview(review, '   ')).toBeNull();
    expect(namedReview({ ...review, files: [] }, 'x')).toBeNull();
  });

  it('queues the image under its chosen name, never moving the file', async () => {
    const queued: unknown[] = [];
    const review = namedReview(imageReview(IMAGE, CHURCH, 'x'), 'Welcome')!;
    const outcome = await addPasted(review, {
      destinationProblem: () => null,
      // Checked again by its path, which has the saved file's own name.
      recheck: async (paths) =>
        paths.map((path) => ({
          path,
          name: '1-0.png',
          kind: 'image' as const,
          bytes: MB,
          problem: null,
        })),
      queue: (files) => queued.push(...files),
    });
    expect(outcome).toEqual({ kind: 'queued', count: 1 });
    expect(queued).toEqual([{ path: IMAGE.path, name: 'Welcome.png', temporary: true }]);
  });

  it('suggests a name from the time, with no colons', () => {
    const name = suggestedImageName(new Date(2026, 10, 30, 9, 5));
    expect(name).toBe(t('paste.imageName', { date: '2026-11-30', time: '09.05' }));
    expect(name).not.toContain(':');
    expect(imageName(name)).toBe(`${name}.png`);
  });
});

describe('what a page does with a paste (M2.3, M2.4)', () => {
  const IMAGE = { path: '/data/pasted/1-0.png', bytes: MB, width: 10, height: 10 };
  const name = () => 'Pasted image';
  const reading = { kind: 'reading' as const, read: 3 };

  it('opens the dialog while an image is read, then shows it there', () => {
    expect(pasteStep(null, { kind: 'image-reading', read: 3 }, false, name)).toEqual({
      show: reading,
    });
    expect(pasteStep(reading, { kind: 'image', image: IMAGE, read: 3 }, false, name)).toEqual({
      show: { kind: 'image', image: IMAGE, name: 'Pasted image' },
    });
  });

  it('removes an image read after Cancel, or for another read', () => {
    expect(pasteStep(null, { kind: 'image', image: IMAGE, read: 3 }, false, name)).toEqual({
      discard: IMAGE.path,
    });
    expect(
      pasteStep(
        { kind: 'reading', read: 4 },
        { kind: 'image', image: IMAGE, read: 3 },
        false,
        name,
      ),
    ).toEqual({ discard: IMAGE.path });
  });

  it('closes the waiting dialog when there was no image, or says why it could not be saved', () => {
    expect(pasteStep(reading, { kind: 'no-image', read: 3 }, false, name)).toEqual({ show: null });
    expect(
      pasteStep(reading, { kind: 'error', error: 'image-too-large', read: 3 }, false, name),
    ).toEqual({ show: null, error: { error: 'image-too-large' } });
  });

  it('says nothing more after Cancel', () => {
    expect(pasteStep(null, { kind: 'no-image', read: 3 }, false, name)).toEqual({});
    expect(pasteStep(null, { kind: 'error', error: 'image-slow', read: 3 }, false, name)).toEqual(
      {},
    );
  });

  it('opens nothing while media is blocked, and the image that follows is removed', () => {
    expect(pasteStep(null, { kind: 'image-reading', read: 3 }, true, name)).toEqual({
      blocked: true,
    });
    expect(pasteStep(null, { kind: 'image', image: IMAGE, read: 3 }, true, name)).toEqual({
      discard: IMAGE.path,
    });
    expect(
      pasteStep(null, { kind: 'files', paths: ['/a.pdf'], withoutPath: 0 }, true, name),
    ).toEqual({ blocked: true });
  });

  it('shows copied files and their errors as before', () => {
    expect(
      pasteStep(null, { kind: 'files', paths: ['/a.pdf'], withoutPath: 1 }, false, name),
    ).toEqual({
      show: { kind: 'files', copied: { paths: ['/a.pdf'], withoutPath: 1 } },
    });
    expect(pasteStep(null, { kind: 'error', error: 'locked' }, false, name)).toEqual({
      error: { error: 'locked' },
    });
  });
});
