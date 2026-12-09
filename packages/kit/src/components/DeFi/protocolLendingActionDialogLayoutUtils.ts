// The web dialog frame around the lending dialog's content: the 70px header
// (title row), the content host's 20px bottom padding and the footer's 20px
// bottom padding around its button, 50px large on the sheet (`$md`), 38px on
// the card
const LENDING_DIALOG_SHEET_CHROME_HEIGHT = 160;
const LENDING_DIALOG_CARD_CHROME_HEIGHT = 148;
// Web caps a sheet at 92vh (OverlayView.web) and the centered card at 90% of
// its page host, which spans the window
const LENDING_DIALOG_SHEET_MAX_HEIGHT_RATIO = 0.92;
const LENDING_DIALOG_CARD_MAX_HEIGHT_RATIO = 0.9;

// What the content may take so the frame, its footer button included, fits
// the window: a sheet below 768px (the extension popup), a card above
export function getLendingDialogBodyMaxHeight({
  windowHeight,
  isSheet,
}: {
  windowHeight: number;
  isSheet: boolean;
}) {
  const frameMaxHeight = Math.floor(
    windowHeight *
      (isSheet
        ? LENDING_DIALOG_SHEET_MAX_HEIGHT_RATIO
        : LENDING_DIALOG_CARD_MAX_HEIGHT_RATIO),
  );
  return Math.max(
    0,
    frameMaxHeight -
      (isSheet
        ? LENDING_DIALOG_SHEET_CHROME_HEIGHT
        : LENDING_DIALOG_CARD_CHROME_HEIGHT),
  );
}
