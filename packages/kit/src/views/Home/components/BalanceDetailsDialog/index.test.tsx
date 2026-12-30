/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { showBalanceDetailsDialog } from '.';

import { act, render, screen } from '@testing-library/react';
import { RawIntlProvider, createIntl } from 'react-intl';

import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import en from '@onekeyhq/shared/src/locale/json/en_US.json';
import zh from '@onekeyhq/shared/src/locale/json/zh_CN.json';

const mockFetchDetails = jest.fn<Promise<unknown>, []>();
const mockReadBalance = jest.fn<Promise<unknown>, []>();
const mockReadState = jest.fn<Promise<unknown>, []>();
let mockFocused = true;
const mockShow = jest.fn<void, [{ renderContent: ReactNode }]>();

jest.mock('@onekeyhq/components', () => {
  const Block = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    Button: Block,
    Dialog: {
      Header: Block,
      Title: Block,
      Description: Block,
      show: (props: { renderContent: ReactNode }) => mockShow(props),
    },
    Divider: () => null,
    SizableText: Block,
    Skeleton: { Heading3Xl: Block, BodyLg: Block, BodyMd: Block },
    XStack: Block,
    YStack: Block,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useDeferredPromise: () => ({ resolve: jest.fn(), reset: jest.fn() }),
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useHelpLink', () => ({
  useHelpLink: () => '',
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: ({ enabled }: { enabled: boolean }) =>
    !enabled || mockFocused,
}));
jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/btcUtils', () => ({
  isTaprootAddress: () => true,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useInscriptionProtectionStateAtom: () => [
    { localEnabled: false, serverEnabled: true },
  ],
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getVaultSettings: ({ networkId }: { networkId: string }) => {
        const impl = networkId.split('--')[0];
        if (impl === 'btc') return { impl };
        if (impl === 'xmr')
          return { impl, localWallet: { balanceShape: 'single' } };
        return {
          impl,
          localWallet: {
            balanceShape: 'pooled',
            pools: [
              { key: 'transparent', kind: 'public' },
              { key: 'ironwood', kind: 'private', isDefaultPrivate: true },
            ],
          },
        };
      },
      getNetwork: ({ networkId }: { networkId: string }) => ({
        symbol: networkId.split('--')[0].toUpperCase(),
      }),
    },
    serviceAccount: {
      getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes: () => ({
        networkAccounts: [],
      }),
      getAccount: () => ({ id: 'account-1' }),
    },
    serviceSetting: {
      checkInscriptionProtectionEnabled: () => false,
      getEffectiveInscriptionProtection: () => false,
    },
    serviceAccountProfile: {
      fetchAccountDetails: () => mockFetchDetails(),
    },
    servicePrivacyChain: {
      getLocalWalletAccountBalance: () => mockReadBalance(),
      getLocalWalletAccountState: () => mockReadState(),
    },
  },
}));

function openDialog(networkId = 'zec--0', locale = 'en-US') {
  const intl = createIntl({ locale, messages: locale === 'zh-CN' ? zh : en });
  showBalanceDetailsDialog({ networkId, accountId: 'account-1', intl });
  const { renderContent } = mockShow.mock.calls[0][0];
  return render(
    <RawIntlProvider value={intl}>
      <div role="dialog">{renderContent}</div>
    </RawIntlProvider>,
  );
}

const overview = {
  totalBalanceParsed: '0.13684283',
  balanceParsed: '0.13684283',
  frozenBalanceParsed: '0.00000000',
};
const publicPool = { key: 'transparent', totalParsed: '0.03684283' };
const privatePool = { key: 'ironwood', totalParsed: '0.1' };
const balance = {
  totalParsed: '0.13684283',
  pools: [privatePool, publicPool],
  frozen: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFocused = true;
  mockFetchDetails.mockResolvedValue(overview);
  mockReadBalance.mockResolvedValue(balance);
  mockReadState.mockResolvedValue({ enabled: true, paused: false });
});

