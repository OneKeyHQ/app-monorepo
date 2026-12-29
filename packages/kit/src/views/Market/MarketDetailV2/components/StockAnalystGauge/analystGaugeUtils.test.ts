import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  STOCK_ANALYST_GAUGE_ZONE_LABEL_IDS,
  describeStockAnalystGaugeArc,
  getStockAnalystGaugeAngle,
  getStockAnalystGaugeReading,
  getStockAnalystGaugeScore,
  getStockAnalystGaugeZoneIndex,
  hasStockAnalystRatingsData,
  parseStockAnalystRatingCounts,
  polarToCartesian,
} from './analystGaugeUtils';

describe('analystGaugeUtils', () => {
  it('parses the string rating buckets and ignores unusable values', () => {
    expect(
      parseStockAnalystRatingCounts({
        analystRatingsStrongBuy: '20',
        analystRatingsBuy: '15',
        analystRatingsHold: '10',
        analystRatingsSell: '',
        analystRatingsStrongSell: 'n/a',
      }),
    ).toEqual({
      strongSell: 0,
      sell: 0,
      hold: 10,
      buy: 15,
      strongBuy: 20,
      total: 45,
    });
    expect(parseStockAnalystRatingCounts().total).toBe(0);
  });

  it('scores the mean rating with Buy as the top of the scale', () => {
    const counts = parseStockAnalystRatingCounts({
      analystRatingsStrongBuy: '1',
      analystRatingsBuy: '1',
      analystRatingsHold: '1',
      analystRatingsSell: '1',
      analystRatingsStrongSell: '1',
    });
    // Evenly spread ratings average out to the middle of the dial.
    expect(getStockAnalystGaugeScore({ counts })).toBe(1);
    // A plain Buy already reaches the top: the provider leaves the strong
    // buckets almost empty, so they count with their plain neighbors.
    expect(
      getStockAnalystGaugeScore({
        counts: parseStockAnalystRatingCounts({ analystRatingsBuy: '4' }),
      }),
    ).toBe(2);
    expect(
      getStockAnalystGaugeScore({
        counts: parseStockAnalystRatingCounts({
          analystRatingsStrongBuy: '4',
        }),
      }),
    ).toBe(2);
    expect(
      getStockAnalystGaugeScore({
        counts: parseStockAnalystRatingCounts({ analystRatingsSell: '3' }),
      }),
    ).toBe(0);
    expect(
      getStockAnalystGaugeScore({
        counts: parseStockAnalystRatingCounts({
          analystRatingsStrongSell: '3',
        }),
      }),
    ).toBe(0);
  });

  it('falls back to the normalized percentages when counts are missing', () => {
    expect(
      getStockAnalystGaugeScore({
        counts: parseStockAnalystRatingCounts(),
        ratings: { buy: 70, hold: 20, sell: 10 },
      }),
    ).toBeCloseTo(1.6, 5);
    // Percentages that do not add up to 100 are normalized by their own sum.
    expect(
      getStockAnalystGaugeScore({
        ratings: { buy: 1, hold: 1, sell: 0 },
      }),
    ).toBeCloseTo(1.5, 5);
  });

  it('has no score when neither counts nor percentages carry data', () => {
    expect(getStockAnalystGaugeScore({})).toBeUndefined();
    expect(
      getStockAnalystGaugeScore({
        counts: parseStockAnalystRatingCounts(),
        ratings: { buy: 0, hold: 0, sell: 0 },
      }),
    ).toBeUndefined();
    expect(getStockAnalystGaugeReading({})).toBeUndefined();
  });

  it('resolves the zone to the nearest half step of the scale', () => {
    expect(getStockAnalystGaugeZoneIndex(0)).toBe(0);
    expect(getStockAnalystGaugeZoneIndex(0.5)).toBe(1);
    expect(getStockAnalystGaugeZoneIndex(1)).toBe(2);
    expect(getStockAnalystGaugeZoneIndex(1.5)).toBe(3);
    expect(getStockAnalystGaugeZoneIndex(2)).toBe(4);
    // A score exactly on a boundary stays in the zone nearer Neutral.
    expect(getStockAnalystGaugeZoneIndex(0.24)).toBe(0);
    expect(getStockAnalystGaugeZoneIndex(0.25)).toBe(1);
    expect(getStockAnalystGaugeZoneIndex(0.74)).toBe(1);
    expect(getStockAnalystGaugeZoneIndex(0.75)).toBe(2);
    expect(getStockAnalystGaugeZoneIndex(1.25)).toBe(2);
    expect(getStockAnalystGaugeZoneIndex(1.26)).toBe(3);
    expect(getStockAnalystGaugeZoneIndex(1.75)).toBe(3);
    expect(getStockAnalystGaugeZoneIndex(1.76)).toBe(4);
    // Out of range scores clamp to the dial ends.
    expect(getStockAnalystGaugeZoneIndex(-1)).toBe(0);
    expect(getStockAnalystGaugeZoneIndex(9)).toBe(4);
    expect(getStockAnalystGaugeZoneIndex(Number.NaN)).toBe(0);
  });

  it('maps the score onto the half circle', () => {
    expect(getStockAnalystGaugeAngle(0)).toBe(180);
    expect(getStockAnalystGaugeAngle(1)).toBe(90);
    expect(getStockAnalystGaugeAngle(2)).toBe(0);
    // Zone centres land on the centre of their 36deg band.
    expect(getStockAnalystGaugeAngle(0.5)).toBeCloseTo(126, 5);
    expect(getStockAnalystGaugeAngle(1.5)).toBeCloseTo(54, 5);
    // Out of range scores clamp to the dial ends.
    expect(getStockAnalystGaugeAngle(-1)).toBe(180);
    expect(getStockAnalystGaugeAngle(9)).toBe(0);
    expect(getStockAnalystGaugeAngle(Number.NaN)).toBe(180);
  });

  it('keeps the needle inside the 36deg band of its zone', () => {
    for (let step = 0; step <= 200; step += 1) {
      const score = step / 100;
      const zoneIndex = getStockAnalystGaugeZoneIndex(score);
      const angle = getStockAnalystGaugeAngle(score);
      expect(angle).toBeLessThanOrEqual(180 - zoneIndex * 36 + 1e-9);
      expect(angle).toBeGreaterThanOrEqual(180 - (zoneIndex + 1) * 36 - 1e-9);
    }
  });

  it('moves the needle towards Strong buy as the score rises', () => {
    let previous = getStockAnalystGaugeAngle(0);
    for (let step = 1; step <= 200; step += 1) {
      const angle = getStockAnalystGaugeAngle(step / 100);
      expect(angle).toBeLessThan(previous);
      previous = angle;
    }
  });

  // Bucket counts the test environment returned on 2026-12-29, in the order
  // strongBuy / buy / hold / sell / strongSell.
  it.each([
    ['GOOGL', [2, 69, 11, 1, 0], ETranslations.market_stock_rating_strong_buy],
    ['MSFT', [0, 68, 15, 0, 0], ETranslations.market_stock_rating_strong_buy],
    ['AAPL', [1, 70, 32, 9, 0], ETranslations.market_stock_rating_buy__title],
    // The old 0-4 scale left the needle in Neutral for these two.
    ['TSLA', [0, 38, 32, 14, 0], ETranslations.market_stock_rating_buy__title],
    ['INTC', [0, 32, 49, 6, 0], ETranslations.market_stock_rating_buy__title],
    ['HIMS', [0, 5, 15, 0, 0], ETranslations.market_stock_rating_hold],
  ])('reads %s from its rating buckets', (_symbol, buckets, labelId) => {
    const [strongBuy, buy, hold, sell, strongSell] = buckets;
    const reading = getStockAnalystGaugeReading({
      counts: parseStockAnalystRatingCounts({
        analystRatingsStrongBuy: String(strongBuy),
        analystRatingsBuy: String(buy),
        analystRatingsHold: String(hold),
        analystRatingsSell: String(sell),
        analystRatingsStrongSell: String(strongSell),
      }),
    });
    expect(reading?.labelId).toBe(labelId);
  });

  it('derives the wording, zone, needle and tone from one score', () => {
    const cases = [
      { sell: 100, zoneIndex: 0, tone: 'negative' },
      { sell: 50, hold: 50, zoneIndex: 1, tone: 'negative' },
      { hold: 100, zoneIndex: 2, tone: 'neutral' },
      { hold: 50, buy: 50, zoneIndex: 3, tone: 'positive' },
      { buy: 100, zoneIndex: 4, tone: 'positive' },
    ];
    for (const { zoneIndex, tone, ...ratings } of cases) {
      const reading = getStockAnalystGaugeReading({
        ratings: { buy: 0, hold: 0, sell: 0, ...ratings },
      });
      expect(reading?.zoneIndex).toBe(zoneIndex);
      expect(reading?.labelId).toBe(
        STOCK_ANALYST_GAUGE_ZONE_LABEL_IDS[zoneIndex],
      );
      expect(reading?.tone).toBe(tone);
      expect(reading?.angle).toBe(
        getStockAnalystGaugeAngle(reading?.score ?? Number.NaN),
      );
    }
  });

  it('keeps a boundary mean on its boundary despite floating point error', () => {
    // These percentages average to 1.2500000000000002, while the counts they
    // come from (21 / 53 / 2) average to exactly 1.25: both are a Hold.
    const fromPercentages = getStockAnalystGaugeReading({
      ratings: { buy: 27.63, hold: 69.74, sell: 2.63 },
    });
    const fromCounts = getStockAnalystGaugeReading({
      counts: parseStockAnalystRatingCounts({
        analystRatingsBuy: '21',
        analystRatingsHold: '53',
        analystRatingsSell: '2',
      }),
    });
    expect(fromPercentages?.score).not.toBe(1.25);
    expect(fromCounts?.score).toBe(1.25);
    expect(fromPercentages?.zoneIndex).toBe(2);
    expect(fromPercentages?.labelId).toBe(fromCounts?.labelId);
    expect(fromPercentages?.angle).toBe(fromCounts?.angle);
  });

  it('ignores the provider consensus string', () => {
    const reading = getStockAnalystGaugeReading({
      ratings: { buy: 100, hold: 0, sell: 0, consensus: 'Sell' },
    });
    expect(reading?.labelId).toBe(ETranslations.market_stock_rating_strong_buy);
  });

  it('places dial points with the screen y axis pointing down', () => {
    expect(
      polarToCartesian({ cx: 100, cy: 100, radius: 50, angle: 180 }),
    ).toEqual({ x: 50, y: 100 });
    const top = polarToCartesian({ cx: 100, cy: 100, radius: 50, angle: 90 });
    expect(top.x).toBeCloseTo(100, 5);
    expect(top.y).toBeCloseTo(50, 5);
  });

  it('draws the band clockwise from the sell end', () => {
    expect(
      describeStockAnalystGaugeArc({
        cx: 100,
        cy: 100,
        radius: 50,
        startAngle: 180,
        endAngle: 0,
      }),
    ).toBe('M 50 100 A 50 50 0 0 1 150 100');
    expect(
      describeStockAnalystGaugeArc({
        cx: 100,
        cy: 100,
        radius: 50,
        startAngle: 180,
        endAngle: 90,
      }),
    ).toBe('M 50 100 A 50 50 0 0 1 100 50');
  });

  it('draws nothing for an empty band', () => {
    expect(
      describeStockAnalystGaugeArc({
        cx: 100,
        cy: 100,
        radius: 50,
        startAngle: 180,
        endAngle: 180,
      }),
    ).toBe('');
    expect(
      describeStockAnalystGaugeArc({
        cx: 100,
        cy: 100,
        radius: 0,
        startAngle: 180,
        endAngle: 0,
      }),
    ).toBe('');
  });
});

describe('hasStockAnalystRatingsData', () => {
  const emptyCounts = {
    strongSell: 0,
    sell: 0,
    hold: 0,
    buy: 0,
    strongBuy: 0,
    total: 0,
  };

  it('reports data when the provider returns rating counts', () => {
    expect(
      hasStockAnalystRatingsData({
        counts: { ...emptyCounts, buy: 3, total: 3 },
      }),
    ).toBe(true);
  });

  it('reports data when only the percentages are known', () => {
    expect(
      hasStockAnalystRatingsData({ ratings: { buy: 0, hold: 0, sell: 13.33 } }),
    ).toBe(true);
  });

  it('reports no data for an uncovered stock', () => {
    expect(hasStockAnalystRatingsData({})).toBe(false);
    expect(hasStockAnalystRatingsData({ counts: emptyCounts })).toBe(false);
    expect(
      hasStockAnalystRatingsData({
        ratings: { buy: 0, hold: 0, sell: 0 },
        counts: emptyCounts,
      }),
    ).toBe(false);
  });
});
