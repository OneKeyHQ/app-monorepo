import { shouldCollapseGuideOnScroll } from './earnGuideScroll';

const live = {
  scope: 'account-a',
  hasWallet: true,
  isWatching: false,
  hasPositions: false,
  isLoading: false,
  hasGas: false,
};
const base = {
  active: true,
  offset: 120,
  currentScope: 'account-a',
  live,
  saved: {},
};

it('collapses a visible guide after scrolling down', () => {
  expect(shouldCollapseGuideOnScroll(base)).toBe(true);
  expect(shouldCollapseGuideOnScroll({ ...base, offset: 119 })).toBe(false);
});

it('does not change another account, an inactive page, or preview state', () => {
  expect(
    shouldCollapseGuideOnScroll({ ...base, currentScope: 'account-b' }),
  ).toBe(false);
  expect(shouldCollapseGuideOnScroll({ ...base, active: false })).toBe(false);
  expect(shouldCollapseGuideOnScroll({ ...base, previewStep: 1 })).toBe(false);
});

it('does not persist a collapse for a hidden, loading, or already folded guide', () => {
  expect(
    shouldCollapseGuideOnScroll({
      ...base,
      saved: { 'account-a': { skipped: true } },
    }),
  ).toBe(false);
  expect(
    shouldCollapseGuideOnScroll({
      ...base,
      saved: { 'account-a': { collapsed: true } },
    }),
  ).toBe(false);
  expect(
    shouldCollapseGuideOnScroll({
      ...base,
      live: { ...live, isLoading: true },
    }),
  ).toBe(false);
  expect(
    shouldCollapseGuideOnScroll({
      ...base,
      live: { ...live, isWatching: true },
    }),
  ).toBe(false);
});
