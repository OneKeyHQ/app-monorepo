import { getDesktopYieldPresentation } from './desktopYieldPresentation';

describe('desktop yield presentation', () => {
  const title = { text: 'Rewards (%)' };

  it.each([
    ['3.80% APY', '3.80%', 'APY'],
    ['-1,25% apr', '-1,25%', 'APR'],
    ['<0.01% APY', '<0.01%', 'APY'],
  ])('moves the explicit unit from %s to its label', (text, value, unit) => {
    expect(
      getDesktopYieldPresentation({
        description: { text, color: '$textSuccess' },
        title,
        parts: undefined,
      }),
    ).toEqual({
      label: unit,
      description: { text: value, color: '$textSuccess' },
      omitPartsUnit: false,
    });
  });

  it('uses the unit of the displayed breakdown, not a different fallback value', () => {
    expect(
      getDesktopYieldPresentation({
        parts: { base: '3.80%', bonus: '+1.41%', unit: 'APY' },
        description: { text: '5.21% APR' },
        title,
      }),
    ).toEqual({
      label: 'APY',
      description: { text: '5.21% APR' },
      omitPartsUnit: true,
    });
  });

  it.each(['Earn points', '2% + points APY', '2%', 'APY'])(
    'keeps unrecognized copy %s intact',
    (text) => {
      expect(
        getDesktopYieldPresentation({
          description: { text },
          title,
          parts: undefined,
        }),
      ).toEqual({
        label: title.text,
        description: { text },
        omitPartsUnit: false,
      });
    },
  );

  it('does not infer a unit from a different value when a breakdown has none', () => {
    expect(
      getDesktopYieldPresentation({
        parts: { base: '3.80%' },
        description: { text: '3.80% APR' },
        title,
      }).label,
    ).toBe(title.text);
  });

  // QA 081: a Pendle PT page read "Rewards (%)" over "6.00%"
  describe('a market with a maturity', () => {
    it("labels a bare rate as the list's Fixed Rate, not with the server's old column head", () => {
      expect(
        getDesktopYieldPresentation({
          parts: undefined,
          description: { text: '6.00%' },
          title,
          fixedRateLabel: 'Fixed Rate',
        }),
      ).toEqual({
        label: 'Fixed Rate',
        description: { text: '6.00%' },
        omitPartsUnit: false,
      });
    });

    it('keeps a unit the figure states itself', () => {
      expect(
        getDesktopYieldPresentation({
          parts: undefined,
          description: { text: '6.00% APY' },
          title,
          fixedRateLabel: 'Fixed Rate',
        }).label,
      ).toBe('APY');
      expect(
        getDesktopYieldPresentation({
          parts: { base: '6.00%', unit: 'APY' },
          description: { text: '6.00% APY' },
          title,
          fixedRateLabel: 'Fixed Rate',
        }).label,
      ).toBe('APY');
    });
  });
});
