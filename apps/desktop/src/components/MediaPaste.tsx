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
  pasteStep,
  prepareReview,
  suggestedImageName,
  type AddDeps,
  type Pasted,
  type Review,
  type ReviewDeps,
} from '../app/mediaReview';
import type { UploadTarget } from '../app/uploads';
import { useMediaPasteTarget, type PasteError, type PasteResult } from '../lib/mediaPaste';
import { native } from '../platform/native';
import { MediaPasteDialog, type PasteDestination } from './MediaPasteDialog';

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
  // Kept current at once, as an image's answer can follow the notice that it is being read.
  const show = (next: Pasted | null) => {
    pastedRef.current = next;
    setPasted(next);
  };
  const cancel = () => {
    if (pasted?.kind === 'image') discardImage(pasted.image.path);
    // An image still being read is removed when it arrives (`pasteStep`).
    show(null);
  };

  const receive = (result: PasteResult) => {
    const blocked = cloud.mediaBlocked();
    const step = pasteStep(pastedRef.current, result, blocked !== null, () =>
      suggestedImageName(new Date()),
    );
    if (step.discard) discardImage(step.discard);
    if (step.show !== undefined) show(step.show);
    // Media cannot be added now: say why, as **Add media…** does.
    if (step.blocked && blocked) onMessage(blocked);
    if (step.error) onMessage(pasteErrorMessage(step.error.error, step.error.detail));
  };
  useMediaPasteTarget({ key, canAdd: options.canAdd }, receive);

  const review = useMemo<ReviewDeps>(
    () => ({ check: native.checkPastedFiles, checks: (paths) => cloud.pasteChecks(paths) }),
    [cloud],
  );
  const prepare = useCallback(
    async (content: Exclude<Pasted, { kind: 'reading' }>): Promise<Review> =>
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
        show(null);
        onAdded?.();
      }}
      onCancel={cancel}
    />
  );
}
