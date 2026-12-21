import { createIntl } from 'react-intl';

import type { ITradingViewNativeLiquidationMapBucket } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import zhMessages from '@onekeyhq/shared/src/locale/json/zh_CN.json';

import {
  PERP_LIQUIDATION_MAP_DEFAULT_SETTINGS,
  PERP_LIQUIDATION_MAP_WIDTH_PERCENTS,
  extendPerpLiquidationMapTradedRange,
  formatPerpLiquidationMapPercent,
  formatPerpLiquidationMapPrice,
  formatPerpLiquidationMapUsd,
  formatPerpLiquidationMapWhatIfLabel,
  getMockPerpLiquidationMap,
  getMockPerpLiquidationMapSnapshot,
  getPerpLiquidationMapBucketGroups,
  getPerpLiquidationMapCardData,
  getPerpLiquidationMapSettings,
  getPerpLiquidationMapSnapshotMinutes,
  getPerpLiquidationMapWhatIf,
} from './perpLiquidationMap';

import type { IHydromancerLiquidationMap } from './perpLiquidationMap';

const enTranslations: Record<string, string> = enMessages;
const zhTranslations: Record<string, string> = zhMessages;

// A few levels of the BTC map Hydromancer served on 2026-12-01. Its chart
// showed the long level at group size 2 as "59,116-59,175, $93.3K, 9 positions".
const BTC_SAMPLE: IHydromancerLiquidationMap = {
  market: 'BTC',
  revision: '20261201_1241210000.06688dfd',
  grid: { levelWidth: '0.0005', groupSizes: [1, 2] },
  szDecimals: 5,
  collateral: 'USDC',
  markAtSnapshot: '60513',
  tiers: ['0', '5000', '100000', '1000000'],
  groups: {
    '1': {
      long: {
        k: [21_980, 21_981],
        t0: ['11190', '112'],
        t1: ['76879', '5119'],
        t2: ['0', '0'],
        t3: ['0', '0'],
        count: [7, 2],
        iso: ['53556', '5231'],
        max: ['47311', '5119'],
      },
      short: {
        k: [22_034, 22_035],
        t0: ['3965', '9301'],
        t1: ['51281', '60875'],
        t2: ['0', '294655'],
        t3: ['0', '0'],
        count: [12, 14],
        iso: ['42305', '358882'],
        max: ['25712', '294655'],
      },
    },
    '2': {
      long: {
        k: [21_980],
        t0: ['11301'],
        t1: ['81998'],
        t2: ['0'],
        t3: ['0'],
        count: [9],
        iso: ['58787'],
        max: ['47311'],
      },
      short: {
        k: [22_034],
        t0: ['13266'],
        t1: ['112156'],
        t2: ['294655'],
        t3: ['0'],
        count: [26],
        iso: ['401187'],
        max: ['294655'],
      },
    },
  },
};

