/**
 * The list the paste check dialog shows (media paste plan, M1.3; decisions C4 and C5): each
 * pasted file's name, kind, size and any reason it cannot be added, in the clipboard's order.
 * The reasons are the queue's own (`queueProblem`), so the dialog never promises what the
 * queue would refuse. Nothing is sent, converted or played to make the list.
 */
import { t } from '@worship-q/i18n/desktop';
import type { PasteError, PasteResult } from '../lib/mediaPaste';
import type { CopiedFiles, PastedFile, SavedImage } from '../platform/native';
import { baseName, mediaKindOf, type MediaKind } from './media';
import { queueProblem, type QueueChecks, type QueuedFile } from './uploads';

export interface ReviewFile {
  /** The path to add: on Windows, made long again where it could be. */
  path: string;
  name: string;
  /** Null for a kind Worship Q cannot show, and for a folder. */
  kind: MediaKind | null;
  /** Null when the size is not known. */
  bytes: number | null;
  /** Why it cannot be added; null when it can. */
  problem: string | null;
}

export interface Review {
  files: ReviewFile[];
  /** Copied files with no path at all, which cannot be listed (C5). */
  unreadable: number;
  /** A pasted image's pixel size: the one file is the image saved from the clipboard (C9). */
  image?: { width: number; height: number };
}

/** The files **Add** would queue, in order. */
export function addable(review: Review): ReviewFile[] {
  return review.files.filter((file) => file.problem === null);
}

/** One checked path as the dialog lists it. */
export function reviewFile(found: PastedFile, checks: QueueChecks): ReviewFile {
  const { path } = found;
  const name = baseName(path);
  const kind = found.state === 'folder' ? null : mediaKindOf(path);
  const listed = (problem: string | null, bytes: number | null = null): ReviewFile => ({
    path,
    name,
    kind,
    bytes,
    problem,
  });
  switch (found.state) {
    case 'folder':
      return listed(t('media.folder'));
    case 'gone':
      return listed(t('media.fileGone', { path }));
    case 'slow':
      return listed(t('media.notReadable'));
    case 'file':
      if (!kind) return listed(t('media.unsupported'), found.bytes);
      return listed(queueProblem(kind, path, found.bytes, checks), found.bytes);
  }
}

export interface ReviewDeps {
  /** Looks up each path with a time limit (`native.checkPastedFiles`). */
  check(paths: readonly string[]): Promise<PastedFile[]>;
  /** What the server takes now, asked once the files are known (`Cloud.pasteChecks`). */
  checks(paths: readonly string[]): Promise<QueueChecks>;
}

/**
 * Prepares the list for copied files. A check that fails as a whole lists every file as one
 * that could not be read, never as an empty clipboard.
 */
export async function prepareReview(copied: CopiedFiles, deps: ReviewDeps): Promise<Review> {
  const [found, checks] = await Promise.all([
    deps
      .check(copied.paths)
      .catch(() => copied.paths.map((path): PastedFile => ({ state: 'slow', path }))),
    deps.checks(copied.paths),
  ]);
  return {
    files: found.map((file) => reviewFile(file, checks)),
    unreadable: copied.withoutPath,
  };
}

/** What **Add** needs: the destination as it is now, the files checked again, and the queue. */
export interface AddDeps {
  /** Why the destination can no longer take files, or null: editing, or media blocked. */
  destinationProblem(): string | null;
  /** The files checked again, in the order given, asking the server what it takes. */
  recheck(paths: readonly string[]): Promise<ReviewFile[]>;
  /** Queues the paths for the original destination, without asking the server again. */
  queue(files: readonly QueuedFile[]): void;
}

export type AddOutcome =
  | { kind: 'queued'; count: number }
  /** Nothing was queued, for this reason; the dialog stays open. */
  | { kind: 'refused'; reason: string }
  /** Some files can no longer be added; the list is updated and waits for another Add. */
  | { kind: 'changed'; review: Review };

/**
 * **Add** (C7): checks the destination, then the files again, then the destination once more
 * after the server has answered, immediately before queueing, so nothing that changed while
 * waiting gets through. Only the files that could be added are checked and queued; the
 * clipboard is never read again.
 */
export async function addPasted(review: Review, deps: AddDeps): Promise<AddOutcome> {
  const before = deps.destinationProblem();
  if (before) return { kind: 'refused', reason: before };
  const chosen = addable(review);
  const fresh = await deps.recheck(chosen.map((file) => file.path));
  if (fresh.length !== chosen.length || fresh.some((file) => file.problem !== null)) {
    // Each file checked again takes its place in the list.
    const replaced = new Map(chosen.map((file, index) => [file, fresh[index]]));
    const files = review.files.map((file) => replaced.get(file) ?? file) as ReviewFile[];
    return { kind: 'changed', review: { ...review, files } };
  }
  const after = deps.destinationProblem();
  if (after) return { kind: 'refused', reason: after };
  // A pasted image keeps its chosen name, and the queue now owns its file (M2.4).
  deps.queue(
    review.image
      ? fresh.map((file, index) => ({
          path: file.path,
          name: chosen[index]!.name,
          temporary: true,
        }))
      : fresh.map((file) => file.path),
  );
  return { kind: 'queued', count: fresh.length };
}

