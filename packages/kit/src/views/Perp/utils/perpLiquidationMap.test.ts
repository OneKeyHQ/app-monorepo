import type { ITradingViewNativeLiquidationMapBucket } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';

import {
  formatPerpLiquidationMapPercent,
  formatPerpLiquidationMapPrice,
  formatPerpLiquidationMapUsd,
  getMockPerpLiquidationMap,
  getMockPerpLiquidationMapSnapshot,
  getPerpLiquidationMapBucketGroups,
  getPerpLiquidationMapCardData,
  getPerpLiquidationMapSnapshotMinutes,
} from './perpLiquidationMap';

import type { IHydromancerLiquidationMap } from './perpLiquidationMap';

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