describe('getPerpLiquidationMapBucketGroups', () => {
  it('places each level on the price grid, finest group first', () => {
    const [fine, coarse] = getPerpLiquidationMapBucketGroups({
      ...BTC_SAMPLE,
      grid: { ...BTC_SAMPLE.grid, groupSizes: [2, 1] },
    });

    expect(fine?.buckets).toHaveLength(4);
    expect(coarse?.buckets).toHaveLength(2);
    const [long, short] = coarse?.buckets ?? [];
    expect(long?.side).toBe('long');
    expect(Math.round(long?.priceLow ?? 0)).toBe(59_116);
    expect(Math.round(long?.priceHigh ?? 0)).toBe(59_175);
    expect(long?.notionalUsd).toBe(93_299);
    expect(long?.positionCount).toBe(9);
    expect(long?.isolatedUsd).toBe(58_787);
    expect(short?.side).toBe('short');
    expect(short?.notionalUsd).toBe(13_266 + 112_156 + 294_655);
  });

  it('names the grid and the width of each group', () => {
    const groups = getPerpLiquidationMapBucketGroups({
      ...BTC_SAMPLE,
      grid: { ...BTC_SAMPLE.grid, groupSizes: [1, 2, 5, 10, 20, 50] },
      groups: Object.fromEntries(
        [1, 2, 5, 10, 20, 50].map((size) => [size, BTC_SAMPLE.groups['1']]),
      ),
    });

    expect(groups.map((group) => group.sizeLabel)).toEqual([
      '0.05%',
      '0.1%',
      '0.25%',
      '0.5%',
      '1%',
      '2.5%',
    ]);
    // Every bucket of a group spans the group's ratio, from a whole power of
    // it: the cell of the grid a price falls in follows from the ratio alone.
    for (const group of getPerpLiquidationMapBucketGroups(BTC_SAMPLE)) {
      const ratio = group.priceRatio ?? 0;
      for (const bucket of group.buckets) {
        expect(bucket.priceHigh / bucket.priceLow).toBeCloseTo(ratio, 10);
        const cell = Math.log(bucket.priceLow) / Math.log(ratio);
        expect(cell).toBeCloseTo(Math.round(cell), 6);
      }
    }
  });

  it('splits each level by position size and sizes each group', () => {
    const [fine, coarse] = getPerpLiquidationMapBucketGroups(BTC_SAMPLE);

    expect(fine?.groupSize).toBe(1);
    expect(coarse?.groupSize).toBe(2);
    expect(fine?.buckets[0]?.tierNotionalUsd).toEqual([11_190, 76_879, 0, 0]);
    // Without a previous snapshot, nothing to compare.
    expect(fine?.buckets[0]).not.toHaveProperty('previousNotionalUsd');
  });

  it('carries what each level held in the previous snapshot', () => {
    const previous: IHydromancerLiquidationMap = {
      ...BTC_SAMPLE,
      groups: {
        '1': {
          long: {
            ...BTC_SAMPLE.groups['1']!.long,
            k: [21_980],
            t0: ['50000'],
            t1: ['0'],
            t2: ['0'],
            t3: ['0'],
            count: [1],
            iso: ['0'],
            max: ['50000'],
          },
          short: { k: [], count: [], iso: [], max: [] },
        },
      },
    };
    const [fine] = getPerpLiquidationMapBucketGroups(BTC_SAMPLE, previous);
    const levels = fine?.buckets.map((bucket) => bucket.previousNotionalUsd);

    // The first long level held $50,000; the rest are new.
    expect(levels).toEqual([50_000, 0, 0, 0]);
  });

  it('keeps longs below the mark price and shorts above', () => {
    const mark = Number(BTC_SAMPLE.markAtSnapshot);
    for (const group of getPerpLiquidationMapBucketGroups(BTC_SAMPLE)) {
      for (const bucket of group.buckets) {
        expect(bucket.priceHigh).toBeGreaterThan(bucket.priceLow);
        if (bucket.side === 'long') {
          expect(bucket.priceHigh).toBeLessThan(mark);
        } else {
          expect(bucket.priceLow).toBeGreaterThan(mark);
        }
      }
    }
  });

  it('splits a range both sides share at the mark price, longs below it', () => {
    const side = (levels: number[]) => ({
      k: levels,
      t0: levels.map(() => '1000'),
      count: levels.map(() => 1),
      iso: levels.map(() => '0'),
      max: levels.map(() => '1000'),
    });
    // 2.5% ranges: the one from 59,710 to 61,221 holds the mark, 60,513.
    const rangesOf = (long: number[], short: number[]) =>
      (
        getPerpLiquidationMapBucketGroups({
          ...BTC_SAMPLE,
          grid: { levelWidth: '0.0005', groupSizes: [50] },
          tiers: ['0'],
          groups: { '50': { long: side(long), short: side(short) } },
        })[0]?.buckets ?? []
      ).map((bucket) => [
        bucket.side,
        Math.round(bucket.priceLow),
        Math.round(bucket.priceHigh),
      ]);

    expect(rangesOf([21_950, 22_000], [22_000, 22_050])).toEqual([
      ['long', 58_236, 59_710],
      ['long', 59_710, 60_513],
      ['short', 60_513, 61_221],
      ['short', 61_221, 62_770],
    ]);
    // A range only one side holds stays whole.
    expect(rangesOf([22_000], [22_050])).toEqual([
      ['long', 59_710, 61_221],
      ['short', 61_221, 62_770],
    ]);
  });

  it('adjoins neighboring levels without a gap', () => {
    const [fine] = getPerpLiquidationMapBucketGroups(BTC_SAMPLE);
    const [first, second] = fine?.buckets ?? [];

    expect(second?.priceLow).toBeCloseTo(first?.priceHigh ?? 0, 6);
  });

  it('leaves out what it cannot draw', () => {
    expect(
      getPerpLiquidationMapBucketGroups({
        ...BTC_SAMPLE,
        grid: { levelWidth: 'n/a', groupSizes: [1] },
      }),
    ).toEqual([]);
    // A group size the payload does not carry, and levels without notional.
    const groups = getPerpLiquidationMapBucketGroups({
      ...BTC_SAMPLE,
      grid: { levelWidth: '0.0005', groupSizes: [1, 5] },
      groups: {
        '1': {
          long: {
            k: [21_980, 21_981],
            t0: ['0', '25'],
            count: [0, 1],
            iso: ['0', '0'],
            max: ['0', '25'],
          },
          short: { k: [], count: [], iso: [], max: [] },
        },
      },
    });

    expect(groups).toHaveLength(1);
    expect(groups[0]?.buckets).toHaveLength(1);
    expect(groups[0]?.buckets[0]?.notionalUsd).toBe(25);
  });
});

