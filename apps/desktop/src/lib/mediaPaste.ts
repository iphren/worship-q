/**
 * Pasting copied files into the main window (media paste plan, M1.2; decisions C2 and C8).
 * One listener serves the whole window. It decides from the paste event's types alone, during
 * the event, whether to stop copied files' names being typed, then asks the native core for
 * their paths. Pages register where files would go; without one, names are still stopped and
 * nothing is read. A paste is never started from `keydown`: Windows gives both events, and
 * acting on both would read the clipboard twice.
 */
import { useEffect, useRef } from 'react';
import {
  native,
  type ClipboardError,
  type CopiedFiles,
  type PastedImageError,
  type SavedImage,
} from '../platform/native';

/**
 * What a paste's types say was copied. `files`: `Files` without `text/plain`, which is copied
 * files or an image, HTML beside it included (C2, M2.3). `files-with-text`: `Files` beside
 * text, as Excel copies. `maybe-files`: on Windows, a lone `text/uri-list`, which a locked clipboard
 * can give for copied files, but which could be a link. Items and the number of files are not
 * used: a file on a disconnected drive gives `Files` with neither.
 */
export type PasteKind = 'files' | 'files-with-text' | 'maybe-files' | 'other';

export function pasteKind(types: readonly string[], windows: boolean): PasteKind {
  const text = types.includes('text/plain') || types.includes('text/html');
  // HTML alone beside `Files` is an image copied from a browser: the app's plain fields take
  // only `text/plain`, so they would type nothing from it (M2.3).
  if (types.includes('Files')) return types.includes('text/plain') ? 'files-with-text' : 'files';
  if (windows && types.includes('text/uri-list')) return text ? 'other' : 'maybe-files';
  return 'other';
}

/** Whether a paste lands where text is typed: a field or editable content. */
export function isTextField(target: unknown): boolean {
  const element = target as Partial<HTMLElement> | null;
  if (!element) return false;
  if (element.isContentEditable) return true;
  return element.tagName === 'INPUT' || element.tagName === 'TEXTAREA';
}

export interface PasteState {
  /** The paste lands in a text field. */
  inField: boolean;
  /** A dialog is open: nothing is added while it is (C2, C7). */
  dialogOpen: boolean;
  /** An earlier paste is still being read. */
  reading: boolean;
  /** The page shown can take files now: not a viewer, a read-only run sheet or another page. */
  canAdd: boolean;
}

/**
 * Whether to cancel a paste during its event, and whether to read the clipboard. Copied files
 * are always cancelled, so their names are never typed, even when nothing will be added. Text
 * is never cancelled: beside files it pastes as usual, and is read only outside fields.
 */
export function pastePlan(kind: PasteKind, state: PasteState): { cancel: boolean; read: boolean } {
  const free = state.canAdd && !state.dialogOpen && !state.reading;
  switch (kind) {
    case 'files':
      return { cancel: true, read: free };
    case 'files-with-text':
      return { cancel: false, read: free && !state.inField };
    case 'maybe-files':
      return { cancel: false, read: free };
    case 'other':
      return { cancel: false, read: false };
  }
}

/**
 * Errors a page shows, each suggesting **Add media…** (M1.6), and why a copied image could not
 * be saved (M2.3): too large, not readable, the clipboard kept by another app or too slow, or
 * saving failed, with the reason as `detail`.
 */
export type PasteError =
  | Extract<ClipboardError, 'blocked' | 'unreadable' | 'locked' | 'busy' | 'timed-out'>
  | PastedImageError
  | 'image-locked'
  | 'image-slow'
  | 'image-failed';

/**
 * What a page is given after a paste: files to check, or why they could not be read. With no
 * files, `image-reading` comes first, so the page can open its dialog at once, then the image,
 * `no-image`, or why it could not be saved, each with the same `read` number (M2.3).
 */
export type PasteResult =
  | { kind: 'files'; paths: string[]; withoutPath: number }
  | { kind: 'image-reading'; read: number }
  | { kind: 'image'; image: SavedImage; read: number }
  | { kind: 'no-image'; read: number }
  | { kind: 'error'; error: PasteError; detail?: string; read?: number };

/** What a read gave: copied files, an image or none, or an error code. */
export type ReadOutcome = { files: CopiedFiles } | { image: SavedImage | null } | { error: string };

