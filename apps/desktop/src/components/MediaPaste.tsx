/**
 * Pasting copied files on a page (media paste plan, M1.6): registers where they would go
 * with the window's paste listener, opens the check dialog, and puts reading errors in the
 * page's own message area, each suggesting **Add media…** (C5, C8).
 */
import { t, type MessageKey } from '@worship-q/i18n/desktop';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useApp, useSession } from '../app/context';
import { prepareReview, type AddDeps, type ReviewDeps } from '../app/mediaReview';
import type { UploadTarget } from '../app/uploads';
import { useMediaPasteTarget, type PasteError, type PasteResult } from '../lib/mediaPaste';
import { native, type CopiedFiles } from '../platform/native';
import { MediaPasteDialog, type PasteDestination } from './MediaPasteDialog';

const ERRORS: Record<PasteError, MessageKey> = {
  blocked: 'paste.error.blocked',
  unreadable: 'paste.error.unreadable',
  locked: 'paste.error.locked',
  busy: 'paste.error.slow',
  'timed-out': 'paste.error.slow',
};

/** The page's message for a clipboard that could not be read. */
export function pasteErrorMessage(error: PasteError): string {
  return t(ERRORS[error]);
}

/** The key a destination registers under: a new one drops a read started for the old. */
export function destinationKey(destination: PasteDestination): string {
  return destination.kind === 'library' ? 'library' : `runSheet:${destination.date}`;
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
  const [copied, setCopied] = useState<CopiedFiles | null>(null);
  const key = destinationKey(destination);

  const receive = (result: PasteResult) => {
    if (result.kind === 'error') return onMessage(pasteErrorMessage(result.error));
    // Media cannot be added now: say why, as **Add media…** does.
    const blocked = cloud.mediaBlocked();
    if (blocked) return onMessage(blocked);
    setCopied({ paths: result.paths, withoutPath: result.withoutPath });
  };
  useMediaPasteTarget({ key, canAdd: options.canAdd }, receive);

  const review = useMemo<ReviewDeps>(
    () => ({ check: native.checkPastedFiles, checks: (paths) => cloud.pasteChecks(paths) }),
    [cloud],
  );
  const prepare = useCallback((files: CopiedFiles) => prepareReview(files, review), [review]);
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

  if (!copied) return null;
  return (
    <MediaPasteDialog
      destination={destination}
      copied={copied}
      prepare={prepare}
      add={add}
      onAdded={() => {
        setCopied(null);
        onAdded?.();
      }}
      onCancel={() => setCopied(null)}
    />
  );
}