describe('getMockPerpLiquidationMap', () => {
  const ARGS = { coin: 'BTC', markPrice: 76_440 };
  const sum = (total: number, value: number) => total + value;

  it('returns the same map for the same coin and price', () => {
    expect(getMockPerpLiquidationMap(ARGS)).toEqual(
      getMockPerpLiquidationMap(ARGS),
    );
    expect(
      getMockPerpLiquidationMap({ ...ARGS, coin: 'ETH' }).groups,
    ).not.toEqual(getMockPerpLiquidationMap(ARGS).groups);
  });

  it('has the shape of the real map, with every group adding up alike', () => {
    const map = getMockPerpLiquidationMap(ARGS);
    const totals = map.grid.groupSizes.map((groupSize) => {
      const group = map.groups[String(groupSize)];
      expect(group).toBeDefined();
      const sides = group ? [group.long, group.short] : [];
      for (const side of sides) {
        expect(side.count).toHaveLength(side.k.length);
        expect(side.iso).toHaveLength(side.k.length);
        expect(side.max).toHaveLength(side.k.length);
        expect(side.k.every((level) => level % groupSize === 0)).toBe(true);
      }
      return {
        count: sides.flatMap((side) => side.count).reduce(sum, 0),
        notional: sides
          .flatMap((side) =>
            map.tiers.flatMap((_, tier) => side[`t${tier}`] ?? []),
          )
          .map(Number)
          .reduce(sum, 0),
      };
    });

    for (const total of totals) {
      expect(total.count).toBe(totals[0]?.count);
      // Each level rounds to whole dollars on its own.
      expect(
        Math.abs(total.notional - (totals[0]?.notional ?? 0)),
      ).toBeLessThan(400);
    }
  });

  it('keeps its levels in place while the price moves a little', () => {
    const levelsOf = (markPrice: number) =>
      getMockPerpLiquidationMap({ ...ARGS, markPrice }).groups['1']?.short.k;
    // 76,440 and 76,500 are within half a percent of each other.
    expect(levelsOf(76_500)?.slice(10)).toEqual(levelsOf(76_440)?.slice(10));
  });

  it('changes a few levels from one snapshot to the next', () => {
    const notionalOf = (snapshotId: string) => {
      const map = getMockPerpLiquidationMap({ ...ARGS, snapshotId });
      const side = map.groups['1']?.long;
      return new Map(
        side?.k.map((level, index) => [level, Number(side.t0?.[index])]) ?? [],
      );
    };
    const before = notionalOf('mock.1');
    const after = notionalOf('mock.2');
    let same = 0;
    let changed = 0;
    for (const [level, notional] of after) {
      if (before.get(level) === notional) same += 1;
      else changed += 1;
    }
    expect(changed).toBeGreaterThan(0);
    expect(same).toBeGreaterThan(changed);
  });

  it('spreads most levels over more than one position size', () => {
    const map = getMockPerpLiquidationMap(ARGS);
    const side = map.groups['1']?.short;
    const tiersUsed =
      side?.k.map(
        (_, index) =>
          map.tiers.filter((__, tier) => Number(side[`t${tier}`]?.[index]) > 0)
            .length,
      ) ?? [];
    const stacked = tiersUsed.filter((count) => count > 1).length;
    expect(stacked).toBeGreaterThan(tiersUsed.length / 2);
  });

  it('draws around the mark price whatever its magnitude', () => {
    for (const markPrice of [76_440, 0.012_345]) {
      const [fine] = getPerpLiquidationMapBucketGroups(
        getMockPerpLiquidationMap({ ...ARGS, markPrice }),
      );
      const buckets = fine?.buckets ?? [];

      expect(buckets.some((bucket) => bucket.side === 'long')).toBe(true);
      expect(buckets.some((bucket) => bucket.side === 'short')).toBe(true);
      for (const bucket of buckets) {
        expect(bucket.priceLow).toBeGreaterThan(markPrice * 0.9);
        expect(bucket.priceHigh).toBeLessThan(markPrice * 1.1);
        if (bucket.side === 'long') {
          expect(bucket.priceHigh).toBeLessThanOrEqual(markPrice);
        } else {
          expect(bucket.priceLow).toBeGreaterThanOrEqual(markPrice);
        }
      }
    }
  });
});

