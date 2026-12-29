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
type IAsset = { type: string; networkId: string; provider: string };
let mockDiscovery = deferred<IAsset[]>();
let mockDetail = deferred<IEarnPortfolioPositionsResponse>();
let mockSibling = deferred<IEarnPortfolioPositionsResponse>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => '' }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getAvailableAssetsV2: () => mockDiscovery.promise,
      getEarnAvailableAccountsParams: () =>
        Promise.resolve([{ networkId: 'evm--1', accountAddress: '0xaaa' }]),
      getPortfolioPositions: ({ provider }: { provider: string }) =>
        provider === 'pendle' ? mockSibling.promise : mockDetail.promise,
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

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { useDetailHoldingPosition } from '../../EarnProtocolDetails/hooks/useDetailHoldingPosition';

import { positionsScopeKey } from './earnPortfolioPositions.utils';
import { EARN_PORTFOLIO_POSITIONS_FIXTURE } from './earnPositionModel.fixtures';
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

function morphoFixture() {
  const position = EARN_PORTFOLIO_POSITIONS_FIXTURE.positions['evm--1'].find(
    (item) => item.protocol === 'morpho' && item.category === 'yield',
  );
  if (!position?.earn.vault)
    throw new OneKeyLocalError('Missing Morpho vault fixture');
  return {
    position,
    failure: {
      vault: position.earn.vault,
      symbol: position.earn.symbol,
      errorCode: 'READ_FAILED',
    },
  };
}

it.each(['scope', 'discovery', 'concurrent', 'partial'])(
  'keeps detail recovery scoped to the successful vault (%s)',
  async (scenario) => {
    const discovery = scenario === 'discovery';
    const { position, failure } = morphoFixture();
    const store = createStore();
    const key = JSON.stringify(['wallet-key', 'usd']);
    const owner = JSON.stringify([
      'external-account',
      '',
      '',
      '',
      [{ evm: '0xaaa,0xbbb' }, { evm: 0 }],
    ]);
    const bucket = {
      accountScope: JSON.stringify([owner, 'usd']),
      requestedScopes: [{ key: detailScope, ...identity }],
      failures: { discovery, scopes: discovery ? [] : [detailScope] },
      scopes: {
        [detailScope]: {
          ...emptyResponse,
          positions: { 'evm--1': [position] },
        },
      },
    };
    store.set(mockPortfolioAtom, {
      [key]:
        scenario === 'concurrent' ? { ...bucket, failures: undefined } : bucket,
    });
    const { result } = renderHook(
      () =>
        useDetailHoldingPosition({
          identity: position.earn.manage,
          earnAccount,
          enabled: true,
          sharedCurrency: 'usd',
        }),
      {
        wrapper: ({ children }) => (
          <Provider store={store}>{children}</Provider>
        ),
      },
    );
    if (scenario !== 'concurrent')
      expect(result.current.actionableHolding).toBeUndefined();
    const fresh = {
      ...position,
      assets: [{ ...position.assets[0], amount: '63' }],
    };
    mockDetail = deferred<IEarnPortfolioPositionsResponse>();
    await act(async () => {
      const pending = result.current.refresh();
      if (scenario === 'concurrent')
        store.set(mockPortfolioAtom, { [key]: bucket });
      mockDetail.resolve({
        ...emptyResponse,
        positions: { 'evm--1': [fresh] },
        errors: scenario === 'partial' ? [failure] : [],
      });
      await pending;
    });
    if (scenario === 'partial') {
      expect(result.current.actionableHolding).toBeUndefined();
      return;
    }
    expect(result.current.actionableHolding?.source.assets[0].amount).toBe(
      '63',
    );
    expect(store.get(mockPortfolioAtom)[key]).toBe(bucket);
    act(() => {
      store.set(mockPortfolioAtom, {
        [key]: {
          ...bucket,
          failures: undefined,
          scopes: { [detailScope]: emptyResponse },
        },
      });
    });
    expect(result.current.holding).toBeUndefined();
  },
);