/**
 * What the page is told after a read, or null for nothing at all. A clipboard with no files
 * gives no message (C2). Blocked access is passed on only for a paste that matches C2's rule,
 * and busy only then too: beside text, or as a lone `text/uri-list`, files are not certain.
 * Locked, unreadable and late reads mean files are listed, so they are passed on (C8).
 */
export function pasteResult(kind: PasteKind, outcome: ReadOutcome): PasteResult | null {
  if ('image' in outcome) return null;
  if ('files' in outcome) {
    const { paths, withoutPath } = outcome.files;
    if (paths.length > 0) return { kind: 'files', paths, withoutPath };
    return withoutPath > 0 ? { kind: 'error', error: 'unreadable' } : null;
  }
  switch (outcome.error) {
    case 'unreadable':
    case 'locked':
    case 'timed-out':
      return { kind: 'error', error: outcome.error };
    case 'blocked':
    case 'busy':
      return kind === 'files' ? { kind: 'error', error: outcome.error } : null;
    default:
      return null;
  }
}

/**
 * What the page is told after reading an image for read number `read`, which only follows a
 * paste with `Files` and no copied files (C9). Always an answer, as the page's dialog may be
 * waiting. An image that cannot be read is its own message, not copied files'.
 */
export function imageResult(read: number, outcome: ReadOutcome): PasteResult {
  if (!('error' in outcome)) {
    const image = 'image' in outcome ? outcome.image : null;
    return image ? { kind: 'image', image, read } : { kind: 'no-image', read };
  }
  const code = outcome.error;
  const error = (error: PasteError): PasteResult => ({ kind: 'error', error, read });
  switch (code) {
    case 'image-too-large':
      return error(code);
    case 'image-unreadable':
    case 'unreadable':
      return error('image-unreadable');
    case 'locked':
      return error('image-locked');
    case 'busy':
    case 'timed-out':
      return error('image-slow');
  }
  if (code.startsWith('failed:')) {
    return { kind: 'error', error: 'image-failed', detail: code.slice('failed:'.length), read };
  }
  return { kind: 'no-image', read };
}

/** Whether to look for an image: `Files` was pasted and no copied files were found (C9). */
function imageMayFollow(kind: PasteKind, outcome: ReadOutcome): boolean {
  if (kind !== 'files' && kind !== 'files-with-text') return false;
  return 'files' in outcome && outcome.files.paths.length === 0 && outcome.files.withoutPath === 0;
}

/** Where pasted files would go, registered by the page shown. */
export interface PasteTarget {
  /** Names the destination: the page, workspace and run sheet date. */
  key: string;
  /** False for viewers and read-only run sheets: names are stopped, nothing is read. */
  canAdd: boolean;
  receive(result: PasteResult): void;
}

/** The parts of a paste event the listener uses. */
export interface PasteEvent {
  types: readonly string[];
  target: unknown;
  preventDefault(): void;
}

export interface MediaPasteDeps {
  windows: boolean;
  dialogOpen(): boolean;
  read(): Promise<CopiedFiles>;
  /** Saves a copied image as a PNG; null when there is none (`native.clipboardImage`). */
  readImage(): Promise<SavedImage | null>;
  /** Removes a saved image no page will take (M2.4). */
  discard(path: string): void;
  /** Calls `done` after `ms`; returns a function that stops it. */
  wait(ms: number, done: () => void): () => void;
}

/**
 * How long the page waits for a read. The native core gives up after 2 s on Windows; this is a
 * little longer, so its own answer normally arrives first.
 */
export const PASTE_LIMIT_MS = 2500;

/**
 * How long the page waits for an image to be read and saved. A 100-megapixel one takes a few
 * seconds in a packaged build, and more on a slow computer; the dialog is open meanwhile.
 */
export const IMAGE_LIMIT_MS = 30_000;

export class MediaPaste {
  private target: PasteTarget | null = null;
  private reading = false;
  private reads = 0;

  constructor(private readonly deps: MediaPasteDeps) {}

  /** Makes `target` the destination; the function returned removes it, if still current. */
  register(target: PasteTarget): () => void {
    this.target = target;
    return () => {
      if (this.target === target) this.target = null;
    };
  }

