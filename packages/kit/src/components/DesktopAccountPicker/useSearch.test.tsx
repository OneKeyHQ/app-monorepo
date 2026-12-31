/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { useSearch } from './useSearch';

import type { IGroup, IPerson } from './types';

const mockMap = jest.fn(
  async ({ indexedAccountIds }: { indexedAccountIds: string[] }) =>
    Object.fromEntries(indexedAccountIds.map((id) => [id, [`0xabc${id}`]])),
);
jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccountSelector: {
      buildAccountAddressMap: (ask: { indexedAccountIds: string[] }) =>
        mockMap(ask),
    },
  },
}));
jest.mock('../../hooks/usePromiseResult', () => {
  const { useEffect, useState } = jest.requireActual<{
    useEffect: (run: () => void, deps: unknown[]) => void;
    useState: <T>() => [T | undefined, (next: T) => void];
  }>('react');
  return {
    usePromiseResult: (ask: () => Promise<unknown>, deps: unknown[]) => {
      const [result, setResult] = useState<unknown>();
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(() => void ask().then(setResult), deps);
      return { result };
    },
  };
});

const walletWith = (...keys: string[]) =>
  ({
    id: 'hd-1',
    name: 'Wallet 1',
    wallet: { id: 'hd-1' },
    missing: false,
    others: false,
    people: keys.map((key) => ({ key, name: `Account ${key}` }) as IPerson),
  }) as unknown as IGroup;
const isOpen = () => true;

describe('useSearch', () => {
  it('finds an account by its address when it was added while the search is open', async () => {
    const { result, rerender } = renderHook(
      ({ groups }) => useSearch(groups, '0xabcnew', isOpen),
      { initialProps: { groups: [walletWith('one')] } },
    );
    await act(async () => undefined);
    const found = () =>
      result.current?.flatMap(({ people }) => people.map(({ key }) => key));
    expect(found()).toEqual([]);

    rerender({ groups: [walletWith('one', 'new')] });
    await act(async () => undefined);
    expect(found()).toEqual(['new']);

    // Drawn again with the same accounts, it does not ask again.
    rerender({ groups: [walletWith('one', 'new')] });
    await act(async () => undefined);
    expect(mockMap).toHaveBeenCalledTimes(2);
  });
});
