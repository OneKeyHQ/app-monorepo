import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { useRouteIsFocused as useIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EOneKeyErrorClassNames,
  type IOneKeyError,
} from '@onekeyhq/shared/src/errors/types/errorTypes';
import {
  EAppEventBusNames,
  type IAppEventBusPayload,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { parseNetworkId } from '@onekeyhq/shared/src/utils/networkIdUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { isSwapTwapOwnerAddress } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { isSwapProModeActive } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import {
  hasXmrMainnetPrimaryAddressShape,
  isXmrSwapNetwork,
} from '@onekeyhq/shared/src/utils/swapXmrUtils';
import {
  checkWrappedTokenPair,
  equalTokenNoCaseSensitive,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ESwapTabSwitchType,
  ISwapInitParams,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import { ESwapDirectionType } from '@onekeyhq/shared/types/swap/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useDebouncedCallback } from '../../../hooks/useDebounce';
import useListenTabFocusState from '../../../hooks/useListenTabFocusState';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { useAccountSelectorActions } from '../../../states/jotai/contexts/accountSelector/actions';
import {
  useSwapColdStartScopeKey,
  useSwapFromTokenAmountAtom,
  useSwapProDirectionAtom,
  useSwapProSelectTokenAtom,
  useSwapProSellToTokenAtom,
  useSwapProUseSelectBuyTokenAtom,
  useSwapProviderSupportReceiveAddressAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectTokenNetworkAtom,
  useSwapSelectedTokensColdStartContextAtom,
  useSwapStockFromAccountRefreshAtom,
  useSwapToAnotherAccountAddressAtom,
  useSwapToAnotherAccountSwitch,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '../../../states/jotai/contexts/swap';
import { isSwapOrBridgeQuoteType } from '../../../states/jotai/contexts/swap/quoteProgress';
import { ESwapDirection } from '../../Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType';
import {
  isSwapColdStartAllNetworkContextNetworkId,
  isSwapSelectedTokensColdStartContextValidForAccountNetworkSync,
  shouldPreserveSwapUserInputOnAccountSwitch,
} from '../utils/swapColdStartTokenCacheUtils';

import {
  buildSwapAddressAccountInfo,
  getSwapAddressAccountSelectorNum,
  isSwapTargetNetworkAccountAdded,
  matchesTwapFundingAccount,
  resolveSwapTargetNetworkAccount,
  resolveSwapTargetNetworkAccountOnce,
  shouldResetSwapRecipientOnAccountNetworkSync,
  shouldShowSwapRecipientAddressInfo,
  shouldUseSwapCustomRecipientAddress,
} from './useSwapAccount.utils';

import type { IAccountSelectorActiveAccountInfo } from '../../../states/jotai/contexts/accountSelector';

function isSameSwapRecipientAddress({
  address,
  targetAddress,
}: {
  address?: string;
  targetAddress?: string;
}) {
  if (!address || !targetAddress) {
    return false;
  }
  return address.toLowerCase() === targetAddress.toLowerCase();
}

export const SwapTabPrefillPendingContext = createContext(false);
export const SwapTwapFundingContext = createContext<
  ISwapInitParams | undefined
>(undefined);

type ISwapFormSourceAccount = NonNullable<ISwapInitParams['importFromAccount']>;

type ISwapFormAddressType = {
  account: INetworkAccount | undefined;
  deriveType: IAccountDeriveTypes;
};

export const SwapFormSourceAccountContext = createContext<
  | {
      account: ISwapFormSourceAccount;
      selectAddressType: (selection: ISwapFormAddressType) => boolean;
    }
  | undefined
>(undefined);

export function useSwapFormSourceAccountState(
  initialAccount?: ISwapFormSourceAccount,
) {
  const [selection, setSelection] = useState({
    initialAccount,
    account: initialAccount,
  });
  const account =
    selection.initialAccount === initialAccount
      ? selection.account
      : initialAccount;
  if (selection.initialAccount !== initialAccount) {
    setSelection({ initialAccount, account: initialAccount });
  }

  const selectAddressType = useCallback(
    ({ account: selectedAccount, deriveType }: ISwapFormAddressType) => {
      if (
        !initialAccount ||
        !selectedAccount?.id ||
        selectedAccount.indexedAccountId !== initialAccount.indexedAccountId ||
        selectedAccount.addressDetail.networkId !== initialAccount.networkId ||
        (selectedAccount.id === account?.accountId &&
          deriveType === account?.deriveType)
      ) {
        return false;
      }

      setSelection((previous) =>
        previous.initialAccount === initialAccount
          ? {
              initialAccount,
              account: {
                ...initialAccount,
                accountId: selectedAccount.id,
                deriveType,
              },
            }
          : previous,
      );
      return true;
    },
    [account?.accountId, account?.deriveType, initialAccount],
  );
  return useMemo(
    () => (account ? { account, selectAddressType } : undefined),
    [account, selectAddressType],
  );
}

export function getSwapFormSourceAccount({
  account,
  activeAccount,
  swapType,
  token,
  type,
}: {
  account?: ISwapFormSourceAccount;
  activeAccount: IAccountSelectorActiveAccountInfo;
  swapType: ESwapTabSwitchType;
  token?: ISwapToken;
  type: ESwapDirectionType;
}) {
  return account &&
    type === ESwapDirectionType.FROM &&
    isSwapOrBridgeQuoteType(swapType) &&
    token?.isNative &&
    networkUtils.isBTCMainnet(token.networkId) &&
    account.networkId === token.networkId &&
    account.walletId === activeAccount.wallet?.id &&
    account.indexedAccountId === activeAccount.indexedAccount?.id
    ? account
    : undefined;
}

/**
 * Synchronizes the selected swap account networks with the currently selected swap tokens and manages the "swap to another account" state.
 *
 * Ensures that the account network selection matches the chosen swap tokens for both "from" and "to" directions. Automatically resets the "swap to another account" switch and address if the selected network or account becomes invalid or unsupported. Triggers synchronization on relevant changes, tab focus, and modal state transitions.
 */
export function useSwapFromAccountNetworkSync(prefillPending = false) {
  const isFocused = useIsFocused();
  const isFocusedRef = useRef(isFocused);
  isFocusedRef.current = isFocused;
  const scope = useSwapColdStartScopeKey();
  const isRootSwap = scope === `store:${EJotaiContextStoreNames.swap}`;
  // Returning from Pro restores the parked pair before the prefill resolves.
  // Synchronize account networks once the final pair owns the form.
  const pauseForPrefill = isRootSwap && prefillPending;
  // The router keeps the callback registered on mount.
  const pauseForPrefillRef = useRef(pauseForPrefill);
  pauseForPrefillRef.current = pauseForPrefill;
  const isTabVisibleRef = useRef(isFocused);
  const syncAuthorityRef = useRef({ active: false, generation: 0 });
  const recipientRetryRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  if (
    !isFocused ||
    pauseForPrefill ||
    (isRootSwap && !isTabVisibleRef.current)
  ) {
    if (syncAuthorityRef.current.active) {
      syncAuthorityRef.current.generation += 1;
    }
    syncAuthorityRef.current.active = false;
  }
  const { updateSelectedAccountNetwork } = useAccountSelectorActions().current;
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [toTokenAmount] = useSwapToTokenAmountAtom();
  const { activeAccount: toActiveAccount } = useActiveAccount({
    num: 1,
  });
  const { activeAccount: fromActiveAccount } = useActiveAccount({ num: 0 });
  const [swapToAnotherAccount, setSwapToAnotherAccount] =
    useSwapToAnotherAccountAddressAtom();
  const [swapProviderSupportReceiveAddress] =
    useSwapProviderSupportReceiveAddressAtom();
  const [, setRecipientEnabled] = useSwapToAnotherAccountSwitch();
  const [toToken] = useSwapSelectToTokenAtom();
  const [selectedTokensColdStartContext] =
    useSwapSelectedTokensColdStartContextAtom();
  const shouldKeepAllNetworkDefaultAccount = Boolean(
    selectedTokensColdStartContext?.defaultTokenSeed &&
    isSwapColdStartAllNetworkContextNetworkId(
      selectedTokensColdStartContext.networkId,
    ) &&
    equalTokenNoCaseSensitive({
      token1: selectedTokensColdStartContext.defaultTokenSeed.fromToken,
      token2: fromToken,
    }) &&
    equalTokenNoCaseSensitive({
      token1: selectedTokensColdStartContext.defaultTokenSeed.toToken,
      token2: toToken,
    }),
  );
  const shouldPreserveSelectedTokensForAccountNetworkSync = useMemo(
    () =>
      shouldPreserveSwapUserInputOnAccountSwitch({
        fromTokenAmount,
        hasSelectedTokens: Boolean(fromToken || toToken),
        toTokenAmount,
      }),
    [fromToken, fromTokenAmount, toToken, toTokenAmount],
  );
  const isSelectedTokensColdStartContextValid = useMemo(() => {
    return isSwapSelectedTokensColdStartContextValidForAccountNetworkSync({
      activeAccount: fromActiveAccount,
      fromToken,
      preserveSelectedTokens: shouldPreserveSelectedTokensForAccountNetworkSync,
      selectedTokensColdStartContext,
      toToken,
    });
  }, [
    fromToken,
    fromActiveAccount,
    selectedTokensColdStartContext,
    shouldPreserveSelectedTokensForAccountNetworkSync,
    toToken,
  ]);
  const fromTokenRef = useRef<ISwapToken | undefined>(undefined);
  const toTokenRef = useRef<ISwapToken | undefined>(undefined);
  const isSelectedTokensColdStartContextValidRef = useRef(
    isSelectedTokensColdStartContextValid,
  );
  const swapProviderSupportReceiveAddressRef = useRef<boolean | undefined>(
    undefined,
  );
  const swapToAnotherAccountRef = useRef(swapToAnotherAccount);
  const swapToAccountRef = useRef(toActiveAccount);
  const swapFromAccountRef = useRef(fromActiveAccount);
  if (swapToAccountRef.current !== toActiveAccount) {
    swapToAccountRef.current = toActiveAccount;
  }
  if (swapFromAccountRef.current !== fromActiveAccount) {
    swapFromAccountRef.current = fromActiveAccount;
  }

  if (fromTokenRef.current !== fromToken) {
    fromTokenRef.current = fromToken;
  }
  if (toTokenRef.current !== toToken) {
    toTokenRef.current = toToken;
  }
  if (
    isSelectedTokensColdStartContextValidRef.current !==
    isSelectedTokensColdStartContextValid
  ) {
    isSelectedTokensColdStartContextValidRef.current =
      isSelectedTokensColdStartContextValid;
  }
  if (swapToAnotherAccountRef.current !== swapToAnotherAccount) {
    swapToAnotherAccountRef.current = swapToAnotherAccount;
  }
  if (
    swapProviderSupportReceiveAddressRef.current !==
    swapProviderSupportReceiveAddress
  ) {
    swapProviderSupportReceiveAddressRef.current =
      swapProviderSupportReceiveAddress;
  }
  const checkTokenForAccountNetworkDebounce = useDebouncedCallback(async () => {
    const { generation } = syncAuthorityRef.current;
    const fromNetworkId = fromTokenRef.current?.networkId;
    const toNetworkId = toTokenRef.current?.networkId;
    const shouldCommit = () =>
      syncAuthorityRef.current.active &&
      !pauseForPrefillRef.current &&
      syncAuthorityRef.current.generation === generation &&
      isSelectedTokensColdStartContextValidRef.current &&
      fromTokenRef.current?.networkId === fromNetworkId &&
      toTokenRef.current?.networkId === toNetworkId;
    if (!shouldCommit()) {
      return;
    }
    // All-network defaults resolve the execution account by token network.
    // Keep their aggregate account/context intact for configuration updates.
    if (fromNetworkId && !shouldKeepAllNetworkDefaultAccount) {
      await updateSelectedAccountNetwork({
        num: 0,
        networkId: fromNetworkId,
        reason: 'swapFromTokenNetworkSync',
        shouldCommit,
      });
    }
    if (!shouldCommit()) {
      return;
    }
    if (toNetworkId) {
      await updateSelectedAccountNetwork({
        num: 1,
        networkId: toNetworkId,
        reason: 'swapToTokenNetworkSync',
        shouldCommit,
      });
    }
    if (!shouldCommit()) {
      return;
    }
    if (fromTokenRef.current && toTokenRef.current) {
      if (
        shouldResetSwapRecipientOnAccountNetworkSync({
          selectedRecipientAddress: swapToAnotherAccountRef.current.address,
          selectedRecipientNetworkId:
            swapToAnotherAccountRef.current?.networkId,
          hasTargetWallet: Boolean(swapToAccountRef.current?.wallet),
          targetAccountId: swapToAccountRef.current.account?.id,
          sourceAccountId: swapFromAccountRef.current.account?.id,
          providerSupportReceiveAddress:
            swapProviderSupportReceiveAddressRef.current,
        })
      ) {
        setRecipientEnabled(false);
        setSwapToAnotherAccount((v) => ({ ...v, address: undefined }));
        // should wait account async finish
        clearTimeout(recipientRetryRef.current);
        recipientRetryRef.current = setTimeout(() => {
          recipientRetryRef.current = undefined;
          if (
            shouldCommit() &&
            toTokenRef.current?.networkId &&
            swapToAccountRef.current.network?.id &&
            toTokenRef.current?.networkId !==
              swapToAccountRef.current.network.id
          )
            void updateSelectedAccountNetwork({
              num: 1,
              networkId: toTokenRef.current?.networkId,
              reason: 'swapRecipientNetworkSync',
              shouldCommit,
            });
        }, 500);
      }
    }
  }, 100);

  const cancelNetworkSync = useCallback(() => {
    syncAuthorityRef.current.active = false;
    syncAuthorityRef.current.generation += 1;
    checkTokenForAccountNetworkDebounce.cancel();
    clearTimeout(recipientRetryRef.current);
    recipientRetryRef.current = undefined;
  }, [checkTokenForAccountNetworkDebounce]);

  useListenTabFocusState(
    ETabRoutes.Swap,
    (isFocus: boolean, isHideByModal: boolean) => {
      if (!isRootSwap) {
        return;
      }
      isTabVisibleRef.current = isFocus && !isHideByModal;
      if (!isTabVisibleRef.current || pauseForPrefillRef.current) {
        cancelNetworkSync();
      } else if (isFocusedRef.current) {
        syncAuthorityRef.current.active = true;
        void checkTokenForAccountNetworkDebounce();
      }
    },
  );

  useEffect(() => {
    if (
      !isFocused ||
      pauseForPrefill ||
      (isRootSwap && !isTabVisibleRef.current)
    ) {
      cancelNetworkSync();
      return;
    }
    syncAuthorityRef.current.active = true;
    void checkTokenForAccountNetworkDebounce();
  }, [
    cancelNetworkSync,
    checkTokenForAccountNetworkDebounce,
    isFocused,
    isRootSwap,
    pauseForPrefill,
    fromToken?.networkId,
    fromToken?.contractAddress,
    toToken?.networkId,
    toToken?.contractAddress,
    isSelectedTokensColdStartContextValid,
    shouldKeepAllNetworkDefaultAccount,
    swapProviderSupportReceiveAddress,
  ]);

  useEffect(() => cancelNetworkSync, [cancelNetworkSync]);
}

// The in-flight lookup is shared by all Swap surfaces. A surface that mounts
// after a derive change must see the same revision as existing consumers.
const deriveRevisions = new Map<string, number>();
const deriveListeners = new Set<() => void>();

// An in-flight lookup can outlive the last mounted Swap surface.
appEventBus.on(EAppEventBusNames.GlobalDeriveTypeUpdate, ({ networkImpl }) => {
  deriveRevisions.set(networkImpl, (deriveRevisions.get(networkImpl) ?? 0) + 1);
  deriveListeners.forEach((notify) => notify());
});

function subscribeDeriveType(listener: () => void) {
  deriveListeners.add(listener);
  return () => {
    deriveListeners.delete(listener);
  };
}

export function useSwapNetworkDeriveTypeRevision(networkId: string) {
  const impl = networkId ? parseNetworkId({ networkId }).impl : '';
  return useSyncExternalStore(
    subscribeDeriveType,
    () => deriveRevisions.get(impl) ?? 0,
  );
}

// The native bridge serializes local errors. Only a confirmed DB miss or
// the matching indexed lookup's empty result means no derived account.
function isMissingTwapAccount(error: unknown, indexedAccountId?: string) {
  const cause = error as IOneKeyError | undefined;
  if (cause?.className === EOneKeyErrorClassNames.LocalDBRecordNotFoundError) {
    // Both Realm and IndexedDB can reject before getNetworkAccount checks
    // its result. Missing wallet or index metadata is a different failure.
    return cause.message?.startsWith('record not found: Account ') === true;
  }
  return (
    cause?.className === EOneKeyErrorClassNames.OneKeyLocalError &&
    (cause.message === 'Account not found' ||
      (!!indexedAccountId &&
        cause.message === `indexedAccounts not found: ${indexedAccountId}`))
  );
}

// The active account's counterpart on `networkId`: same wallet and indexed
// account, the network's global derive type. useSwapAddressInfo runs this for
// a cross-network token; press handlers call it directly when they need that
// account while the hook's lookup is still pending, so the tap is not lost.
export function resolveSwapNetworkAccount({
  accountId,
  indexedAccountId,
  dbAccount,
  networkId,
  twapOrders,
}: {
  twapOrders?: { deriveType?: IAccountDeriveTypes };
  accountId?: string;
  indexedAccountId?: string;
  dbAccount?: IAccountSelectorActiveAccountInfo['dbAccount'];
  networkId: string;
}) {
  return resolveSwapTargetNetworkAccount({
    isMissingAccount: twapOrders
      ? (error) => isMissingTwapAccount(error, indexedAccountId)
      : undefined,
    getDeriveType: () =>
      twapOrders?.deriveType
        ? Promise.resolve(twapOrders.deriveType)
        : backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
            networkId,
          }),
    getNetworkAccount: (deriveType) =>
      backgroundApiProxy.serviceAccount.getNetworkAccount({
        deriveType,
        indexedAccountId,
        accountId: indexedAccountId ? undefined : accountId,
        dbAccount,
        networkId,
      }),
  });
}