  onPaste(event: PasteEvent): void {
    const kind = pasteKind(event.types, this.deps.windows);
    const target = this.target;
    const plan = pastePlan(kind, {
      inField: isTextField(event.target),
      dialogOpen: this.deps.dialogOpen(),
      reading: this.reading,
      canAdd: target?.canAdd ?? false,
    });
    // During the event, before anything asynchronous (C2).
    if (plan.cancel) event.preventDefault();
    if (plan.read && target) void this.read(kind, target);
  }

  private async read(kind: PasteKind, target: PasteTarget): Promise<void> {
    this.reading = true;
    const key = target.key;
    // The page, workspace or destination may have changed, or a dialog opened, meanwhile.
    const current = () => this.target === target && target.key === key && !this.deps.dialogOpen();
    let outcome = await this.limited(
      PASTE_LIMIT_MS,
      this.deps.read().then((files) => ({ files })),
    );
    let result: PasteResult | null;
    // The page's own dialog opens while an image is read, so it does not stop the answer.
    let waiting = false;
    if (imageMayFollow(kind, outcome) && current()) {
      const read = ++this.reads;
      const image = this.deps.readImage().then((image) => ({ image }));
      target.receive({ kind: 'image-reading', read });
      waiting = true;
      outcome = await this.limited(IMAGE_LIMIT_MS, image);
      if ('error' in outcome && outcome.error === 'timed-out') {
        // Saved after the page stopped waiting: nothing will take it.
        void image.then(
          ({ image }) => image && this.deps.discard(image.path),
          () => undefined,
        );
      }
      result = imageResult(read, outcome);
    } else {
      result = pasteResult(kind, outcome);
    }
    this.reading = false;
    const still = waiting ? this.target === target && target.key === key : current();
    if (!still) {
      if (result?.kind === 'image') this.deps.discard(result.image.path);
      return;
    }
    if (result) target.receive(result);
  }

  /** The read's answer, or `timed-out` after `ms`; a failed read gives its error code. */
  private async limited(ms: number, read: Promise<ReadOutcome>): Promise<ReadOutcome> {
    let stop = () => {};
    const late = new Promise<ReadOutcome>((resolve) => {
      stop = this.deps.wait(ms, () => resolve({ error: 'timed-out' }));
    });
    const answer = read.catch((error: unknown) => ({
      error: error instanceof Error ? error.message : String(error),
    }));
    const outcome = await Promise.race([answer, late]);
    stop();
    return outcome;
  }
}

let shared: MediaPaste | undefined;

function mediaPaste(): MediaPaste {
  shared ??= new MediaPaste({
    windows: /Windows/.test(navigator.userAgent),
    dialogOpen: () => document.querySelector('[data-dialog]') !== null,
    read: () => native.clipboardFiles(),
    readImage: () => native.clipboardImage(),
    discard: (path) => void native.removePastedImage(path).catch(() => undefined),
    wait: (ms, done) => {
      const timer = setTimeout(done, ms);
      return () => clearTimeout(timer);
    },
  });
  return shared;
}

/** Listens for pastes in the main window; used once, in `App`. */
export function useMediaPaste(): void {
  useEffect(() => {
    const paste = mediaPaste();
    const onPaste = (event: ClipboardEvent) =>
      paste.onPaste({
        types: Array.from(event.clipboardData?.types ?? []),
        target: event.target,
        preventDefault: () => event.preventDefault(),
      });
    // Captured, so no field handles the paste first.
    window.addEventListener('paste', onPaste, true);
    return () => window.removeEventListener('paste', onPaste, true);
  }, []);
}

/**
 * Registers where the page shown would add pasted files, or nothing when `target` is null. A
 * new key or `canAdd` registers a new destination, so a read started before is dropped.
 */
export function useMediaPasteTarget(
  target: Omit<PasteTarget, 'receive'> | null,
  receive: (result: PasteResult) => void,
): void {
  const receiveRef = useRef(receive);
  receiveRef.current = receive;
  const key = target?.key;
  const canAdd = target?.canAdd;
  useEffect(() => {
    if (key === undefined || canAdd === undefined) return;
    return mediaPaste().register({
      key,
      canAdd,
      receive: (result) => receiveRef.current(result),
    });
  }, [key, canAdd]);
}
