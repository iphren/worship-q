/**
 * The Present page's hover preview: a box that floats over the page in one of its corners.
 * Pure, so where it goes and how big it is can be tested.
 */

export const PREVIEW_CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type PreviewCorner = (typeof PREVIEW_CORNERS)[number];

export const PREVIEW_SIZES = ['small', 'medium', 'large'] as const;
export type PreviewSize = (typeof PREVIEW_SIZES)[number];

/**
 * The box's width for each size, where there is room. Even small is wider than any slide
 * card: they are 256 pixels in columns, and under 424 stacked down a narrow page, where a
 * second one fits beside the first from there.
 */
export const PREVIEW_WIDTHS: Record<PreviewSize, number> = { small: 432, medium: 576, large: 768 };
/** Between the box and the edges of the page, in every corner. */
export const PREVIEW_MARGIN = 8;
/** The title bar's height, and the border on each side of the box. */
export const PREVIEW_HEADER = 36;
export const PREVIEW_BORDER = 1;

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  left: number;
  top: number;
}

/**
 * The box for a slide of this shape: as wide as its size says, or smaller, so that all of it,
 * and so its close button, fits in the page. `slideWidth` is how wide the slide is drawn.
 */
export function previewBox(
  area: Size,
  slide: Size,
  size: PreviewSize,
): Size & { slideWidth: number } {
  const ratio = slide.width > 0 && slide.height > 0 ? slide.height / slide.width : 9 / 16;
  const frame = 2 * PREVIEW_BORDER;
  const across = Math.min(PREVIEW_WIDTHS[size], area.width - 2 * PREVIEW_MARGIN) - frame;
  const down = area.height - 2 * PREVIEW_MARGIN - PREVIEW_HEADER - frame;
  const slideWidth = Math.max(0, Math.floor(Math.min(across, down / ratio)));
  return {
    slideWidth,
    width: slideWidth + frame,
    height: slideWidth * ratio + PREVIEW_HEADER + frame,
  };
}

/** Where the box's top left is, in a corner of the page. */
export function cornerPosition(corner: PreviewCorner, area: Size, box: Size): Point {
  return {
    left: corner.endsWith('left') ? PREVIEW_MARGIN : area.width - box.width - PREVIEW_MARGIN,
    top: corner.startsWith('top') ? PREVIEW_MARGIN : area.height - box.height - PREVIEW_MARGIN,
  };
}

/** The corner a box let go at `at` snaps to: the one its middle is nearest to. */
export function nearestCorner(at: Point, area: Size, box: Size): PreviewCorner {
  const left = at.left + box.width / 2 <= area.width / 2;
  const top = at.top + box.height / 2 <= area.height / 2;
  return `${top ? 'top' : 'bottom'}-${left ? 'left' : 'right'}`;
}