type IResolvedSwapNetworkAccount = Awaited<
  ReturnType<typeof resolveSwapNetworkAccount>
> & { importedAccountInfo?: IAccountSelectorActiveAccountInfo };

async function resolveImportedSwapSourceAccount({
  walletId,
  indexedAccountId,
  networkId,
  deriveType,
  accountId,
}: NonNullable<
  ISwapInitParams['importFromAccount']
>): Promise<IResolvedSwapNetworkAccount> {
  const { activeAccount } =
    await backgroundApiProxy.serviceAccountSelector.buildActiveAccountInfoFromSelectedAccount(
      {
        selectedAccount: {
          walletId,
          indexedAccountId,
          networkId,
          deriveType,
          othersWalletAccountId: undefined,
          focusedWallet: walletId,
        },
        sceneName: EAccountSelectorSceneName.swap,
      },
    );
  if (
    activeAccount.wallet?.id !== walletId ||
    activeAccount.indexedAccount?.id !== indexedAccountId ||
    activeAccount.network?.id !== networkId ||
    activeAccount.deriveType !== deriveType ||
    activeAccount.account?.id !== accountId ||
    activeAccount.dbAccount?.id !== accountId ||
    !activeAccount.account.addressDetail?.address ||
    !activeAccount.deriveInfo?.addressEncoding
  ) {
    throw new OneKeyLocalError('Swap source account could not be resolved');
  }
  return {
    account: activeAccount.account,
    deriveType,
    importedAccountInfo: activeAccount,
  };
}