describe('ZEC balance details', () => {
  it('shows pool totals in display order and omits the entire zero hold section', async () => {
    openDialog();
    await screen.findByText('0.03684283 ZEC');
    expect(screen.getByText('Public').parentElement?.textContent).toBe(
      'Public0.03684283 ZEC',
    );
    expect(screen.getByText('Private').parentElement?.textContent).toBe(
      'Private0.1 ZEC',
    );
    expect(screen.getAllByText('0.13684283 ZEC')).toHaveLength(2);
    expect(screen.queryByText('Not yet spendable')).toBeNull();
    expect(mockReadBalance).toHaveBeenCalledTimes(1);
  });

  it('keeps a pending amount in its pool total and explains the hold separately', async () => {
    mockFetchDetails.mockResolvedValue({
      ...overview,
      balanceParsed: '0.12684283',
      frozenBalanceParsed: '0.01',
    });
    mockReadBalance.mockResolvedValue({
      ...balance,
      pools: [publicPool, { ...privatePool, spendableParsed: '0.09' }],
      frozen: [{ reason: 'confirming', amountParsed: '0.01' }],
    });
    openDialog();
    await screen.findByText('Confirming 0.01 ZEC');
    expect(screen.getByText('0.12684283 ZEC')).toBeTruthy();
    expect(screen.getByText('0.13684283 ZEC')).toBeTruthy();
    expect(screen.getByText('0.1 ZEC')).toBeTruthy();
    expect(screen.getByText('Not yet spendable')).toBeTruthy();
    expect(screen.getByText('0.01 ZEC')).toBeTruthy();
  });

  it('shows a verified zero private balance in Chinese', async () => {
    mockReadBalance.mockResolvedValue({
      ...balance,
      pools: [
        { ...publicPool, totalParsed: balance.totalParsed },
        { ...privatePool, totalParsed: '0' },
      ],
    });
    openDialog('zec--0', 'zh-CN');
    await screen.findByText('0 ZEC');
    expect(screen.getByText('公开')).toBeTruthy();
    expect(screen.getByText('隐私').parentElement?.textContent).toBe(
      '隐私0 ZEC',
    );
    expect(screen.queryByText('暂不可用')).toBeNull();
  });

  it('keeps public funds visible without turning a missing private balance into zero', async () => {
    mockReadBalance.mockResolvedValue({
      pools: [publicPool, { key: 'ironwood' }],
    });
    mockFetchDetails.mockResolvedValue({
      totalBalanceParsed: publicPool.totalParsed,
      balanceParsed: '',
      frozenBalanceParsed: '',
    });
    openDialog();
    await screen.findByText('Private');
    await screen.findAllByText('0.03684283 ZEC');
    expect(screen.getByText('Private').parentElement?.textContent).toBe(
      'Private—',
    );
    expect(screen.queryByText('0 ZEC')).toBeNull();
  });

  it.each(['0.03684283', '0'])(
    'shows only the known public amount %s when the first private scan has no overview',
    async (amount) => {
      mockFetchDetails.mockRejectedValue(
        new Error('zcash: balance unavailable'),
      );
      mockReadBalance.mockResolvedValue({
        pools: [{ ...publicPool, totalParsed: amount }, { key: 'ironwood' }],
      });
      openDialog();
      await screen.findAllByText('—');
      expect(screen.getByText('Public').parentElement?.textContent).toBe(
        `Public${amount} ZEC`,
      );
      expect(screen.getByText('Private').parentElement?.textContent).toBe(
        'Private—',
      );
      expect(screen.getAllByText(`${amount} ZEC`)).toHaveLength(1);
      expect(screen.queryByText('Not yet spendable')).toBeNull();
    },
  );

  it('does not expose a private value while privacy is off', async () => {
    mockReadState.mockResolvedValue({ enabled: false, paused: false });
    mockReadBalance.mockResolvedValue({
      pools: [publicPool, { key: 'ironwood' }],
    });
    mockFetchDetails.mockResolvedValue({
      ...overview,
      balanceParsed: publicPool.totalParsed,
      totalBalanceParsed: publicPool.totalParsed,
    });
    openDialog();
    await screen.findByText('Privacy off');
    expect(screen.getByText('Public').parentElement?.textContent).toBe(
      'Public0.03684283 ZEC',
    );
    expect(screen.queryByText('0.1 ZEC')).toBeNull();
    expect(screen.queryByText('0 ZEC')).toBeNull();
  });

  it('preserves a paused account’s scanned private amount', async () => {
    mockReadState.mockResolvedValue({ enabled: false, paused: true });
    openDialog();
    await screen.findByText('0.1 ZEC');
    expect(screen.queryByText('Privacy off')).toBeNull();
  });

  it.each([true, false])(
    'keeps a known private amount before the scan completes (paused: %s)',
    async (paused) => {
      mockReadState.mockResolvedValue({ enabled: !paused, paused });
      mockReadBalance.mockResolvedValue({ pools: balance.pools });
      openDialog();
      await screen.findByText('0.03684283 ZEC');
      expect(screen.getByText('Private').parentElement?.textContent).toBe(
        'Private0.1 ZEC',
      );
    },
  );

  it.each(['0.2', '0.05'])(
    'uses the public-only overview when privacy is off and the cached public amount is %s',
    async (cached) => {
      mockReadState.mockResolvedValue({ enabled: false, paused: false });
      mockReadBalance.mockResolvedValue({
        pools: [{ ...publicPool, totalParsed: cached }, { key: 'ironwood' }],
      });
      mockFetchDetails.mockResolvedValue({
        balanceParsed: '0.09',
        totalBalanceParsed: '0.1',
        frozenBalanceParsed: '0.01',
      });
      openDialog();
      await screen.findByText('Privacy off');
      expect(screen.getByText('Public').parentElement?.textContent).toBe(
        'Public0.1 ZEC',
      );
      expect(screen.queryByText(`${cached} ZEC`)).toBeNull();
    },
  );

  it('keeps the overview hold without showing cached reasons exceeding it', async () => {
    mockReadState.mockResolvedValue({ enabled: false, paused: false });
    mockReadBalance.mockResolvedValue({
      pools: [{ ...publicPool, totalParsed: '0.2' }, { key: 'ironwood' }],
      frozen: [{ reason: 'confirming', amountParsed: '0.05' }],
    });
    mockFetchDetails.mockResolvedValue({
      balanceParsed: '0.09',
      totalBalanceParsed: '0.1',
      frozenBalanceParsed: '0.01',
    });
    openDialog();
    await screen.findByText('Privacy off');
    expect(screen.getByText('0.01 ZEC')).toBeTruthy();
    expect(screen.queryByText('Confirming 0.05 ZEC')).toBeNull();
  });

  it('never treats a mixed balance as public when privacy has just turned off', async () => {
    mockReadState.mockResolvedValue({ enabled: false, paused: false });
    openDialog();
    await screen.findByText('Privacy off');
    expect(screen.getByText('Public').parentElement?.textContent).toBe(
      'Public—',
    );
    expect(screen.queryByText('0.1 ZEC')).toBeNull();
  });

  it('withholds conflicting pool amounts even without a combined scan total', async () => {
    mockReadBalance.mockResolvedValue({
      pools: [{ ...publicPool, totalParsed: '0.05' }, privatePool],
    });
    openDialog();
    expect(await screen.findAllByText('—')).toHaveLength(2);
    expect(screen.getAllByText('0.13684283 ZEC')).toHaveLength(2);
  });

  it('never shows a cached public amount larger than Total with an unknown private balance', async () => {
    mockReadBalance.mockResolvedValue({
      pools: [{ ...publicPool, totalParsed: '0.2' }, { key: 'ironwood' }],
    });
    openDialog();
    expect(await screen.findAllByText('—')).toHaveLength(2);
    expect(screen.queryByText('0.2 ZEC')).toBeNull();
  });

  it('refreshes both reads only for a late balance from this account and network while open', async () => {
    const landed = (networkId = 'zec--0', accountId = 'account-1') => {
      appEventBus.emit(EAppEventBusNames.LocalWalletBalanceLanded, {
        networkId,
        accountId,
      });
    };
    mockReadBalance.mockResolvedValueOnce({ pools: [publicPool] });
    mockFetchDetails.mockResolvedValueOnce({
      ...overview,
      totalBalanceParsed: publicPool.totalParsed,
      balanceParsed: publicPool.totalParsed,
    });
    const { unmount } = openDialog();
    await screen.findByText('—');
    act(() => {
      landed('zec--0', 'account-2');
      landed('xmr--0');
    });
    expect(mockReadBalance).toHaveBeenCalledTimes(1);
    expect(mockFetchDetails).toHaveBeenCalledTimes(1);
    await act(async () => {
      landed();
    });
    expect(mockReadBalance).toHaveBeenCalledTimes(2);
    expect(mockFetchDetails).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText('0.13684283 ZEC')).toHaveLength(2);
    expect(screen.getByText('0.1 ZEC')).toBeTruthy();
    unmount();
    landed();
    expect(mockReadBalance).toHaveBeenCalledTimes(2);
    expect(mockFetchDetails).toHaveBeenCalledTimes(2);
  });

  it('clears the old amounts immediately on deletion, even in an unfocused dialog', async () => {
    const { rerender, unmount } = openDialog();
    await screen.findByText('0.1 ZEC');
    const changed = (
      networkId = 'zec--0',
      accountIds = ['account-2', 'account-1'],
      change?: 'syncState',
    ) => {
      appEventBus.emit(EAppEventBusNames.LocalWalletAccountsChanged, {
        networkId,
        accountIds,
        change,
      });
    };
    act(() => {
      changed('xmr--0');
      changed('zec--0', ['account-2']);
      changed('zec--0', ['account-1'], 'syncState');
    });
    expect(screen.getByText('0.1 ZEC')).toBeTruthy();
    expect(mockReadBalance).toHaveBeenCalledTimes(1);
    expect(mockFetchDetails).toHaveBeenCalledTimes(1);

    const setFocus = (focused: boolean) => {
      mockFocused = focused;
      rerender(
        <RawIntlProvider value={createIntl({ locale: 'en-US', messages: en })}>
          <div role="dialog">{mockShow.mock.calls[0][0].renderContent}</div>
        </RawIntlProvider>,
      );
    };
    setFocus(false);
    const freshBalance = Promise.withResolvers<unknown>();
    mockReadBalance.mockReturnValue(freshBalance.promise);
    mockReadState.mockResolvedValue({ enabled: false, paused: false });
    mockFetchDetails.mockResolvedValue({
      ...overview,
      totalBalanceParsed: publicPool.totalParsed,
      balanceParsed: publicPool.totalParsed,
    });
    act(() => changed());
    expect(screen.queryByText('0.1 ZEC')).toBeNull();
    expect(screen.queryByText('0.13684283 ZEC')).toBeNull();
    expect(mockReadBalance).toHaveBeenCalledTimes(1);
    expect(mockFetchDetails).toHaveBeenCalledTimes(1);
    setFocus(true);
    expect(screen.queryByText('0.1 ZEC')).toBeNull();
    await act(async () => {
      freshBalance.resolve({ pools: [publicPool, { key: 'ironwood' }] });
    });
    expect(screen.getByText('Privacy off')).toBeTruthy();
    expect(screen.getAllByText('0.03684283 ZEC')).toHaveLength(3);
    unmount();
    changed();
    expect(mockReadBalance).toHaveBeenCalledTimes(2);
    expect(mockFetchDetails).toHaveBeenCalledTimes(2);
  });

  it('ignores a late private snapshot from before the scan data was deleted', async () => {
    const staleBalance = Promise.withResolvers<unknown>();
    const staleOverview = Promise.withResolvers<unknown>();
    mockReadBalance.mockReturnValueOnce(staleBalance.promise);
    mockFetchDetails.mockReturnValueOnce(staleOverview.promise);
    mockReadState.mockResolvedValueOnce({ enabled: true, paused: false });
    mockReadState.mockResolvedValue({ enabled: false, paused: false });
    mockReadBalance.mockResolvedValue({ pools: [publicPool] });
    mockFetchDetails.mockResolvedValue({
      ...overview,
      totalBalanceParsed: publicPool.totalParsed,
      balanceParsed: publicPool.totalParsed,
    });
    await act(async () => {
      openDialog();
    });
    expect(mockFetchDetails).toHaveBeenCalledTimes(1);
    await act(async () => {
      appEventBus.emit(EAppEventBusNames.LocalWalletAccountsChanged, {
        networkId: 'zec--0',
        accountIds: ['account-1'],
      });
    });
    expect(screen.getByText('Privacy off')).toBeTruthy();
    await act(async () => {
      staleBalance.resolve(balance);
      staleOverview.resolve(overview);
    });
    expect(screen.queryByText('0.1 ZEC')).toBeNull();
    expect(screen.queryByText('0.13684283 ZEC')).toBeNull();
    expect(screen.getByText('Privacy off')).toBeTruthy();
  });

  it.each([
    { pendingOperation: 'enable' },
    { pendingOperation: 'disable' },
    { privacyDisabled: true },
    { identityMismatch: true },
  ])(
    'hides both amounts so Total minus Public cannot reveal Private for %o',
    async (guard) => {
      mockReadState.mockResolvedValue({
        enabled: true,
        paused: false,
        ...guard,
      });
      openDialog();
      expect(await screen.findAllByText('0.13684283 ZEC')).toHaveLength(2);
      expect(await screen.findAllByText('—')).toHaveLength(2);
      expect(screen.queryByText('0.03684283 ZEC')).toBeNull();
      expect(screen.queryByText('0.1 ZEC')).toBeNull();
    },
  );

  it('hides both pool amounts when the state read fails and restores them on a trusted refresh', async () => {
    mockReadState.mockRejectedValueOnce(new Error('state unavailable'));
    openDialog();
    expect(await screen.findAllByText('0.13684283 ZEC')).toHaveLength(2);
    expect(await screen.findAllByText('—')).toHaveLength(2);
    expect(screen.queryByText('0.03684283 ZEC')).toBeNull();
    expect(screen.queryByText('0.1 ZEC')).toBeNull();

    await act(async () => {
      appEventBus.emit(EAppEventBusNames.LocalWalletBalanceLanded, {
        networkId: 'zec--0',
        accountId: 'account-1',
      });
    });
    expect(screen.getByText('0.03684283 ZEC')).toBeTruthy();
    expect(screen.getByText('0.1 ZEC')).toBeTruthy();
  });

  it('withholds the public fallback if both the overview and account state are unavailable', async () => {
    mockFetchDetails.mockRejectedValue(new Error('zcash: balance unavailable'));
    mockReadBalance.mockResolvedValue({ pools: [publicPool] });
    mockReadState.mockRejectedValue(new Error('state unavailable'));
    openDialog();
    expect(await screen.findAllByText('—')).toHaveLength(2);
    expect(screen.queryByText('0.03684283 ZEC')).toBeNull();
  });

  it('does not mix pool values with an inconsistent overview', async () => {
    mockFetchDetails.mockResolvedValue({
      ...overview,
      balanceParsed: '0.2',
      totalBalanceParsed: '0.2',
    });
    openDialog();
    expect(await screen.findAllByText('0.2 ZEC')).toHaveLength(2);
    expect(await screen.findAllByText('—')).toHaveLength(2);
    expect(screen.queryByText('0.1 ZEC')).toBeNull();
    expect(screen.queryByText('0.03684283 ZEC')).toBeNull();
  });

  it('preserves the overview if the pool request fails', async () => {
    mockReadBalance.mockRejectedValue(new Error('balance unavailable'));
    openDialog();
    expect(await screen.findAllByText('0.13684283 ZEC')).toHaveLength(2);
    expect(await screen.findAllByText('—')).toHaveLength(2);
    expect(screen.queryByText('0 ZEC')).toBeNull();
  });

  it('does not show an unverified zero during a partial scan', async () => {
    mockReadBalance.mockResolvedValue({
      pools: [publicPool, { ...privatePool, totalParsed: '0' }],
    });
    openDialog();
    await screen.findByText('0.03684283 ZEC');
    expect(screen.getByText('Private').parentElement?.textContent).toBe(
      'Private—',
    );
    expect(screen.queryByText('0 ZEC')).toBeNull();
  });

  it.each([
    ['xmr--0', 'Not yet spendable'],
    ['btc--0', 'Protected Balance'],
  ])('preserves the original %s balance section', async (networkId, label) => {
    openDialog(networkId);
    await screen.findByText(
      `0.00000000 ${networkId.split('--')[0].toUpperCase()}`,
    );
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.queryByText('Private')).toBeNull();
    expect(screen.queryByText('Public')).toBeNull();
    expect(mockReadState).not.toHaveBeenCalled();
  });
});