describe('liquidation map snapshots', () => {
  it('counts the minutes between snapshots and to the next one', () => {
    // The snapshot the real API served on 2026-12-01.
    const snapshot = {
      snapshotId: '20261201_1241210000',
      asOf: 1_796_104_394_000,
      nextAtEstimate: 1_796_105_114_000,
    };

    expect(
      getPerpLiquidationMapSnapshotMinutes(snapshot, snapshot.asOf),
    ).toEqual({ interval: 12, untilNext: 12 });
    expect(
      getPerpLiquidationMapSnapshotMinutes(
        snapshot,
        snapshot.asOf + 5.5 * 60_000,
      ),
    ).toEqual({ interval: 12, untilNext: 7 });
    // A late snapshot never counts down past the last minute.
    expect(
      getPerpLiquidationMapSnapshotMinutes(
        snapshot,
        snapshot.nextAtEstimate + 90_000,
      ),
    ).toEqual({ interval: 12, untilNext: 1 });
  });

  it('gives the mock a snapshot every 12 minutes', () => {
    const now = Date.UTC(2026, 11, 1, 6, 57, 20);
    const snapshot = getMockPerpLiquidationMapSnapshot(now);

    expect(snapshot.asOf).toBe(Date.UTC(2026, 11, 1, 6, 48));
    expect(snapshot.nextAtEstimate).toBe(Date.UTC(2026, 11, 1, 7, 0));
    expect(getPerpLiquidationMapSnapshotMinutes(snapshot, now)).toEqual({
      interval: 12,
      untilNext: 3,
    });
  });
});

