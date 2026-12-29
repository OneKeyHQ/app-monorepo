import { getIsTabletWindow } from '@onekeyhq/components';

const CARD_WIDTH = 880;
const CONTENT_HEIGHT = 590;
// The title row: the dialog's header padding and one line of title.
const HEADER_HEIGHT = 70;
// The share of the window's height a dialog card may take.
const CARD_MAX_HEIGHT_RATIO = 0.9;

// A tablet has room for a chart larger than the dialog's usual 400-point card.
// A window as narrow as a phone keeps the phone's sheet.
export function getSwapKLineDialogLayout(window: {
  width: number;
  height: number;
}) {
  if (!getIsTabletWindow(window.width)) return undefined;
  return {
    cardWidth: CARD_WIDTH,
    contentHeight: Math.min(
      CONTENT_HEIGHT,
      Math.floor(window.height * CARD_MAX_HEIGHT_RATIO) - HEADER_HEIGHT,
    ),
  };
}
