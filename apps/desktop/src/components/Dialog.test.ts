import { describe, expect, it } from 'vitest';
import { cancelHasFocus, closesOnEscape } from './Dialog';

describe('cancelHasFocus', () => {
  it('focuses Cancel in a red confirmation, so Space or Enter cannot confirm by accident', () => {
    expect(cancelHasFocus({ danger: true })).toBe(true);
  });

  it('focuses the confirm button in other confirmations', () => {
    expect(cancelHasFocus({})).toBe(false);
  });

  it('follows focusCancel when it is given', () => {
    expect(cancelHasFocus({ focusCancel: true })).toBe(true);
    expect(cancelHasFocus({ danger: true, focusCancel: false })).toBe(false);
  });
});

describe('closesOnEscape', () => {
  const outer = { name: 'Workspaces' };
  const inner = { name: 'Remove this workspace?' };
  const escape = { key: 'Escape', defaultPrevented: false };

  it('closes a dialog on Escape', () => {
    expect(closesOnEscape(escape, outer, [outer])).toBe(true);
    expect(closesOnEscape({ ...escape, key: 'Enter' }, outer, [outer])).toBe(false);
  });

  it('closes only the dialog on top, not the one it was opened from', () => {
    expect(closesOnEscape(escape, inner, [outer, inner])).toBe(true);
    expect(closesOnEscape(escape, outer, [outer, inner])).toBe(false);
  });

  it('leaves the dialog open when a field or menu inside it used the Escape', () => {
    expect(closesOnEscape({ ...escape, defaultPrevented: true }, outer, [outer])).toBe(false);
  });
});
