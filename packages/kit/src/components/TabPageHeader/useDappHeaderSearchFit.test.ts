import { getSearchFieldFits } from './useDappHeaderSearchFit';

const base = { navigationRight: 400, entryWidth: 256, fieldWidth: 256 };

test('keeps the field while it clears the navigation by the minimum gap', () => {
  expect(
    getSearchFieldFits({ ...base, actionsLeft: 424, showingField: true }),
  ).toBe(true);
  expect(
    getSearchFieldFits({ ...base, actionsLeft: 423, showingField: true }),
  ).toBe(false);
});

test('brings the field back only when its extra width fits too', () => {
  const icon = { ...base, entryWidth: 38 };
  // The field is 218 px wider than the icon, so the actions would move left;
  // coming back also needs 8 px of slack over the minimum gap.
  expect(
    getSearchFieldFits({
      ...icon,
      actionsLeft: 432 + 217,
      showingField: false,
    }),
  ).toBe(false);
  expect(
    getSearchFieldFits({
      ...icon,
      actionsLeft: 432 + 218,
      showingField: false,
    }),
  ).toBe(true);
});