describe('getPerpLiquidationMapCardData', () => {
  // Around a current price of 150: shorts at 160-170 and 170-180, a long at
  // 120-130.
  const farShort: ITradingViewNativeLiquidationMapBucket = {
    priceLow: 170,
    priceHigh: 180,
    side: 'short',
    notionalUsd: 1_000_000,
    positionCount: 2,
    isolatedUsd: 250_000,
  };
  const long: ITradingViewNativeLiquidationMapBucket = {
    priceLow: 120,
    priceHigh: 130,
    side: 'long',
    notionalUsd: 93_299,
  };
  const buckets: ITradingViewNativeLiquidationMapBucket[] = [
    { priceLow: 160, priceHigh: 170, side: 'short', notionalUsd: 2_000_000 },
    farShort,
    long,
  ];

  it('describes a bucket and compares it with the other side', () => {
    const data = getPerpLiquidationMapCardData({
      buckets,
      range: { ...farShort, bucket: farShort },
      referencePrice: 150,
    });

    expect(data.side).toBe('short');
    expect(data.distancePercent).toBeCloseTo(16.667, 3);
    expect(data.bucket).toEqual({
      notionalUsd: 1_000_000,
      positionCount: 2,
      isolatedShare: 0.25,
    });
    // Both short levels lie between the price and this one.
    expect(data.cumulativeUsd).toBe(3_000_000);
    // 125 is as far below the price as 175 is above it, and the long level
    // reaches past it.
    expect(data.mirror?.price).toBe(125);
    expect(data.mirror?.side).toBe('long');
    expect(data.mirror?.cumulativeUsd).toBe(93_299);
    expect(data.mirror?.verdict).toEqual({
      type: 'more',
      side: 'short',
      ratio: 3_000_000 / 93_299,
    });
  });

  it('mirrors a long range onto the shorts that start before the mirror price', () => {
    const data = getPerpLiquidationMapCardData({
      buckets,
      range: { ...long, bucket: long },
      referencePrice: 150,
    });

    expect(data.side).toBe('long');
    expect(data.distancePercent).toBeCloseTo(-16.667, 3);
    expect(data.bucket).toEqual({
      notionalUsd: 93_299,
      positionCount: undefined,
      isolatedShare: undefined,
    });
    expect(data.cumulativeUsd).toBe(93_299);
    // The far short starts at 170, before the mirror price of 175.
    expect(data.mirror?.price).toBe(175);
    expect(data.mirror?.cumulativeUsd).toBe(3_000_000);
  });

  it('takes the side of an empty range from where it lies', () => {
    // Above the price, past every short.
    const above = getPerpLiquidationMapCardData({
      buckets,
      range: { priceLow: 180, priceHigh: 190 },
      referencePrice: 150,
    });
    expect(above.bucket).toBeUndefined();
    expect(above.side).toBe('short');
    expect(above.cumulativeUsd).toBe(3_000_000);
    expect(above.mirror?.side).toBe('long');

    // Between the price and the long: nothing on the way down, shorts on the
    // way up.
    const below = getPerpLiquidationMapCardData({
      buckets,
      range: { priceLow: 130, priceHigh: 140 },
      referencePrice: 150,
    });
    expect(below.side).toBe('long');
    expect(below.cumulativeUsd).toBe(0);
    expect(below.mirror).toEqual({
      price: 165,
      side: 'short',
      cumulativeUsd: 2_000_000,
      verdict: { type: 'only', side: 'short' },
    });
  });

  it('calls close totals balanced', () => {
    const even: ITradingViewNativeLiquidationMapBucket[] = [
      { priceLow: 160, priceHigh: 170, side: 'short', notionalUsd: 1_000_000 },
      { priceLow: 130, priceHigh: 140, side: 'long', notionalUsd: 950_000 },
    ];

    expect(
      getPerpLiquidationMapCardData({
        buckets: even,
        range: { ...even[0], bucket: even[0] },
        referencePrice: 150,
      }).mirror?.verdict,
    ).toEqual({ type: 'balanced' });
  });

  it('leaves the comparison out when there is nothing to compare', () => {
    // Neither side has anything this close to the price.
    expect(
      getPerpLiquidationMapCardData({
        buckets,
        range: { priceLow: 150, priceHigh: 155 },
        referencePrice: 150,
      }).mirror,
    ).toBeUndefined();
    // The mirror of a range at more than twice the price is below zero.
    expect(
      getPerpLiquidationMapCardData({
        buckets,
        range: { priceLow: 310, priceHigh: 320 },
        referencePrice: 150,
      }).mirror,
    ).toBeUndefined();
    // Without a current price there is no distance to mirror.
    const unanchored = getPerpLiquidationMapCardData({
      buckets,
      range: { ...farShort, bucket: farShort },
    });
    expect(unanchored.distancePercent).toBeUndefined();
    expect(unanchored.mirror).toBeUndefined();
    expect(unanchored.cumulativeUsd).toBe(3_000_000);
  });

  describe('after the price went through some ranges', () => {
    // From 100 the price went up to 103 and came back.
    const tradedPriceRange = { low: 100, high: 103 };
    const spent: ITradingViewNativeLiquidationMapBucket = {
      priceLow: 101,
      priceHigh: 102,
      side: 'short',
      notionalUsd: 5_000_000,
    };
    // The price went into this one, not through it.
    const entered: ITradingViewNativeLiquidationMapBucket = {
      priceLow: 102.5,
      priceHigh: 103.5,
      side: 'short',
      notionalUsd: 400_000,
    };
    const hovered: ITradingViewNativeLiquidationMapBucket = {
      priceLow: 104,
      priceHigh: 105,
      side: 'short',
      notionalUsd: 1_000_000,
    };
    const longs: ITradingViewNativeLiquidationMapBucket = {
      priceLow: 95,
      priceHigh: 96,
      side: 'long',
      notionalUsd: 2_000_000,
    };
    const moved = [spent, entered, hovered, longs];
    const input = {
      buckets: moved,
      range: { ...hovered, bucket: hovered },
      referencePrice: 100,
    };

    it('counts what is left, as the cumulative curve does', () => {
      // A snapshot the price has not moved in counts every range.
      const fresh = getPerpLiquidationMapCardData(input);
      expect(fresh.cumulativeUsd).toBe(6_400_000);
      expect(fresh.mirror?.verdict).toEqual({
        type: 'more',
        side: 'short',
        ratio: 3.2,
      });

      const data = getPerpLiquidationMapCardData({
        ...input,
        tradedPriceRange,
      });
      expect(data.cumulativeUsd).toBe(1_400_000);
      // The shorts that are gone no longer outweigh the longs.
      expect(data.mirror).toEqual({
        price: 95.5,
        side: 'long',
        cumulativeUsd: 2_000_000,
        verdict: { type: 'more', side: 'long', ratio: 2_000_000 / 1_400_000 },
      });
    });

    it('leaves them out on the other side too', () => {
      // The price also went down to 97, through these longs.
      const spentLongs: ITradingViewNativeLiquidationMapBucket = {
        priceLow: 97.5,
        priceHigh: 98.5,
        side: 'long',
        notionalUsd: 9_000_000,
      };
      const data = getPerpLiquidationMapCardData({
        ...input,
        buckets: [...moved, spentLongs],
        tradedPriceRange: { low: 97, high: 103 },
      });

      expect(data.cumulativeUsd).toBe(1_400_000);
      expect(data.mirror?.cumulativeUsd).toBe(2_000_000);
    });

    it('still describes a range the price went through', () => {
      const data = getPerpLiquidationMapCardData({
        ...input,
        range: { ...spent, bucket: spent },
        tradedPriceRange,
      });

      expect(data.bucket?.notionalUsd).toBe(5_000_000);
      // Nothing is left on the way to it, nor as near on the other side.
      expect(data.cumulativeUsd).toBe(0);
      expect(data.mirror).toBeUndefined();
    });

    it('leaves out a range on the wrong side of the price', () => {
      // Longs above the price: it is already below them.
      const passed: ITradingViewNativeLiquidationMapBucket = {
        priceLow: 100.5,
        priceHigh: 101,
        side: 'long',
        notionalUsd: 8_000_000,
      };
      const data = getPerpLiquidationMapCardData({
        buckets: [...moved, passed],
        range: { ...longs, bucket: longs },
        referencePrice: 100,
      });

      expect(data.cumulativeUsd).toBe(2_000_000);
    });
  });
});

