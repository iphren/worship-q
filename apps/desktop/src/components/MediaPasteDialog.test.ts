import { formatDate, t } from '@worship-q/i18n/desktop';
import { describe, expect, it } from 'vitest';
import type { Review, ReviewFile } from '../app/mediaReview';
import { pasteDialogView } from './MediaPasteDialog';

const ok = (name: string): ReviewFile => ({
  path: `/a/${name}`,
  name,
  kind: 'video',
  bytes: 1024,
  problem: null,
});
const refused = (name: string): ReviewFile => ({ ...ok(name), problem: 'no' });
const review = (files: ReviewFile[], unreadable = 0): Review => ({ files, unreadable });
const RUN_SHEET = { kind: 'runSheet', date: '2026-12-06' } as const;
const ready = (r: Review) => pasteDialogView(RUN_SHEET, { kind: 'ready', review: r });

describe('pasteDialogView', () => {
  it('names where the files go', () => {
    expect(ready(review([ok('a.mp4')])).title).toBe(
      t('paste.titleRunSheet', { date: formatDate('2026-12-06') }),
    );
    expect(pasteDialogView({ kind: 'library' }, { kind: 'checking' }).title).toBe(
      t('paste.titleLibrary'),
    );
  });

  it('counts only the files that can be added', () => {
    const view = ready(review([ok('a.mp4'), refused('b.txt'), ok('c.mp4')]));
    expect(view.files).toHaveLength(3);
    expect(view.addLabel).toBe('Add 2 files');
    expect(view.canAdd).toBe(true);
    expect(view.notes).toEqual([]);
    expect(ready(review([ok('a.mp4')])).addLabel).toBe('Add 1 file');
  });

  it('says how many copied files could not be read', () => {
    expect(ready(review([ok('a.mp4')], 1)).notes).toEqual([
      '1 copied file could not be read, so it is not listed. Use Add media to choose it.',
    ]);
    expect(ready(review([ok('a.mp4')], 3)).notes[0]).toMatch(/^3 copied files could not/);
  });

  it('disables Add when nothing can be added, and says why', () => {
    const view = ready(review([refused('b.txt')], 2));
    expect(view.canAdd).toBe(false);
    expect(view.addLabel).toBe(t('paste.addNone'));
    expect(view.notes).toHaveLength(2);
    expect(view.notes[1]).toBe(t('paste.nothingToAdd'));
  });

  it('disables Add while checking and after a failure, showing the reason', () => {
    const checking = pasteDialogView(RUN_SHEET, { kind: 'checking' });
    expect(checking).toMatchObject({ canAdd: false, files: [], notes: [t('paste.checking')] });
    const failed = pasteDialogView(RUN_SHEET, { kind: 'failed', message: 'No server' });
    expect(failed).toMatchObject({ canAdd: false, notes: ['No server'] });
  });

  it('shows why Add queued nothing, disabling it while the destination refuses', () => {
    const r = review([ok('a.mp4')]);
    const refusedView = pasteDialogView(RUN_SHEET, {
      kind: 'ready',
      review: r,
      note: 'read-only',
      refused: true,
    });
    expect(refusedView).toMatchObject({ canAdd: false, notes: ['read-only'] });
    const changed = pasteDialogView(RUN_SHEET, { kind: 'ready', review: r, note: 'changed' });
    expect(changed).toMatchObject({ canAdd: true, notes: ['changed'] });
    expect(pasteDialogView(RUN_SHEET, { kind: 'ready', review: r, adding: true }).canAdd).toBe(
      false,
    );
  });
});
