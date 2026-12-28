/** @jest-environment jsdom */

import {
  type PropsWithChildren,
  type SetStateAction,
  createElement,
  useContext,
} from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';

import type { IAddressQueryResult } from '@onekeyhq/kit/src/components/AddressInput';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import {
  LocalDBRecordNotFoundError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EAddressEncodings } from '@onekeyhq/shared/src/types/address';
import { swapProFeatureConfig } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { IQueryCheckAddressArgs } from '@onekeyhq/shared/types/address';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
  type ISwapInitParams,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { useSwapTwapOrders } from '../twap/hooks/useSwapTwapOrders';

import {
  SwapFormSourceAccountContext,
  SwapTwapFundingContext,
  useSwapAddressInfo,
  useSwapFormSourceAccountState,
} from './useSwapAccount';
import { getSwapRecipientValidationAccountId } from './useSwapAccount.utils';
import {
  shouldBlockSwapActionForIncognitoRecipientInput,
  shouldEnableSwapIncognitoRecipientValidation,
  useSwapIncognitoRecipientInput,
} from './useSwapIncognitoRecipientInput';

import type { IAccountSelectorActiveAccountInfo } from '../../../states/jotai/contexts/accountSelector';

const SOURCE_NETWORK = 'evm--42161';
const TARGET_NETWORK = 'tron--0x2b6653dc';
const mockGetDeriveType = jest.fn<Promise<IAccountDeriveTypes>, []>();
const mockRefreshTwapOrders = jest.fn(
  async (_scope: { userAddress: string }) => [],
);
const mockSetOrders = jest.fn();
const mockSetSettings = jest.fn();
const mockSetRecipientEnabled = (value: boolean) => {
  mockSetSettings((prev: { swapToAnotherAccountSwitchOn: boolean }) => ({
    ...prev,
    swapToAnotherAccountSwitchOn: value,
  }));
};
const mockSetRecipient = jest.fn();
const mockQueryAddress = jest.fn<
  Promise<IAddressQueryResult>,
  [IQueryCheckAddressArgs]
>();
const mockGetNetworkAccount = jest.fn<
  Promise<INetworkAccount | undefined>,
  [{ networkId: string; accountId?: string }]
>();
const mockBuildActiveAccount = jest.fn<
  Promise<{
    activeAccount: IAccountSelectorActiveAccountInfo;
    isTempWalletRemoved?: boolean;
  }>,
  [
    {
      selectedAccount: Omit<
        NonNullable<ISwapInitParams['importFromAccount']>,
        'accountId'
      > & { othersWalletAccountId?: string; focusedWallet?: string };
      sceneName: EAccountSelectorSceneName;
    },
  ]
>();
let mockSettings = { swapToAnotherAccountSwitchOn: false };
type IRecipientState = {
  address?: string;
  networkId?: string;
  accountInfo?: IAccountSelectorActiveAccountInfo;
};
let mockRecipient: IRecipientState = {};
let mockTargetNetwork = TARGET_NETWORK;
let mockFromToken: Pick<ISwapToken, 'networkId' | 'isNative'> & {
  contractAddress?: string;
} = {
  networkId: SOURCE_NETWORK,
  isNative: false,
  contractAddress: '0xfrom',
};
let mockHasToToken = true;
let mockToTokenContract = '0xusdc';
let mockSelectorNetwork: { networkId?: string } = {};
let mockSwapTab: ESwapTabSwitchType = ESwapTabSwitchType.SWAP;
let mockProToken: { networkId: string } | undefined;
let mockAccounts: Record<number, IAccountSelectorActiveAccountInfo>;
let mockOrderSelection: {
  walletId?: string;
  indexedAccountId?: string;
  othersWalletAccountId?: string;
  networkId?: string;
  deriveType?: IAccountDeriveTypes;
};

function buildNetworkAccount(id: string, address: string): INetworkAccount {
  return { id, addressDetail: { address } } as INetworkAccount;
}

function buildActiveAccount(
  id: string,
  ready = true,
  networkId = SOURCE_NETWORK,
): IAccountSelectorActiveAccountInfo {
  return {
    ready,
    account: buildNetworkAccount(id, `${id}-address`),
    indexedAccount: undefined,
    dbAccount: undefined,
    accountName: '',
    wallet: undefined,
    device: undefined,
    network: {
      id: networkId,
    } as IAccountSelectorActiveAccountInfo['network'],
    vaultSettings: undefined,
    deriveType: 'default',
    deriveInfoItems: [],
  };
}

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsAtom: () => [mockSettings, mockSetSettings],
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useAccountSelectorStorageInitDoneAtom: () => [true],
  useIsAccountSelectorActiveAccountInitDone: () => true,
  useSelectedAccount: () => ({ selectedAccount: mockOrderSelection }),
  useActiveAccount: ({ num }: { num: number }) => ({
    activeAccount: mockAccounts[num],
  }),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getTwapOrders: async () => [],
      refreshTwapOrders: (scope: { userAddress: string }) =>
        mockRefreshTwapOrders(scope),
    },
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: () => mockGetDeriveType(),
    },
    serviceAccount: {
      getNetworkAccount: (params: { networkId: string; accountId?: string }) =>
        mockGetNetworkAccount(params),
    },
    serviceAccountSelector: {
      buildActiveAccountInfoFromSelectedAccount: (
        ...args: Parameters<typeof mockBuildActiveAccount>
      ) => mockBuildActiveAccount(...args),
    },
  },
}));
jest.mock('../../../states/jotai/contexts/swap', () => ({
  useSwapTwapOrdersAtom: () => [[], mockSetOrders],
  useSwapSelectFromTokenAtom: () => [mockFromToken],
  useSwapSelectToTokenAtom: () => [
    mockHasToToken
      ? { networkId: mockTargetNetwork, contractAddress: mockToTokenContract }
      : undefined,
  ],
  useSwapSelectTokenNetworkAtom: () => [mockSelectorNetwork],
  useSwapTypeSwitchAtom: () => [mockSwapTab],
  useSwapProDirectionAtom: () => ['buy'],
  useSwapProSelectTokenAtom: () => [mockProToken],
  useSwapProUseSelectBuyTokenAtom: () => [undefined],
  useSwapProSellToTokenAtom: () => [undefined],
  useSwapStockFromAccountRefreshAtom: () => [undefined],
  useSwapToAnotherAccountSwitch: () => [
    mockSettings.swapToAnotherAccountSwitchOn,
    mockSetRecipientEnabled,
  ],
  useSwapToAnotherAccountAddressAtom: () => [mockRecipient, mockSetRecipient],
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/components/AddressInput/utils', () => ({
  getAddressQueryResolvedAddress: (result: IAddressQueryResult) =>
    result.resolveAddress ?? result.validAddress,
  getAddressValidateTranslationId: () => undefined,
  queryAddressWithFallback: (params: IQueryCheckAddressArgs) =>
    mockQueryAddress(params),
}));
jest.mock('../../../hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('../../../hooks/useListenTabFocusState', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: jest.fn(),
}));
jest.mock('../../../states/jotai/contexts/accountSelector/actions', () => ({
  useAccountSelectorActions: jest.fn(),
}));
jest.mock(
  '../../Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType',
  () => ({
    ESwapDirection: { BUY: 'buy', SELL: 'sell' },
  }),
);

function renderAddressContexts() {
  return renderHook(() => ({
    execution: useSwapAddressInfo(ESwapDirectionType.TO),
    validation: useSwapAddressInfo(ESwapDirectionType.TO, {
      useCustomRecipientAddress: false,
    }),
  }));
}

function setupRecipientValidation() {
  mockSetSettings.mockImplementation(
    (updater: SetStateAction<typeof mockSettings>) => {
      mockSettings =
        typeof updater === 'function' ? updater(mockSettings) : updater;
    },
  );
  mockSetRecipient.mockImplementation(
    (updater: SetStateAction<IRecipientState>) => {
      mockRecipient =
        typeof updater === 'function' ? updater(mockRecipient) : updater;
    },
  );
  mockQueryAddress.mockReset().mockResolvedValue({
    validStatus: 'valid',
    validAddress: 'external-recipient',
  });
}

function renderRecipientValidation() {
  return renderHook(() => {
    const validation = useSwapAddressInfo(ESwapDirectionType.TO, {
      useCustomRecipientAddress: false,
    });
    const execution = useSwapAddressInfo(ESwapDirectionType.TO);
    const input = useSwapIncognitoRecipientInput({
      visible: true,
      validationEnabled: shouldEnableSwapIncognitoRecipientValidation({
        visible: true,
        hasFromToken: true,
        hasToToken: true,
        providerSupportsRecipient: true,
        networkId: validation.networkId,
        isAddressInfoReady: validation.isRecipientValidationReady,
      }),
      networkId: validation.networkId,
      validationScopeKey: validation.validationScopeKey,
      accountId: getSwapRecipientValidationAccountId({
        accountId: validation.accountInfo?.account?.id,
        accountAddress: validation.accountInfo?.account?.addressDetail?.address,
        recipientAddress: validation.address,
      }),
      accountInfo: validation.accountInfo,
      address: mockRecipient.address,
      swapToAnotherAccountSwitchOn: mockSettings.swapToAnotherAccountSwitchOn,
    });
    return { validation, execution, input };
  });
}