describe('liquidation map card formats', () => {
  it('rounds amounts to three significant digits', () => {
    expect(formatPerpLiquidationMapUsd(93_299)).toBe('$93.3K');
    expect(formatPerpLiquidationMapUsd(4_858_000)).toBe('$4.86M');
    expect(formatPerpLiquidationMapUsd(842_400)).toBe('$842K');
    // Rounding carries into the next unit.
    expect(formatPerpLiquidationMapUsd(999_950)).toBe('$1M');
    expect(formatPerpLiquidationMapUsd(2_340_000_000)).toBe('$2.34B');
    expect(formatPerpLiquidationMapUsd(950)).toBe('$950');
    expect(formatPerpLiquidationMapUsd(0)).toBe('$0');
    expect(formatPerpLiquidationMapUsd(NaN)).toBe('--');
  });

  it('signs distances', () => {
    expect(formatPerpLiquidationMapPercent(2.834)).toBe('+2.83%');
    expect(formatPerpLiquidationMapPercent(-0.416)).toBe('-0.42%');
    expect(formatPerpLiquidationMapPercent(-0.001)).toBe('0.00%');
  });

  it('writes prices so the bounds of a narrow range read apart', () => {
    expect(formatPerpLiquidationMapPrice(59_353.4)).toBe('59,353');
    expect(formatPerpLiquidationMapPrice(109_875.2)).toBe('109,875');
    expect(formatPerpLiquidationMapPrice(1708.24)).toBe('1,708.2');
    expect(formatPerpLiquidationMapPrice(73.4042)).toBe('73.404');
    expect(formatPerpLiquidationMapPrice(0.000_123_456)).toBe('0.00012346');
  });
});

