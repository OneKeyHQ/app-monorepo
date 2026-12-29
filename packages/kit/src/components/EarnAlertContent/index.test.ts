import { getEarnAmountPlainText, getEarnPlainText } from '.';

jest.mock('@onekeyhq/kit/src/components/HyperlinkText', () => ({
  FormatHyperlinkText: () => null,
}));

// QA 057: the tags of a small amount were written out on screen. Where only
// a string can go, they must not just be taken out: that reads as another
// amount
describe('an amount as plain text', () => {
  it('keeps the count of zeros as subscript digits', () => {
    expect(getEarnAmountPlainText('0.0<subscripts>7</subscripts>918 ETH')).toBe(
      '0.0₇918 ETH',
    );
    expect(getEarnAmountPlainText('0.0<subscripts>12</subscripts>3')).toBe(
      '0.0₁₂3',
    );
    expect(getEarnAmountPlainText('1.25 USDC')).toBe('1.25 USDC');
  });

  it('never drops the zeros with the other tags', () => {
    expect(
      getEarnPlainText({
        text: 'Receive <bold>0.0<subscripts>5</subscripts>29 PT</bold>',
      }),
    ).toBe('Receive 0.0₅29 PT');
    expect(getEarnPlainText({ text: 'Read <url>the terms</url>' })).toBe(
      'Read ',
    );
    expect(getEarnPlainText(undefined)).toBeUndefined();
  });
});
