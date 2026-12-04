/**
 * Pasting copied files into the main window (media paste plan, M1.2; decisions C2 and C8).
 * One listener serves the whole window. It decides from the paste event's types alone, during
 * the event, whether to stop copied files' names being typed, then asks the native core for
 * their paths. Pages register where files would go; without one, names are still stopped and
 * nothing is read. A paste is never started from `keydown`: Windows gives both events, and
 * acting on both would read the clipboard twice.
 */
import { useEffect, useRef } from 'react';
import { native, type ClipboardError, type CopiedFiles } from '../platform/native';

/**
 * What a paste's types say was copied. `files`: `Files` with neither `text/plain` nor
 * `text/html`, which is copied files or an image (C2). `files-with-text`: `Files` beside text,
 * as Excel copies. `maybe-files`: on Windows, a lone `text/uri-list`, which a locked clipboard
 * can give for copied files, but which could be a link. Items and the number of files are not
 * used: a file on a disconnected drive gives `Files` with neither.
 */
export type PasteKind = 'files' | 'files-with-text' | 'maybe-files' | 'other';

export function pasteKind(types: readonly string[], windows: boolean): PasteKind {
  const text = types.includes('text/plain') || types.includes('text/html');
  if (types.includes('Files')) return text ? 'files-with-text' : 'files';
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

/** Errors a page shows, each suggesting **Add media…** (M1.6). */
export type PasteError = Extract<
  ClipboardError,
  'blocked' | 'unreadable' | 'locked' | 'busy' | 'timed-out'
>;

/** What a page is given after a paste: files to check, or why they could not be read. */
export type PasteResult =
  { kind: 'files'; paths: string[]; withoutPath: number } | { kind: 'error'; error: PasteError };

/**
 * What the page is told after a read, or null for nothing at all. A clipboard with no files
 * gives no message (C2). Blocked access is passed on only for a paste that matches C2's rule,
 * and busy only then too: beside text, or as a lone `text/uri-list`, files are not certain.
 * Locked, unreadable and late reads mean files are listed, so they are passed on (C8).
 */
export function pasteResult(
  kind: PasteKind,
  outcome: { files: CopiedFiles } | { error: string },
): PasteResult | null {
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
  /** Calls `done` after `ms`; returns a function that stops it. */
  wait(ms: number, done: () => void): () => void;
}

/**
 * How long the page waits for a read. The native core gives up after 2 s on Windows; this is a
 * little longer, so its own answer normally arrives first.
 */
export const PASTE_LIMIT_MS = 2500;

export class MediaPaste {
  private target: PasteTarget | null = null;
  private reading = false;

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
    let stop = () => {};
    const late = new Promise<{ error: string }>((resolve) => {
      stop = this.deps.wait(PASTE_LIMIT_MS, () => resolve({ error: 'timed-out' }));
    });
    const read = this.deps.read().then(
      (files) => ({ files }),
      (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }),
    );
    const outcome = await Promise.race([read, late]);
    stop();
    this.reading = false;
    // The page, workspace or destination may have changed, or a dialog opened, meanwhile.
    if (this.target !== target || target.key !== key || this.deps.dialogOpen()) return;
    const result = pasteResult(kind, outcome);
    if (result) target.receive(result);
  }
}

let shared: MediaPaste | undefined;

function mediaPaste(): MediaPaste {
  shared ??= new MediaPaste({
    windows: /Windows/.test(navigator.userAgent),
    dialogOpen: () => document.querySelector('[data-dialog]') !== null,
    read: () => native.clipboardFiles(),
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
