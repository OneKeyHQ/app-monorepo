/** @jest-environment jsdom */
import * as React from 'react';
import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';
import type { IEarnHolding } from '@onekeyhq/shared/types/earn/desktopCatalog';

import { projectHolding } from './desktopCatalog';
import { EarnDesktopHoldCard } from './EarnDesktopHoldCard';
import { getHoldRowImageUri, getHoldRowTarget } from './earnDesktopHome.utils';
import {
  earnDesktopHomeSnapshotStore,
  getEarnDesktopHomeSnapshotScope,
} from './earnDesktopHomeSnapshotStore';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => React.createElement('div', { 'data-testid': testID }, children);
  return {
    Button: ({
      children,
      testID,
      disabled,
    }: {
      children?: ReactNode;
      testID?: string;
      disabled?: boolean;
    }) =>
      React.createElement(
        'button',
        { type: 'button', 'data-testid': testID, disabled },
        children,
      ),
    Icon: () => null,
    SizableText: ({ children }: { children?: ReactNode }) =>
      React.createElement('span', null, children),
    Skeleton: () => null,
    Stack: Box,
    Tooltip: ({ renderTrigger }: { renderTrigger?: ReactNode }) =>
      React.createElement(React.Fragment, null, renderTrigger),
    XStack: Box,
    YStack: Box,
    getFontSize: () => 12,
    useMedia: () => ({ gtMd: true, gtLg: true }),
  };
});
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: ({ children }: { children?: ReactNode }) =>
    React.createElement('span', null, children),
}));
jest.mock('@onekeyhq/kit/src/components/EarnFormFold', () => ({
  EarnFormFold: ({ children }: { children?: ReactNode }) =>
    React.createElement('div', null, children),
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) =>
    React.createElement('span', null, children),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('../../pages/EarnRouter/useWarmOffersDeposit', () => ({
  useWarmOffersDeposit: () => jest.fn(),
}));
jest.mock('./earnDesktopPressable', () => ({
  EarnDesktopSurfaceProvider: ({ children }: { children?: ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  SurfaceNetworkLogos: () => null,
  SurfaceToken: () => null,
  buildKeyboardPressProps: () => undefined,
  usePressableSurface: () => ({
    surface: undefined,
    isActive: false,
    handlers: undefined,
  }),
}));
jest.mock('./useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({}),
}));

describe('earnDesktopHomeSnapshotStore', () => {
  beforeEach(() => {
    earnDesktopHomeSnapshotStore.resetForTest();
  });

  it('builds distinct scopes per account, market scope and currency', () => {
    const scopeA = getEarnDesktopHomeSnapshotScope({
      accountId: 'hd-1--0',
      indexedAccountId: 'hd-1--0',
      accountMarketsScope: 'scope-a',
      currencyId: 'usd',
    });
    const scopeB = getEarnDesktopHomeSnapshotScope({
      accountId: 'hd-1--1',
      indexedAccountId: 'hd-1--1',
      accountMarketsScope: 'scope-b',
      currencyId: 'usd',
    });
    const scopeCny = getEarnDesktopHomeSnapshotScope({
      accountId: 'hd-1--0',
      indexedAccountId: 'hd-1--0',
      accountMarketsScope: 'scope-a',
      currencyId: 'cny',
    });
    expect(scopeA).toBeTruthy();
    expect(scopeA).not.toBe(scopeB);
    expect(scopeA).not.toBe(scopeCny);
  });

  it('persists snapshots to syncStorage and clears shares when portfolio becomes empty', () => {
    const setSpy = jest.spyOn(appStorage.syncStorage, 'setObject');
    const scope = getEarnDesktopHomeSnapshotScope({
      accountId: 'hd-1--0',
      accountMarketsScope: 'scope-a',
      currencyId: 'usd',
    });

    earnDesktopHomeSnapshotStore.save(scope, {
      hasPositions: true,
      shares: {
        top: [{ key: 'aave', name: 'Aave', value: 100, percent: 100 }],
        total: 100,
      },
      holdRows: [],
    });

    expect(earnDesktopHomeSnapshotStore.getSnapshot()[scope]).toMatchObject({
      hasPositions: true,
      shares: {
        total: 100,
      },
      holdRows: [],
    });
    expect(setSpy).toHaveBeenCalledWith(
      EAppSyncStorageKeys.onekey_earn_desktop_home_snapshot_v1,
      expect.objectContaining({
        [scope]: expect.objectContaining({ hasPositions: true }),
      }),
    );

    earnDesktopHomeSnapshotStore.save(scope, {
      hasPositions: false,
      shares: null,
      holdRows: [],
    });
    expect(earnDesktopHomeSnapshotStore.getSnapshot()[scope]).toMatchObject({
      hasPositions: false,
      shares: undefined,
      holdRows: [],
    });
    setSpy.mockRestore();
  });

  it('bounds stored scopes to at most 20 recent accounts', () => {
    for (let i = 0; i < 25; i += 1) {
      earnDesktopHomeSnapshotStore.save(`scope-${i}`, {
        hasPositions: false,
        updatedAt: i,
      } as never);
    }
    expect(
      Object.keys(earnDesktopHomeSnapshotStore.getSnapshot()).length,
    ).toBeLessThanOrEqual(20);
  });

  it('rehydrates valid protocol and lending rows across process restart while filtering corrupted rows', () => {
    const mixedScope = getEarnDesktopHomeSnapshotScope({
      accountId: 'hd-1--0',
      accountMarketsScope: 'scope-mixed',
      currencyId: 'usd',
    });
    const allCorruptScope = getEarnDesktopHomeSnapshotScope({
      accountId: 'hd-1--1',
      accountMarketsScope: 'scope-corrupt',
      currencyId: 'usd',
    });
    const getSpy = jest
      .spyOn(appStorage.syncStorage, 'getObject')
      .mockReturnValue({
        [mixedScope]: {
          hasPositions: true,
          shares: {
            top: [{ key: 'unitas', name: 'Unitas', value: 90, percent: 90 }],
            rest: {
              count: 1,
              percent: 10,
              items: [{ key: 'spark', name: 'Spark', value: 10, percent: 10 }],
            },
            total: 100,
          },
          holdRows: [
            {
              key: 'usdc',
              token: {
                symbol: 'USDC',
                logoURI: 'https://example.org/usdc-wallet.png',
              },
              asset: {
                symbol: 'USDC',
                logoURI: 'https://example.org/usdc-catalog.png',
              },
              networkIds: ['evm--1'],
              offers: [
                {
                  kind: 'protocol',
                  key: 'evm--1-morpho-',
                  apr: 5.2,
                  isFixedRate: false,
                  item: {
                    provider: { aprWithoutFee: '5.2' },
                    network: { networkId: 'evm--1' },
                  },
                },
              ],
              amount: '100',
              fiatValueUsd: '100',
              recommendation: {
                currency: 'usd',
                item: { annualEarningsFiatValue: '5.2' },
              },
            },
            {
              key: 'dai',
              token: {
                symbol: 'DAI',
                logoURI: 'https://example.org/dai-wallet.png',
              },
              asset: {
                symbol: 'DAI',
                logoURI: '',
              },
              networkIds: ['evm--1'],
              offers: [
                {
                  kind: 'lending',
                  key: 'evm--1-aave-0xdai',
                  apr: 4.25,
                  isFixedRate: false,
                  offer: {
                    market: { provider: 'aave', networkId: 'evm--1' },
                    reserveAddress: '0xdai',
                    symbol: 'DAI',
                    apy: '4.25',
                  },
                },
              ],
              amount: '50',
              fiatValueUsd: '50',
            },
            // Corrupted row missing required `asset` must be filtered out without dropping valid protocol/lending siblings
            {
              key: 'broken-missing-asset',
              token: { symbol: 'USDT' },
              networkIds: ['evm--1'],
              offers: [],
              amount: '10',
              fiatValueUsd: '10',
            },
            // Corrupted nested `item.provider.badges = [null]` (R3-P1-01 counterexample A)
            {
              key: 'broken-null-badge',
              token: { symbol: 'WBTC' },
              asset: { symbol: 'WBTC', aprWithoutFee: '2.1' },
              networkIds: ['evm--1'],
              offers: [
                {
                  kind: 'protocol',
                  key: 'evm--1-morpho-wbtc',
                  apr: 2.1,
                  isFixedRate: false,
                  item: {
                    provider: { badges: [null], aprWithoutFee: '2.1' },
                    network: { networkId: 'evm--1' },
                  },
                },
              ],
              amount: '1',
              fiatValueUsd: '65000',
            },
            // Corrupted nested `asset.aprInfo = { normal: {} }` missing `text` (R3-P1-01 counterexample B)
            {
              key: 'broken-apr-info',
              token: { symbol: 'WETH' },
              asset: { symbol: 'WETH', aprInfo: { normal: {} } },
              networkIds: ['evm--1'],
              offers: [
                {
                  kind: 'protocol',
                  key: 'evm--1-lido-weth',
                  apr: 3.1,
                  isFixedRate: false,
                  item: {
                    provider: { aprWithoutFee: '3.1' },
                    network: { networkId: 'evm--1' },
                  },
                },
              ],
              recommendation: {
                currency: 'usd',
                item: { annualEarningsFiatValue: '100' },
              },
              amount: '2',
              fiatValueUsd: '5000',
            },
          ],
          updatedAt: 123,
        },
        [allCorruptScope]: {
          hasPositions: true,
          shares: {
            top: [{ key: 'unitas', name: 'Unitas', value: 90, percent: 90 }],
            rest: {
              count: 1,
              percent: 10,
              items: [{ broken: true }],
            },
            total: 100,
          },
          holdRows: [
            {
              key: 'only-broken',
              token: { symbol: 'USDC' },
              // Missing `asset`
              networkIds: ['evm--1'],
              offers: [],
              amount: '100',
              fiatValueUsd: '100',
            },
          ],
          updatedAt: 456,
        },
      });

    earnDesktopHomeSnapshotStore.reloadFromStorageForTest();
    const rehydrated = earnDesktopHomeSnapshotStore.getSnapshot();
    const restoredRows = rehydrated[mixedScope]?.holdRows ?? [];
    expect(rehydrated[mixedScope]?.shares?.top[0]?.key).toBe('unitas');
    expect(restoredRows.map((row) => row.key)).toEqual(['usdc', 'dai']);
    expect(restoredRows.map((row) => getHoldRowImageUri(row))).toEqual([
      'https://example.org/usdc-catalog.png',
      'https://example.org/dai-wallet.png',
    ]);
    // Render restored read-only rows through real EarnDesktopHoldCard (including real renderEarnBonusMark & AprText)
    const readOnlyRows = restoredRows.map((row) => ({
      ...row,
      offersUnavailable: true,
    }));
    render(
      React.createElement(EarnDesktopHoldCard, {
        rows: readOnlyRows,
        onOpenRow: jest.fn(),
      }),
    );
    expect(screen.getByTestId('earn-desktop-hold-USDC')).toBeTruthy();
    expect(screen.getByTestId('earn-desktop-hold-DAI')).toBeTruthy();
    expect(
      (screen.getByTestId('earn-desktop-hold-earn-USDC') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.queryByTestId('earn-desktop-hold-WBTC')).toBeNull();
    expect(screen.queryByTestId('earn-desktop-hold-WETH')).toBeNull();

    // When every non-empty row in storage was corrupt, holdRows falls back to undefined (not falsely empty `[]`)
    expect(rehydrated[allCorruptScope]).toMatchObject({
      hasPositions: true,
      shares: undefined,
      holdRows: undefined,
    });
    getSpy.mockRestore();
  });

  it('round-trips real projectHolding() outputs with mixed protocol and lending offers across JSON storage', () => {
    const scope = getEarnDesktopHomeSnapshotScope({
      accountId: 'hd-1--0',
      accountMarketsScope: 'scope-real-holding',
      currencyId: 'usd',
    });
    const holding: IEarnHolding = {
      assetId: 'usdc',
      symbol: 'USDC',
      logoURI: 'https://example.org/usdc.png',
      category: 'stable',
      balance: '250',
      balanceFiatValue: '250',
      apy: '4.8',
      aprInfo: { normal: { text: '4.80%' } },
      annualEarningsFiatValue: '12',
      preferredOfferId: 'aave-lending-usdc',
      networks: [{ networkId: 'evm--1', logoURI: '' }],
      protocols: [
        {
          offerId: 'aave-lending-usdc',
          kind: 'lending',
          productType: 'flexible',
          provider: 'aave',
          providerName: 'Aave V3',
          logoURI: 'https://example.org/aave.png',
          networkId: 'evm--1',
          networkName: 'Ethereum',
          networkLogoURI: '',
          marketAddress: '0xmarket',
          marketName: 'Core',
          reserveAddress: '0xreserve',
          symbol: 'USDC',
          disable: false,
          tvlFiatValue: null,
          token: {
            symbol: 'USDC',
            address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
            decimals: 6,
            logoURI: 'https://example.org/usdc.png',
          },
          rate: { kind: 'apy', value: '4.8' },
          actions: ['deposit'],
          withdrawal: [{ kind: 'instant' }],
        },
        {
          offerId: 'morpho-protocol-usdc',
          kind: 'protocol',
          productType: 'flexible',
          provider: 'morpho',
          providerName: 'Morpho',
          logoURI: 'https://example.org/morpho.png',
          networkId: 'evm--1',
          networkName: 'Ethereum',
          networkLogoURI: '',
          vault: '0xvault',
          symbol: 'USDC',
          disable: false,
          tvlFiatValue: null,
          token: {
            symbol: 'USDC',
            address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
            decimals: 6,
            logoURI: 'https://example.org/usdc.png',
          },
          rate: { kind: 'points', value: '0' },
          actions: ['deposit', 'redeem'],
          withdrawal: [{ kind: 'instant' }],
        },
      ],
    };

    const projected = projectHolding(holding, 'usd');
    expect(projected).toBeDefined();
    // Simulate JSON persistence and cold-start deserialization
    const serialized = JSON.parse(
      JSON.stringify({
        [scope]: {
          hasPositions: true,
          holdRows: [projected],
          updatedAt: 999,
        },
      }),
    ) as Record<string, unknown>;
    const getSpy = jest
      .spyOn(appStorage.syncStorage, 'getObject')
      .mockReturnValue(serialized);

    earnDesktopHomeSnapshotStore.reloadFromStorageForTest();
    const restored =
      earnDesktopHomeSnapshotStore.getSnapshot()[scope]?.holdRows;
    expect(restored).toHaveLength(1);
    expect(restored?.[0]?.offers.map((o) => o.kind)).toEqual([
      'lending',
      'protocol',
    ]);
    expect(getHoldRowImageUri(restored![0])).toBe(
      'https://example.org/usdc.png',
    );
    expect(getHoldRowTarget(restored![0])).toMatchObject({
      networkId: 'evm--1',
      offerKey: 'aave-lending-usdc',
    });
    getSpy.mockRestore();
  });
});
