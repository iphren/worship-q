import { t } from '@worship-q/i18n/desktop';
import { describe, expect, it } from 'vitest';
import type { PastedFile } from '../platform/native';
import type { MediaOffer } from './media';
import { addable, prepareReview, reviewFile } from './mediaReview';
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