it.each([true, false])(
  'keeps a closed holding empty when another provider finishes (same batch: %s)',
  async (sameBatch) => {
    const { position, failure } = morphoFixture();
    mockDiscovery = deferred<IAsset[]>();
    mockDetail = deferred<IEarnPortfolioPositionsResponse>();
    mockSibling = deferred<IEarnPortfolioPositionsResponse>();
    const store = createStore();
    store.set(mockPortfolioAtom, {});
    const key = JSON.stringify(['wallet-key', 'usd']);
    const { result } = renderHook(
      () => ({
        home: useEarnPortfolioPositions({
          isActive: true,
          sharedCurrency: 'usd',
        }),
        detail: useDetailHoldingPosition({
          identity: position.earn.manage,
          earnAccount,
          enabled: true,
          sharedCurrency: 'usd',
        }),
      }),
      {
        wrapper: ({ children }) => (
          <Provider store={store}>{children}</Provider>
        ),
      },
    );
    await act(async () => {
      mockDiscovery.resolve(
        ['morpho', 'pendle'].map((provider) => ({
          type: 'normal',
          networkId: 'evm--1',
          provider,
        })),
      );
      mockDetail.resolve({
        ...emptyResponse,
        positions: { 'evm--1': [position] },
      });
      await flush();
    });
    expect(result.current.detail.actionableHolding).toBeDefined();
    mockDetail = deferred<IEarnPortfolioPositionsResponse>();
    await act(async () => {
      const pending = result.current.detail.refresh();
      mockDetail.resolve(emptyResponse);
      await pending;
      if (sameBatch) {
        mockSibling.resolve({ ...emptyResponse });
        await flush();
      }
    });
    expect(result.current.detail.actionableHolding).toBeUndefined();
    if (!sameBatch) {
      await act(async () => {
        mockSibling.resolve({ ...emptyResponse });
        await flush();
      });
    }
    expect(Object.keys(result.current.home.results)).toHaveLength(2);
    expect(result.current.detail.actionableHolding).toBeUndefined();
    expect(result.current.home.results[detailScope]).toBe(emptyResponse);
    expect(store.get(mockPortfolioAtom)[key].scopes[detailScope]).toBe(
      emptyResponse,
    );
    // Discovery drops the sibling. A failed vault must retain the empty balance.
    mockDiscovery = deferred<IAsset[]>();
    mockDetail = deferred<IEarnPortfolioPositionsResponse>();
    await act(async () => {
      mockDiscovery.resolve([
        { type: 'normal', networkId: 'evm--1', provider: 'morpho' },
      ]);
      mockDetail.resolve({ ...emptyResponse, errors: [failure] });
      await result.current.home.refresh();
    });
    expect(Object.keys(result.current.home.results)).toEqual([detailScope]);
    expect(result.current.home.results[detailScope].positions).toEqual({});
    expect(result.current.home.results[detailScope].errors).toEqual([failure]);
    expect(result.current.home.hasError).toBe(false);
    expect(result.current.detail.actionableHolding).toBeUndefined();
    mockDiscovery = deferred<IAsset[]>();
    await act(async () => {
      mockDiscovery.resolve([]);
      await result.current.home.refresh();
    });
    expect(result.current.home.results).toEqual({});
    expect(store.get(mockPortfolioAtom)[key].scopes).toEqual({});
  },
);

it.each(['active', 'blur', 'retry', 'newer'])(
  'orders portfolio reads around a successful detail read (%s)',
  async (scenario) => {
    const { position } = morphoFixture();
    const previous = { ...emptyResponse, positions: { 'evm--1': [position] } };
    mockDiscovery = deferred<IAsset[]>();
    mockDetail = deferred<IEarnPortfolioPositionsResponse>();
    const store = createStore();
    store.set(mockPortfolioAtom, {});
    const { result, rerender } = renderHook(
      (isActive: boolean) => ({
        home: useEarnPortfolioPositions({ isActive, sharedCurrency: 'usd' }),
        detail: useDetailHoldingPosition({
          identity: position.earn.manage,
          earnAccount,
          enabled: true,
          sharedCurrency: 'usd',
        }),
      }),
      {
        initialProps: true,
        wrapper: ({ children }) => (
          <Provider store={store}>{children}</Provider>
        ),
      },
    );
    await act(async () => {
      mockDiscovery.resolve([
        { type: 'normal', networkId: 'evm--1', provider: 'morpho' },
      ]);
      mockDetail.resolve(previous);
      await flush();
    });
    expect(result.current.detail.actionableHolding).toBeDefined();
    if (scenario === 'retry') {
      mockDetail = deferred<IEarnPortfolioPositionsResponse>();
      await act(async () => {
        const failedRead = result.current.home.refresh();
        await flush();
        mockDetail.reject(new Error('offline'));
        await failedRead;
      });
      expect(result.current.home.hasError).toBe(true);
    }
    const portfolio = deferred<IEarnPortfolioPositionsResponse>();
    const detail = deferred<IEarnPortfolioPositionsResponse>();
    const refreshHome = async () => {
      mockDetail = portfolio;
      await act(async () => {
        void result.current.home.refresh({ failedOnly: scenario === 'retry' });
        await flush();
      });
    };
    if (scenario !== 'newer') await refreshHome();
    if (scenario === 'blur') rerender(false);
    mockDetail = detail;
    const pending = result.current.detail.refresh();
    if (scenario === 'newer') await refreshHome();
    await act(async () => {
      detail.resolve(emptyResponse);
      await pending;
    });
    expect(result.current.detail.actionableHolding).toBeUndefined();
    await act(async () => {
      portfolio.resolve({ ...previous });
      await flush();
    });
    if (scenario === 'blur') {
      mockDetail = deferred<IEarnPortfolioPositionsResponse>();
      rerender(true);
      await act(flush);
    }
    expect(Boolean(result.current.detail.actionableHolding)).toBe(
      scenario === 'newer',
    );
    if (scenario === 'retry') {
      expect(result.current.home.hasError).toBe(true);
      mockDetail = deferred<IEarnPortfolioPositionsResponse>();
      await act(async () => {
        mockDetail.resolve(emptyResponse);
        await result.current.home.refresh({ failedOnly: true });
      });
      expect(result.current.home.hasError).toBe(false);
    }
    expect(result.current.home.results[detailScope]).toEqual(
      scenario === 'newer' ? previous : emptyResponse,
    );
  },
);

it.each([true, false])(
  'preserves detail cache and discovery failure whichever arrives first: %s',
  async (detailFirst) => {
    mockDiscovery = deferred<IAsset[]>();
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