describe('useSwapAddressInfo recipient validation context', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetDeriveType.mockReset().mockResolvedValue('default');
    setupRecipientValidation();
    mockSettings = { swapToAnotherAccountSwitchOn: false };
    mockRecipient = {};
    mockTargetNetwork = TARGET_NETWORK;
    mockFromToken = {
      networkId: SOURCE_NETWORK,
      isNative: false,
      contractAddress: '0xfrom',
    };
    mockHasToToken = true;
    mockToTokenContract = '0xusdc';
    mockSelectorNetwork = {};
    mockSwapTab = ESwapTabSwitchType.SWAP;
    mockProToken = undefined;
    Object.assign(platformEnv, { isNative: false });
    swapProFeatureConfig.enabled = false;
    mockAccounts = {
      0: buildActiveAccount('source'),
      1: buildActiveAccount('recipient-slot', false),
    };
    mockGetNetworkAccount.mockResolvedValue(
      buildNetworkAccount('target', 'target-address'),
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    Object.assign(platformEnv, { isNative: false });
    swapProFeatureConfig.enabled = false;
  });

  describe('TWAP funding', () => {
    const target = {
      networkId: 'evm--1',
      accountId: 'order-account',
      address: '0xAbCd',
    };
    const order = {
      networkId: target.networkId,
      accountId: target.accountId,
      userAddress: target.address,
    };
    const funding = {
      accountKey: 'wallet|index|',
      indexedAccountId: 'index',
      twapTarget: target,
    };
    const params = {
      stockFunding: funding,
      importToToken: {
        networkId: target.networkId,
        contractAddress: '0xusdc',
        symbol: 'USDC',
        decimals: 6,
      },
    };
    const wrapper = ({ children }: PropsWithChildren) =>
      createElement(
        SwapTwapFundingContext.Provider,
        { value: params },
        children,
      );
    const resolved = (
      id: string,
      address: string,
      networkId = target.networkId,
    ) => {
      const account = buildNetworkAccount(id, address);
      account.addressDetail.networkId = networkId;
      account.indexedAccountId = 'index';
      return account;
    };

    beforeEach(() => {
      mockTargetNetwork = target.networkId;
      mockAccounts[0].indexedAccount = {
        id: 'index',
      } as IAccountSelectorActiveAccountInfo['indexedAccount'];
      mockGetNetworkAccount.mockImplementation(async ({ accountId }) =>
        accountId === target.accountId
          ? resolved(target.accountId, '0xabcd')
          : buildNetworkAccount('preferred', '0xdead'),
      );
    });

    it.each([SOURCE_NETWORK, target.networkId])(
      'uses the saved account after a derivation change on %s',
      async (networkId) => {
        mockAccounts[0] = {
          ...mockAccounts[0],
          network: { ...mockAccounts[0].network!, id: networkId },
          account: resolved('preferred', '0xdead', networkId),
        };
        const { result, rerender } = renderHook(() =>
          useSwapAddressInfo(ESwapDirectionType.FROM, { twapOrder: order }),
        );
        expect(result.current.address).toBeUndefined();
        await act(async () => {});
        expect(result.current.accountInfo?.account?.id).toBe(target.accountId);
        expect(result.current.address).toBe('0xabcd');

        mockAccounts[0] = {
          ...mockAccounts[0],
          indexedAccount: { ...mockAccounts[0].indexedAccount!, id: 'other' },
        };
        rerender();
        expect(result.current.address).toBeUndefined();
        await act(async () => {});
        expect(result.current.accountInfo?.account).toBeUndefined();
        expect(result.current.isAddressInfoReady).toBe(false);
      },
    );

    it('requires the exact selected account for non-indexed orders', async () => {
      mockAccounts[0] = buildActiveAccount('other');
      mockGetNetworkAccount.mockResolvedValue({
        ...resolved(target.accountId, target.address),
        indexedAccountId: undefined,
      });
      const { result, rerender } = renderHook(() =>
        useSwapAddressInfo(ESwapDirectionType.FROM, { twapOrder: order }),
      );
      await act(async () => {});
      expect(result.current.address).toBeUndefined();
      mockAccounts[0] = buildActiveAccount(target.accountId);
      rerender();
      await act(async () => {});
      expect(result.current.address).toBe(target.address);
    });

    it('resolves the selected account on the order network for a recovered order', async () => {
      mockGetNetworkAccount.mockResolvedValue(
        resolved(target.accountId, target.address),
      );
      const { result } = renderHook(() =>
        useSwapAddressInfo(ESwapDirectionType.FROM, {
          twapOrder: { ...order, accountId: undefined },
        }),
      );
      expect(result.current.address).toBeUndefined();
      await act(async () => {});
      expect(mockGetNetworkAccount).toHaveBeenCalledWith(
        expect.objectContaining({
          indexedAccountId: 'index',
          networkId: target.networkId,
        }),
      );
      expect(result.current.address).toBe(target.address);
      expect(result.current.accountInfo?.account?.id).toBe(target.accountId);
    });

    it.each([SOURCE_NETWORK, target.networkId])(
      'pins To to the order owner from %s',
      async (networkId) => {
        mockAccounts[0] = {
          ...mockAccounts[0],
          network: { ...mockAccounts[0].network!, id: networkId },
        };
        const { result } = renderHook(
          () => useSwapAddressInfo(ESwapDirectionType.TO),
          { wrapper },
        );
        await act(async () => {});
        expect(result.current.address).toBe('0xabcd');
        expect(result.current.accountInfo?.account?.id).toBe(target.accountId);
        expect(mockGetNetworkAccount).toHaveBeenCalledWith(
          expect.objectContaining({
            networkId: target.networkId,
            accountId: target.accountId,
            indexedAccountId: undefined,
          }),
        );
      },
    );

    it.each([
      ['order-account', '0xdead', target.networkId],
      ['other', '0xabcd', target.networkId],
      ['order-account', '0xabcd', SOURCE_NETWORK],
    ])(
      'withholds a mismatched To account %s / %s / %s',
      async (id, address, networkId) => {
        mockGetNetworkAccount.mockResolvedValue(
          resolved(id, address, networkId),
        );
        const { result } = renderHook(
          () => useSwapAddressInfo(ESwapDirectionType.TO),
          { wrapper },
        );
        await act(async () => {});
        expect(result.current.address).toBeUndefined();
        expect(result.current.accountInfo?.account).toBeUndefined();
        expect(result.current.isAddressInfoReady).toBe(false);
      },
    );

    it('drops an in-flight account lookup after the selected wallet changes', async () => {
      let finish: (account: INetworkAccount) => void = () => {};
      mockGetNetworkAccount.mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      const { result, rerender } = renderHook(
        () => useSwapAddressInfo(ESwapDirectionType.TO),
        { wrapper },
      );
      await act(async () => {});
      mockAccounts[0] = buildActiveAccount('other', true, target.networkId);
      rerender();
      await act(async () => {
        finish(resolved(target.accountId, target.address));
      });
      expect(result.current.address).toBeUndefined();
      expect(result.current.isAddressInfoReady).toBe(false);
    });

    it('does not reuse the pin for a newly selected wallet', async () => {
      const { result, rerender } = renderHook(
        () => useSwapAddressInfo(ESwapDirectionType.TO),
        { wrapper },
      );
      await act(async () => {});
      mockAccounts[0] = buildActiveAccount('other', true, target.networkId);
      rerender();
      await act(async () => {});
      expect(result.current.address).toBeUndefined();
      expect(result.current.isAddressInfoReady).toBe(false);
    });

    it('pins From to the TWAP order owner for direct wraps, but not for ERC-20 swaps', async () => {
      const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
      mockToTokenContract = wethAddress;
      mockFromToken = {
        networkId: target.networkId,
        isNative: true,
        contractAddress: '',
      };
      mockAccounts[0] = {
        ...mockAccounts[0],
        network: { ...mockAccounts[0].network!, id: target.networkId },
        account: resolved('preferred', '0xdead', target.networkId),
      };
      const wethWrapper = ({ children }: PropsWithChildren) =>
        createElement(
          SwapTwapFundingContext.Provider,
          {
            value: {
              ...params,
              importToToken: {
                networkId: target.networkId,
                contractAddress: wethAddress,
                symbol: 'WETH',
                decimals: 18,
              },
            },
          },
          children,
        );

      const { result, rerender } = renderHook(
        () => useSwapAddressInfo(ESwapDirectionType.FROM),
        { wrapper: wethWrapper },
      );
      await act(async () => {});
      expect(result.current.address).toBe('0xabcd');
      expect(result.current.accountInfo?.account?.id).toBe(target.accountId);

      mockFromToken = {
        networkId: target.networkId,
        isNative: false,
        contractAddress: '0xusdc',
      };
      rerender();
      await act(async () => {});
      expect(result.current.address).toBe('0xdead');
      expect(result.current.accountInfo?.account?.id).toBe('preferred');
    });
  });

  it('uses the selected wallet primary address for XMR despite a saved custom recipient', async () => {
    const primaryAddress = `4${'aB'.repeat(47)}`;
    mockTargetNetwork = 'xmr--0';
    mockSettings = { swapToAnotherAccountSwitchOn: true };
    mockRecipient = {
      address: `4${'Cd'.repeat(47)}`,
      networkId: mockTargetNetwork,
    };
    mockGetNetworkAccount.mockResolvedValue(
      buildNetworkAccount('xmr-account', primaryAddress),
    );

    const { result } = renderAddressContexts();

    await waitFor(() => {
      expect(result.current.execution).toEqual(
        expect.objectContaining({
          address: primaryAddress,
          networkId: mockTargetNetwork,
          accountInfo: expect.objectContaining({
            account: expect.objectContaining({ id: 'xmr-account' }),
          }),
        }),
      );
    });
    expect(mockGetNetworkAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'source',
        networkId: mockTargetNetwork,
      }),
    );
  });

  it.each(['settled', 'pending'] as const)(
    'resolves the newly created XMR address after a %s lookup without changing the selected source account',
    async (initialLookup) => {
      const walletId = 'hd--wallet';
      const indexedAccountId = 'hd--wallet--0';
      mockTargetNetwork = 'xmr--0';
      mockAccounts[0] = {
        ...mockAccounts[0],
        wallet: { id: walletId } as IAccountSelectorActiveAccountInfo['wallet'],
        indexedAccount: {
          id: indexedAccountId,
        } as IAccountSelectorActiveAccountInfo['indexedAccount'],
      };
      let resolveInitialLookup: (() => void) | undefined;
      if (initialLookup === 'pending') {
        mockGetNetworkAccount.mockReturnValueOnce(
          new Promise((resolve) => {
            resolveInitialLookup = () => resolve(undefined);
          }),
        );
      } else {
        mockGetNetworkAccount.mockResolvedValue(undefined);
      }
      const { result } = renderAddressContexts();
      if (initialLookup === 'settled') {
        await waitFor(() =>
          expect(result.current.execution.isAddressInfoReady).toBe(true),
        );
      }
      await waitFor(() =>
        expect(mockGetNetworkAccount).toHaveBeenCalledTimes(1),
      );
      expect(result.current.execution.address).toBeUndefined();

      const address = `4${'aB'.repeat(47)}`;
      const created = {
        ...buildNetworkAccount('created-xmr', address),
        indexedAccountId,
        impl: 'xmr',
      };
      mockGetNetworkAccount.mockResolvedValue(created);
      act(() => {
        appEventBus.emit(EAppEventBusNames.AddDBAccountsToWallet, {
          walletId,
          accounts: [{ ...created, indexedAccountId: 'hd--wallet--1' }],
        });
      });
      expect(mockGetNetworkAccount).toHaveBeenCalledTimes(1);

      act(() => {
        appEventBus.emit(EAppEventBusNames.AddDBAccountsToWallet, {
          walletId,
          accounts: [created],
        });
      });
      await waitFor(() => {
        expect(result.current.execution.address).toBe(address);
        expect(result.current.validation.address).toBe(address);
      });
      expect(mockGetNetworkAccount).toHaveBeenCalledTimes(2);
      await act(async () => resolveInitialLookup?.());
      expect(result.current.execution.address).toBe(address);
    },
  );

  it('resolves an address created on another network without changing the selected source account', async () => {
    // "Enable trading on {network}" creates the address while the selected
    // account, and so every input of the lookup, stays the same (OK-69130).
    const walletId = 'hd--wallet';
    const indexedAccountId = 'hd--wallet--0';
    mockAccounts[0] = {
      ...mockAccounts[0],
      wallet: { id: walletId } as IAccountSelectorActiveAccountInfo['wallet'],
      indexedAccount: {
        id: indexedAccountId,
      } as IAccountSelectorActiveAccountInfo['indexedAccount'],
    };
    mockGetNetworkAccount.mockResolvedValue(undefined);
    const { result } = renderAddressContexts();
    await waitFor(() =>
      expect(result.current.execution.isAddressInfoReady).toBe(true),
    );
    expect(mockGetNetworkAccount).toHaveBeenCalledTimes(1);
    expect(result.current.execution.address).toBeUndefined();

    const created = {
      ...buildNetworkAccount('created-tron', 'created-tron-address'),
      indexedAccountId,
      impl: 'tron',
    };
    mockGetNetworkAccount.mockResolvedValue(created);
    // Another account of the wallet, another wallet and another chain family
    // do not concern this lookup.
    act(() => {
      appEventBus.emit(EAppEventBusNames.AddDBAccountsToWallet, {
        walletId,
        accounts: [{ ...created, indexedAccountId: 'hd--wallet--1' }],
      });
      appEventBus.emit(EAppEventBusNames.AddDBAccountsToWallet, {
        walletId: 'hd--other',
        accounts: [created],
      });
      appEventBus.emit(EAppEventBusNames.AddDBAccountsToWallet, {
        walletId,
        accounts: [{ ...created, impl: 'sol' }],
      });
    });
    expect(mockGetNetworkAccount).toHaveBeenCalledTimes(1);

    act(() => {
      appEventBus.emit(EAppEventBusNames.AddDBAccountsToWallet, {
        walletId,
        accounts: [created],
      });
    });
    await waitFor(() => {
      expect(result.current.execution.address).toBe('created-tron-address');
      expect(result.current.validation.address).toBe('created-tron-address');
    });
    expect(mockGetNetworkAccount).toHaveBeenCalledTimes(2);
  });

  it('marks the receive side as entered by the user only while "send to another address" is on', () => {
    const { result, rerender } = renderHook(
      ({ type }: { type: ESwapDirectionType }) => useSwapAddressInfo(type),
      { initialProps: { type: ESwapDirectionType.TO } },
    );
    expect(result.current.usesCustomRecipient).toBe(false);

    mockSettings = { swapToAnotherAccountSwitchOn: true };
    rerender({ type: ESwapDirectionType.TO });
    // No recipient is saved for the target network yet: the address is empty
    // and the wallet must not be asked to create one.
    expect(result.current.address).toBeUndefined();
    expect(result.current.usesCustomRecipient).toBe(true);

    rerender({ type: ESwapDirectionType.FROM });
    expect(result.current.usesCustomRecipient).toBe(false);
  });

  it('preserves the prior custom recipient on native LIMIT when the active account network remains compatible', () => {
    Object.assign(platformEnv, { isNative: true });
    swapProFeatureConfig.enabled = true;
    mockSwapTab = ESwapTabSwitchType.LIMIT;
    mockProToken = { networkId: 'sol--101' };
    mockSettings = { swapToAnotherAccountSwitchOn: true };
    mockRecipient = { address: 'synthetic-evm-recipient', networkId: 'evm--1' };
    mockAccounts[1] = buildActiveAccount('native-recipient-slot');

    const { result } = renderHook(() =>
      useSwapAddressInfo(ESwapDirectionType.TO),
    );
    expect(result.current.networkId).toBe('sol--101');
    expect(result.current.address).toBe('synthetic-evm-recipient');
  });

  it('preserves the prior TO slot fallback on native LIMIT when the custom recipient is incompatible', async () => {
    Object.assign(platformEnv, { isNative: true });
    swapProFeatureConfig.enabled = true;
    mockSwapTab = ESwapTabSwitchType.LIMIT;
    mockProToken = { networkId: 'sol--101' };
    mockSettings = { swapToAnotherAccountSwitchOn: true };
    mockRecipient = {
      address: 'synthetic-tron-recipient',
      networkId: 'tron--0x2b6653dc',
    };
    mockAccounts[1] = buildActiveAccount('native-recipient-slot');
    mockGetNetworkAccount.mockResolvedValue(
      buildNetworkAccount(
        'native-target-slot',
        'synthetic-target-slot-address',
      ),
    );

    const { result } = renderHook(() =>
      useSwapAddressInfo(ESwapDirectionType.TO),
    );
    await waitFor(() => {
      expect(result.current.address).toBe('synthetic-target-slot-address');
    });
    expect(result.current.networkId).toBe('sol--101');
  });

  it('preserves the prior custom recipient on native LIMIT without a selected Pro token', () => {
    Object.assign(platformEnv, { isNative: true });
    swapProFeatureConfig.enabled = true;
    mockSwapTab = ESwapTabSwitchType.LIMIT;
    mockProToken = undefined;
    mockSettings = { swapToAnotherAccountSwitchOn: true };
    mockRecipient = { address: 'synthetic-evm-recipient', networkId: 'evm--1' };
    mockAccounts[1] = buildActiveAccount('native-recipient-slot');

    const { result } = renderHook(() =>
      useSwapAddressInfo(ESwapDirectionType.TO),
    );
    expect(result.current.address).toBe('synthetic-evm-recipient');
    expect(result.current.networkId).toBe(SOURCE_NETWORK);
  });

  it('does not use an all-network account as a compatible custom recipient network on native LIMIT', () => {
    Object.assign(platformEnv, { isNative: true });
    swapProFeatureConfig.enabled = true;
    mockSwapTab = ESwapTabSwitchType.LIMIT;
    mockProToken = undefined;
    mockSettings = { swapToAnotherAccountSwitchOn: true };
    mockRecipient = { address: 'synthetic-evm-recipient', networkId: 'evm--1' };
    mockAccounts[1] = {
      ...buildActiveAccount('native-all-network-slot'),
      network: {
        id: 'onekeyall--0',
      } as IAccountSelectorActiveAccountInfo['network'],
    };

    const { result } = renderHook(() =>
      useSwapAddressInfo(ESwapDirectionType.TO),
    );
    expect(result.current.address).toBe('native-all-network-slot-address');
    expect(result.current.address).not.toBe('synthetic-evm-recipient');
  });

  it('does not expose a previous network account when returning to the active account network', async () => {
    const otherNetwork = 'evm--1';
    const recipientAddress = '0xsynthetic-recipient';
    const observed: Array<{ address?: string; accountId?: string }> = [];
    mockSettings = { swapToAnotherAccountSwitchOn: true };
    mockRecipient = { address: recipientAddress, networkId: otherNetwork };
    mockAccounts[1] = {
      ...buildActiveAccount('active-owner'),
      account: buildNetworkAccount('active-owner', recipientAddress),
    };
    mockTargetNetwork = otherNetwork;
    mockGetNetworkAccount.mockResolvedValue(
      buildNetworkAccount('other-network-account', recipientAddress),
    );
    const { result, rerender } = renderHook(() => {
      const info = useSwapAddressInfo(ESwapDirectionType.TO);
      observed.push({
        address: info.address,
        accountId: info.accountInfo?.account?.id,
      });
      return info;
    });
    await waitFor(() => {
      expect(result.current.accountInfo?.account?.id).toBe(
        'other-network-account',
      );
    });

    observed.length = 0;
    mockTargetNetwork = SOURCE_NETWORK;
    rerender();

    expect(observed.length).toBeGreaterThan(0);
    expect(observed).toEqual(
      observed.map(() => ({
        address: recipientAddress,
        accountId: 'active-owner',
      })),
    );
    expect(result.current.networkId).toBe(SOURCE_NETWORK);
  });

  it('does not expose a previous network account for an incompatible recipient when returning to the active network', async () => {
    const otherNetwork = 'evm--1';
    const observed: Array<{ address?: string; accountId?: string }> = [];
    mockSettings = { swapToAnotherAccountSwitchOn: true };
    mockRecipient = {
      address: 'synthetic-sol-recipient',
      networkId: 'sol--101',
    };
    mockAccounts[1] = buildActiveAccount('active-owner');
    mockTargetNetwork = otherNetwork;
    mockGetNetworkAccount.mockResolvedValue(
      buildNetworkAccount('other-network-account', 'other-network-address'),
    );
    const { result, rerender } = renderHook(() => {
      const info = useSwapAddressInfo(ESwapDirectionType.TO);
      observed.push({
        address: info.address,
        accountId: info.accountInfo?.account?.id,
      });
      return info;
    });
    await waitFor(() => {
      expect(result.current.accountInfo?.account?.id).toBe(
        'other-network-account',
      );
    });
    expect(result.current.address).toBeUndefined();

    observed.length = 0;
    mockTargetNetwork = SOURCE_NETWORK;
    rerender();

    expect(observed.length).toBeGreaterThan(0);
    expect(observed).toEqual(
      observed.map(() => ({ address: undefined, accountId: 'active-owner' })),
    );
    expect(result.current.networkId).toBe(SOURCE_NETWORK);
  });

  it('does not expose the previous network account for the same confirmed recipient while the new network resolves', async () => {
    const networkA = 'evm--1';
    const networkB = 'evm--10';
    const recipientAddress = '0xsynthetic-recipient';
    let resolveA: (account: INetworkAccount) => void = () => {
      throw new OneKeyLocalError('Network A resolver was not initialized');
    };
    let resolveB: (account: INetworkAccount) => void = () => {
      throw new OneKeyLocalError('Network B resolver was not initialized');
    };
    const requestA = new Promise<INetworkAccount>((resolve) => {
      resolveA = resolve;
    });
    const requestB = new Promise<INetworkAccount>((resolve) => {
      resolveB = resolve;
    });
    mockGetNetworkAccount.mockImplementation(({ networkId }) =>
      networkId === networkA ? requestA : requestB,
    );
    mockSettings = { swapToAnotherAccountSwitchOn: true };
    mockRecipient = { address: recipientAddress, networkId: networkA };
    mockAccounts[1] = buildActiveAccount('network-race-owner');
    mockTargetNetwork = networkA;
    const { result, rerender } = renderHook(() =>
      useSwapAddressInfo(ESwapDirectionType.TO),
    );
    await waitFor(() => {
      expect(mockGetNetworkAccount).toHaveBeenCalledWith(
        expect.objectContaining({ networkId: networkA }),
      );
    });
    await act(async () => {
      resolveA(buildNetworkAccount('network-a-account', recipientAddress));
      await requestA;
    });
    await waitFor(() => {
      expect(result.current.accountInfo?.account?.id).toBe('network-a-account');
    });

    mockTargetNetwork = networkB;
    rerender();
    try {
      expect(result.current.address).toBe(recipientAddress);
      expect(result.current.accountInfo?.account?.id).toBeUndefined();
    } finally {
      await act(async () => {
        resolveB(buildNetworkAccount('network-b-account', recipientAddress));
        await requestB;
      });
    }
    await waitFor(() => {
      expect(result.current.accountInfo?.account?.id).toBe('network-b-account');
    });
    expect(result.current.address).toBe(recipientAddress);
  });

  it('ignores an old recipient account lookup after the selected account changes', async () => {
    const targetNetwork = 'evm--1';
    const recipientAddress = '0xsynthetic-account-switch';
    let resolveOld: (account: INetworkAccount) => void = () => {
      throw new OneKeyLocalError('Old account resolver was not initialized');
    };
    let resolveNew: (account: INetworkAccount) => void = () => {
      throw new OneKeyLocalError('New account resolver was not initialized');
    };
    const oldRequest = new Promise<INetworkAccount>((resolve) => {
      resolveOld = resolve;
    });
    const newRequest = new Promise<INetworkAccount>((resolve) => {
      resolveNew = resolve;
    });
    mockGetNetworkAccount.mockImplementation(({ accountId }) =>
      accountId === 'old-recipient-owner' ? oldRequest : newRequest,
    );
    mockSettings = { swapToAnotherAccountSwitchOn: true };
    mockRecipient = { address: recipientAddress, networkId: targetNetwork };
    mockAccounts[1] = buildActiveAccount('old-recipient-owner');
    mockTargetNetwork = targetNetwork;
    const { result, rerender } = renderHook(() =>
      useSwapAddressInfo(ESwapDirectionType.TO),
    );
    await waitFor(() => {
      expect(mockGetNetworkAccount).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: 'old-recipient-owner' }),
      );
    });
    mockAccounts[1] = buildActiveAccount('new-recipient-owner');
    rerender();
    await waitFor(() => {
      expect(mockGetNetworkAccount).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: 'new-recipient-owner' }),
      );
    });
    await act(async () => {
      resolveOld(buildNetworkAccount('old-target-account', recipientAddress));
      await oldRequest;
    });
    try {
      expect(result.current.address).toBe(recipientAddress);
      expect(result.current.accountInfo?.account?.id).toBeUndefined();
    } finally {
      await act(async () => {
        resolveNew(buildNetworkAccount('new-target-account', recipientAddress));
        await newRequest;
      });
    }
    await waitFor(() => {
      expect(result.current.accountInfo?.account?.id).toBe(
        'new-target-account',
      );
    });
  });

  it.each(['pending', 'resolved'] as const)(
    'does not use a saved Solana recipient for an EVM target while account resolution is %s',
    async (resolution) => {
      const savedNetwork = 'sol--101';
      const savedRecipient = 'synthetic-sol-recipient';
      const nextNetwork = 'evm--1';
      let resolveNetworkAccount: (account: INetworkAccount) => void = () => {
        throw new OneKeyLocalError(
          'Network account resolver was not initialized',
        );
      };
      const pendingNetworkAccount = new Promise<INetworkAccount>((resolve) => {
        resolveNetworkAccount = resolve;
      });
      mockGetNetworkAccount.mockReturnValue(pendingNetworkAccount);
      mockSettings = { swapToAnotherAccountSwitchOn: true };
      mockRecipient = { address: savedRecipient, networkId: savedNetwork };
      mockAccounts[0] = buildActiveAccount(`source-${resolution}`);
      mockAccounts[1] = {
        ...buildActiveAccount(`recipient-slot-${resolution}`),
        network: {
          id: savedNetwork,
        } as IAccountSelectorActiveAccountInfo['network'],
      };
      mockTargetNetwork = savedNetwork;
      const { result, rerender } = renderAddressContexts();
      expect(result.current.execution.address).toBe(savedRecipient);

      mockTargetNetwork = nextNetwork;
      rerender();
      await waitFor(() => {
        expect(mockGetNetworkAccount).toHaveBeenCalledWith(
          expect.objectContaining({ networkId: nextNetwork }),
        );
      });
      const completeLookup = async () => {
        await act(async () => {
          resolveNetworkAccount(
            buildNetworkAccount('target-recipient-slot', 'other-evm-address'),
          );
          await pendingNetworkAccount;
        });
      };
      try {
        if (resolution === 'resolved') await completeLookup();
        expect(result.current.execution.address).toBeUndefined();
        expect(mockRecipient).toEqual({
          address: savedRecipient,
          networkId: savedNetwork,
        });
        mockTargetNetwork = savedNetwork;
        rerender();
        expect(result.current.execution.address).toBe(savedRecipient);
        if (resolution === 'resolved') {
          await waitFor(() => {
            expect(result.current.validation.isAddressInfoReady).toBe(true);
          });
        }
      } finally {
        if (resolution === 'pending') await completeLookup();
      }
    },
  );

  it('uses the execution token network by default while allowing selector-scoped lookups', async () => {
    const tokenNetwork = 'evm--1';
    const selectorNetwork = 'sol--101';
    mockTargetNetwork = tokenNetwork;
    mockSelectorNetwork = { networkId: selectorNetwork };
    mockGetNetworkAccount.mockImplementation(async ({ networkId }) =>
      buildNetworkAccount(`account-${networkId}`, `address-${networkId}`),
    );
    const { result } = renderHook(() => ({
      execution: useSwapAddressInfo(ESwapDirectionType.TO),
      selector: useSwapAddressInfo(ESwapDirectionType.TO, {
        networkScope: 'selector',
      }),
    }));

    await waitFor(() => {
      expect(result.current.execution.isAddressInfoReady).toBe(true);
      expect(result.current.selector.isAddressInfoReady).toBe(true);
    });
    expect(result.current.execution.networkId).toBe(tokenNetwork);
    expect(result.current.execution.address).toBe(`address-${tokenNetwork}`);
    expect(result.current.selector.networkId).toBe(selectorNetwork);
    expect(result.current.selector.address).toBe(`address-${selectorNetwork}`);
  });

  it.each([
    ['address', { networkId: 'sol--101' }],
    ['network', { address: 'synthetic-sol-recipient' }],
    ['address and network', {}],
  ] as const)(
    'does not fall back to a recipient slot address when the saved %s is missing',
    async (_missing, recipient) => {
      mockSettings = { swapToAnotherAccountSwitchOn: true };
      mockRecipient = recipient;
      mockAccounts[1] = buildActiveAccount(`incomplete-${_missing}`);
      mockTargetNetwork = 'evm--1';
      mockGetNetworkAccount.mockResolvedValue(
        buildNetworkAccount('recipient-target', 'other-evm-address'),
      );

      const { result } = renderAddressContexts();
      expect(result.current.execution.address).toBeUndefined();
      await waitFor(() => {
        expect(result.current.execution.isAddressInfoReady).toBe(true);
      });
      expect(result.current.execution.address).toBeUndefined();
      expect(mockRecipient).toEqual(recipient);
    },
  );

  it('does not use a saved recipient or selector network while the destination token is unavailable', async () => {
    const savedNetwork = 'sol--101';
    const savedRecipient = 'synthetic-sol-recipient';
    mockSettings = { swapToAnotherAccountSwitchOn: true };
    mockRecipient = { address: savedRecipient, networkId: savedNetwork };
    mockAccounts[1] = {
      ...buildActiveAccount('recipient-slot-no-token'),
      network: {
        id: savedNetwork,
      } as IAccountSelectorActiveAccountInfo['network'],
    };
    mockSelectorNetwork = { networkId: savedNetwork };
    mockHasToToken = false;
    const { result, rerender } = renderAddressContexts();
    expect(result.current.execution.address).toBeUndefined();
    expect(result.current.execution.networkId).toBeUndefined();
    expect(result.current.execution.isAddressInfoReady).toBe(false);
    expect(mockRecipient).toEqual({
      address: savedRecipient,
      networkId: savedNetwork,
    });

    mockTargetNetwork = savedNetwork;
    mockHasToToken = true;
    rerender();
    expect(result.current.execution.address).toBe(savedRecipient);
    await waitFor(() => {
      expect(result.current.validation.isAddressInfoReady).toBe(true);
    });
  });

  it('keeps validation ready on the source account when publishing a custom recipient', async () => {
    const { result, rerender } = renderAddressContexts();
    await waitFor(() => {
      expect(result.current.validation.isAddressInfoReady).toBe(true);
    });
    expect(result.current.validation.accountInfo?.account?.id).toBe('target');

    mockSettings = { swapToAnotherAccountSwitchOn: true };
    mockRecipient = {
      address: 'external-recipient',
      networkId: TARGET_NETWORK,
    };
    rerender();

    expect(result.current.execution.address).toBe('external-recipient');
    expect(result.current.validation.address).toBe('target-address');
    expect(result.current.validation.accountInfo?.account?.id).toBe('target');
    expect(result.current.validation.isAddressInfoReady).toBe(true);
    expect(mockGetNetworkAccount).toHaveBeenCalledTimes(1);
  });

  it('invalidates the validation context when the source account actually changes', async () => {
    const { result, rerender } = renderAddressContexts();
    await waitFor(() => {
      expect(result.current.validation.isAddressInfoReady).toBe(true);
    });
    mockAccounts[0] = buildActiveAccount('new-source');
    mockGetNetworkAccount.mockResolvedValue(
      buildNetworkAccount('new-target', 'new-target-address'),
    );
    rerender();

    expect(result.current.validation.isAddressInfoReady).toBe(false);
    await waitFor(() => {
      expect(result.current.validation.accountInfo?.account?.id).toBe(
        'new-target',
      );
      expect(result.current.validation.isAddressInfoReady).toBe(true);
    });
  });

  it('invalidates the validation context when the destination network actually changes', async () => {
    const { result, rerender } = renderAddressContexts();
    await waitFor(() => {
      expect(result.current.validation.isAddressInfoReady).toBe(true);
    });
    mockTargetNetwork = 'evm--1';
    mockGetNetworkAccount.mockResolvedValue(
      buildNetworkAccount('ethereum-target', 'ethereum-address'),
    );
    rerender();

    expect(result.current.validation.isAddressInfoReady).toBe(false);
    await waitFor(() => {
      expect(result.current.validation.networkId).toBe('evm--1');
      expect(result.current.validation.accountInfo?.account?.id).toBe(
        'ethereum-target',
      );
      expect(result.current.validation.isAddressInfoReady).toBe(true);
    });
  });

  it('validates an external recipient after the derive retry fails without making execution ready', async () => {
    jest.useFakeTimers();
    mockGetDeriveType.mockRejectedValue(new Error('derive lookup failed'));
    const { result } = renderRecipientValidation();
    const scope = result.current.validation.validationScopeKey;
    act(() => result.current.input.onInputChange('external-recipient'));

    await act(async () => jest.advanceTimersByTimeAsync(499));
    expect(result.current.validation.isRecipientValidationReady).toBe(false);
    expect(mockQueryAddress).not.toHaveBeenCalled();

    await act(async () => jest.advanceTimersByTimeAsync(1));
    expect(mockGetDeriveType).toHaveBeenCalledTimes(2);
    expect(result.current.validation.isRecipientValidationReady).toBe(true);
    expect(result.current.validation.isAddressInfoReady).toBe(false);
    expect(result.current.execution.isAddressInfoReady).toBe(false);

    await act(async () => jest.advanceTimersByTimeAsync(300));
    expect(mockQueryAddress).toHaveBeenCalledWith(
      expect.objectContaining({
        address: 'external-recipient',
        networkId: TARGET_NETWORK,
        accountId: undefined,
        enableAddressInteractionStatus: true,
        enableAllowListValidation: true,
      }),
    );
    expect(mockRecipient.address).toBe('external-recipient');
    expect(result.current.execution.address).toBe('external-recipient');
    expect(result.current.validation.validationScopeKey).toBe(scope);
    expect(
      shouldBlockSwapActionForIncognitoRecipientInput({
        visible: true,
        inputText: result.current.input.inputText,
        queryResult: result.current.input.queryResult,
        loading: result.current.input.loading,
        validationEnabled: result.current.input.enabled,
        isConnectWalletAction: false,
      }),
    ).toBe(false);
    await act(async () => jest.advanceTimersByTimeAsync(1500));
    expect(mockQueryAddress).toHaveBeenCalledTimes(1);
  });

  it('waits for the retry to resolve the sender before checking an external recipient', async () => {
    jest.useFakeTimers();
    mockGetDeriveType
      .mockRejectedValueOnce(new Error('derive lookup failed'))
      .mockResolvedValue('default');
    const { result } = renderRecipientValidation();
    act(() => result.current.input.onInputChange('external-recipient'));
    await act(async () => jest.advanceTimersByTimeAsync(499));
    expect(mockQueryAddress).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTimeAsync(1));
    expect(result.current.validation.isAddressInfoReady).toBe(true);
    await act(async () => jest.advanceTimersByTimeAsync(300));
    expect(mockQueryAddress).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'target' }),
    );
    expect(result.current.validation.isAddressInfoReady).toBe(true);
    expect(mockQueryAddress).toHaveBeenCalledTimes(1);
  });

  it('starts a fresh pending context after switching away from a failed source', async () => {
    jest.useFakeTimers();
    mockGetDeriveType.mockRejectedValue(new Error('derive lookup failed'));
    const { result, rerender } = renderAddressContexts();
    await act(async () => jest.advanceTimersByTimeAsync(500));
    expect(result.current.validation.isRecipientValidationReady).toBe(true);
    const scope = result.current.validation.validationScopeKey;

    let completeLookup: ((value: IAccountDeriveTypes) => void) | undefined;
    mockGetDeriveType.mockImplementation(
      () =>
        new Promise((resolve) => {
          completeLookup = resolve;
        }),
    );
    mockAccounts[0] = buildActiveAccount('new-source');
    rerender();
    expect(result.current.validation.validationScopeKey).not.toBe(scope);
    expect(result.current.validation.isRecipientValidationReady).toBe(false);
    await act(async () => completeLookup?.('default'));
    expect(result.current.validation.isRecipientValidationReady).toBe(true);
    expect(result.current.validation.isAddressInfoReady).toBe(true);
  });

  it('ignores a failed lookup from a source that has already been replaced', async () => {
    jest.useFakeTimers();
    let rejectOldLookup: ((reason: Error) => void) | undefined;
    mockGetDeriveType.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectOldLookup = reject;
        }),
    );
    const { result, rerender } = renderAddressContexts();
    mockAccounts[0] = buildActiveAccount('new-source');
    rerender();
    await act(async () => jest.advanceTimersByTimeAsync(0));
    expect(result.current.validation.isAddressInfoReady).toBe(true);
    const scope = result.current.validation.validationScopeKey;

    mockGetDeriveType.mockRejectedValue(new Error('old lookup failed'));
    await act(async () => {
      rejectOldLookup?.(new Error('old lookup failed'));
      await jest.advanceTimersByTimeAsync(500);
    });
    expect(result.current.validation.validationScopeKey).toBe(scope);
    expect(result.current.validation.isAddressInfoReady).toBe(true);
    expect(result.current.validation.isRecipientValidationReady).toBe(true);
  });
});

