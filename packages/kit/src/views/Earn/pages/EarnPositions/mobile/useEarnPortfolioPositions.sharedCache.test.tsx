/* eslint-disable import/first */
import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react-native';
// oxlint-disable-next-line no-restricted-imports -- Test creates isolated Jotai atoms for store fixtures.
import { Provider, atom, createStore, useAtom } from 'jotai';

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

type ICache = Record<
  string,
  {
    accountScope: string;
    scopes: Record<string, IEarnPortfolioPositionsResponse>;
    failures?: { discovery: boolean; scopes: string[] };
  }
>;
const mockPortfolioAtom = atom<ICache>({});
let mockDiscovery = deferred<never[]>();
let mockDetail = deferred<IEarnPortfolioPositionsResponse>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => '' }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getAvailableAssetsV2: () => mockDiscovery.promise,
      getEarnAvailableAccountsParams: () => Promise.resolve([]),
      getPortfolioPositions: () => mockDetail.promise,
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: {
        id: 'external-account',
        connectedAddresses: { evm: '0xaaa,0xbbb' },
        selectedAddress: { evm: 0 },
      },
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/earn', () => ({
  useEarnPortfolioPositionsAtom: () => useAtom(mockPortfolioAtom),
}));
jest.mock('../../../hooks/useEarnAccountKey', () => ({
  useEarnAccountKey: () => 'wallet-key',
}));
jest.mock('./earnPositionModel', () => ({
  buildHoldingView: () => undefined,
}));

import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { useDetailHoldingPosition } from '../../EarnProtocolDetails/hooks/useDetailHoldingPosition';

import { positionsScopeKey } from './earnPortfolioPositions.utils';
import { useEarnPortfolioPositions } from './useEarnPortfolioPositions';

const identity = { networkId: 'evm--1', provider: 'morpho', symbol: 'USDC' };
const earnAccount = {
  accountId: 'external-account',
  networkId: 'evm--1',
  accountAddress: '0xaaa',
  account: { pub: '' } as INetworkAccount,
};
const emptyResponse: IEarnPortfolioPositionsResponse = {
  positions: {},
  protocolSummaries: [],
  errors: [],
};
const detailScope = positionsScopeKey({
  networkId: 'evm--1',
  provider: 'morpho',
  accountAddress: '0xaaa',
});
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

it.each([true, false])(
  'preserves detail cache and discovery failure whichever arrives first: %s',
  async (detailFirst) => {
    mockDiscovery = deferred<never[]>();
    mockDetail = deferred<IEarnPortfolioPositionsResponse>();
    const store = createStore();
    const Wrapper = ({ children }: { children: ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );
    const { result, unmount } = renderHook(
      () => ({
        positions: useEarnPortfolioPositions({ isActive: true }),
        detail: useDetailHoldingPosition({
          identity,
          earnAccount,
          enabled: true,
        }),
      }),
      { wrapper: Wrapper },
    );
    await act(flush);
    let detailPromise: Promise<void> | undefined;
    act(() => {
      detailPromise = result.current.detail.refresh();
    });
    const finishDetail = async () => {
      await act(async () => {
        mockDetail.resolve(emptyResponse);
        await detailPromise;
      });
    };
    const failDiscovery = async () => {
      await act(async () => {
        mockDiscovery.reject(new Error('offline'));
        await flush();
      });
    };
    if (detailFirst) {
      await finishDetail();
      await failDiscovery();
    } else {
      await failDiscovery();
      await finishDetail();
    }
    const bucket = store.get(mockPortfolioAtom)['wallet-key'];
    expect(bucket.failures?.discovery).toBe(true);
    expect(bucket.scopes[detailScope]).toEqual(emptyResponse);
    expect(result.current.positions.hasError).toBe(true);
    unmount();
  },
);
