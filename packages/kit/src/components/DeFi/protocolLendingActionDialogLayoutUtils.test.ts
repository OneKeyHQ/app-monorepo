import { getLendingDialogBodyMaxHeight } from './protocolLendingActionDialogLayoutUtils';

describe('getLendingDialogBodyMaxHeight', () => {
  it('keeps the footer button inside the sheet of a 600px extension popup', () => {
    // The 92vh sheet (552px) less its 160px frame; the former window-wide
    // cap (600 - 180 = 420) pushed the button 28px past the sheet
    expect(
      getLendingDialogBodyMaxHeight({ windowHeight: 600, isSheet: true }),
    ).toBe(392);
  });

  it('keeps the centered card inside a desktop window', () => {
    // The card's 90% cap (720px) less its 148px frame
    expect(
      getLendingDialogBodyMaxHeight({ windowHeight: 800, isSheet: false }),
    ).toBe(572);
  });

  it('never asks for a negative height', () => {
    expect(
      getLendingDialogBodyMaxHeight({ windowHeight: 120, isSheet: true }),
    ).toBe(0);
  });
});
