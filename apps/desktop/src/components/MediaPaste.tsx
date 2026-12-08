/**
 * Pasting copied files on a page (media paste plan, M1.6): registers where they would go
 * with the window's paste listener, opens the check dialog, and puts reading errors in the
 * page's own message area, each suggesting **Add media…** (C5, C8).
 */
import { t, type MessageKey } from '@worship-q/i18n/desktop';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp, useSession } from '../app/context';
import {
  imageReview,
  prepareReview,
  suggestedImageName,
  type AddDeps,
  type Review,
  type ReviewDeps,
} from '../app/mediaReview';
import type { UploadTarget } from '../app/uploads';
import { useMediaPasteTarget, type PasteError, type PasteResult } from '../lib/mediaPaste';
import { native } from '../platform/native';
import { MediaPasteDialog, type PasteDestination, type Pasted } from './MediaPasteDialog';

const ERRORS: Record<PasteError, MessageKey> = {
  blocked: 'paste.error.blocked',
  unreadable: 'paste.error.unreadable',
  locked: 'paste.error.locked',
  busy: 'paste.error.slow',
  'timed-out': 'paste.error.slow',
  'image-too-large': 'paste.error.imageTooLarge',
  'image-unreadable': 'paste.error.imageUnreadable',
  'image-locked': 'paste.error.imageLocked',
  'image-slow': 'paste.error.imageSlow',
  'image-failed': 'paste.error.imageFailed',
};

/** The page's message for a clipboard that could not be read, or an image not saved. */
export function pasteErrorMessage(error: PasteError, detail = ''): string {
  return t(ERRORS[error], { message: detail });
}

/** The key a destination registers under: a new one drops a read started for the old. */
export function destinationKey(destination: PasteDestination): string {
  return destination.kind === 'library' ? 'library' : `runSheet:${destination.date}`;
}

/** Removes a pasted image the dialog let go of without adding (M2.4). */
function discardImage(path: string): void {
  void native.removePastedImage(path).catch(() => undefined);
}

/**
 * Takes pasted files for `destination` while `canAdd`; with it false, their names are still
 * stopped and nothing is read (C2). Returns the dialog to draw, or null.
 */
export function usePastedFiles(options: {
  destination: PasteDestination;
  canAdd: boolean;
  /** Shows a message in the page's message area. */
  onMessage(message: string): void;
  /** The files were queued. */
  onAdded?(): void;
}): ReactNode {
  const { cloud } = useApp();
  const session = useSession();
  const { destination, onMessage, onAdded } = options;
  const [pasted, setPasted] = useState<Pasted | null>(null);
  const key = destinationKey(destination);

  // The dialog owns a pasted image until Add: it is removed on Cancel, and if the page goes
  // away first (M2.4). Checked a moment later, as development mounts every page twice.
  const pastedRef = useRef(pasted);
  pastedRef.current = pasted;
  const aliveRef = useRef(false);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      setTimeout(() => {
        const left = pastedRef.current;
        if (!aliveRef.current && left?.kind === 'image') discardImage(left.image.path);
      }, 0);
    };
  }, []);
  const cancel = () => {
    if (pasted?.kind === 'image') discardImage(pasted.image.path);
    setPasted(null);
  };

  const receive = (result: PasteResult) => {
    if (result.kind === 'error') return onMessage(pasteErrorMessage(result.error, result.detail));
    // Media cannot be added now: say why, as **Add media…** does.
    const blocked = cloud.mediaBlocked();
    if (blocked) {
      if (result.kind === 'image') discardImage(result.image.path);
      return onMessage(blocked);
    }
    setPasted(
      result.kind === 'image'
        ? { kind: 'image', image: result.image, name: suggestedImageName(new Date()) }
        : { kind: 'files', copied: { paths: result.paths, withoutPath: result.withoutPath } },
    );
  };
  useMediaPasteTarget({ key, canAdd: options.canAdd }, receive);

  const review = useMemo<ReviewDeps>(
    () => ({ check: native.checkPastedFiles, checks: (paths) => cloud.pasteChecks(paths) }),
    [cloud],
  );
  const prepare = useCallback(
    async (content: Pasted): Promise<Review> =>
      content.kind === 'files'
        ? prepareReview(content.copied, review)
        : imageReview(content.image, await review.checks([content.image.path]), content.name),
    [review],
  );
  const date = destination.kind === 'runSheet' ? destination.date : null;
  const add = useMemo<AddDeps>(() => {
    const target: UploadTarget = date ? { kind: 'runSheet', date } : { kind: 'library' };
    return {
      destinationProblem: () =>
        cloud.mediaBlocked() ?? (date && !session.canEdit(date) ? t('paste.cannotEdit') : null),
      recheck: async (paths) =>
        (await prepareReview({ paths: [...paths], withoutPath: 0 }, review)).files,
      queue: (paths) => cloud.queuePasted(paths, target),
    };
  }, [cloud, session, date, review]);

  if (!pasted) return null;
  return (
    <MediaPasteDialog
      destination={destination}
      pasted={pasted}
      prepare={prepare}
      add={add}
      onAdded={() => {
        setPasted(null);
        onAdded?.();
      }}
      onCancel={cancel}
    />
  );
}
