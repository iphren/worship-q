import type { RunSheetView } from '@worship-q/session';
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { useSession } from '../app/context';
import { scrollAlong, scroller } from './presentLayout';

/**
 * Which items added on this device have just appeared at the end of the run sheet shown. They
 * are known by their identifiers, so items from other devices never count, whenever they come.
 */
export class AddedHere {
  /** Added on this device, and not yet in the run sheet shown. */
  private readonly waiting = new Set<string>();
  private shown: { date: string; ids: ReadonlySet<string> } | null = null;

  /** An item is being added on this device. */
  adding(itemId: string): void {
    this.waiting.add(itemId);
  }

  /**
   * Takes the run sheet now shown, and tells whether an item added here is new at its end. Other
   * new items may follow it, such as one another device added just after. Each item counts once,
   * and none counts when its run sheet is first shown.
   */
  show(date: string, itemIds: readonly string[]): boolean {
    const before = this.shown?.date === date ? this.shown.ids : null;
    this.shown = { date, ids: new Set(itemIds) };
    let atEnd = before !== null;
    let added = false;
    for (const id of [...itemIds].reverse()) {
      if (before?.has(id)) atEnd = false;
      if (this.waiting.delete(id) && atEnd) added = true;
    }
    return added;
  }
}

/** How long the list is kept at its end while what is around and in it settles. */
const SETTLE_MS = 1000;

/** Moving the list themselves, the user takes it from its end. */
const USER_INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * Scrolls a run sheet's list to its end once an item added there on this device, of any kind
 * and however long it took to make, is in it. Adding often changes what is under the list, such
 * as the search closing, so the list is kept at its end for a moment: until the user moves it,
 * its items change again (another device's must not scroll it), or `follows`, the items it
 * otherwise keeps in view, changes. Never while a row is dragged.
 */
export function useShowAddedAtEnd(
  ref: RefObject<HTMLElement | null>,
  view: RunSheetView | undefined,
  dragging: RefObject<boolean>,
  follows: string,
): void {
  const session = useSession();
  const added = useRef<AddedHere>(null);
  added.current ??= new AddedHere();
  const letGo = useRef<(() => void) | null>(null);

  useEffect(() => session.onAdding((itemId) => added.current?.adding(itemId)), [session]);
  // Before the changed list is laid out, which would otherwise scroll it once more.
  const shown = view?.entries.map((entry) => entry.item.id).join();
  useLayoutEffect(() => () => letGo.current?.(), [shown, follows]);
  useEffect(() => {
    if (!view) return;
    const ids = view.entries.map((entry) => entry.item.id);
    if (!added.current?.show(view.date, ids) || dragging.current || !ref.current) return;
    letGo.current = keepAtEnd(ref.current);
  }, [ref, view, dragging]);
}

/** Scrolls `list` to its end and keeps it there for a moment; returns how to stop sooner. */
function keepAtEnd(list: HTMLElement): () => void {
  const toEnd = () => scrollAlong(list, 'y', scroller(list, 'y').max);
  toEnd();
  const observer = new ResizeObserver(toEnd);
  observer.observe(list);
  for (const row of list.children) observer.observe(row);
  const stop = () => {
    observer.disconnect();
    window.clearTimeout(timer);
    for (const type of USER_INPUT) list.removeEventListener(type, stop);
  };
  const timer = window.setTimeout(stop, SETTLE_MS);
  for (const type of USER_INPUT) list.addEventListener(type, stop, { passive: true });
  return stop;
}