export function useSwapAddressInfo(
  type: ESwapDirectionType,
  {
    useCustomRecipientAddress = true,
    networkScope = 'trade',
    twapSelectionPending,
    twapRecoveredAccount,
    twapSelectedNetworkId,
    twapOrder,
  }: {
    twapOrder?: Pick<
      ISwapTwapLocalOrder,
      'networkId' | 'accountId' | 'userAddress'
    >;
    useCustomRecipientAddress?: boolean;
    networkScope?: 'trade' | 'selector' | 'twapOrders';
    twapSelectionPending?: boolean;
    twapRecoveredAccount?: IAccountSelectorActiveAccountInfo;
    twapSelectedNetworkId?: string;
  } = {},
) {
  const [swapToAnotherAccountSwitchOn] = useSwapToAnotherAccountSwitch();
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [currentSelectNetwork] = useSwapSelectTokenNetworkAtom();
  const selectorNetworkId =
    networkScope === 'selector' ? currentSelectNetwork?.networkId : undefined;
  const useTradeRecipientAddress =
    useCustomRecipientAddress &&
    !(
      type === ESwapDirectionType.TO &&
      isXmrSwapNetwork(selectorNetworkId ?? toToken?.networkId)
    );
  const useRecipientAccount =
    useTradeRecipientAddress && swapToAnotherAccountSwitchOn;
  const { activeAccount: selectorAccount } = useActiveAccount({
    num: getSwapAddressAccountSelectorNum({
      type,
      swapToAnotherAccountSwitchOn: useRecipientAccount,
    }),
  });
  const activeAccount =
    networkScope === 'twapOrders' && twapRecoveredAccount
      ? twapRecoveredAccount
      : selectorAccount;
  const [swapTabSwitchType] = useSwapTypeSwitchAtom();
  const [swapProDirection] = useSwapProDirectionAtom();
  const [swapProSelectToken] = useSwapProSelectTokenAtom();
  const [swapProUseSelectBuyToken] = useSwapProUseSelectBuyTokenAtom();
  const [swapProSellToToken] = useSwapProSellToTokenAtom();
  const formSourceAccount = useContext(SwapFormSourceAccountContext)?.account;
  const [targetNetworkAccountResolution, setTargetNetworkAccountResolution] =
    useState<{
      key: string;
      status: 'resolved' | 'failed';
      result?: IResolvedSwapNetworkAccount;
    }>();

  const focusSwapPro = useMemo(() => {
    return isSwapProModeActive(swapTabSwitchType, platformEnv.isNative);
  }, [swapTabSwitchType]);

  const isAllNetwork = useMemo(() => {
    return networkUtils.isAllNetwork({
      networkId: activeAccount.network?.id,
    });
  }, [activeAccount.network?.id]);

  const {
    networkId: twapOrderNetworkId,
    accountId: orderAccountId,
    userAddress: orderAddress,
  } = twapOrder ?? {};
  const twapOrders = networkScope === 'twapOrders';
  // Switching a watch/imported EVM account to an incompatible Swap network
  // leaves only its selected DB record. Never substitute another account.
  const standaloneTwapOwner =
    twapOrders &&
    activeAccount.isOthersWallet &&
    !activeAccount.indexedAccount &&
    !activeAccount.account &&
    activeAccount.dbAccount?.impl === IMPL_EVM
      ? activeAccount.dbAccount
      : undefined;
  const activeAccountId = activeAccount.account?.id ?? standaloneTwapOwner?.id;
  // The selector reads the network metadata independently from the index.
  // If that read failed, resolve the selected index on its requested network.
  const twapNetworkId =
    activeAccount.network?.id ??
    (twapOrders && activeAccount.indexedAccount?.id
      ? twapSelectedNetworkId
      : undefined);
  const tokenNetworkId = useMemo(() => {
    if (twapOrderNetworkId) return twapOrderNetworkId;
    if (standaloneTwapOwner) {
      return (
        accountUtils.getAccountCompatibleNetwork({
          account: standaloneTwapOwner,
          networkId: getNetworkIdsMap().eth,
        }) ?? ''
      );
    }
    if (networkScope === 'twapOrders') {
      // History is wallet-wide. Only indexed wallets have a sibling EVM
      // account. Keep the selected network for chain-specific EVM accounts.
      const networkId = twapNetworkId;
      if (
        activeAccount.indexedAccount?.id &&
        !networkUtils.isEvmNetwork({ networkId })
      ) {
        return getNetworkIdsMap().eth;
      }
      return networkId ?? '';
    }
    if (focusSwapPro) {
      return type === ESwapDirectionType.FROM
        ? ((swapProDirection === ESwapDirection.BUY
            ? swapProUseSelectBuyToken
            : swapProSelectToken
          )?.networkId ?? '')
        : ((swapProDirection === ESwapDirection.BUY
            ? swapProSelectToken
            : swapProSellToToken
          )?.networkId ?? '');
    }
    return type === ESwapDirectionType.FROM
      ? (selectorNetworkId ?? fromToken?.networkId ?? '')
      : (selectorNetworkId ?? toToken?.networkId ?? '');
  }, [
    networkScope,
    standaloneTwapOwner,
    twapNetworkId,
    activeAccount.indexedAccount?.id,
    focusSwapPro,
    type,
    fromToken?.networkId,
    toToken?.networkId,
    selectorNetworkId,
    twapOrderNetworkId,
    swapProDirection,
    swapProSelectToken,
    swapProUseSelectBuyToken,
    swapProSellToToken,
  ]);

  const sourceAccountOverride =
    networkScope === 'trade' && !twapOrderNetworkId
      ? getSwapFormSourceAccount({
          account: formSourceAccount,
          activeAccount,
          swapType: swapTabSwitchType,
          token: fromToken,
          type,
        })
      : undefined;
  const fundingParams = useContext(SwapTwapFundingContext);
  const funding = fundingParams?.stockFunding;
  const isTwapFundingToToken =
    networkScope === 'trade' &&
    !useRecipientAccount &&
    funding?.twapTarget?.networkId === tokenNetworkId &&
    equalTokenNoCaseSensitive({
      token1: toToken,
      token2: fundingParams?.importToToken,
    });
  const fundingTarget =
    isTwapFundingToToken &&
    (type === ESwapDirectionType.TO ||
      (type === ESwapDirectionType.FROM &&
        checkWrappedTokenPair({ fromToken, toToken })))
      ? funding.twapTarget
      : undefined;
  const twapTarget = useMemo(
    () =>
      orderAccountId && twapOrderNetworkId && orderAddress
        ? {
            accountId: orderAccountId,
            networkId: twapOrderNetworkId,
            address: orderAddress,
          }
        : fundingTarget,
    [fundingTarget, orderAccountId, orderAddress, twapOrderNetworkId],
  );
  const walletId = activeAccount.wallet?.id;
  const indexedAccountId = activeAccount.indexedAccount?.id;
  // Cross-network HD/HW lookups resolve by (walletId, indexedAccountId,
  // tokenNetworkId) and the target network's own global deriveType, so another
  // Swap surface changing activeAccount's network must not invalidate this key.
  const usesIndexedAccountLookup =
    !sourceAccountOverride && !twapTarget && Boolean(indexedAccountId);
  const preferredAccountId =
    sourceAccountOverride || usesIndexedAccountLookup
      ? undefined
      : (twapTarget?.accountId ?? activeAccountId);
  const preferredDbAccount =
    sourceAccountOverride || twapTarget ? undefined : activeAccount.dbAccount;
  const lookupDbAccount = usesIndexedAccountLookup
    ? undefined
    : preferredDbAccount;
  const preferredDbAccountRef = useRef(preferredDbAccount);
  preferredDbAccountRef.current = preferredDbAccount;
  const accountIdForScope = usesIndexedAccountLookup
    ? undefined
    : (sourceAccountOverride?.accountId ?? activeAccountId);
  // The selector can publish a ready index and DB record even if its EVM
  // account read failed. Retry that exact derivation, not the global one.
  const missingDirectTwapAccount =
    twapOrders &&
    usesIndexedAccountLookup &&
    (!activeAccount.account || !activeAccount.network?.id) &&
    twapNetworkId === tokenNetworkId;
  const twapDeriveType = missingDirectTwapAccount
    ? activeAccount.deriveType
    : undefined;
  const deriveTypeForScope = usesIndexedAccountLookup
    ? twapDeriveType
    : (sourceAccountOverride?.deriveType ?? activeAccount.deriveType);

  const shouldResolveTargetNetworkAccount = useMemo(() => {
    if (!tokenNetworkId || !activeAccount.ready || twapSelectionPending) {
      return false;
    }

    if (!indexedAccountId && !activeAccountId) {
      return false;
    }

    if (
      isAllNetwork ||
      sourceAccountOverride ||
      twapTarget ||
      standaloneTwapOwner ||
      missingDirectTwapAccount
    ) {
      return true;
    }

    return activeAccount.network?.id !== tokenNetworkId;
  }, [
    activeAccountId,
    twapSelectionPending,
    missingDirectTwapAccount,
    standaloneTwapOwner,
    activeAccount.network?.id,
    activeAccount.ready,
    indexedAccountId,
    isAllNetwork,
    sourceAccountOverride,
    tokenNetworkId,
    twapTarget,
  ]);

  const deriveRevision = useSwapNetworkDeriveTypeRevision(
    usesIndexedAccountLookup ? tokenNetworkId : '',
  );
  const accountScopeKey = useMemo(
    () =>
      [
        tokenNetworkId,
        walletId ?? '',
        indexedAccountId ?? '',
        accountIdForScope ?? '',
        deriveTypeForScope ?? '',
        ...(twapOrders ? ['twapOrders'] : []),
        ...(sourceAccountOverride ? ['imported'] : []),
        ...(twapTarget
          ? ['twap', twapTarget.accountId, twapTarget.address]
          : []),
      ].join('|'),
    [
      accountIdForScope,
      deriveTypeForScope,
      indexedAccountId,
      sourceAccountOverride,
      tokenNetworkId,
      twapOrders,
      twapTarget,
      walletId,
    ],
  );
  const lastDirectTargetAccountRef = useRef<{
    key: string;
    revision: number;
    result: Omit<IResolvedSwapNetworkAccount, 'deriveType'> & {
      deriveType?: IAccountDeriveTypes;
    };
  }>(undefined);
  const previousDirect = lastDirectTargetAccountRef.current;
  if (
    !sourceAccountOverride &&
    !twapTarget &&
    !isAllNetwork &&
    tokenNetworkId &&
    activeAccount.network?.id === tokenNetworkId
  ) {
    const { account, deriveType } = activeAccount;
    if (!activeAccount.ready || !account) {
      lastDirectTargetAccountRef.current = undefined;
    } else {
      // A derive event can arrive before the selector has switched accounts.
      // Do not stamp the previous address with the new revision.
      const sameAddress =
        previousDirect?.key === accountScopeKey &&
        previousDirect.result.account?.id === account.id &&
        previousDirect.result.deriveType === deriveType;
      lastDirectTargetAccountRef.current = {
        key: accountScopeKey,
        revision: sameAddress ? previousDirect.revision : deriveRevision,
        result: { account, deriveType },
      };
    }
  } else if (previousDirect?.key !== accountScopeKey) {
    lastDirectTargetAccountRef.current = undefined;
  }
  const direct = lastDirectTargetAccountRef.current;
  const retainedTarget =
    direct?.revision === deriveRevision ? direct.result : undefined;
  // Keep a same-chain derivation change distinct even before the global
  // notification arrives. An unrelated selector network never enters this key.
  const lookupScopeKey = usesIndexedAccountLookup
    ? `${accountScopeKey}|${deriveRevision}`
    : accountScopeKey;
  const validationScopeKey =
    usesIndexedAccountLookup && retainedTarget
      ? [
          lookupScopeKey,
          retainedTarget.account?.id,
          retainedTarget.deriveType,
        ].join('|')
      : lookupScopeKey;
  const targetNetworkAccountResolveKey =
    shouldResolveTargetNetworkAccount && tokenNetworkId
      ? lookupScopeKey
      : undefined;
  const [stockFromAccountRefresh] = useSwapStockFromAccountRefreshAtom();
  const retryRevision =
    (type === ESwapDirectionType.FROM || !useRecipientAccount) &&
    networkScope === 'trade' &&
    targetNetworkAccountResolveKey &&
    stockFromAccountRefresh?.scopeKey === targetNetworkAccountResolveKey
      ? stockFromAccountRefresh.revision
      : undefined;
  // Creating an address or retrying a failed owner lookup leaves the
  // selection unchanged. Refresh only the corresponding target scope.
  const [lookupRefresh, setLookupRefresh] = useState<{
    key: string;
    revision: number;
  }>();
  const lookupRevision =
    lookupRefresh?.key === targetNetworkAccountResolveKey
      ? lookupRefresh?.revision
      : undefined;
  const refreshLookup = useCallback(() => {
    if (!targetNetworkAccountResolveKey) return;
    setLookupRefresh((previous) => ({
      key: targetNetworkAccountResolveKey,
      revision: (previous?.revision ?? 0) + 1,
    }));
  }, [targetNetworkAccountResolveKey]);
  useEffect(() => {
    if (!targetNetworkAccountResolveKey) return;
    const onAccountsAdded = (
      event: IAppEventBusPayload[EAppEventBusNames.AddDBAccountsToWallet],
    ) => {
      if (
        isSwapTargetNetworkAccountAdded({
          event,
          walletId,
          indexedAccountId,
          networkId: tokenNetworkId,
        })
      ) {
        refreshLookup();
      }
    };
    appEventBus.on(EAppEventBusNames.AddDBAccountsToWallet, onAccountsAdded);
    return () => {
      appEventBus.off(EAppEventBusNames.AddDBAccountsToWallet, onAccountsAdded);
    };
  }, [
    indexedAccountId,
    refreshLookup,
    targetNetworkAccountResolveKey,
    tokenNetworkId,
    walletId,
  ]);

  const directTargetAccountFallback =
    !twapOrders &&
    targetNetworkAccountResolveKey &&
    retryRevision === undefined &&
    lookupRevision === undefined &&
    retainedTarget
      ? {
          key: targetNetworkAccountResolveKey,
          status: 'resolved' as const,
          result: retainedTarget,
        }
      : undefined;
  const effectiveTargetNetworkAccountResolution =
    targetNetworkAccountResolution?.key === targetNetworkAccountResolveKey
      ? targetNetworkAccountResolution
      : directTargetAccountFallback;

  const isAddressInfoReady = useMemo(() => {
    if (!activeAccount.ready) {
      return false;
    }
    if (!targetNetworkAccountResolveKey) {
      return true;
    }
    return (
      effectiveTargetNetworkAccountResolution?.key ===
        targetNetworkAccountResolveKey &&
      effectiveTargetNetworkAccountResolution.status === 'resolved'
    );
  }, [
    activeAccount.ready,
    effectiveTargetNetworkAccountResolution,
    targetNetworkAccountResolveKey,
  ]);
  // A terminal lookup failure ends loading and permits address-only
  // validation, but cannot supply an account for trading or order history.
  const accountLookupSettled =
    activeAccount.ready &&
    (!targetNetworkAccountResolveKey ||
      effectiveTargetNetworkAccountResolution?.key ===
        targetNetworkAccountResolveKey);
  const resolvedTargetAccount =
    targetNetworkAccountResolveKey && isAddressInfoReady
      ? effectiveTargetNetworkAccountResolution?.result
      : undefined;
  const accountForTargetNetwork = resolvedTargetAccount?.account;
  const deriveTypeForTargetNetwork = resolvedTargetAccount?.deriveType;
  const importedAccountInfo = resolvedTargetAccount?.importedAccountInfo;

  useEffect(() => {
    let cancelled = false;

    // The key is only defined while a target account has to be resolved.
    if (
      !shouldResolveTargetNetworkAccount ||
      !tokenNetworkId ||
      !targetNetworkAccountResolveKey
    ) {
      setTargetNetworkAccountResolution(undefined);
      return;
    }
    setTargetNetworkAccountResolution(undefined);

    void (async () => {
      try {
        const resolve = () =>
          sourceAccountOverride
            ? resolveImportedSwapSourceAccount(sourceAccountOverride)
            : resolveSwapNetworkAccount({
                accountId: preferredAccountId,
                indexedAccountId: twapTarget ? undefined : indexedAccountId,
                dbAccount: lookupDbAccount ?? preferredDbAccountRef.current,
                networkId: tokenNetworkId,
                twapOrders: twapOrders
                  ? { deriveType: twapDeriveType }
                  : undefined,
              });
        // TWAP must see failures that trade treats as missing, and a new
        // selection must not rejoin a previous visit's pending owner lookup.
        const result = twapOrders
          ? await resolve()
          : await resolveSwapTargetNetworkAccountOnce<IResolvedSwapNetworkAccount>(
              {
                key: `${validationScopeKey}|${retryRevision ?? 0}|${lookupRevision ?? 0}`,
                resolve,
              },
            );
        if (!cancelled) {
          setTargetNetworkAccountResolution({
            key: targetNetworkAccountResolveKey,
            status: 'resolved',
            result,
          });
        }
      } catch (_e) {
        if (!cancelled) {
          setTargetNetworkAccountResolution({
            key: targetNetworkAccountResolveKey,
            status: 'failed',
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    indexedAccountId,
    lookupDbAccount,
    preferredAccountId,
    retryRevision,
    shouldResolveTargetNetworkAccount,
    sourceAccountOverride,
    targetNetworkAccountResolveKey,
    tokenNetworkId,
    validationScopeKey,
    twapTarget,
    twapDeriveType,
    twapOrders,
    lookupRevision,
  ]);

  const [swapToAnotherAccountAddressAtom] =
    useSwapToAnotherAccountAddressAtom();
  const addressInfo = useMemo(() => {
    const res: {
      address: undefined | string;
      networkId: undefined | string;
      deriveType?: IAccountDeriveTypes;
      accountInfo: IAccountSelectorActiveAccountInfo | undefined;
      activeAccount: IAccountSelectorActiveAccountInfo | undefined;
      isAddressInfoReady: boolean;
      isAccountLookupPending?: boolean;
      retryAccountLookup?: () => void;
      isImportedSourceAccountUnresolved?: boolean;
      isRecipientValidationReady: boolean;
      // The receive address is one the user enters, not one of this wallet's.
      usesCustomRecipient: boolean;
      validationScopeKey: string;
      targetNetworkAccountResolveKey?: string;
    } = {
      networkId: undefined,
      deriveType: shouldResolveTargetNetworkAccount
        ? deriveTypeForTargetNetwork
        : activeAccount.deriveType,
      address: undefined,
      accountInfo: undefined,
      activeAccount: undefined,
      isAddressInfoReady,
      isRecipientValidationReady: accountLookupSettled,
      usesCustomRecipient:
        type === ESwapDirectionType.TO && useRecipientAccount,
      targetNetworkAccountResolveKey,
      validationScopeKey,
    };
    // Never substitute the wallet's preferred derivation for the order owner.
    if (twapTarget) {
      const ownerIndex = orderAccountId
        ? accountForTargetNetwork?.indexedAccountId
        : funding?.indexedAccountId;
      const sameWallet = ownerIndex
        ? indexedAccountId === ownerIndex
        : !indexedAccountId &&
          (activeAccount.dbAccount?.id ?? activeAccount.account?.id) ===
            (orderAccountId ?? funding?.otherWalletTypeAccountId);
      if (
        !sameWallet ||
        !matchesTwapFundingAccount(accountForTargetNetwork, twapTarget)
      ) {
        return {
          ...res,
          isAddressInfoReady: false,
          isRecipientValidationReady: false,
        };
      }
    }
    if (sourceAccountOverride) {
      // The selected spend address is scoped to this form. Keep the preferred
      // address out of balance, quote, and build inputs while resolving it.
      const source = importedAccountInfo ?? {
        ...activeAccount,
        account: undefined,
        dbAccount: undefined,
        deriveInfo: undefined,
        deriveType: sourceAccountOverride.deriveType,
      };
      return {
        ...res,
        networkId: importedAccountInfo?.network?.id,
        address: importedAccountInfo?.account?.addressDetail?.address,
        accountInfo: source,
        activeAccount: source,
        isImportedSourceAccountUnresolved: !isAddressInfoReady,
      };
    }
    // Keep the confirmed custom recipient even when cross-chain TO account
    // resolution has not materialized a network account yet.
    // Native LIMIT has a separate Pro account path; preserve its existing
    // recipient selection until quote and build share the same account source.
    const shouldUseCustomRecipient =
      useTradeRecipientAddress &&
      (focusSwapPro ||
        networkScope === 'selector' ||
        Boolean(tokenNetworkId)) &&
      (shouldUseSwapCustomRecipientAddress({
        type,
        swapToAnotherAccountSwitchOn,
        selectedRecipientAddress: swapToAnotherAccountAddressAtom.address,
        selectedRecipientNetworkId: swapToAnotherAccountAddressAtom.networkId,
        activeNetworkId: activeAccount.network?.id,
        tokenNetworkId,
        isAllNetwork,
      }) ||
        (focusSwapPro &&
          !isAllNetwork &&
          shouldUseSwapCustomRecipientAddress({
            type,
            swapToAnotherAccountSwitchOn,
            selectedRecipientAddress: swapToAnotherAccountAddressAtom.address,
            selectedRecipientNetworkId:
              swapToAnotherAccountAddressAtom.networkId,
            activeNetworkId: activeAccount.network?.id,
            isAllNetwork,
          })));
    if (shouldUseCustomRecipient) {
      const recipientAddress = swapToAnotherAccountAddressAtom.address ?? '';
      const recipientNetworkId = swapToAnotherAccountAddressAtom.networkId;
      const targetRecipientNetworkId =
        tokenNetworkId || activeAccount.network?.id || recipientNetworkId || '';
      const savedRecipientAccountInfo =
        swapToAnotherAccountAddressAtom.accountInfo;
      const targetNetworkAccountMatchesRecipient =
        shouldResolveTargetNetworkAccount &&
        isAddressInfoReady &&
        isSameSwapRecipientAddress({
          address: accountForTargetNetwork?.addressDetail?.address,
          targetAddress: recipientAddress,
        });
      const activeAccountMatchesRecipient = isSameSwapRecipientAddress({
        address: activeAccount.account?.addressDetail?.address,
        targetAddress: recipientAddress,
      });
      const savedAccountMatchesRecipient = isSameSwapRecipientAddress({
        address: savedRecipientAccountInfo?.account?.addressDetail?.address,
        targetAddress: recipientAddress,
      });
      let recipientAccountInfo: IAccountSelectorActiveAccountInfo | undefined;
      if (targetNetworkAccountMatchesRecipient && accountForTargetNetwork) {
        recipientAccountInfo = {
          ...activeAccount,
          account: {
            ...accountForTargetNetwork,
          },
        };
      } else if (
        activeAccountMatchesRecipient &&
        activeAccount.network?.id === targetRecipientNetworkId
      ) {
        recipientAccountInfo = {
          ...activeAccount,
        };
      } else if (
        recipientNetworkId === targetRecipientNetworkId &&
        savedAccountMatchesRecipient &&
        savedRecipientAccountInfo
      ) {
        recipientAccountInfo = {
          ...savedRecipientAccountInfo,
        };
      }

      return {
        ...res,
        address: recipientAddress,
        networkId: targetRecipientNetworkId,
        isAddressInfoReady: true,
        accountInfo: recipientAccountInfo,
        activeAccount: {
          ...activeAccount,
        },
      };
    }

    if (
      useTradeRecipientAddress &&
      !focusSwapPro &&
      networkScope === 'trade' &&
      type === ESwapDirectionType.TO &&
      swapToAnotherAccountSwitchOn
    ) {
      // A saved recipient for another network must never become either the
      // execution address or an implicit fallback to the TO account slot.
      return {
        ...res,
        networkId: tokenNetworkId || undefined,
        isAddressInfoReady: Boolean(tokenNetworkId) && isAddressInfoReady,
        activeAccount: { ...activeAccount },
        accountInfo: buildSwapAddressAccountInfo({
          activeAccount,
          shouldResolveTargetNetworkAccount,
          targetNetworkAccount:
            shouldResolveTargetNetworkAccount && isAddressInfoReady
              ? accountForTargetNetwork
              : undefined,
        }),
      };
    }

    // Do not expose a previous target-network result while the current lookup
    // is pending. The active account remains the source for an on-demand
    // lookup, but derived address and balance state must not use stale data.
    let resolvedAccount: INetworkAccount | undefined = activeAccount.account;
    if (shouldResolveTargetNetworkAccount) {
      resolvedAccount = isAddressInfoReady
        ? accountForTargetNetwork
        : undefined;
    }

    if (
      networkScope === 'twapOrders' &&
      (!isAddressInfoReady ||
        resolvedAccount?.impl !== IMPL_EVM ||
        resolvedAccount.indexedAccountId !== indexedAccountId ||
        !isSwapTwapOwnerAddress(resolvedAccount.addressDetail?.address))
    ) {
      return {
        ...res,
        isAccountLookupPending: !accountLookupSettled,
        retryAccountLookup:
          accountLookupSettled && !isAddressInfoReady
            ? refreshLookup
            : undefined,
      };
    }

    if (activeAccount) {
      const resolvedAccountInfo = buildSwapAddressAccountInfo({
        activeAccount,
        shouldResolveTargetNetworkAccount,
        // Do not expose the previous target result during a new lookup. The
        // resolve key is only marked ready after this request settles.
        targetNetworkAccount: isAddressInfoReady ? resolvedAccount : undefined,
      });
      return {
        ...res,
        address:
          isXmrSwapNetwork(tokenNetworkId) &&
          !hasXmrMainnetPrimaryAddressShape(
            resolvedAccount?.addressDetail?.address,
          )
            ? undefined
            : resolvedAccount?.addressDetail?.address,
        // Keep the token network and the resolved account aligned so the
        // inline recipient badge matches the modal parser result.
        networkId: tokenNetworkId || activeAccount.network?.id,
        activeAccount: {
          ...activeAccount,
          ...(resolvedAccount
            ? {
                account: {
                  ...resolvedAccount,
                },
              }
            : undefined),
        },
        accountInfo: resolvedAccountInfo,
      };
    }
    if (
      isAllNetwork &&
      accountForTargetNetwork?.networks?.includes(tokenNetworkId)
    ) {
      return {
        ...res,
        address: accountForTargetNetwork?.addressDetail?.address,
        networkId: tokenNetworkId,
        isAddressInfoReady,
      };
    }
    return res;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    type,
    useTradeRecipientAddress,
    focusSwapPro,
    networkScope,
    swapToAnotherAccountSwitchOn,
    swapToAnotherAccountAddressAtom.address,
    swapToAnotherAccountAddressAtom.networkId,
    swapToAnotherAccountAddressAtom.accountInfo,
    activeAccount,
    isAllNetwork,
    accountForTargetNetwork,
    deriveTypeForTargetNetwork,
    importedAccountInfo,
    sourceAccountOverride,
    twapTarget,
    orderAccountId,
    funding,
    indexedAccountId,
    isAddressInfoReady,
    accountLookupSettled,
    refreshLookup,
    targetNetworkAccountResolveKey,
    validationScopeKey,
    tokenNetworkId,
    currentSelectNetwork?.networkId,
    shouldResolveTargetNetworkAccount,
  ]);
  return addressInfo;
}

export function useSwapRecipientAddressInfo(enable: boolean) {
  const swapToAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
  const [toToken] = useSwapSelectToTokenAtom();
  const [swapToAnotherAccountSwitchOn] = useSwapToAnotherAccountSwitch();
  const [swapToAnotherAddressInfo] = useSwapToAnotherAccountAddressAtom();

  const { address, networkId } = swapToAnotherAddressInfo;
  const { result: lookup } = usePromiseResult(
    async () => {
      if (!enable || !networkId || !address) {
        return undefined;
      }
      const names =
        await backgroundApiProxy.serviceAccount.getAccountNameFromAddress({
          networkId,
          address,
        });
      return { networkId, address, account: names[0] };
    },
    [enable, address, networkId],
    { undefinedResultIfError: true },
  );
  // The last answer stays until the next one arrives, so it may still be about
  // the previous recipient.
  const currentLookup =
    lookup?.address === address && lookup?.networkId === networkId
      ? lookup
      : undefined;

  if (
    enable &&
    shouldShowSwapRecipientAddressInfo({
      swapToAnotherAccountSwitchOn,
      selectedRecipientAddress: address,
      selectedRecipientNetworkId: networkId,
      toTokenNetworkId: toToken?.networkId,
      toAddressNetworkId: swapToAddressInfo.networkId,
    })
  ) {
    const { accountInfo } = swapToAnotherAddressInfo;
    const isSelectedAccount = accountInfo?.account?.address === address;

    return {
      accountInfo: isSelectedAccount
        ? {
            walletName: accountInfo?.wallet?.name,
            accountName: accountInfo?.accountName,
            accountId: accountInfo?.account?.id,
          }
        : currentLookup?.account,
      showAddress: accountUtils.shortenAddress({
        address,
        leadingLength: 6,
        trailingLength: 6,
      }),
      // Unknown until the lookup of this address has answered.
      isExtAccount:
        !isSelectedAccount && !!currentLookup && !currentLookup.account,
    };
  }
}
