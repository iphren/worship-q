import { describe, expect, it } from 'vitest';
import {
  cornerPosition,
  nearestCorner,
  PREVIEW_CORNERS,
  PREVIEW_MARGIN,
  PREVIEW_SIZES,
  PREVIEW_WIDTHS,
  previewBox,
} from './hoverPreview';

const area = { width: 1440, height: 800 };
const hd = { width: 1920, height: 1080 };

describe('the hover preview', () => {
  it('has the width of its size where there is room', () => {
    const widths = PREVIEW_SIZES.map((size) => previewBox(area, hd, size).width);
    expect(widths).toEqual(PREVIEW_SIZES.map((size) => PREVIEW_WIDTHS[size]));
  });

  it('is wider than any slide card, even when small', () => {
    // Stacked cards are at least 13rem wide with 8 px between, so one alone is narrower than two.
    const widestCard = 2 * 13 * 16 + 8;
    expect(PREVIEW_WIDTHS.small).toBeGreaterThan(widestCard);
    expect(PREVIEW_WIDTHS.medium).toBeGreaterThan(PREVIEW_WIDTHS.small);
    expect(PREVIEW_WIDTHS.large).toBeGreaterThan(PREVIEW_WIDTHS.medium);
  });

  it.each([
    ['a narrow page', { width: 400, height: 800 }, hd],
    ['a short page', { width: 1440, height: 250 }, hd],
    ['a tall slide', { width: 1440, height: 600 }, { width: 1080, height: 1920 }],
  ])('fits whole, with the margin, in %s', (_name, page, slide) => {
    for (const size of PREVIEW_SIZES) {
      const box = previewBox(page, slide, size);
      expect(box.slideWidth).toBeGreaterThan(0);
      for (const corner of PREVIEW_CORNERS) {
        const { left, top } = cornerPosition(corner, page, box);
        expect(left).toBeGreaterThanOrEqual(PREVIEW_MARGIN);
        expect(top).toBeGreaterThanOrEqual(PREVIEW_MARGIN);
        expect(left + box.width).toBeLessThanOrEqual(page.width - PREVIEW_MARGIN);
        expect(top + box.height).toBeLessThanOrEqual(page.height - PREVIEW_MARGIN);
      }
    }
  });

  it('is never less than nothing wide, before the page is measured', () => {
    expect(previewBox({ width: 0, height: 0 }, hd, 'large').slideWidth).toBe(0);
  });

  it('snaps to the corner its middle is nearest to', () => {
    const box = previewBox(area, hd, 'medium');
    for (const corner of PREVIEW_CORNERS) {
      const at = cornerPosition(corner, area, box);
      expect(nearestCorner(at, area, box)).toBe(corner);
      // Nudged, it goes back.
      expect(nearestCorner({ left: at.left + 20, top: at.top - 20 }, area, box)).toBe(corner);
    }
    const middle = { left: (area.width - box.width) / 2, top: (area.height - box.height) / 2 };
    expect(nearestCorner({ left: middle.left + 1, top: middle.top - 1 }, area, box)).toBe(
      'top-right',
    );
    expect(nearestCorner({ left: middle.left - 1, top: middle.top + 1 }, area, box)).toBe(
      'bottom-left',
    );
  });
});
