import {
  divideMarketKLineCloses,
  fillMarketKLineGaps,
  getMarketApiKLineIntervalSeconds,
  normalizeMarketApiKLineInterval,
} from './marketKLineUtils';

describe('Market K-line utilities', () => {
  it.each([
    ['1m', '1m'],
    ['30s', '30s'],
    ['1h', '1H'],
    ['1d', '1D'],
    ['1w', '1W'],
    ['1M', '1M'],
    [undefined, undefined],
  ])('normalizes API interval %s to %s', (input, expected) => {
    expect(normalizeMarketApiKLineInterval(input)).toBe(expected);
  });
});

describe('getMarketApiKLineIntervalSeconds', () => {
  it.each([
    ['5m', 300],
    ['1m', 60],
    ['30s', 30],
    ['1H', 3600],
    ['4H', 14_400],
    ['1D', 86_400],
    ['1W', 604_800],
  ])('reads %s as %s seconds', (input, expected) => {
    expect(getMarketApiKLineIntervalSeconds(input)).toBe(expected);
  });

  it.each([[undefined], [''], ['1M'], ['abc'], ['0m'], ['-5m']])(
    'returns undefined for %s',
    (input) => {
      expect(getMarketApiKLineIntervalSeconds(input)).toBeUndefined();
    },
  );
});

describe('fillMarketKLineGaps', () => {
  const t0 = 1_788_000_000;

  it('carries the last close across skipped buckets', () => {
    expect(
      fillMarketKLineGaps(
        [
          [t0, 10],
          [t0 + 900, 12],
          [t0 + 1200, 11],
        ],
        300,
      ),
    ).toEqual([
      [t0, 10],
      [t0 + 300, 10],
      [t0 + 600, 10],
      [t0 + 900, 12],
      [t0 + 1200, 11],
    ]);
  });

  it('leaves an already continuous series untouched', () => {
    const points: [number, number][] = [
      [t0, 10],
      [t0 + 300, 11],
      [t0 + 600, 12],
    ];
    expect(fillMarketKLineGaps(points, 300)).toBe(points);
  });

  it('never extrapolates past the ends', () => {
    const filled = fillMarketKLineGaps(
      [
        [t0, 10],
        [t0 + 600, 11],
      ],
      300,
    );
    expect(filled[0]).toEqual([t0, 10]);
    expect(filled.at(-1)).toEqual([t0 + 600, 11]);
  });

  it('leaves a feed denser than the grid alone rather than re-bucketing', () => {
    const points: [number, number][] = [
      [t0, 10],
      [t0 + 60, 10.5],
      [t0 + 120, 10.9],
      [t0 + 600, 12],
    ];
    expect(fillMarketKLineGaps(points, 300)).toBe(points);
  });

  it('gives up rather than expanding a pathological gap', () => {
    const points: [number, number][] = [
      [t0, 10],
      [t0 + 30 * 24 * 60 * 60, 11],
    ];
    expect(fillMarketKLineGaps(points, 60)).toBe(points);
  });

  it('returns the input when the interval is unknown', () => {
    const points: [number, number][] = [
      [t0, 10],
      [t0 + 900, 11],
    ];
    expect(fillMarketKLineGaps(points, undefined)).toBe(points);
  });
});

