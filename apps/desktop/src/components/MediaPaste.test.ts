import { t } from '@worship-q/i18n/desktop';
import { describe, expect, it } from 'vitest';
import { destinationKey, pasteErrorMessage } from './MediaPaste';

describe('destinationKey', () => {
  it('names each destination apart, so a read for one is dropped by another', () => {
    expect(destinationKey({ kind: 'library' })).toBe('library');
    expect(destinationKey({ kind: 'runSheet', date: '2026-12-06' })).toBe('runSheet:2026-12-06');
    expect(destinationKey({ kind: 'runSheet', date: '2026-12-13' })).not.toBe(
      destinationKey({ kind: 'runSheet', date: '2026-12-06' }),
    );
  });
});

describe('pasteErrorMessage', () => {
  it('suggests Add media for every clipboard that could not be read', () => {
    for (const error of ['blocked', 'unreadable', 'locked', 'busy', 'timed-out'] as const) {
      expect(pasteErrorMessage(error)).toContain('Add media');
    }
  });

  it('says why: blocked by macOS, another app, or too slow', () => {
    expect(pasteErrorMessage('blocked')).toBe(t('paste.error.blocked'));
    expect(pasteErrorMessage('locked')).toBe(t('paste.error.locked'));
    expect(pasteErrorMessage('busy')).toBe(pasteErrorMessage('timed-out'));
  });
});
