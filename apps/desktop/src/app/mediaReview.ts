/**
 * The list the paste check dialog shows (media paste plan, M1.3; decisions C4 and C5): each
 * pasted file's name, kind, size and any reason it cannot be added, in the clipboard's order.
 * The reasons are the queue's own (`queueProblem`), so the dialog never promises what the
 * queue would refuse. Nothing is sent, converted or played to make the list.
 */
import { t } from '@worship-q/i18n/desktop';
import type { CopiedFiles, PastedFile } from '../platform/native';
import { baseName, mediaKindOf, type MediaKind } from './media';
import { queueProblem, type QueueChecks } from './uploads';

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
