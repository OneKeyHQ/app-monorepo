/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { walletLocalSecretEnvelopeStatusAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/walletLocalSecretEnvelopeStatus';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import { getLocalSecretEnvelopeCredentialKey } from '@onekeyhq/shared/src/errors/utils/localSecretEnvelopeErrorData';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IToken } from '@onekeyhq/shared/types/token';

import { showBotWalletDisabledToast } from '../utils/botWalletDisabledToast';

import { useReceiveToken } from './useReceiveToken';

const mockPush = jest.fn();
const mockPushModal = jest.fn();
const mockIsSunset = jest.fn(() => false);
const mockLoadNetworkList = jest.fn();
const mockBuildNetworkTab = jest.fn(() => ({ label: 'Networks' }));
let mockVaultSettings: {
  isSingleToken?: boolean;
  mergeDeriveAssetsEnabled?: boolean;
} = {};

// The recovery guard reads a non-persisted atom from the real Jotai store.
jest.mock('@onekeyhq/kit-bg/src/states/jotai/jotaiStorage', () => ({
  globalJotaiStorageReadyHandler: { ready: Promise.resolve() },
}));

jest.mock('../components/KeylessWallet/useKeylessSunset', () => ({
  useKeylessSunset: () => ({ isSunset: mockIsSunset() }),
}));
jest.mock('../utils/botWalletDisabledToast', () => ({
  showBotWalletDisabledToast: jest.fn(),
}));

jest.mock(
  '@onekeyhq/shared/src/errors/utils/localSecretEnvelopeErrorData',
  () => ({
    ...jest.requireActual<
      typeof import('@onekeyhq/shared/src/errors/utils/localSecretEnvelopeErrorData')
    >('@onekeyhq/shared/src/errors/utils/localSecretEnvelopeErrorData'),
    getLocalSecretEnvelopeCredentialKey: (sessionId: string, id: string) =>
      `${sessionId}:${id}`,
  }),
);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: mockPush, pushModal: mockPushModal }),
}));

jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: new Proxy({}, { get: (_target, key: string) => key }),
}));

jest.mock('@onekeyhq/shared/src/routes', () => ({
  EModalReceiveRoutes: {
    ReceiveToken: 'ReceiveToken',
    ReceiveSelector: 'ReceiveSelector',
    ReceiveSelectToken: 'ReceiveSelectToken',
    ReceiveSelectAggregateToken: 'ReceiveSelectAggregateToken',
    CreateInvoice: 'CreateInvoice',
  },
  EModalRoutes: { ReceiveModal: 'ReceiveModal' },
}));

jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: {
    isOthersWallet: () => false,
    isKeylessWallet: ({ walletId }: { walletId?: string }) =>
      Boolean(walletId?.startsWith('hd-keyless-')),
    isHdWallet: ({ walletId }: { walletId?: string }) =>
      Boolean(walletId?.startsWith('hd-')),
    isImportedAccount: ({ accountId }: { accountId?: string }) =>
      Boolean(accountId?.startsWith('imported--')),
    getWalletIdFromAccountId: ({ accountId }: { accountId: string }) =>
      accountId.split('--')[0] || '',
  },
}));

jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: {
    isAllNetwork: ({ networkId }: { networkId: string }) =>
      networkId === 'onekeyall--0',
    isLightningNetworkByNetworkId: () => false,
  },
}));

jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: { getVaultSettings: jest.fn(async () => ({})) },
  },
}));

jest.mock('../views/Receive/components/ReceiveNetworkList', () => {
  mockLoadNetworkList();
  return { buildReceiveNetworkSecondaryTab: mockBuildNetworkTab };
});

jest.mock('./useAccountData', () => ({
  useAccountData: () => ({
    vaultSettings: mockVaultSettings,
    account: undefined,
    network: undefined,
    wallet: undefined,
  }),
}));

const TOKEN = { address: '', symbol: 'BTC', isNative: true } as IToken;

function renderReceive(
  overrides: Partial<Parameters<typeof useReceiveToken>[0]> = {},
) {
  return renderHook(() =>
    useReceiveToken({
      accountId: 'hd-1--btc',
      networkId: 'btc--0',
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
      ...overrides,
    }),
  );
}