describe('useSwapAddressInfo Wallet Home BTC source', () => {
  const btcNetwork = 'btc--0';
  const source = {
    walletId: 'hd-wallet',
    indexedAccountId: 'hd-wallet--0',
    accountId: 'btc-BIP84-account',
    deriveType: 'BIP84',
    networkId: btcNetwork,
  } satisfies NonNullable<ISwapInitParams['importFromAccount']>;
  const preferredAccountId = 'btc-BIP86-account';

  function buildBtcAccount(
    accountId: string,
  ): IAccountSelectorActiveAccountInfo {
    const isImportedSource = accountId === source.accountId;
    const deriveType = isImportedSource ? source.deriveType : 'BIP86';
    const template = isImportedSource ? `m/84'/0'/0'` : `m/86'/0'/0'`;

    return {
      ...buildActiveAccount(accountId, true, btcNetwork),
      wallet: {
        id: source.walletId,
        name: 'Test wallet',
        type: 'hd',
        walletNo: 1,
        backuped: true,
        nextIds: {},
        accounts: [],
      },
      indexedAccount: {
        id: source.indexedAccountId,
        idHash: '',
        index: 0,
        name: 'Test account',
        walletId: source.walletId,
      },
      dbAccount: {
        id: accountId,
        address: `${accountId}-address`,
        pub: '',
        coinType: '0',
        impl: 'btc',
        name: 'Test account',
        path: template,
        type: undefined,
      },
      deriveType,
      deriveInfo: {
        namePrefix: '',
        template,
        coinType: '0',
        addressEncoding: isImportedSource
          ? EAddressEncodings.P2WPKH
          : EAddressEncodings.P2TR,
      },
    };
  }

  function FormSourceWrapper({ children }: PropsWithChildren) {
    const value = useSwapFormSourceAccountState(source);
    return createElement(
      SwapFormSourceAccountContext.Provider,
      { value },
      children,
    );
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockSwapTab = ESwapTabSwitchType.SWAP;
    mockSettings = { swapToAnotherAccountSwitchOn: false };
    mockHasToToken = true;
    mockTargetNetwork = btcNetwork;
    mockFromToken = { networkId: btcNetwork, isNative: true };
    mockAccounts = { 0: buildBtcAccount(preferredAccountId) };
    mockSelectorNetwork = {};
    mockBuildActiveAccount.mockReset();
  });

  it('exposes only the imported address, database account and encoding when the read settles', async () => {
    const matched = buildBtcAccount(source.accountId);
    let finishLookup:
      | ((result: { activeAccount: IAccountSelectorActiveAccountInfo }) => void)
      | undefined;
    mockBuildActiveAccount.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishLookup = resolve;
        }),
    );
    const { result, rerender } = renderHook(
      () => useSwapAddressInfo(ESwapDirectionType.FROM),
      { wrapper: FormSourceWrapper },
    );
    expect(result.current.isImportedSourceAccountUnresolved).toBe(true);
    expect(result.current.address).toBeUndefined();
    expect(result.current.accountInfo?.account).toBeUndefined();
    expect(result.current.accountInfo?.dbAccount).toBeUndefined();
    expect(mockBuildActiveAccount).toHaveBeenCalledWith({
      sceneName: EAccountSelectorSceneName.swap,
      selectedAccount: {
        walletId: source.walletId,
        indexedAccountId: source.indexedAccountId,
        networkId: btcNetwork,
        deriveType: source.deriveType,
        othersWalletAccountId: undefined,
        focusedWallet: source.walletId,
      },
    });

    await act(async () => finishLookup?.({ activeAccount: matched }));

    expect(result.current.isAddressInfoReady).toBe(true);
    expect(result.current.isImportedSourceAccountUnresolved).toBe(false);
    expect(result.current.deriveType).toBe(source.deriveType);
    expect(result.current.address).toBe(
      matched.account?.addressDetail?.address,
    );
    expect(result.current.accountInfo).toBe(matched);
    expect(result.current.accountInfo?.deriveInfo?.addressEncoding).toBe(
      EAddressEncodings.P2WPKH,
    );
    expect(result.current.accountInfo?.dbAccount?.id).toBe(source.accountId);

    // Selector's network sync can replace the preferred account independently.
    mockAccounts[0] = buildBtcAccount('another BTC preferred account');
    rerender();
    expect(result.current.accountInfo).toBe(matched);
    expect(mockBuildActiveAccount).toHaveBeenCalledTimes(1);
    expect(mockGetNetworkAccount).not.toHaveBeenCalled();
    expect(mockGetDeriveType).not.toHaveBeenCalled();
  });

  it('rejects a mismatched source account without falling back to the preferred address', async () => {
    mockBuildActiveAccount.mockResolvedValue({
      activeAccount: {
        ...buildBtcAccount(preferredAccountId),
        deriveType: source.deriveType,
      },
    });
    const { result } = renderHook(
      () => useSwapAddressInfo(ESwapDirectionType.FROM),
      { wrapper: FormSourceWrapper },
    );

    await waitFor(() =>
      expect(result.current.isRecipientValidationReady).toBe(true),
    );

    expect(result.current.isAddressInfoReady).toBe(false);
    expect(result.current.isImportedSourceAccountUnresolved).toBe(true);
    expect(result.current.address).toBeUndefined();
    expect(result.current.activeAccount?.account).toBeUndefined();
    expect(mockGetNetworkAccount).not.toHaveBeenCalled();
  });

  it('switches the form to the explicitly selected address type and hides the old pay account while resolving', async () => {
    const firstAccount = buildBtcAccount(source.accountId);
    const nextAccount = buildBtcAccount(preferredAccountId);
    const networkAccount = nextAccount.account;
    if (!networkAccount) {
      throw new OneKeyLocalError('Expected a BTC test account');
    }
    const selectedAccount: INetworkAccount = {
      ...networkAccount,
      indexedAccountId: source.indexedAccountId,
      addressDetail: { ...networkAccount.addressDetail, networkId: btcNetwork },
    };
    let finishLookup:
      | ((result: { activeAccount: IAccountSelectorActiveAccountInfo }) => void)
      | undefined;
    mockBuildActiveAccount
      .mockResolvedValueOnce({ activeAccount: firstAccount })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishLookup = resolve;
          }),
      );
    const { result } = renderHook(
      () => ({
        formSource: useContext(SwapFormSourceAccountContext),
        pay: useSwapAddressInfo(ESwapDirectionType.FROM),
      }),
      { wrapper: FormSourceWrapper },
    );
    await waitFor(() =>
      expect(result.current.pay.accountInfo).toBe(firstAccount),
    );
    act(() => {
      expect(
        result.current.formSource?.selectAddressType({
          account: { ...selectedAccount, indexedAccountId: 'another-index' },
          deriveType: 'BIP86',
        }),
      ).toBe(false);
      expect(
        result.current.formSource?.selectAddressType({
          account: selectedAccount,
          deriveType: 'BIP86',
        }),
      ).toBe(true);
    });

    expect(result.current.formSource?.account.deriveType).toBe('BIP86');
    expect(result.current.pay.isImportedSourceAccountUnresolved).toBe(true);
    expect(result.current.pay.accountInfo?.account).toBeUndefined();
    expect(result.current.pay.address).toBeUndefined();

    await act(async () => finishLookup?.({ activeAccount: nextAccount }));
    expect(result.current.pay.isImportedSourceAccountUnresolved).toBe(false);
    expect(result.current.pay.accountInfo?.account?.id).toBe(
      preferredAccountId,
    );
    expect(result.current.pay.deriveType).toBe('BIP86');
    expect(mockGetDeriveType).not.toHaveBeenCalled();
  });

  it('ignores the imported lookup result after the selected indexed account changes', async () => {
    let finishLookup:
      | ((result: { activeAccount: IAccountSelectorActiveAccountInfo }) => void)
      | undefined;
    mockBuildActiveAccount.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishLookup = resolve;
        }),
    );
    const { result, rerender } = renderHook(
      () => useSwapAddressInfo(ESwapDirectionType.FROM),
      { wrapper: FormSourceWrapper },
    );
    const otherAccount = buildBtcAccount('btc-account-2');
    if (!otherAccount.indexedAccount) {
      throw new OneKeyLocalError('Expected a BTC test account');
    }
    mockAccounts[0] = {
      ...otherAccount,
      indexedAccount: { ...otherAccount.indexedAccount, id: 'hd-wallet--1' },
    };
    rerender();
    await act(async () =>
      finishLookup?.({ activeAccount: buildBtcAccount(source.accountId) }),
    );

    expect(result.current.accountInfo?.account?.id).toBe('btc-account-2');
    expect(result.current.address).toBe(
      otherAccount.account?.addressDetail?.address,
    );
    expect(result.current.isImportedSourceAccountUnresolved).toBeUndefined();
  });

  it('keeps the ordinary lookup for the recipient, a different wallet, and another source network', () => {
    const { result: receive } = renderHook(
      () => useSwapAddressInfo(ESwapDirectionType.TO),
      { wrapper: FormSourceWrapper },
    );
    expect(receive.current.accountInfo?.account?.id).toBe(preferredAccountId);

    const preferred = buildBtcAccount(preferredAccountId);
    if (!preferred.wallet) {
      throw new OneKeyLocalError('Expected the BTC test wallet');
    }
    mockAccounts[0] = {
      ...preferred,
      wallet: { ...preferred.wallet, id: 'other-wallet' },
    };
    const { result: otherWallet } = renderHook(
      () => useSwapAddressInfo(ESwapDirectionType.FROM),
      { wrapper: FormSourceWrapper },
    );
    expect(otherWallet.current.accountInfo?.account?.id).toBe(
      preferredAccountId,
    );

    mockFromToken = { networkId: SOURCE_NETWORK, isNative: true };
    mockAccounts[0] = {
      ...preferred,
      ...buildActiveAccount('other-network-source'),
      wallet: preferred.wallet,
      indexedAccount: preferred.indexedAccount,
    };
    const { result: otherNetwork } = renderHook(
      () => useSwapAddressInfo(ESwapDirectionType.FROM),
      { wrapper: FormSourceWrapper },
    );
    expect(otherNetwork.current.accountInfo?.account?.id).toBe(
      'other-network-source',
    );
    expect(mockBuildActiveAccount).not.toHaveBeenCalled();
  });
});

