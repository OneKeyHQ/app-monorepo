import { renderHook, waitFor } from '@testing-library/react-native';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { EarnNavigation } from '../../../earnUtils';

import {
  findProtocolListItem,
  useProtocolDetailBreadcrumb,
} from './useProtocolDetailBreadcrumb';

const mockGetProtocolList = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getProtocolList: (params: unknown): unknown =>
        mockGetProtocolList(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (run: () => Promise<unknown>, deps: unknown[]) => {
      const [result, setResult] = React.useState<unknown>();
      React.useEffect(() => {
        let alive = true;
        void run().then((value) => {
          if (alive) setResult(value);
        });
        return () => {
          alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return { result };
    },
  };
});
jest.mock('@onekeyhq/kit/src/views/Earn/protocols', () => ({
  getEarnProtocol: () => ({ getDefaultEarnCategory: () => 'simpleEarn' }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../../../earnUtils', () => ({
  EarnNavigation: {
    popToEarnHome: jest.fn(),
    pushToEarnProtocols: jest.fn(),
  },
}));

const pushToEarnProtocolsSpy = jest.spyOn(
  EarnNavigation,
  'pushToEarnProtocols',
);

function offer(
  name: string,
  vault?: string,
  vaultName?: string,
  networkId = 'evm--1',
) {
  return {
    provider: { name, vault, vaultName },
    network: { networkId, name: 'Ethereum', logoURI: '' },
  } as unknown as IStakeProtocolListItem;
}

const offers = [
  offer('Morpho', '0xPrime', 'Gauntlet USDC Prime'),
  offer('Morpho', '0xCore', 'Steakhouse USDC'),
  offer('Morpho', '0xPrime', 'Gauntlet USDC Prime (Base)', 'evm--8453'),
  offer('Spark'),
];

const labelsOf = (items: Array<{ label: string }> | undefined) =>
  items?.map((item) => item.label);

beforeEach(() => {
  mockGetProtocolList.mockReset();
  mockGetProtocolList.mockResolvedValue(offers);
  platformEnv.isNative = false;
  pushToEarnProtocolsSpy.mockClear();
});

describe('findProtocolListItem', () => {
  it('matches the provider and the vault on the page network', () => {
    expect(
      findProtocolListItem(offers, {
        networkId: 'evm--1',
        provider: 'morpho',
        vault: '0xcore',
      })?.provider.vaultName,
    ).toBe('Steakhouse USDC');
    expect(
      findProtocolListItem(offers, {
        networkId: 'evm--8453',
        provider: 'Morpho',
        vault: '0xPrime',
      })?.provider.vaultName,
    ).toBe('Gauntlet USDC Prime (Base)');
    expect(
      findProtocolListItem(offers, {
        networkId: 'evm--1',
        provider: 'Morpho',
        vault: '0xOther',
      }),
    ).toBeUndefined();
  });
});

// VAULT-11: the trail reads DeFi › token › vault without an account or a
// token logo
describe('useProtocolDetailBreadcrumb', () => {
  it('reads the offers without an account and labels the vault by its name', async () => {
    const { result } = renderHook(() =>
      useProtocolDetailBreadcrumb({
        networkId: 'evm--1',
        symbol: 'USDC',
        provider: 'morpho',
        vault: '0xCore',
      }),
    );
    await waitFor(() =>
      expect(labelsOf(result.current.breadcrumbProps.items)).toEqual([
        'global.earn',
        'USDC',
        'Steakhouse USDC',
      ]),
    );
    expect(mockGetProtocolList).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: undefined,
        indexedAccountId: undefined,
        networkId: 'evm--1',
        symbol: 'USDC',
      }),
    );
    expect(result.current.protocolListItem?.provider.vault).toBe('0xCore');
  });

  it('prefers the route name, then names a provider without vaults', async () => {
    const { result, rerender } = renderHook(
      ({ provider, vault }: { provider: string; vault?: string }) =>
        useProtocolDetailBreadcrumb({
          networkId: 'evm--1',
          symbol: 'USDC',
          provider,
          vault,
          vaultName: vault ? 'Route name' : undefined,
        }),
      { initialProps: { provider: 'morpho', vault: '0xPrime' } },
    );
    await waitFor(() =>
      expect(labelsOf(result.current.breadcrumbProps.items)?.[2]).toBe(
        'Route name',
      ),
    );
    rerender({ provider: 'spark', vault: undefined });
    await waitFor(() =>
      expect(labelsOf(result.current.breadcrumbProps.items)?.[2]).toBe('Spark'),
    );
  });

  it('keeps two levels for a token with a single offer', async () => {
    mockGetProtocolList.mockResolvedValue([offer('Bitway')]);
    const { result } = renderHook(() =>
      useProtocolDetailBreadcrumb({
        networkId: 'evm--56',
        symbol: 'U',
        provider: 'bitway',
      }),
    );
    await waitFor(() => expect(mockGetProtocolList).toHaveBeenCalled());
    await waitFor(() => expect(result.current.protocolList).toHaveLength(1));
    expect(labelsOf(result.current.breadcrumbProps.items)).toEqual([
      'global.earn',
      'U',
    ]);
  });

  it('opens the offers page on native without a token logo', async () => {
    platformEnv.isNative = true;
    const { result } = renderHook(() =>
      useProtocolDetailBreadcrumb({
        accountId: 'account-a',
        networkId: 'evm--1',
        symbol: 'USDC',
        provider: 'morpho',
        vault: '0xPrime',
      }),
    );
    await waitFor(() =>
      expect(result.current.breadcrumbProps.items).toHaveLength(3),
    );
    result.current.breadcrumbProps.items[1].onClick?.();
    expect(pushToEarnProtocolsSpy).toHaveBeenCalledWith(expect.anything(), {
      symbol: 'USDC',
      logoURI: undefined,
      defaultCategory: 'simpleEarn',
    });
  });
});