describe('useReceiveToken direct-to-QR switch opt-in', () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockPushModal.mockReset();
    mockVaultSettings = {};
  });

  it('blocks a sunset Keyless wallet before opening the receive selector', async () => {
    mockIsSunset.mockReturnValueOnce(true);
    const { result } = renderReceive({
      walletId: 'hd-keyless-1',
      accountId: 'hd-keyless-1--btc',
      indexedAccountId: 'hd-keyless-1--0',
    });
    await act(async () => {
      await result.current.handleOnReceive({ useSelector: true });
    });
    expect(showBotWalletDisabledToast).toHaveBeenCalledWith(
      'receive',
      'keylessSunset',
    );
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('forwards the opt-in on the multi-derive path under All Networks', async () => {
    mockVaultSettings = { mergeDeriveAssetsEnabled: true };
    const { result } = renderReceive({
      isAllNetworks: true,
      isMultipleDerive: true,
    });

    await act(async () => {
      await result.current.handleOnReceive({
        token: TOKEN,
        switchEntry: 'token',
      });
    });
    expect(mockPushModal).toHaveBeenCalledWith('ReceiveModal', {
      screen: 'ReceiveToken',
      // The derive-type selector needs an empty account id.
      params: expect.objectContaining({
        accountId: '',
        switchEntry: 'token',
        isAllNetworksMode: true,
      }),
    });

    await act(async () => {
      await result.current.handleOnReceive({
        token: TOKEN,
        switchEntry: 'token',
        sameModal: true,
      });
    });
    expect(mockPush).toHaveBeenCalledWith(
      'ReceiveToken',
      expect.objectContaining({
        accountId: '',
        switchEntry: 'token',
        isAllNetworksMode: true,
      }),
    );
  });

  it('drops the opt-in in single-network mode on both direct paths', async () => {
    mockVaultSettings = { mergeDeriveAssetsEnabled: true };
    const multiDerive = renderReceive({ isMultipleDerive: true });
    await act(async () => {
      await multiDerive.result.current.handleOnReceive({
        token: TOKEN,
        switchEntry: 'token',
      });
    });
    expect(mockPushModal).toHaveBeenLastCalledWith('ReceiveModal', {
      screen: 'ReceiveToken',
      params: expect.objectContaining({
        accountId: '',
        switchEntry: undefined,
        isAllNetworksMode: false,
      }),
    });

    mockVaultSettings = {};
    const plain = renderReceive();
    await act(async () => {
      await plain.result.current.handleOnReceive({
        token: TOKEN,
        switchEntry: 'token',
      });
    });
    expect(mockPushModal).toHaveBeenLastCalledWith('ReceiveModal', {
      screen: 'ReceiveToken',
      params: expect.objectContaining({
        accountId: 'hd-1--btc',
        switchEntry: undefined,
        isAllNetworksMode: false,
      }),
    });
  });
});

describe('useReceiveToken token list selection', () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockPushModal.mockReset();
    mockBuildNetworkTab.mockClear();
    mockVaultSettings = {};
  });

  it('loads the network tab only when the All Networks token list opens', async () => {
    const single = renderReceive();
    const all = renderReceive({ isAllNetworks: true });
    await act(async () => {
      await single.result.current.handleOnReceive({});
      await all.result.current.handleOnReceive({ token: TOKEN });
    });
    expect(mockLoadNetworkList).not.toHaveBeenCalled();
    expect(mockBuildNetworkTab).not.toHaveBeenCalled();

    await act(async () => {
      await all.result.current.handleOnReceive({});
    });
    expect(mockLoadNetworkList).toHaveBeenCalledTimes(1);
    expect(mockBuildNetworkTab).toHaveBeenCalledTimes(1);
    expect(mockPushModal).toHaveBeenLastCalledWith('ReceiveModal', {
      screen: 'ReceiveSelectToken',
      params: expect.objectContaining({ secondaryTab: { label: 'Networks' } }),
    });
  });

  it('leaves the group of a row picked without group context for the QR page to resolve', async () => {
    const { result } = renderReceive({
      networkId: 'onekeyall--0',
      accountId: 'hd-1--all',
    });
    await act(async () => {
      await result.current.handleOnReceive({});
    });
    expect(mockPushModal).toHaveBeenCalledWith('ReceiveModal', {
      screen: 'ReceiveSelectToken',
      params: expect.objectContaining({ enableCrossNetworkSearch: true }),
    });
    const { params } = mockPushModal.mock.calls[0][1] as {
      params: { onSelect: (token: IToken) => Promise<void> };
    };

    // A search result under All Networks: one member of a multi-chain token,
    // listed as a plain per-network row.
    await act(async () => {
      await params.onSelect({
        networkId: 'tron--0x2b6653dc',
        accountId: 'hd-1--tron',
        address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
        symbol: 'USDT',
        isNative: false,
      } as IToken);
    });

    expect(mockPush).toHaveBeenCalledTimes(1);
    const [screen, pushed] = mockPush.mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(screen).toBe('ReceiveToken');
    expect(pushed).toEqual(
      expect.objectContaining({
        networkId: 'tron--0x2b6653dc',
        accountId: 'hd-1--tron',
        switchEntry: 'token',
        isAllNetworksMode: true,
      }),
    );
    // No member list travels with it, and nothing tells the page to skip
    // looking the group up.
    expect(pushed.allAggregateTokenList).toBeUndefined();
    expect(pushed).not.toHaveProperty('skipAggregateLookup');
  });
});

