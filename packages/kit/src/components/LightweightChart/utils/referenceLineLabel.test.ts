import {
  getReferenceLabelLayout,
  getZoneLabelRows,
  overlapsZoneLabel,
} from './referenceLineLabel';

const plot = { x: 0, width: 300, height: 160 };
const flat = [
  { x: 0, y: 20 },
  { x: 300, y: 20 },
];

it('starts on the left of the line, inside the plot and clear of the axis', () => {
  expect(
    getReferenceLabelLayout(flat, { ...plot, x: 40 }, 80, '汇率保护', () => 78)
      ?.box,
  ).toMatchObject({
    x: 46,
    y: 71,
    width: 90,
  });
});

it('skips crossing segments even if neither sample is near the protection price', () => {
  const box = getReferenceLabelLayout(
    [flat[0], { x: 35, y: 150 }, { x: 300, y: 150 }],
    plot,
    80,
    '汇率保护',
    () => 78,
  )?.box;
  expect(box).toMatchObject({ x: 38, y: 71 });
});

it('keeps the label beside a coincident curve, even near the top of the plot', () => {
  expect(
    getReferenceLabelLayout(flat, plot, 20, '汇率保护', () => 78)?.box,
  ).toMatchObject({
    x: 6,
    y: 23,
  });
});

it('leaves the curve unobstructed if no gap fits the localized text', () => {
  const dense = Array.from({ length: 21 }, (_, i) => ({
    x: i * 15,
    y: i % 2 ? 20 : 120,
  }));
  expect(
    getReferenceLabelLayout(dense, plot, 80, '汇率保护', () => 78)?.box,
  ).toBeUndefined();
  expect(
    getReferenceLabelLayout(
      flat,
      { ...plot, width: 100 },
      80,
      '汇率保护',
      () => 80,
    )?.box,
  ).toBeUndefined();
});

it('wraps long captions without cutting a word or pushing into the price scale', () => {
  const narrow = getReferenceLabelLayout(
    flat,
    { ...plot, width: 94 },
    80,
    'Rate protection',
    (text) => text.length * 6,
  );
  expect(narrow?.rows.map((row) => row.text)).toEqual(['Rate', 'protection']);
  expect(narrow?.box).toMatchObject({ x: 6, width: 72, height: 32, y: 64 });
});

it('wraps zone text by words or characters and omits words that cannot fit', () => {
  const measure = (value: string) => value.length * 6;
  expect(getZoneLabelRows('No fills below', 0, 60, measure)).toEqual([
    { text: 'No fills', x: 6 },
    { text: 'below', x: 24 },
  ]);
  expect(
    getZoneLabelRows('低于此汇率不成交', 0, 36, measure).map((row) => row.text),
  ).toEqual(['低于此汇', '率不成交']);
  expect(getZoneLabelRows('No execution', 0, 36, measure)).toEqual([]);
});

it('only reserves space for horizontally overlapping labels', () => {
  const zone = { left: 60, right: 100 };
  expect(overlapsZoneLabel(40, 20, zone)).toBe(false);
  expect(overlapsZoneLabel(100, 20, zone)).toBe(false);
  expect(overlapsZoneLabel(99, 20, zone)).toBe(true);
  expect(overlapsZoneLabel(40, 80, zone)).toBe(true);
});
