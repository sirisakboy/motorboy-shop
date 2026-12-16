export type MascotBubblePlacement = 'left' | 'right' | 'above' | 'below';

export interface MascotBubbleLayoutInput {
  viewportWidth: number;
  viewportHeight: number;
  charLeft: number;
  charTop: number;
  charWidth: number;
  charHeight: number;
  right: number;
  bottom: number;
}

export interface MascotBubbleLayout {
  width: number;
  placement: MascotBubblePlacement;
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
  alignTop: boolean;
}

const EDGE = 8;
const GAP = 8;
const MIN_VIEWPORT_GUTTER = 12;

/** Wider at tablet/desktop widths so Thai answers and action labels do not wrap into a tall, narrow card. */
export function mascotBubbleWidth(viewportWidth: number): number {
  const desired = viewportWidth >= 1280 ? 380 : viewportWidth >= 640 ? 340 : 264;
  return Math.max(1, Math.min(desired, viewportWidth - MIN_VIEWPORT_GUTTER * 2));
}

/** Position and cap the bubble within the available viewport area around the character. */
export function computeMascotBubbleLayout(input: MascotBubbleLayoutInput): MascotBubbleLayout {
  const {
    viewportWidth: vw,
    viewportHeight: vh,
    charLeft,
    charTop,
    charWidth,
    charHeight,
    right,
    bottom,
  } = input;
  const width = mascotBubbleWidth(vw);
  const fitsLeft = charLeft >= width + GAP + EDGE;
  const fitsRight = vw - (charLeft + charWidth) >= width + GAP + EDGE;
  const placement: MascotBubblePlacement = fitsLeft
    ? 'left'
    : fitsRight
    ? 'right'
    : charTop >= vh - (charTop + charHeight)
    ? 'above'
    : 'below';
  const alignTop = bottom + charHeight / 2 > vh / 2;

  let left: number;
  let top: number | undefined;
  let bubbleBottom: number | undefined;
  let availableHeight: number;

  if (placement === 'left' || placement === 'right') {
    left = placement === 'left' ? charLeft - GAP - width : charLeft + charWidth + GAP;
    if (alignTop) {
      top = Math.max(EDGE, charTop);
      availableHeight = vh - top - EDGE;
    } else {
      bubbleBottom = bottom;
      availableHeight = vh - bottom - EDGE;
    }
  } else {
    left = Math.max(
      MIN_VIEWPORT_GUTTER,
      Math.min(charLeft + charWidth / 2 - width / 2, vw - width - MIN_VIEWPORT_GUTTER),
    );
    if (placement === 'above') {
      bubbleBottom = bottom + charHeight + GAP;
      availableHeight = charTop - GAP - EDGE;
    } else {
      top = charTop + charHeight + GAP;
      availableHeight = vh - top - EDGE;
    }
  }

  // Never force a 180px minimum into a viewport with less room; that old floor could push the card off-screen.
  const maxHeight = Math.max(1, Math.min(Math.max(1, vh - 2 * EDGE), availableHeight));
  return { width, placement, left, top, bottom: bubbleBottom, maxHeight, alignTop };
}
