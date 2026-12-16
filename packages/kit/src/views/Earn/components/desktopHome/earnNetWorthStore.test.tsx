/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import {
  getHomeNetWorthAccountKey,
  publishHomeNetWorth,
  useHomeNetWorthFigures,
} from './earnNetWorthStore';

it('keeps net worth and daily earnings in the layout that read them', () => {
  const owner = {
    accountId: 'hd-1--evm-account',
    indexedAccountId: 'hd-1--0',
    accountMarketsScope: 'evm-network-scope',
  };
  const narrow = getHomeNetWorthAccountKey(owner);
  const wide = getHomeNetWorthAccountKey({ ...owner, desktopReads: true });
  expect(narrow).toBe(owner.indexedAccountId);
  expect(
    getHomeNetWorthAccountKey({
      ...owner,
      desktopReads: true,
      accountMarketsScope: 'another-network',
    }),
  ).toBe(wide);
  expect(
    getHomeNetWorthAccountKey({ accountMarketsScope: '', desktopReads: true }),
  ).toBe('');
  const view = renderHook(
    (accountKey) => useHomeNetWorthFigures(accountKey, 'usd'),
    { initialProps: wide },
  );
  const figures = { currencyId: 'usd', value: '15', earnings24h: '1' };
  act(() => publishHomeNetWorth({ ...figures, accountKey: wide }));
  expect(view.result.current).toMatchObject(figures);
  view.rerender(narrow);
  expect(view.result.current).toBeUndefined();
  act(() => publishHomeNetWorth({ ...figures, accountKey: narrow }));
  expect(view.result.current).toMatchObject(figures);
  view.rerender(wide);
  expect(view.result.current).toBeUndefined();
});