/**
 * Runs `add` at most once at a time and, once it has queued, never again: **Add** pressed
 * twice queues each file once (C7).
 */
export function addOnce(
  add: (review: Review) => Promise<AddOutcome>,
): (review: Review) => Promise<AddOutcome | null> {
  let running = false;
  let queued = false;
  return async (review) => {
    if (running || queued) return null;
    running = true;
    try {
      const outcome = await add(review);
      if (outcome.kind === 'queued') queued = true;
      return outcome;
    } finally {
      running = false;
    }
  };
}

/**
 * The list for a pasted image (M2.3, C9): the saved PNG under a suggested name, with the
 * queue's reason if it cannot be added. It is a PNG of a size the native core checked, so
 * only the server's limits are left to check.
 */
export function imageReview(image: SavedImage, checks: QueueChecks, name: string): Review {
  return {
    files: [
      {
        path: image.path,
        name,
        kind: 'image',
        bytes: image.bytes,
        problem: queueProblem('image', image.path, image.bytes, checks),
      },
    ],
    unreadable: 0,
    image: { width: image.width, height: image.height },
  };
}

/** The image's review under the name typed, made usable; null when it cannot be used. */
export function namedReview(review: Review, typed: string): Review | null {
  const name = imageName(typed);
  const [file] = review.files;
  if (!name || !file) return null;
  return { ...review, files: [{ ...file, name }] };
}

/** The name suggested for a pasted image: the date and time, with no colons (C9). */
export function suggestedImageName(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return t('paste.imageName', { date, time: `${two(now.getHours())}.${two(now.getMinutes())}` });
}

/** Characters Windows does not allow in a file name, and control characters. */
// eslint-disable-next-line no-control-regex
const NOT_ALLOWED = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;
/** Names Windows reserves, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?=\.|$)/i;
/** The longest name kept before `.png`, in characters. */
const NAME_LIMIT = 100;

/**
 * The name a pasted image is sent, titled and downloaded by, from the one typed (M2.2, C9):
 * trimmed, without characters or names Windows does not allow, at most 100 characters, and
 * ending in one `.png`. Null when nothing is left.
 */
export function imageName(chosen: string): string | null {
  const tidy = (name: string) =>
    name
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/, '');
  let stem = tidy(chosen.normalize('NFC').replace(NOT_ALLOWED, ' '));
  if (stem.toLowerCase().endsWith('.png')) stem = tidy(stem.slice(0, -4));
  stem = tidy(Array.from(stem).slice(0, NAME_LIMIT).join(''));
  if (!stem) return null;
  return `${stem.replace(RESERVED, '$1_')}.png`;
}

/**
 * What was pasted: copied files, an image being read with the dialog already open, or an image
 * saved with the name first suggested (C9, M2.3).
 */
export type Pasted =
  | { kind: 'files'; copied: CopiedFiles }
  | { kind: 'reading'; read: number }
  | { kind: 'image'; image: SavedImage; name: string };

/**
 * What a page does with a paste's result, given what its dialog shows now (`current`): show
 * something else in it (`show`, null to close it), say why media is blocked or what went
 * wrong, or remove an image no dialog is waiting for, such as one read after Cancel (M2.4).
 */
export interface PasteStep {
  show?: Pasted | null;
  blocked?: true;
  error?: { error: PasteError; detail?: string };
  discard?: string;
}

export function pasteStep(
  current: Pasted | null,
  result: PasteResult,
  blocked: boolean,
  name: () => string,
): PasteStep {
  const waiting = (read: number | undefined) =>
    read !== undefined && current?.kind === 'reading' && current.read === read;
  switch (result.kind) {
    case 'files':
      if (blocked) return { blocked: true };
      return {
        show: { kind: 'files', copied: { paths: result.paths, withoutPath: result.withoutPath } },
      };
    case 'image-reading':
      if (blocked) return { blocked: true };
      return { show: { kind: 'reading', read: result.read } };
    case 'image':
      if (!waiting(result.read)) return { discard: result.image.path };
      return { show: { kind: 'image', image: result.image, name: name() } };
    case 'no-image':
      return waiting(result.read) ? { show: null } : {};
    case 'error': {
      const error = { error: result.error, ...(result.detail ? { detail: result.detail } : {}) };
      if (result.read === undefined) return { error };
      return waiting(result.read) ? { show: null, error } : {};
    }
  }
}
