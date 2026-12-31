/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { useDeriveType } from './useDeriveType';

import type { IPickParams } from './types';

const mockDefault = jest.fn();
jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: (ask: unknown) =>
        mockDefault(ask) as unknown,
    },
  },
}));
jest.mock('../../states/jotai/contexts/accountSelector', () => ({
  useSelectedAccount: () => ({ selectedAccount: { deriveType: 'BIP44' } }),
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

const typeFor = async (params: Partial<IPickParams>) => {
  const { result } = renderHook(() => useDeriveType({ num: 0, ...params }));
  const first = result.current;
  await act(async () => undefined);
  return [first, result.current];
};

describe('useDeriveType', () => {
  beforeEach(() => mockDefault.mockReset().mockResolvedValue('BIP86'));

  it('is that of the account in use where no network is asked for', async () => {
    expect(await typeFor({ linkNetwork: true })).toEqual(['BIP44', 'BIP44']);
    expect(mockDefault).not.toHaveBeenCalled();
  });

  it('is the app’s default on the network asked for', async () => {
    const params = { linkNetworkId: 'btc--0' };
    // Not that of the account in use meanwhile: those would be other addresses.
    expect(await typeFor(params)).toEqual([undefined, 'BIP86']);
    expect(await typeFor(params)).toEqual(['BIP86', 'BIP86']);
  });

  it('is the one asked for', async () => {
    const params = {
      linkNetworkId: 'btc--0',
      linkNetworkDeriveType: 'BIP84',
    } as const;
    expect(await typeFor(params)).toEqual(['BIP84', 'BIP84']);
  });
});