describe('liquidation map settings', () => {
  it('fills missing settings with the defaults', () => {
    expect(getPerpLiquidationMapSettings(undefined)).toEqual(
      PERP_LIQUIDATION_MAP_DEFAULT_SETTINGS,
    );
    expect(
      getPerpLiquidationMapSettings({ layout: 'rail', side: undefined }),
    ).toEqual({ ...PERP_LIQUIDATION_MAP_DEFAULT_SETTINGS, layout: 'rail' });
  });

  it('moves a saved width to the nearest one on offer', () => {
    const width = (widthPercent: number) =>
      getPerpLiquidationMapSettings({ widthPercent }).widthPercent;
    expect(PERP_LIQUIDATION_MAP_WIDTH_PERCENTS).toEqual([
      10, 15, 20, 25, 30, 40, 50, 60,
    ]);
    expect(PERP_LIQUIDATION_MAP_DEFAULT_SETTINGS.widthPercent).toBe(30);
    expect(PERP_LIQUIDATION_MAP_WIDTH_PERCENTS.map(width)).toEqual(
      PERP_LIQUIDATION_MAP_WIDTH_PERCENTS,
    );
    // The old steps of four, from 12 to 60.
    expect([12, 16, 24, 28, 32, 36, 44, 48, 56].map(width)).toEqual([
      10, 15, 25, 30, 30, 40, 40, 50, 60,
    ]);
  });
});