describe('useReceiveToken on a single-token network', () => {
  const tokens = { data: [TOKEN], keys: '', map: {} } as unknown as NonNullable<
    Parameters<typeof useReceiveToken>[0]['tokens']
  >;

  beforeEach(() => {
    mockPush.mockReset();
    mockPushModal.mockReset();
  });

  // Receive from the home of such a network names no token; the page is
  // still for the network's one coin, whichever address layout it has.
  it.each([
    ['with address types', { mergeDeriveAssetsEnabled: true }, true],
    ['with one address', {}, false],
  ])(
    'opens the page for the network coin %s',
    async (_name, vaultSettings, isMultipleDerive) => {
      mockVaultSettings = { isSingleToken: true, ...vaultSettings };
      const { result } = renderReceive({ tokens, isMultipleDerive });

      await act(async () => {
        await result.current.handleOnReceive({});
      });
      expect(mockPushModal).toHaveBeenLastCalledWith('ReceiveModal', {
        screen: 'ReceiveToken',
        params: expect.objectContaining({ token: TOKEN }),
      });

      await act(async () => {
        await result.current.handleOnReceive({ sameModal: true });
      });
      expect(mockPush).toHaveBeenLastCalledWith(
        'ReceiveToken',
        expect.objectContaining({ token: TOKEN }),
      );
    },
  );

  it('opens it without a token while the home list is still empty', async () => {
    mockVaultSettings = { isSingleToken: true };
    const { result } = renderReceive();

    await act(async () => {
      await result.current.handleOnReceive({});
    });
    expect(mockPushModal).toHaveBeenLastCalledWith('ReceiveModal', {
      screen: 'ReceiveToken',
      params: expect.objectContaining({ token: undefined }),
    });
  });
});

describe('useReceiveToken LSE unavailable guard', () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockPushModal.mockReset();
    jotaiDefaultStore.set(walletLocalSecretEnvelopeStatusAtom.atom(), {
      sessionId: '',
      issues: {},
    });
  });

  afterEach(() => {
    jotaiDefaultStore.set(walletLocalSecretEnvelopeStatusAtom.atom(), {
      sessionId: '',
      issues: {},
    });
  });

  it('blocks receive and emits the LSE recovery dialog when wallet LSE is unavailable', async () => {
    const sessionId = 'receive-lse-session';
    const credentialKey = getLocalSecretEnvelopeCredentialKey(
      sessionId,
      'hd-1',
    );
    const issue = {
      credentialKey,
      reason: 'key-missing' as const,
    };
    jotaiDefaultStore.set(walletLocalSecretEnvelopeStatusAtom.atom(), {
      sessionId,
      issues: { [credentialKey]: issue },
    });

    const onShowDialog = jest.fn();
    appEventBus.on(
      EAppEventBusNames.ShowLocalSecretEnvelopeErrorDialog,
      onShowDialog,
    );
    try {
      const { result } = renderReceive();
      await act(async () => {
        await result.current.handleOnReceive({
          token: TOKEN,
        });
      });

      expect(onShowDialog).toHaveBeenCalledWith(issue);
      expect(mockPushModal).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
    } finally {
      appEventBus.off(
        EAppEventBusNames.ShowLocalSecretEnvelopeErrorDialog,
        onShowDialog,
      );
    }
  });
});
