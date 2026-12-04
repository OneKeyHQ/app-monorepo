import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useRouteIsFocused as useIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  EJotaiContextStoreNames,
  useSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import { IMPL_XMR } from '@onekeyhq/shared/src/engine/engineConsts';
import {
  EAppEventBusNames,
  type IAppEventBusPayload,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  hasXmrMainnetPrimaryAddressShape,
  isXmrSwapNetwork,
} from '@onekeyhq/shared/src/utils/swapXmrUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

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
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '../../../states/jotai/contexts/swap';
import { ESwapDirection } from '../../Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType';
import {
  isSwapColdStartAllNetworkContextNetworkId,
  isSwapSelectedTokensColdStartContextValidForAccountNetworkSync,
  shouldPreserveSwapUserInputOnAccountSwitch,
} from '../utils/swapColdStartTokenCacheUtils';

import {
  buildSwapAddressAccountInfo,
  getSwapAddressAccountSelectorNum,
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
  const [, setSettings] = useSettingsAtom();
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
        setSettings((v) => ({
          ...v,
          swapToAnotherAccountSwitchOn: false,
        }));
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

// The active account's counterpart on `networkId`: same wallet and indexed
// account, the network's global derive type. useSwapAddressInfo runs this for
// a cross-network token; press handlers call it directly when they need that
// account while the hook's lookup is still pending, so the tap is not lost.
export function resolveSwapNetworkAccount({
  accountId,
  indexedAccountId,
  dbAccount,
  networkId,
}: {
  accountId?: string;
  indexedAccountId?: string;
  dbAccount?: IAccountSelectorActiveAccountInfo['dbAccount'];
  networkId: string;
}) {
  return resolveSwapTargetNetworkAccount({
    getDeriveType: () =>
      backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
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

export function useSwapAddressInfo(
  type: ESwapDirectionType,
  {
    useCustomRecipientAddress = true,
    networkScope = 'trade',
  }: {
    useCustomRecipientAddress?: boolean;
    networkScope?: 'trade' | 'selector';
  } = {},
) {
  const [{ swapToAnotherAccountSwitchOn }] = useSettingsAtom();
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
  const { activeAccount } = useActiveAccount({
    num: getSwapAddressAccountSelectorNum({
      type,
      swapToAnotherAccountSwitchOn: useRecipientAccount,
    }),
  });
  const [swapTabSwitchType] = useSwapTypeSwitchAtom();
  const [swapProDirection] = useSwapProDirectionAtom();
  const [swapProSelectToken] = useSwapProSelectTokenAtom();
  const [swapProUseSelectBuyToken] = useSwapProUseSelectBuyTokenAtom();
  const [swapProSellToToken] = useSwapProSellToTokenAtom();
  const [accountForTargetNetwork, setAccountForTargetNetwork] = useState<
    INetworkAccount | undefined
  >(undefined);
  const [deriveTypeForTargetNetwork, setDeriveTypeForTargetNetwork] = useState<
    IAccountDeriveTypes | undefined
  >(undefined);
  const [targetNetworkAccountResolution, setTargetNetworkAccountResolution] =
    useState<{ key: string; status: 'resolved' | 'failed' } | undefined>(
      undefined,
    );

  const focusSwapPro = useMemo(() => {
    return (
      platformEnv.isNative && swapTabSwitchType === ESwapTabSwitchType.LIMIT
    );
  }, [swapTabSwitchType]);

  const isAllNetwork = useMemo(() => {
    return networkUtils.isAllNetwork({
      networkId: activeAccount.network?.id,
    });
  }, [activeAccount.network?.id]);

  const tokenNetworkId = useMemo(() => {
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
    focusSwapPro,
    type,
    fromToken?.networkId,
    toToken?.networkId,
    selectorNetworkId,
    swapProDirection,
    swapProSelectToken,
    swapProUseSelectBuyToken,
    swapProSellToToken,
  ]);

  const shouldResolveTargetNetworkAccount = useMemo(() => {
    if (!tokenNetworkId || !activeAccount.ready) {
      return false;
    }

    if (!activeAccount.indexedAccount?.id && !activeAccount.account?.id) {
      return false;
    }

    if (isAllNetwork) {
      return true;
    }

    return activeAccount.network?.id !== tokenNetworkId;
  }, [
    activeAccount.account?.id,
    activeAccount.indexedAccount?.id,
    activeAccount.network?.id,
    activeAccount.ready,
    isAllNetwork,
    tokenNetworkId,
  ]);

  const validationScopeKey = useMemo(
    () =>
      [
        tokenNetworkId,
        activeAccount.wallet?.id ?? '',
        activeAccount.indexedAccount?.id ?? '',
        activeAccount.account?.id ?? '',
        activeAccount.deriveType ?? '',
      ].join('|'),
    [
      activeAccount.account?.id,
      activeAccount.deriveType,
      activeAccount.indexedAccount?.id,
      activeAccount.wallet?.id,
      tokenNetworkId,
    ],
  );
  const targetNetworkAccountResolveKey =
    shouldResolveTargetNetworkAccount && tokenNetworkId
      ? validationScopeKey
      : undefined;
  const [stockFromAccountRefresh] = useSwapStockFromAccountRefreshAtom();
  const retryRevision =
    (type === ESwapDirectionType.FROM || !useRecipientAccount) &&
    networkScope === 'trade' &&
    targetNetworkAccountResolveKey &&
    stockFromAccountRefresh?.scopeKey === targetNetworkAccountResolveKey
      ? stockFromAccountRefresh.revision
      : undefined;
  const xmrAccountResolveKey = isXmrSwapNetwork(tokenNetworkId)
    ? targetNetworkAccountResolveKey
    : undefined;
  const [xmrAccountRefresh, setXmrAccountRefresh] = useState<{
    key: string;
    revision: number;
  }>();
  const xmrAccountRefreshRevision =
    xmrAccountRefresh?.key === xmrAccountResolveKey
      ? xmrAccountRefresh?.revision
      : undefined;
  const walletId = activeAccount.wallet?.id;
  const indexedAccountId = activeAccount.indexedAccount?.id;
  useEffect(() => {
    if (!xmrAccountResolveKey || !walletId || !indexedAccountId) return;
    const onAccountsAdded = (
      event: IAppEventBusPayload[EAppEventBusNames.AddDBAccountsToWallet],
    ) => {
      if (
        event.walletId === walletId &&
        event.accounts.some(
          (account) =>
            account.impl === IMPL_XMR &&
            account.indexedAccountId === indexedAccountId,
        )
      ) {
        // Creating the XMR address leaves the selected source account unchanged.
        setXmrAccountRefresh((previous) => ({
          key: xmrAccountResolveKey,
          revision: (previous?.revision ?? 0) + 1,
        }));
      }
    };
    appEventBus.on(EAppEventBusNames.AddDBAccountsToWallet, onAccountsAdded);
    return () => {
      appEventBus.off(EAppEventBusNames.AddDBAccountsToWallet, onAccountsAdded);
    };
  }, [indexedAccountId, walletId, xmrAccountResolveKey]);

  const isAddressInfoReady = useMemo(() => {
    if (!activeAccount.ready) {
      return false;
    }
    if (!targetNetworkAccountResolveKey) {
      return true;
    }
    return (
      targetNetworkAccountResolution?.key === targetNetworkAccountResolveKey &&
      targetNetworkAccountResolution.status === 'resolved'
    );
  }, [
    activeAccount.ready,
    targetNetworkAccountResolution,
    targetNetworkAccountResolveKey,
  ]);
  // Address-only validation can continue after a terminal account lookup failure.
  // Keep this separate from readiness used by account resolution consumers.
  const isRecipientValidationReady =
    activeAccount.ready &&
    (!targetNetworkAccountResolveKey ||
      targetNetworkAccountResolution?.key === targetNetworkAccountResolveKey);

  useEffect(() => {
    let cancelled = false;

    // The key is only defined while a target account has to be resolved.
    if (
      !shouldResolveTargetNetworkAccount ||
      !tokenNetworkId ||
      !targetNetworkAccountResolveKey
    ) {
      setAccountForTargetNetwork(undefined);
      setDeriveTypeForTargetNetwork(undefined);
      setTargetNetworkAccountResolution(undefined);
      return;
    }
    setDeriveTypeForTargetNetwork(undefined);
    setTargetNetworkAccountResolution(undefined);

    void (async () => {
      try {
        const { account: targetAccount, deriveType: targetDeriveType } =
          await resolveSwapTargetNetworkAccountOnce({
            // Join matching trade consumers even if the original lookup is still pending.
            key: `${targetNetworkAccountResolveKey}|${retryRevision ?? 0}|${xmrAccountRefreshRevision ?? 0}`,
            resolve: () =>
              resolveSwapNetworkAccount({
                accountId: activeAccount.account?.id,
                indexedAccountId: activeAccount.indexedAccount?.id,
                dbAccount: activeAccount.dbAccount,
                networkId: tokenNetworkId,
              }),
          });
        if (!cancelled) {
          setAccountForTargetNetwork(targetAccount);
          setDeriveTypeForTargetNetwork(targetDeriveType);
          setTargetNetworkAccountResolution({
            key: targetNetworkAccountResolveKey,
            status: 'resolved',
          });
        }
      } catch (_e) {
        if (!cancelled) {
          setAccountForTargetNetwork(undefined);
          setDeriveTypeForTargetNetwork(undefined);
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
    activeAccount.account?.id,
    activeAccount.dbAccount,
    activeAccount.indexedAccount?.id,
    retryRevision,
    shouldResolveTargetNetworkAccount,
    targetNetworkAccountResolveKey,
    tokenNetworkId,
    xmrAccountRefreshRevision,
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
      isRecipientValidationReady: boolean;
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
      isRecipientValidationReady,
      targetNetworkAccountResolveKey,
      validationScopeKey,
    };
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
    isAddressInfoReady,
    isRecipientValidationReady,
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
  const [{ swapToAnotherAccountSwitchOn }] = useSettingsAtom();
  const [swapToAnotherAddressInfo] = useSwapToAnotherAccountAddressAtom();

  const getToAddressAccountInfos = usePromiseResult(
    async () => {
      if (!enable) {
        return undefined;
      }

      if (
        swapToAnotherAddressInfo.networkId &&
        swapToAnotherAddressInfo.address
      ) {
        const res =
          await backgroundApiProxy.serviceAccount.getAccountNameFromAddress({
            networkId: swapToAnotherAddressInfo.networkId,
            address: swapToAnotherAddressInfo.address,
          });
        if (res.length > 0) {
          return res[0];
        }
      }
    },
    [
      enable,
      swapToAnotherAddressInfo.address,
      swapToAnotherAddressInfo.networkId,
    ],
    {},
  );

  if (
    enable &&
    shouldShowSwapRecipientAddressInfo({
      swapToAnotherAccountSwitchOn,
      selectedRecipientAddress: swapToAnotherAddressInfo.address,
      selectedRecipientNetworkId: swapToAnotherAddressInfo.networkId,
      toTokenNetworkId: toToken?.networkId,
      toAddressNetworkId: swapToAddressInfo.networkId,
    })
  ) {
    const isRecipientExternalAccount =
      swapToAnotherAddressInfo.accountInfo?.account?.address !==
        swapToAnotherAddressInfo.address && !getToAddressAccountInfos.result;

    return {
      accountInfo:
        swapToAnotherAddressInfo.accountInfo?.account?.address ===
        swapToAnotherAddressInfo.address
          ? {
              walletName: swapToAnotherAddressInfo.accountInfo?.wallet?.name,
              accountName: swapToAnotherAddressInfo.accountInfo?.accountName,
              accountId: swapToAnotherAddressInfo.accountInfo?.account?.id,
            }
          : getToAddressAccountInfos.result,
      showAddress: accountUtils.shortenAddress({
        address: swapToAnotherAddressInfo.address,
        leadingLength: 6,
        trailingLength: 6,
      }),
      isExtAccount: isRecipientExternalAccount,
    };
  }
}