describe('useSwapAddressInfo cross-surface indexedAccount stability (OK-68861)', () => {
  function buildIndexedActiveAccount({
    accountId,
    address = `${accountId}-address`,
    deriveType = 'default',
    indexedAccountId = 'hd-wallet--0',
    networkId,
    walletId = 'hd-wallet',
  }: {
    accountId: string;
    address?: string;
    deriveType?: IAccountDeriveTypes;
    indexedAccountId?: string;
    networkId: string;
    walletId?: string;
  }): IAccountSelectorActiveAccountInfo {
    return {
      ...buildActiveAccount(accountId, true, networkId),
      account: buildNetworkAccount(accountId, address),
      wallet: {
        id: walletId,
        name: 'HD Wallet',
        type: 'hd',
        walletNo: 1,
        backuped: true,
        nextIds: {},
        accounts: [],
      },
      indexedAccount: {
        id: indexedAccountId,
        idHash: '',
        index: 0,
        name: 'Account #1',
        walletId,
      },
      dbAccount: {
        id: accountId,
        address,
        pub: '',
        coinType: '60',
        impl: 'evm',
        name: 'Account #1',
        path: `m/44'/60'/0'/0/0`,
        type: undefined,
      },
      deriveType,
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    setupRecipientValidation();
    mockAccounts = {
      0: buildActiveAccount('source'),
      1: buildActiveAccount('recipient-slot', false),
    };
    mockSwapTab = ESwapTabSwitchType.SWAP;
    mockSettings = { swapToAnotherAccountSwitchOn: false };
    mockRecipient = {};
    mockSelectorNetwork = {};
    mockGetDeriveType.mockReset().mockResolvedValue('default');
  });

  describe('TWAP order history', () => {
    const xmr = `4${'a'.repeat(94)}`;
    const evm = `0x${'a1'.repeat(20)}`;
    beforeEach(() => {
      mockOrderSelection = {};
      mockBuildActiveAccount.mockReset();
      mockGetNetworkAccount.mockReset();
    });

    function selectXmr(indexedAccountId: string) {
      mockOrderSelection = { indexedAccountId, networkId: 'xmr--0' };
      mockFromToken = { networkId: 'xmr--0', isNative: true };
      mockAccounts[0] = buildIndexedActiveAccount({
        accountId: 'monero',
        address: xmr,
        indexedAccountId,
        networkId: mockFromToken.networkId,
      });
    }

    function evmAccount(indexedAccountId?: string) {
      const account = buildNetworkAccount('eth', evm);
      account.addressDetail.networkId = 'evm--1';
      account.impl = 'evm';
      account.indexedAccountId = indexedAccountId;
      return account;
    }

    it('reads the selected index on EVM without changing the ordinary XMR payer', async () => {
      selectXmr('hd-wallet--0');
      mockGetNetworkAccount.mockResolvedValue(evmAccount('hd-wallet--0'));
      const { result } = renderHook(() => ({
        payer: useSwapAddressInfo(ESwapDirectionType.FROM),
        history: useSwapTwapOrders({ watchForNewOrders: false }),
      }));
      await act(async () => {});
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
      expect(mockGetNetworkAccount).toHaveBeenCalledWith(
        expect.objectContaining({
          indexedAccountId: 'hd-wallet--0',
          networkId: 'evm--1',
        }),
      );
      expect(result.current.payer.address).toBe(xmr);
      expect(result.current.payer.accountInfo?.account?.id).toBe('monero');
    });

    it('retries a failed EVM lookup without changing the XMR payer or selection', async () => {
      selectXmr('hd-wallet--0');
      const retry = Promise.withResolvers<INetworkAccount>();
      mockGetNetworkAccount
        .mockRejectedValueOnce(new Error('temporary failure'))
        .mockReturnValueOnce(retry.promise);
      const { result } = renderHook(() => ({
        payer: useSwapAddressInfo(ESwapDirectionType.FROM),
        history: useSwapTwapOrders(),
      }));
      await act(async () => {});
      expect(result.current.history.loading).toBe(false);
      expect(result.current.history.onRetry).toBeDefined();
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      await act(async () => {
        await result.current.history.refreshOrders();
      });
      expect(result.current.history.loading).toBe(true);
      expect(result.current.history.selectedId).toBe('hd-wallet--0');
      expect(mockGetNetworkAccount).toHaveBeenCalledTimes(2);
      expect(mockGetNetworkAccount).toHaveBeenLastCalledWith(
        expect.objectContaining({
          indexedAccountId: 'hd-wallet--0',
          networkId: 'evm--1',
        }),
      );
      await act(async () => retry.resolve(evmAccount('hd-wallet--0')));
      expect(result.current.payer.address).toBe(xmr);
      expect(result.current.history.onRetry).toBeUndefined();
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
    });

    it('keeps loading when the previous standalone account was filtered out', async () => {
      mockAccounts[0] = {
        ...buildActiveAccount('monero', true, 'xmr--0'),
        account: { ...buildNetworkAccount('monero', xmr), impl: 'xmr' },
      };
      mockOrderSelection = { othersWalletAccountId: 'monero' };
      const { result, rerender } = renderHook(() => useSwapTwapOrders());
      expect(result.current.loading).toBe(false);
      expect(result.current.onRetry).toBeUndefined();
      mockOrderSelection = { othersWalletAccountId: 'eth' };
      rerender();
      expect(result.current.loading).toBe(true);
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      mockAccounts[0] = { ...buildActiveAccount('eth'), account: evmAccount() };
      rerender();
      expect(result.current.loading).toBe(true);
      await act(async () => {});
      expect(result.current.loading).toBe(false);
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
    });

    it.each([
      new LocalDBRecordNotFoundError('record not found: Account demo-evm'),
      {
        className: 'LocalDBRecordNotFoundError',
        message: 'record not found: Account demo-evm',
      },
      new OneKeyLocalError('Account not found'),
      {
        className: 'OneKeyLocalError',
        message: 'indexedAccounts not found: hd-wallet--0',
      },
    ])(
      'settles an underived EVM account without retrying (%p)',
      async (error) => {
        selectXmr('hd-wallet--0');
        mockGetNetworkAccount.mockRejectedValueOnce(error);
        const { result } = renderHook(() => useSwapTwapOrders());
        await act(async () => {});
        expect(result.current.loading).toBe(false);
        expect(result.current.onRetry).toBeUndefined();
        expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      },
    );

    it('does not treat a missing wallet record as an underived account', async () => {
      selectXmr('hd-wallet--0');
      mockGetNetworkAccount.mockRejectedValueOnce(
        new LocalDBRecordNotFoundError('record not found: Wallet hd-wallet'),
      );
      const { result } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(result.current.onRetry).toBeDefined();
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
    });

    it('discards a delayed retry after another account becomes active', async () => {
      selectXmr('hd-wallet--0');
      const retry = Promise.withResolvers<INetworkAccount>();
      const next = evmAccount('hd-wallet--1');
      next.addressDetail.address = `0x${'b2'.repeat(20)}`;
      mockGetNetworkAccount
        .mockRejectedValueOnce(new Error('offline'))
        .mockReturnValueOnce(retry.promise)
        .mockResolvedValueOnce(next);
      const { result, rerender } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      await act(async () => {
        result.current.onRetry?.();
      });
      selectXmr('hd-wallet--1');
      rerender();
      await act(async () => {});
      await act(async () => retry.resolve(evmAccount('hd-wallet--0')));
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: next.addressDetail.address }],
      ]);
      expect(result.current.loading).toBe(false);
      expect(result.current.onRetry).toBeUndefined();
    });

    it('polls a transient lookup again but never polls an underived owner', async () => {
      jest.useFakeTimers();
      try {
        selectXmr('hd-wallet--0');
        mockGetNetworkAccount
          .mockRejectedValueOnce(new Error('Account not found'))
          .mockRejectedValueOnce(new OneKeyLocalError('Account not found'));
        const { result } = renderHook(() => useSwapTwapOrders());
        await act(async () => {});
        expect(result.current.onRetry).toBeDefined();
        await act(async () => jest.advanceTimersByTimeAsync(60_000));
        expect(result.current.onRetry).toBeUndefined();
        await act(async () => jest.advanceTimersByTimeAsync(60_000));
        expect(mockGetNetworkAccount).toHaveBeenCalledTimes(2);
        expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('keeps trade missing-account handling separate from TWAP failures on the same network', async () => {
      selectXmr('hd-wallet--0');
      mockFromToken = { networkId: 'evm--1', isNative: true };
      mockGetNetworkAccount.mockRejectedValue(new Error('temporary failure'));
      const { result } = renderHook(() => ({
        payer: useSwapAddressInfo(ESwapDirectionType.FROM),
        history: useSwapTwapOrders(),
      }));
      await act(async () => {});
      expect(result.current.payer.isAddressInfoReady).toBe(true);
      expect(result.current.payer.address).toBeUndefined();
      expect(result.current.history.onRetry).toBeDefined();
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
    });

    it('starts a fresh lookup on A to B to A and ignores the first failure', async () => {
      selectXmr('hd-wallet--0');
      const first = Promise.withResolvers<INetworkAccount>();
      const second = Promise.withResolvers<INetworkAccount>();
      mockGetNetworkAccount
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise)
        .mockResolvedValueOnce(evmAccount('hd-wallet--0'));
      const { result, rerender } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      selectXmr('hd-wallet--1');
      await act(async () => rerender());
      selectXmr('hd-wallet--0');
      await act(async () => rerender());
      await act(async () => {
        first.reject(new Error('late failure'));
        second.resolve(evmAccount('hd-wallet--1'));
      });
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
      expect(result.current.loading).toBe(false);
      expect(result.current.onRetry).toBeUndefined();
    });

    it('ignores a late EVM lookup after switching to an index without an EVM account', async () => {
      selectXmr('hd-wallet--0');
      const old = Promise.withResolvers<INetworkAccount>();
      mockGetNetworkAccount
        .mockReturnValueOnce(old.promise)
        .mockResolvedValue(undefined);
      const { result, rerender } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(result.current.loading).toBe(true);
      selectXmr('hd-wallet--1');
      rerender();
      await act(async () => old.resolve(evmAccount('hd-wallet--0')));
      expect(result.current.loading).toBe(false);
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
    });

    it('does not read the previous wallet while the active account catches up', async () => {
      selectXmr('hd-wallet--0');
      mockOrderSelection.indexedAccountId = 'hd-wallet--1';
      mockGetNetworkAccount.mockResolvedValue(evmAccount('hd-wallet--0'));
      const { result } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      expect(result.current.loading).toBe(true);
    });

    it('waits for the selected network before looking up the sibling EVM owner', async () => {
      const index = 'hd-wallet--0';
      selectXmr(index);
      const current = mockAccounts[0];
      const previous = evmAccount(index);
      previous.addressDetail.address = `0x${'b2'.repeat(20)}`;
      mockAccounts[0] = {
        ...buildIndexedActiveAccount({
          accountId: previous.id,
          networkId: 'evm--1',
          deriveType: 'ledgerLegacy',
        }),
        account: previous,
      };
      mockGetNetworkAccount.mockResolvedValue(evmAccount(index));
      const { result, rerender } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(result.current.loading).toBe(true);
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      mockAccounts[0] = current;
      await act(async () => rerender());
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
    });

    it('rebuilds a missing index on retry without changing the Swap payer', async () => {
      selectXmr('hd-wallet--0');
      const activeAccount = mockAccounts[0];
      mockAccounts[0] = { ...activeAccount, indexedAccount: undefined };
      mockBuildActiveAccount
        .mockResolvedValueOnce({ activeAccount: mockAccounts[0] })
        .mockResolvedValueOnce({ activeAccount });
      mockGetNetworkAccount.mockResolvedValue(evmAccount('hd-wallet--0'));
      const { result } = renderHook(() => ({
        payer: useSwapAddressInfo(ESwapDirectionType.FROM),
        orders: useSwapTwapOrders(),
      }));
      expect(result.current.orders.loading).toBe(true);
      await act(async () => {});
      expect(result.current.orders.loading).toBe(false);
      expect(result.current.orders.onRetry).toBeDefined();
      expect(mockGetNetworkAccount).not.toHaveBeenCalled();
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      await act(async () => result.current.orders.onRetry?.());
      expect(mockBuildActiveAccount).toHaveBeenCalledTimes(2);
      expect(mockBuildActiveAccount).toHaveBeenLastCalledWith({
        selectedAccount: mockOrderSelection,
        sceneName: EAccountSelectorSceneName.swap,
      });
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
      expect(result.current.orders.onRetry).toBeUndefined();
      expect(result.current.payer.accountInfo?.indexedAccount).toBeUndefined();
      expect(result.current.payer.address).toBe(xmr);
    });

    it('refreshes an empty standalone selector after a failed build', async () => {
      const account = evmAccount();
      mockOrderSelection = {
        othersWalletAccountId: account.id,
        networkId: 'evm--1',
      };
      mockAccounts[0] = {
        ...buildActiveAccount('empty'),
        account: undefined,
        network: undefined,
      };
      mockBuildActiveAccount
        .mockRejectedValueOnce(new Error('temporary RPC failure'))
        .mockResolvedValueOnce({
          activeAccount: {
            ...buildActiveAccount(account.id, true, 'evm--1'),
            account,
          },
        });
      const { result } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(result.current.onRetry).toBeDefined();
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      await act(async () => {
        await result.current.refreshOrders();
      });
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
    });

    it('retries when only the watch account DB record survived a wallet read failure', async () => {
      const account = evmAccount();
      account.networks = ['evm--1'];
      mockOrderSelection = {
        othersWalletAccountId: account.id,
        networkId: 'xmr--0',
      };
      const partial = {
        ...buildActiveAccount(account.id, true, 'xmr--0'),
        account: undefined,
        dbAccount: account,
        isOthersWallet: false,
      };
      mockAccounts[0] = partial;
      mockBuildActiveAccount
        .mockResolvedValueOnce({ activeAccount: partial })
        .mockResolvedValueOnce({
          activeAccount: { ...partial, isOthersWallet: true },
        });
      mockGetNetworkAccount.mockResolvedValue(account);
      const { result } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(result.current.onRetry).toBeDefined();
      expect(mockGetNetworkAccount).not.toHaveBeenCalled();
      await act(async () => result.current.onRetry?.());
      expect(mockBuildActiveAccount).toHaveBeenCalledTimes(2);
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
    });

    it('polls a failed selector rebuild and rejects an unrelated wallet', async () => {
      jest.useFakeTimers();
      try {
        selectXmr('hd-wallet--0');
        const activeAccount = mockAccounts[0];
        mockOrderSelection = { ...mockOrderSelection, walletId: 'hd-wallet' };
        mockAccounts[0] = {
          ...activeAccount,
          wallet: undefined,
          indexedAccount: undefined,
        };
        mockBuildActiveAccount
          .mockResolvedValueOnce({
            activeAccount: { ...activeAccount, wallet: undefined },
          })
          .mockResolvedValueOnce({ activeAccount });
        mockGetNetworkAccount.mockResolvedValue(evmAccount('hd-wallet--0'));
        const { result } = renderHook(() => useSwapTwapOrders());
        await act(async () => {});
        expect(result.current.onRetry).toBeDefined();
        expect(mockGetNetworkAccount).not.toHaveBeenCalled();
        await act(async () => jest.advanceTimersByTimeAsync(60_000));
        expect(mockBuildActiveAccount).toHaveBeenCalledTimes(2);
        expect(mockRefreshTwapOrders.mock.calls).toEqual([
          [{ userAddress: evm }],
        ]);
      } finally {
        jest.useRealTimers();
      }
    });

    it('ignores a late selector rebuild after A to B to A', async () => {
      selectXmr('hd-wallet--0');
      const activeAccount = mockAccounts[0];
      const empty = {
        ...activeAccount,
        wallet: undefined,
        indexedAccount: undefined,
      };
      mockAccounts[0] = empty;
      const first = Promise.withResolvers<{
        activeAccount: IAccountSelectorActiveAccountInfo;
      }>();
      mockBuildActiveAccount
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce({ activeAccount: empty });
      const { result, rerender } = renderHook(() => useSwapTwapOrders());
      expect(result.current.loading).toBe(true);
      mockOrderSelection = { indexedAccountId: 'hd-wallet--1' };
      mockAccounts[0] = activeAccount;
      rerender();
      expect(result.current.loading).toBe(true);
      expect(result.current.onRetry).toBeUndefined();
      selectXmr('hd-wallet--0');
      mockAccounts[0] = empty;
      await act(async () => rerender());
      await act(async () => first.resolve({ activeAccount }));
      expect(mockBuildActiveAccount).toHaveBeenCalledTimes(2);
      expect(mockGetNetworkAccount).not.toHaveBeenCalled();
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      expect(result.current.onRetry).toBeDefined();
    });

    it('does not retry a removed temporary wallet or read its retained DB record', async () => {
      selectXmr('hd-wallet--0');
      const empty = {
        ...mockAccounts[0],
        wallet: undefined,
        indexedAccount: undefined,
        account: undefined,
      };
      mockAccounts[0] = empty;
      mockBuildActiveAccount.mockResolvedValueOnce({
        activeAccount: empty,
        isTempWalletRemoved: true,
      });
      const { result } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(result.current.loading).toBe(false);
      expect(result.current.onRetry).toBeUndefined();
      expect(mockGetNetworkAccount).not.toHaveBeenCalled();
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
    });

    it('recovers a partial EVM selector using its selected derivation', async () => {
      const index = 'hd-wallet--0';
      mockOrderSelection = {
        indexedAccountId: index,
        networkId: 'evm--1',
        deriveType: 'ledgerLegacy',
      };
      mockAccounts[0] = {
        ...buildIndexedActiveAccount({
          accountId: 'eth',
          networkId: 'evm--1',
          deriveType: 'ledgerLegacy',
        }),
        account: undefined,
      };
      mockGetNetworkAccount
        .mockRejectedValueOnce(new Error('temporary failure'))
        .mockResolvedValueOnce(evmAccount(index));
      const { result } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(result.current.onRetry).toBeDefined();
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      await act(async () => result.current.onRetry?.());
      expect(mockGetNetworkAccount).toHaveBeenLastCalledWith(
        expect.objectContaining({
          indexedAccountId: index,
          networkId: 'evm--1',
          deriveType: 'ledgerLegacy',
        }),
      );
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
    });

    it('resolves an indexed owner if the selector could not load network metadata', async () => {
      selectXmr('hd-wallet--0');
      mockAccounts[0] = { ...mockAccounts[0], network: undefined };
      mockGetNetworkAccount.mockResolvedValue(evmAccount('hd-wallet--0'));
      const { result } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
      expect(result.current.loading).toBe(false);
    });

    it('preserves the selected EVM scope without network metadata', async () => {
      mockOrderSelection = {
        indexedAccountId: 'hd-wallet--0',
        networkId: 'evm--56',
        deriveType: 'ledgerLegacy',
      };
      mockAccounts[0] = {
        ...buildIndexedActiveAccount({
          accountId: 'eth',
          networkId: 'evm--56',
          deriveType: 'ledgerLegacy',
        }),
        network: undefined,
        account: undefined,
      };
      const owner = evmAccount('hd-wallet--0');
      owner.addressDetail.networkId = 'evm--56';
      mockGetNetworkAccount.mockResolvedValue(owner);
      renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(mockGetNetworkAccount).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: 'evm--56',
          deriveType: 'ledgerLegacy',
          indexedAccountId: 'hd-wallet--0',
        }),
      );
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
    });

    it('waits for the selected EVM derivation on the same index', async () => {
      const account = evmAccount('hd-wallet--0');
      mockOrderSelection = {
        indexedAccountId: account.indexedAccountId,
        networkId: 'evm--1',
        deriveType: 'ledgerLegacy',
      };
      mockAccounts[0] = {
        ...buildIndexedActiveAccount({
          accountId: account.id,
          networkId: 'evm--1',
        }),
        account,
      };
      const { result, rerender } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      expect(result.current.loading).toBe(true);
      expect(result.current.selectedId).toBeUndefined();
      const updatedAddress = `0x${'b2'.repeat(20)}`;
      mockAccounts[0] = {
        ...mockAccounts[0],
        deriveType: 'ledgerLegacy',
        account: {
          ...account,
          id: 'ledger',
          addressDetail: { ...account.addressDetail, address: updatedAddress },
        },
      };
      rerender();
      await act(async () => {});
      expect(result.current.selectedId).toBe(account.indexedAccountId);
      expect(result.current.selectedEvmDeriveType).toBe('ledgerLegacy');
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: updatedAddress }],
      ]);
    });

    it('only uses the selected standalone EVM account once ready', async () => {
      mockFromToken = { networkId: 'xmr--0', isNative: true };
      const account = evmAccount();
      mockOrderSelection = { othersWalletAccountId: account.id };
      account.addressDetail.networkId = SOURCE_NETWORK;
      mockAccounts[0] = { ...buildActiveAccount(account.id, false), account };
      const { result, rerender } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      expect(result.current.loading).toBe(true);
      expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
      mockAccounts[0] = { ...mockAccounts[0], ready: true };
      rerender();
      await act(async () => {});
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
      mockAccounts[0] = {
        ...buildActiveAccount('monero', true, 'xmr--0'),
        account: { ...buildNetworkAccount('monero', xmr), impl: 'xmr' },
      };
      mockOrderSelection = { othersWalletAccountId: 'monero' };
      rerender();
      await act(async () => {});
      expect(result.current.loading).toBe(false);
      expect(mockRefreshTwapOrders).toHaveBeenCalledTimes(1);
      expect(mockGetNetworkAccount).not.toHaveBeenCalled();
    });

    it('uses the selected watch account even when XMR has no compatible network account', async () => {
      mockFromToken = { networkId: 'xmr--0', isNative: true };
      const account = evmAccount();
      mockOrderSelection = { othersWalletAccountId: account.id };
      account.networks = [SOURCE_NETWORK];
      account.addressDetail.networkId = SOURCE_NETWORK;
      mockAccounts[0] = {
        ...buildActiveAccount(account.id, true, 'xmr--0'),
        account: undefined,
        dbAccount: account,
        isOthersWallet: true,
        isNetworkNotMatched: true,
      };
      mockGetNetworkAccount.mockResolvedValue(account);
      const { result } = renderHook(() => ({
        payer: useSwapAddressInfo(ESwapDirectionType.FROM),
        history: useSwapTwapOrders({ watchForNewOrders: false }),
      }));
      await act(async () => {});
      expect(result.current.payer.address).toBeUndefined();
      expect(mockGetNetworkAccount).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: account.id,
          networkId: SOURCE_NETWORK,
        }),
      );
      expect(mockRefreshTwapOrders.mock.calls).toEqual([
        [{ userAddress: evm }],
      ]);
    });
  });

  it('keeps the known direct network address ready when another Swap surface switches activeAccount across networks for the same indexedAccount', async () => {
    const homeTokenNetwork = 'sol--101';
    mockFromToken = { networkId: homeTokenNetwork, isNative: false };
    mockAccounts = {
      0: buildIndexedActiveAccount({
        accountId: 'sol-account-0',
        address: '5UCR1u65directSol',
        networkId: homeTokenNetwork,
      }),
      1: buildActiveAccount('recipient-slot', false),
    };

    let finishCrossNetworkLookup:
      | ((account: INetworkAccount) => void)
      | undefined;
    const crossNetworkLookup = new Promise<INetworkAccount>((resolve) => {
      finishCrossNetworkLookup = resolve;
    });
    mockGetNetworkAccount.mockImplementation(() => crossNetworkLookup);

    const observed: Array<{ address?: string; ready: boolean }> = [];
    const { result, rerender } = renderHook(() => {
      const info = useSwapAddressInfo(ESwapDirectionType.FROM);
      observed.push({
        address: info.address,
        ready: info.isAddressInfoReady,
      });
      return info;
    });

    expect(result.current.address).toBe('5UCR1u65directSol');
    expect(result.current.isAddressInfoReady).toBe(true);

    // SwapModal opens and syncs the shared EAccountSelectorSceneName.swap
    // slot to Ethereum while the background lookup is still pending.
    observed.length = 0;
    mockAccounts[0] = buildIndexedActiveAccount({
      accountId: 'evm-account-0',
      address: '0x99f2c7evm',
      networkId: 'evm--1',
    });
    rerender();

    expect(observed.every((entry) => entry.ready)).toBe(true);
    expect(
      observed.every((entry) => entry.address === '5UCR1u65directSol'),
    ).toBe(true);
    await waitFor(() => {
      expect(mockGetNetworkAccount).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      finishCrossNetworkLookup?.(
        buildNetworkAccount('sol-account-0', '5UCR1u65directSol'),
      );
      await crossNetworkLookup;
    });
    await waitFor(() => {
      expect(result.current.address).toBe('5UCR1u65directSol');
      expect(result.current.isAddressInfoReady).toBe(true);
    });

    // SwapModal then switches to BTC (different child accountId and deriveType)
    // and quotes; HomeTradePanel must not re-invalidate or re-query.
    observed.length = 0;
    mockAccounts[0] = buildIndexedActiveAccount({
      accountId: 'btc-bip86-0',
      address: 'bc1ptaproot',
      deriveType: 'BIP86',
      networkId: 'btc--0',
    });
    rerender();

    expect(observed.every((entry) => entry.ready)).toBe(true);
    expect(
      observed.every((entry) => entry.address === '5UCR1u65directSol'),
    ).toBe(true);
    expect(mockGetNetworkAccount).toHaveBeenCalledTimes(1);
  });

  it('does not rejoin an old BTC lookup after a new direct derivation and a modal switch', async () => {
    mockFromToken = { networkId: 'btc--0', isNative: true };
    const evm = buildIndexedActiveAccount({
      accountId: 'evm',
      networkId: 'evm--1',
    });
    mockAccounts[0] = evm;
    const old = Promise.withResolvers<INetworkAccount>();
    const current = buildNetworkAccount('taproot', 'bc1p-current');
    mockGetDeriveType.mockResolvedValueOnce('BIP84').mockResolvedValue('BIP86');
    mockGetNetworkAccount
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue(current);
    const { result, rerender } = renderHook(() =>
      useSwapAddressInfo(ESwapDirectionType.FROM),
    );
    await waitFor(() => expect(mockGetNetworkAccount).toHaveBeenCalledTimes(1));
    mockAccounts[0] = buildIndexedActiveAccount({
      accountId: 'taproot',
      address: 'bc1p-current',
      deriveType: 'BIP86',
      networkId: 'btc--0',
    });
    rerender();
    const scope = result.current.validationScopeKey;
    mockAccounts[0] = evm;
    rerender();
    expect(result.current.address).toBe('bc1p-current');
    await act(async () => {
      old.resolve(buildNetworkAccount('segwit', 'bc1q-old'));
      await old.promise;
    });
    expect(result.current.address).toBe('bc1p-current');
    expect(result.current.validationScopeKey).toBe(scope);
    expect(mockGetNetworkAccount).toHaveBeenCalledTimes(2);
  });

  it('does not reuse an in-flight lookup after changing the derivation between mounts', async () => {
    mockFromToken = { networkId: 'btc--0', isNative: true };
    mockAccounts[0] = buildIndexedActiveAccount({
      accountId: 'evm',
      networkId: 'evm--1',
    });
    const old = Promise.withResolvers<INetworkAccount>();
    mockGetDeriveType.mockResolvedValueOnce('BIP84').mockResolvedValue('BIP86');
    mockGetNetworkAccount
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue(buildNetworkAccount('taproot', 'bc1p-current'));
    const mount = () =>
      renderHook(() => useSwapAddressInfo(ESwapDirectionType.FROM));
    const first = mount();
    await waitFor(() => expect(mockGetNetworkAccount).toHaveBeenCalledTimes(1));
    first.unmount();
    appEventBus.emit(EAppEventBusNames.GlobalDeriveTypeUpdate, {
      networkImpl: 'btc',
    });
    const { result } = mount();
    await act(async () =>
      old.resolve(buildNetworkAccount('segwit', 'bc1q-old')),
    );
    await waitFor(() => expect(result.current.address).toBe('bc1p-current'));
  });

  it('retires a retained address and a pending recipient check on a target derivation change', async () => {
    jest.useFakeTimers();
    try {
      mockTargetNetwork = 'btc--0';
      mockHasToToken = true;
      mockAccounts[0] = buildIndexedActiveAccount({
        accountId: 'segwit',
        address: 'bc1q-old',
        networkId: mockTargetNetwork,
        deriveType: 'BIP84',
      });
      const check = Promise.withResolvers<IAddressQueryResult>();
      mockQueryAddress.mockReturnValueOnce(check.promise);
      const old = Promise.withResolvers<INetworkAccount>();
      const next = Promise.withResolvers<INetworkAccount>();
      mockGetDeriveType
        .mockResolvedValueOnce('BIP84')
        .mockResolvedValue('BIP86');
      mockGetNetworkAccount
        .mockReturnValueOnce(old.promise)
        .mockReturnValue(next.promise);
      const { result, rerender } = renderRecipientValidation();
      act(() => result.current.input.onInputChange('external-recipient'));
      await act(async () => jest.advanceTimersByTimeAsync(300));
      expect(mockQueryAddress).toHaveBeenCalledTimes(1);
      mockAccounts[0] = buildIndexedActiveAccount({
        accountId: 'evm',
        networkId: 'evm--1',
      });
      rerender();
      await act(async () => {
        appEventBus.emit(EAppEventBusNames.GlobalDeriveTypeUpdate, {
          networkImpl: 'evm',
        });
      });
      expect(result.current.validation.address).toBe('bc1q-old');
      expect(mockGetNetworkAccount).toHaveBeenCalledTimes(1);
      await act(async () => {
        appEventBus.emit(EAppEventBusNames.GlobalDeriveTypeUpdate, {
          networkImpl: 'btc',
        });
      });
      const pending = result.current.validation;
      await act(async () => {
        check.resolve({
          validStatus: 'valid',
          validAddress: 'external-recipient',
        });
        old.resolve(buildNetworkAccount('segwit', 'bc1q-old'));
      });
      expect(mockRecipient.address).toBeUndefined();
      expect(pending.address).toBeUndefined();
      expect(result.current.validation.isAddressInfoReady).toBe(false);
      await act(async () =>
        next.resolve(buildNetworkAccount('taproot', 'bc1p-current')),
      );
      expect(result.current.validation.address).toBe('bc1p-current');
      expect(mockGetNetworkAccount).toHaveBeenCalledTimes(2);
      await act(async () => jest.advanceTimersByTimeAsync(300));
      expect(mockQueryAddress).toHaveBeenLastCalledWith(
        expect.objectContaining({ accountId: 'taproot' }),
      );
      expect(mockRecipient.address).toBe('external-recipient');
    } finally {
      jest.useRealTimers();
    }
  });

  it('clears the retained direct address immediately when the selected indexedAccount or wallet changes', async () => {
    const homeTokenNetwork = 'sol--101';
    mockFromToken = { networkId: homeTokenNetwork, isNative: false };
    mockAccounts = {
      0: buildIndexedActiveAccount({
        accountId: 'sol-account-0',
        address: '5UCR1u65account0',
        indexedAccountId: 'hd-wallet--0',
        networkId: homeTokenNetwork,
      }),
      1: buildActiveAccount('recipient-slot', false),
    };

    let finishAccount1Lookup: ((account: INetworkAccount) => void) | undefined;
    const account1Lookup = new Promise<INetworkAccount>((resolve) => {
      finishAccount1Lookup = resolve;
    });
    mockGetNetworkAccount.mockImplementation(() => account1Lookup);

    const { result, rerender } = renderHook(() =>
      useSwapAddressInfo(ESwapDirectionType.FROM),
    );
    expect(result.current.address).toBe('5UCR1u65account0');
    expect(result.current.isAddressInfoReady).toBe(true);

    // User switches to Account #2 on another active network; Account #1's
    // retained address must not leak while Account #2 resolves.
    mockAccounts[0] = buildIndexedActiveAccount({
      accountId: 'evm-account-1',
      address: '0xaccount1',
      indexedAccountId: 'hd-wallet--1',
      networkId: 'evm--1',
    });
    rerender();

    expect(result.current.isAddressInfoReady).toBe(false);
    expect(result.current.address).toBeUndefined();
    await waitFor(() => {
      expect(mockGetNetworkAccount).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      finishAccount1Lookup?.(
        buildNetworkAccount('sol-account-1', '5UCR1u65account1'),
      );
      await account1Lookup;
    });
    await waitFor(() => {
      expect(result.current.isAddressInfoReady).toBe(true);
      expect(result.current.address).toBe('5UCR1u65account1');
    });
  });
});