describe('getPerpLiquidationMapWhatIf', () => {
  const buckets: ITradingViewNativeLiquidationMapBucket[] = [
    {
      priceLow: 101,
      priceHigh: 102,
      side: 'short',
      notionalUsd: 1000,
      positionCount: 2,
    },
    {
      priceLow: 104,
      priceHigh: 105,
      side: 'short',
      notionalUsd: 3000,
      positionCount: 5,
    },
    {
      priceLow: 97,
      priceHigh: 98,
      side: 'long',
      notionalUsd: 2000,
      positionCount: 4,
    },
  ];

  it('sums the shorts a move up reaches, and the longs a move down does', () => {
    expect(
      getPerpLiquidationMapWhatIf({
        buckets,
        price: 104.5,
        referencePrice: 100,
      }),
    ).toEqual({
      side: 'short',
      distancePercent: 4.5,
      notionalUsd: 4000,
      positionCount: 7,
    });
    expect(
      getPerpLiquidationMapWhatIf({ buckets, price: 99, referencePrice: 100 }),
    ).toMatchObject({ side: 'long', notionalUsd: 0, positionCount: 0 });
    expect(
      getPerpLiquidationMapWhatIf({ buckets, price: 100, referencePrice: 0 }),
    ).toBeUndefined();
  });

  it('leaves out what the price already went through', () => {
    // From 100 the price went up to 103 and came back: the shorts at 101-102
    // are gone.
    expect(
      getPerpLiquidationMapWhatIf({
        buckets,
        price: 104.5,
        referencePrice: 100,
        tradedPriceRange: { low: 100, high: 103 },
      }),
    ).toEqual({
      side: 'short',
      distancePercent: 4.5,
      notionalUsd: 3000,
      positionCount: 5,
    });
    // And down to 96.5 and back: so are the longs at 97-98.
    const moveDown = { buckets, price: 97.5, referencePrice: 100 };
    expect(getPerpLiquidationMapWhatIf(moveDown)).toMatchObject({
      side: 'long',
      notionalUsd: 2000,
      positionCount: 4,
    });
    expect(
      getPerpLiquidationMapWhatIf({
        ...moveDown,
        tradedPriceRange: { low: 96.5, high: 100 },
      }),
    ).toMatchObject({ side: 'long', notionalUsd: 0, positionCount: 0 });
  });

  it('liquidates nothing while the price has not moved, also inside a range', () => {
    for (const price of [101.5, 97.5]) {
      expect(
        getPerpLiquidationMapWhatIf({ buckets, price, referencePrice: price }),
      ).toMatchObject({
        distancePercent: 0,
        notionalUsd: 0,
        positionCount: 0,
      });
    }
  });

  it('reads like the provider label', () => {
    const intl = createIntl({ locale: 'en', messages: enTranslations });
    expect(
      formatPerpLiquidationMapWhatIfLabel(intl, 60_263, {
        side: 'short',
        distancePercent: 1.004,
        notionalUsd: 2_050_000,
        positionCount: 29,
      }),
    ).toBe('60,263 (+1.0%) → $2.05M shorts liquidated · 29 positions');
    expect(
      formatPerpLiquidationMapWhatIfLabel(intl, 59_375, {
        side: 'long',
        distancePercent: -0.5,
        notionalUsd: 5_000_000,
        positionCount: 69,
      }),
    ).toBe('59,375 (-0.5%) → $5M longs liquidated · 69 positions');
    expect(
      formatPerpLiquidationMapWhatIfLabel(intl, 59_375, {
        side: 'long',
        distancePercent: -0.5,
        notionalUsd: 40_000,
        positionCount: 1,
      }),
    ).toBe('59,375 (-0.5%) → $40K longs liquidated · 1 position');
  });

  it('formats the label in the reader’s language', () => {
    const intl = createIntl({ locale: 'zh-CN', messages: zhTranslations });
    expect(
      formatPerpLiquidationMapWhatIfLabel(intl, 60_263, {
        side: 'short',
        distancePercent: 1.004,
        notionalUsd: 2_050_000,
        positionCount: 29,
      }),
    ).toBe('60,263（+1.0%）→ 空头清算 $2.05M · 29 个仓位');
  });
});

describe('extendPerpLiquidationMapTradedRange', () => {
  const asOf = Date.UTC(2026, 11, 17, 8, 24);
  const candle = (minute: number, h: number, l: number) => ({
    h,
    l,
    t: asOf / 1000 + minute * 60,
  });
  const extend = (
    range: { high: number; low: number },
    candles: ReturnType<typeof candle>[],
    prices: number[] = [],
  ) => extendPerpLiquidationMapTradedRange({ asOf, candles, prices, range });
  const range = { high: 100, low: 100 };

  it('counts prices and the candles opened since the snapshot', () => {
    const candles = [candle(-15, 130, 70), candle(0, 102, 99)];
    expect(
      extend(range, [...candles, candle(15, 101, 97)], [103, 98]),
    ).toMatchObject({ high: 103, low: 97 });
    expect(extend(range, [], [100])).toBe(range);
  });

  it('counts what the candle of the snapshot gained since it was first seen', () => {
    // Its high and low may be from before the snapshot.
    const first = extend(range, [candle(-24, 105, 98)]);
    expect(first).toMatchObject(range);
    expect(extend(first, [candle(-24, 105, 98)])).toBe(first);
    expect(extend(first, [candle(-24, 107, 96)])).toMatchObject({
      high: 107,
      low: 96,
    });
  });
});
