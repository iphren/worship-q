import { describe, expect, it } from 'vitest';
import { cancelHasFocus } from './Dialog';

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
