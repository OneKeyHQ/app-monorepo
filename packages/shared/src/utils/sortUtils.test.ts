import sortUtils, { moveItemByKey } from './sortUtils';

describe('moveItemByKey', () => {
  const items = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
  const getKey = (item: (typeof items)[number]) => item.key;

  test('uses the key and the applied destination to find the new neighbors', () => {
    expect(moveItemByKey(items, 'a', 8, getKey)).toEqual({
      items: [items[1], items[2], items[0]],
      item: items[0],
      from: 0,
      to: 2,
      prevItem: items[2],
      nextItem: undefined,
    });
    expect(moveItemByKey(items, 'c', -1, getKey)).toMatchObject({
      items: [items[2], items[0], items[1]],
      to: 0,
      nextItem: items[0],
    });
    expect(items.map(getKey)).toEqual(['a', 'b', 'c']);
  });

  test('ignores a missing key, invalid destination, or unchanged order', () => {
    expect(moveItemByKey(items, 'missing', 0, getKey)).toBeUndefined();
    expect(moveItemByKey(items, 'a', Number.NaN, getKey)).toBeUndefined();
    expect(moveItemByKey(items, 'c', 2, getKey)).toBeUndefined();
  });
});

describe('sortUtils.buildTopSortIndexes', () => {
  test('places new items above the lowest existing index, later entries higher', () => {
    expect(
      sortUtils.buildTopSortIndexes({
        oldList: [{ sortIndex: 7 }, { sortIndex: 5 }, { sortIndex: 6 }],
        count: 2,
      }),
    ).toEqual([4, 3]);
  });

  test('treats a missing index as 0, the way the watchlist sorts it', () => {
    // Legacy favorites without a sortIndex sort as 0, so a new favorite has to
    // land below 0 to reach the top.
    expect(
      sortUtils.buildTopSortIndexes({
        oldList: [{}, { sortIndex: 12 }],
        count: 1,
      }),
    ).toEqual([-1]);
  });

  test('ignores a non-finite index', () => {
    expect(
      sortUtils.buildTopSortIndexes({
        oldList: [{ sortIndex: Number.NaN }, { sortIndex: 12 }],
        count: 1,
      }),
    ).toEqual([11]);
  });

  test('starts below 1000 for an empty list', () => {
    expect(sortUtils.buildTopSortIndexes({ oldList: [], count: 1 })).toEqual([
      999,
    ]);
  });
});

describe('sortUtils.buildOrderedTopSortIndexes', () => {
  test('keeps the given order above the lowest existing index', () => {
    expect(
      sortUtils.buildOrderedTopSortIndexes({
        oldList: [{ sortIndex: 7 }, { sortIndex: 5 }, { sortIndex: 6 }],
        count: 3,
      }),
    ).toEqual([2, 3, 4]);
  });

  test('treats a missing index as 0', () => {
    expect(
      sortUtils.buildOrderedTopSortIndexes({
        oldList: [{}],
        count: 2,
      }),
    ).toEqual([-2, -1]);
  });

  test('starts below 1000 for an empty list, first entry lowest', () => {
    expect(
      sortUtils.buildOrderedTopSortIndexes({ oldList: [], count: 3 }),
    ).toEqual([997, 998, 999]);
  });
});
