import {
  complementAreaFillXSpans,
  isXInAreaFillSpans,
  resolveAreaFillXSpans,
} from './areaFillRanges';

const points = [
  { x: 0, time: 100 },
  { x: 10, time: 200 },
  { x: 20, time: 300 },
  { x: 30, time: 400 },
];

describe('resolveAreaFillXSpans', () => {
  it('maps each range onto the x of its bounding points', () => {
    expect(
      resolveAreaFillXSpans(points, [
        { from: 200, to: 300 },
        { from: 300, to: 400 },
      ]),
    ).toEqual([
      [10, 20],
      [20, 30],
    ]);
  });

  it('interpolates a time between points and clamps one outside them', () => {
    expect(resolveAreaFillXSpans(points, [{ from: 250, to: 9999 }])).toEqual([
      [15, 30],
    ]);
    expect(resolveAreaFillXSpans(points, [{ from: 0, to: 150 }])).toEqual([
      [0, 5],
    ]);
  });

  it('drops empty ranges and returns nothing without ranges or points', () => {
    expect(resolveAreaFillXSpans(points, [{ from: 400, to: 400 }])).toEqual([]);
    expect(resolveAreaFillXSpans(points, undefined)).toEqual([]);
    expect(resolveAreaFillXSpans([], [{ from: 100, to: 200 }])).toEqual([]);
  });
});

describe('isXInAreaFillSpans', () => {
  it('includes the start and excludes the end of a span', () => {
    const spans: [number, number][] = [[10, 20]];
    expect(isXInAreaFillSpans(10, spans)).toBe(true);
    expect(isXInAreaFillSpans(19.9, spans)).toBe(true);
    expect(isXInAreaFillSpans(20, spans)).toBe(false);
    expect(isXInAreaFillSpans(5, spans)).toBe(false);
  });
});

describe('complementAreaFillXSpans', () => {
  it('returns the stretches between and around the spans', () => {
    expect(
      complementAreaFillXSpans(
        [
          [10, 20],
          [30, 40],
        ],
        0,
        50,
      ),
    ).toEqual([
      [0, 10],
      [20, 30],
      [40, 50],
    ]);
  });

  it('returns the whole stretch without spans and nothing when covered', () => {
    expect(complementAreaFillXSpans([], 0, 50)).toEqual([[0, 50]]);
    expect(complementAreaFillXSpans([[0, 50]], 0, 50)).toEqual([]);
  });
});