describe('divideMarketKLineCloses', () => {
  const t0 = 1_700_000_000;

  it('divides closes that share their buckets', () => {
    expect(
      divideMarketKLineCloses({
        base: [
          [t0, 3000],
          [t0 + 3600, 3300],
        ],
        quote: [
          [t0, 15],
          [t0 + 3600, 15],
        ],
      }),
    ).toEqual([
      [t0, 200],
      [t0 + 3600, 220],
    ]);
  });

  it('ends offset feeds at the latest shared close without looking ahead', () => {
    const rates = divideMarketKLineCloses({
      base: [
        [60, 100],
        [120, 120],
        [180, 150],
      ],
      quote: [
        [61, 10],
        [121, 20],
        [181, 30],
      ],
    });
    expect(rates).toEqual([
      [120, 12],
      [180, 7.5],
    ]);
  });

  it.each([-1, 0, 1])(
    'keeps shared daily closes when the All tail shifts by %s second(s)',
    (offset) => {
      const day = 86_400;
      const end = t0 + 3 * day + offset;
      const base: [number, number][] = [
        [t0, 100],
        [t0 + day, 100],
        [t0 + 2 * day, 50],
        [end, 100],
      ];
      const quote: [number, number][] = [
        [t0 - day, 1],
        [t0, 1],
        [t0 + day, 1],
        [t0 + 2 * day, 1],
        [end, 1],
      ];
      expect(divideMarketKLineCloses({ base, quote })).toEqual(base);
    },
  );

  it('does not pair a fresh close with a stale one when only the first tick lines up', () => {
    const base: [number, number][] = [
      [t0, 10],
      [t0 + 60, 10],
      [t0 + 120, 20],
      [t0 + 180, 10],
      [t0 + 240, 10],
      [t0 + 300, 10],
    ];
    const quote: [number, number][] = [
      [t0, 10],
      [t0 + 61, 10],
      [t0 + 121, 20],
      [t0 + 181, 10],
      [t0 + 241, 10],
    ];
    const flat = [1, 61, 121, 181, 241].map((offset) => [t0 + offset, 1]);
    expect(divideMarketKLineCloses({ base, quote })).toEqual(flat);
    expect(divideMarketKLineCloses({ base: quote, quote: base })).toEqual(flat);
  });

  it.each([-1, 1])(
    'keeps a single %s second shift local to its historical close',
    (offset) => {
      const base: [number, number][] = [
        [t0, 10],
        [t0 + 60, 10],
        [t0 + 120, 20],
        [t0 + 180, 10],
        [t0 + 240, 10],
        [t0 + 299, 10],
      ];
      const quote = base.map<[number, number]>(([time, price]) => [
        time === t0 + 120 ? time + offset : time,
        price,
      ]);
      const flat = [0, 60, 120 + Math.max(0, offset), 180, 240, 299].map(
        (time) => [t0 + time, 1],
      );
      expect(divideMarketKLineCloses({ base, quote })).toEqual(flat);
      expect(divideMarketKLineCloses({ base: quote, quote: base })).toEqual(
        flat,
      );
    },
  );

  it.each([-1, 0, 1])(
    'preserves the opening return with a short first interval and a %s second tail shift',
    (shift) => {
      const base: [number, number][] = [
        [t0, 1],
        [t0 + 59, 3],
        [t0 + 119, 3],
        [t0 + 179, 3],
        [t0 + 239 + shift, 2],
      ];
      const quote = base.map<[number, number]>(([time]) => [time, 1]);
      const rates = divideMarketKLineCloses({ base, quote });
      expect(rates[0]).toEqual([t0, 1]);
      expect(rates.at(-1)).toEqual([t0 + 239 + shift, 2]);
      expect(rates.map(([, price]) => price)).toEqual([1, 3, 3, 3, 2]);
    },
  );

  it('keeps interior prices when one leg only has opening and closing observations', () => {
    const base: [number, number][] = [
      [t0, 100],
      [t0 + 60, 100],
      [t0 + 120, 50],
      [t0 + 179, 100],
    ];
    const quote: [number, number][] = [
      [t0, 1],
      [t0 + 179, 0.5],
    ];
    expect(divideMarketKLineCloses({ base, quote })).toEqual([
      [t0, 100],
      [t0 + 60, 100],
      [t0 + 120, 50],
      [t0 + 179, 200],
    ]);
    expect(divideMarketKLineCloses({ base: quote, quote: base })).toEqual([
      [t0, 0.01],
      [t0 + 60, 0.01],
      [t0 + 120, 0.02],
      [t0 + 179, 0.005],
    ]);
  });

  it('retains the first daily low just after a sparse leg opens', () => {
    const day = 86_400;
    const base: [number, number][] = [
      [t0, 100],
      [t0 + day, 50],
      [t0 + 2 * day, 100],
      [t0 + 3 * day, 100],
    ];
    const quote: [number, number][] = [
      [t0 + day - 1, 1],
      [t0 + 3 * day, 1],
    ];
    expect(divideMarketKLineCloses({ base, quote })).toContainEqual([
      t0 + day,
      50,
    ]);
    expect(
      divideMarketKLineCloses({ base: quote, quote: base }),
    ).toContainEqual([t0 + day, 0.02]);
  });

  it.each([-1, 1])(
    'pairs closes with %s second skew after a half-length opening interval',
    (skew) => {
      const base = [0, 30, 90, 150, 210, 270, 330].map<[number, number]>(
        (time) => [t0 + time, time === 90 ? 20 : 10],
      );
      const quote = base.map<[number, number]>(([time, price]) => [
        price === 20 ? time + skew : time,
        price,
      ]);
      const flat = base.map(([time, price]) => [
        price === 20 ? time + Math.max(skew, 0) : time,
        1,
      ]);
      expect(divideMarketKLineCloses({ base, quote })).toEqual(flat);
      expect(divideMarketKLineCloses({ base: quote, quote: base })).toEqual(
        flat,
      );
    },
  );

  it.each([-1, 1])(
    'matches the nearest All closes despite an extra observation and %s second skew',
    (skew) => {
      const quote = [0, 60, 120, 180, 240, 300, 360, 420].map<[number, number]>(
        (time) => [t0 + time, time === 120 ? 20 : 10],
      );
      const base = quote.map<[number, number]>(([time, price]) => [
        price === 20 ? time + skew : time,
        price,
      ]);
      base.splice(2, 0, [t0 + 90, 10]);
      const rates = divideMarketKLineCloses({ base, quote });
      expect(rates).toContainEqual([t0 + 120 + Math.max(0, skew), 1]);
      expect(rates.every(([, price]) => price === 1)).toBe(true);
      expect(divideMarketKLineCloses({ base: quote, quote: base })).toEqual(
        rates,
      );
    },
  );

  it('reserves room for late All closes when early ticks fall between daily samples', () => {
    const day = 86_400;
    const base: [number, number][] = [];
    for (let i = 0; i < 90; i += 1) {
      base.push([t0 + i * day, 100]);
      if (i < 30) base.push([t0 + (i + 0.5) * day, 100]);
    }
    base.push(
      [t0 + 2970 * day, 80],
      [t0 + 2991 * day, 100],
      [t0 + 2999 * day, 100],
    );
    const quote = base.map<[number, number]>(([time]) => [time, 1]);
    const rates = divideMarketKLineCloses({ base, quote });
    expect(rates).toHaveLength(3000);
    expect(rates[2970]).toEqual([t0 + 2970 * day, 80]);
    expect(rates[2990]).toEqual([t0 + 2990 * day, 80]);
    expect(rates.at(-1)).toEqual([t0 + 2999 * day, 100]);
  });

  it.each([0, -1])(
    'pairs nearby daily closes after skipping an early tick at the All point cap (base offset %s s)',
    (baseOffset) => {
      const day = 86_400;
      const base: [number, number][] = [
        [t0, 100],
        [t0 + 0.5 * day, 100],
        [t0 + day + baseOffset, 200],
      ];
      const quote: [number, number][] = [
        [t0, 100],
        [t0 + day + 1, 200],
      ];
      for (let d = 2; d <= 2999; d += 1) {
        base.push([t0 + d * day, 100]);
        quote.push([t0 + d * day, 100]);
      }
      const forward = divideMarketKLineCloses({ base, quote });
      const reversed = divideMarketKLineCloses({ base: quote, quote: base });
      expect(forward).toHaveLength(3000);
      expect(forward[1]).toEqual([t0 + day + 1, 1]);
      expect(forward.at(-1)).toEqual([t0 + 2999 * day, 1]);
      expect(forward.every(([, price]) => price === 1)).toBe(true);
      expect(reversed).toEqual(forward);
    },
  );

  it('samples the entire All history when the point cap widens the step', () => {
    const base = Array.from({ length: 5000 }, (_, i): [number, number] => [
      t0 + i * 60,
      10,
    ]);
    const rates = divideMarketKLineCloses({ base, quote: base });
    expect(rates.length).toBeLessThanOrEqual(3000);
    expect(rates.at(-1)).toEqual([t0 + 4999 * 60, 1]);
    expect(rates.at(-2)?.[0]).toBeGreaterThanOrEqual(t0 + 4997 * 60);
  });

  it('keeps the overlap end when the point cap widens the step', () => {
    const rates = divideMarketKLineCloses({
      base: [
        [1, 10],
        [6000, 20],
      ],
      quote: [
        [1, 2],
        [6001, 4],
      ],
      intervalSeconds: 1,
    });
    expect(rates.length).toBeLessThanOrEqual(3000);
    expect(rates.slice(-2)).toEqual([
      [5997, 5],
      [6000, 10],
    ]);
  });

  it('carries the last close of a leg across buckets it skipped', () => {
    expect(
      divideMarketKLineCloses({
        base: [
          [t0, 100],
          [t0 + 3600, 110],
          [t0 + 7200, 120],
        ],
        quote: [
          [t0, 10],
          [t0 + 7200, 20],
        ],
      }),
    ).toEqual([
      [t0, 10],
      [t0 + 3600, 11],
      [t0 + 7200, 6],
    ]);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'treats an invalid close (%s) as missing only within valid overlap',
    (bad) => {
      const base: [number, number][] = [
        [60, 100],
        [120, 110],
        [180, 120],
        [240, 130],
        [300, 140],
      ];
      const quote: [number, number][] = [
        [60, 10],
        [120, bad],
        [240, 10],
        [300, bad],
      ];
      expect(divideMarketKLineCloses({ base, quote })).toEqual([
        [60, 10],
        [120, 11],
        [180, 12],
        [240, 13],
      ]);
      expect(divideMarketKLineCloses({ base: quote, quote: base })).toEqual([
        [60, 10 / 100],
        [120, 10 / 110],
        [180, 10 / 120],
        [240, 10 / 130],
      ]);
    },
  );

  it('leaves out times before either leg has a close', () => {
    expect(
      divideMarketKLineCloses({
        base: [
          [t0, 100],
          [t0 + 3600, 110],
        ],
        quote: [[t0 + 3600, 10]],
      }),
    ).toEqual([[t0 + 3600, 11]]);
  });

  it('skips a zero quote close and sorts unsorted input', () => {
    expect(
      divideMarketKLineCloses({
        base: [
          [t0 + 3600, 110],
          [t0, 100],
        ],
        quote: [
          [t0 + 3600, 10],
          [t0, 0],
        ],
      }),
    ).toEqual([[t0 + 3600, 11]]);
  });
  it('does not invent rates beyond the overlap or across disjoint histories', () => {
    const base: [number, number][] = [
      [t0, 2000],
      [t0 + 60, 2200],
    ];
    expect(
      divideMarketKLineCloses({
        base,
        quote: [
          [t0 + 120, 1],
          [t0 + 180, 1],
        ],
      }),
    ).toEqual([]);
    expect(
      divideMarketKLineCloses({
        base,
        quote: [
          [t0, 1],
          [t0 + 60, 0.98],
          [t0 + 120, 1],
        ],
      }),
    ).toEqual([
      [t0, 2000],
      [t0 + 60, 2200 / 0.98],
    ]);
  });

  it('omits invalid timestamps, zeroes and ratios that cannot be inverted', () => {
    expect(
      divideMarketKLineCloses({
        base: [
          [NaN, 1],
          [1, 0],
          [2, -2],
          [3, Number.MIN_VALUE],
          [4, 2],
          [4, 5],
        ],
        quote: [
          [1, 1],
          [4, 1],
        ],
      }),
    ).toEqual([[4, 5]]);
  });
});
