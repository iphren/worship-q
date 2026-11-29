import { describe, expect, it } from 'vitest';
import { AddedHere } from './addedAtEnd';

const SUNDAY = '2026-10-11';
const NEXT_SUNDAY = '2026-10-18';

/** A run sheet already shown with items `a` and `b`. */
function shown() {
  const added = new AddedHere();
  added.show(SUNDAY, ['a', 'b']);
  return added;
}

describe('scrolling to an item added at the end', () => {
  it('scrolls for an item added here, once it is in the run sheet', () => {
    const added = shown();
    added.adding('mine');
    expect(added.show(SUNDAY, ['a', 'b'])).toBe(false);
    expect(added.show(SUNDAY, ['a', 'b', 'mine'])).toBe(true);
    expect(added.show(SUNDAY, ['a', 'b', 'mine'])).toBe(false);
  });

  it('scrolls for the first item of an empty run sheet', () => {
    const added = new AddedHere();
    added.show(SUNDAY, []);
    added.adding('mine');
    expect(added.show(SUNDAY, ['mine'])).toBe(true);
  });

  it('scrolls for several added together, and for each that comes later', () => {
    const added = shown();
    for (const id of ['one', 'two', 'three']) added.adding(id);
    expect(added.show(SUNDAY, ['a', 'b', 'one', 'two'])).toBe(true);
    expect(added.show(SUNDAY, ['a', 'b', 'one', 'two', 'three'])).toBe(true);
  });

  it('does not scroll for items from other devices', () => {
    expect(shown().show(SUNDAY, ['a', 'b', 'theirs'])).toBe(false);
  });

  it('tells its own item from another device’s while one is on its way', () => {
    const added = shown();
    added.adding('mine');
    expect(added.show(SUNDAY, ['a', 'b', 'theirs'])).toBe(false);
    expect(added.show(SUNDAY, ['a', 'b', 'theirs', 'mine'])).toBe(true);
    expect(added.show(SUNDAY, ['a', 'b', 'theirs', 'mine', 'theirs-2'])).toBe(false);
  });

  it('scrolls when another device’s item came with it, before or after', () => {
    const before = shown();
    before.adding('mine');
    expect(before.show(SUNDAY, ['a', 'b', 'theirs', 'mine'])).toBe(true);
    const after = shown();
    after.adding('mine');
    expect(after.show(SUNDAY, ['a', 'b', 'mine', 'theirs'])).toBe(true);
  });

  it('does not scroll for an item added elsewhere, even once it is moved to the end', () => {
    const added = shown();
    added.adding('mine');
    expect(added.show(SUNDAY, ['a', 'mine', 'b'])).toBe(false);
    expect(added.show(SUNDAY, ['a', 'b', 'mine'])).toBe(false);
  });

  it('does not scroll for an item added elsewhere when another device adds at the end', () => {
    const added = shown();
    added.adding('mine');
    expect(added.show(SUNDAY, ['mine', 'a', 'b', 'theirs'])).toBe(false);
  });

  it('does not scroll when items are moved or removed, or a removed one is put back', () => {
    const added = shown();
    added.adding('mine');
    added.show(SUNDAY, ['a', 'b', 'mine']);
    expect(added.show(SUNDAY, ['mine', 'a', 'b'])).toBe(false);
    expect(added.show(SUNDAY, ['a', 'b', 'mine'])).toBe(false);
    expect(added.show(SUNDAY, ['a', 'b'])).toBe(false);
    expect(added.show(SUNDAY, ['a', 'b', 'mine'])).toBe(false);
  });

  it('does not scroll when a run sheet is first shown, or shown again after another', () => {
    const added = new AddedHere();
    added.adding('mine');
    expect(added.show(SUNDAY, ['a', 'mine'])).toBe(false);
    added.adding('later');
    expect(added.show(NEXT_SUNDAY, ['x'])).toBe(false);
    expect(added.show(SUNDAY, ['a', 'mine', 'later'])).toBe(false);
    expect(added.show(SUNDAY, ['a', 'mine', 'later'])).toBe(false);
  });
});
