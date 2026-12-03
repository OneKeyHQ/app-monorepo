import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useAccountSelectorTrigger } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger';
import { blockIfWalletLocalSecretEnvelopeUnavailable } from '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { BaseUSDC } from '@onekeyhq/shared/src/consts/addresses';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EModalReceiveRoutes,
  EModalRoutes,
  EModalSwapRoutes,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import {
  openFiatCryptoUrl,
  openUrlExternal,
} from '@onekeyhq/shared/src/utils/openUrlUtils';
import { buildSwapSelectedTokensColdStartAccountKey } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type { IToken } from '@onekeyhq/shared/types/token';

import { useSupportToken } from '../../../FiatCrypto/hooks';
import { HomeTokenListProviderMirror } from '../../../Home/components/HomeTokenListProvider/HomeTokenListProviderMirror';
import { WalletActionReceive } from '../../../Home/components/WalletActions/WalletActionReceive';
import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';
import { useEarnAccount } from '../../../Staking/hooks/useEarnAccount';

import { collectNetworkOffers } from './earnDesktopHome.utils';
import {
  EARN_GUIDE_SYMBOL,
  getDesktopGuideScope,
  getEarnGuideNetworkId,
  isGuideVaultOffer,
} from './earnGuide.utils';
import { earnGuideStore } from './earnGuideStore';
import {
  getExternalGuideScopeSnapshot,
  subscribeExternalGuideScope,
} from './externalGuideScopeRegistry';

import type { IEarnGuideTopUpActions } from './EarnDesktopFloatingGuide';
import type { IEarnDesktopHoldOffer } from './earnDesktopHome.utils';
import type { IEarnGuide } from './earnGuideStore';
import type { IEarnGuideSelectorGuard } from './useEarnGuideSelectorGuard';

const POLL_MS = 8000;

type IUsdcResult = {
  owner: ReturnType<typeof useCommittedEarnScopeGuard>;
  status: 'available' | 'empty' | 'error';
  token?: IToken;
};
type IOfferResult = {
  owner: ReturnType<typeof useCommittedEarnScopeGuard>;
  status: 'loaded' | 'error';
  offers: IEarnDesktopHoldOffer[];
};
type INativeResult = {
  owner: ReturnType<typeof useCommittedEarnScopeGuard>;
  token?: IToken;
};

export function useEarnFloatingGuideActions({
  guide,
  enabled,
  selectorGuard,
}: {
  guide: IEarnGuide;
  enabled: boolean;
  selectorGuard: IEarnGuideSelectorGuard;
}) {
  const navigation = useAppNavigation();
  const intl = useIntl();
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const buyingRef = useRef(false);
  const buyGenerationRef = useRef(0);
  const [buying, setBuying] = useState(false);
  const { showAccountSelector } = useAccountSelectorTrigger({
    num: 0,
    showConnectWalletModalInDappMode: true,
  });
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const networkId = getEarnGuideNetworkId();
  const {
    earnAccount,
    isLoading: accountLoading,
    isError: accountError,
    refreshAccount,
  } = useEarnAccount({
    networkId,
  });
  const walletId = activeAccount.wallet?.id;
  const { isBotWallet, isBotWalletDeactivated } = useBotWalletDeactivatedStatus(
    { walletId },
  );
  const accountId = earnAccount?.accountId;
  const accountAddress = earnAccount?.accountAddress;
  const indexedAccountId = selectedAccount.indexedAccountId;
  const guideHasGas = guide.state.done[0];
  const externalScopeSnapshot = useSyncExternalStore(
    subscribeExternalGuideScope,
    getExternalGuideScopeSnapshot,
    getExternalGuideScopeSnapshot,
  );
  const external = Boolean(
    !indexedAccountId &&
    accountUtils.isExternalAccount({
      accountId: selectedAccount.othersWalletAccountId ?? '',
    }),
  );
  const expectedScope = getDesktopGuideScope({
    indexedAccountId,
    accountId: selectedAccount.othersWalletAccountId,
    baseAccountId: accountId,
    baseAddress: accountAddress,
    accountLoading,
  });
  const externalScopeIsCurrent = useCallback(() => {
    if (!external) return true;
    const current = getExternalGuideScopeSnapshot();
    return (
      current.generation === externalScopeSnapshot.generation &&
      current.verifiedScope === expectedScope.scope
    );
  }, [expectedScope.scope, external, externalScopeSnapshot.generation]);
  const activeAccountMatchesSelection = indexedAccountId
    ? activeAccount.indexedAccount?.id === indexedAccountId
    : Boolean(
        selectedAccount.othersWalletAccountId &&
        (activeAccount.dbAccount?.id ?? activeAccount.account?.id) ===
          selectedAccount.othersWalletAccountId,
      );
  const usable = Boolean(
    guide.live?.hasWallet &&
    guide.live.scope === guide.scope &&
    !expectedScope.isPending &&
    expectedScope.scope === guide.scope &&
    externalScopeIsCurrent() &&
    !guide.live.isWatching &&
    !guide.isPreview &&
    activeAccountMatchesSelection &&
    walletId &&
    earnAccount?.walletId === walletId &&
    accountId &&
    accountAddress &&
    !accountLoading,
  );
  const key = JSON.stringify([
    guide.scope,
    walletId,
    selectedAccount.indexedAccountId,
    selectedAccount.othersWalletAccountId,
    activeAccount.indexedAccount?.id,
    activeAccount.dbAccount?.id,
    activeAccount.account?.id,
    activeAccount.deriveType,
    accountId,
    accountAddress,
    networkId,
    guide.live?.hasWallet,
    guide.live?.isWatching,
    guide.isPreview,
    external ? externalScopeSnapshot.generation : undefined,
  ]);
  const scope = useCommittedEarnScopeGuard(key);
  const ownerScope = useCommittedEarnScopeGuard(
    JSON.stringify([
      walletId,
      selectedAccount.indexedAccountId,
      selectedAccount.othersWalletAccountId,
      activeAccount.indexedAccount?.id,
      activeAccount.dbAccount?.id,
      activeAccount.account?.id,
      activeAccount.account?.address,
    ]),
  );
  const actionScope = useCommittedEarnScopeGuard(
    JSON.stringify([key, enabled, isBotWallet, isBotWalletDeactivated]),
  );
  useLayoutEffect(() => {
    // Account IDs for imported wallets can survive an address change.
    earnGuideStore.setPolledGas(undefined);
  }, [key]);
  useLayoutEffect(() => {
    buyGenerationRef.current += 1;
    buyingRef.current = false;
    setBuying(false);
  }, [actionScope, selectorGuard]);
  const [usdc, setUsdc] = useState<IUsdcResult>();
  const [native, setNative] = useState<INativeResult>();
  const [networkLogoURI, setNetworkLogoURI] = useState<string>();
  const [baseSwapEnabled, setBaseSwapEnabled] = useState(false);
  const [offerResult, setOfferResult] = useState<IOfferResult>();
  const [usdcRevision, setUsdcRevision] = useState(0);
  const [offerRevision, setOfferRevision] = useState(0);
  const nativeToken = native?.owner === scope ? native.token : undefined;
  const usdcToken = usdc?.owner === scope ? usdc.token : undefined;
  const { result: canBuyNative } = useSupportToken(
    networkId,
    nativeToken?.address ?? '',
    'buy',
  );
  const { result: canBuyUsdc } = useSupportToken(networkId, BaseUSDC, 'buy');

  useEffect(() => {
    let stopped = false;
    void backgroundApiProxy.serviceNetwork.getNetworkSafe({ networkId }).then(
      (network) => {
        if (!stopped) setNetworkLogoURI(network?.logoURI);
      },
      () => {
        if (!stopped) setNetworkLogoURI(undefined);
      },
    );
    return () => {
      stopped = true;
    };
  }, [networkId]);

  useEffect(() => {
    let stopped = false;
    setBaseSwapEnabled(false);
    void backgroundApiProxy.serviceNetwork.getVaultSettings({ networkId }).then(
      (settings) => {
        if (!stopped) setBaseSwapEnabled(!settings.disabledSwapAction);
      },
      () => {
        if (!stopped) setBaseSwapEnabled(false);
      },
    );
    return () => {
      stopped = true;
    };
  }, [networkId]);

  useEffect(() => {
    if (
      !enabled ||
      !usable ||
      !accountId ||
      !accountAddress ||
      !selectorGuard.isCurrent()
    )
      return undefined;
    const isScopeCurrent = scope.capture();
    const isCurrent = () => isScopeCurrent() && selectorGuard.isCurrent();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      try {
        const items = await backgroundApiProxy.serviceToken.fetchTokensDetails({
          accountId,
          networkId,
          contractList: [BaseUSDC],
          expectedAccountAddress: accountAddress,
        });
        const item = items.length === 1 ? items[0] : undefined;
        const amount =
          item?.balanceParsed === undefined
            ? undefined
            : new BigNumber(item.balanceParsed);
        if (
          !item ||
          item.info.address.toLowerCase() !== BaseUSDC.toLowerCase() ||
          (item.info.networkId && item.info.networkId !== networkId) ||
          !amount?.isFinite() ||
          amount.isNegative()
        ) {
          if (!stopped && isCurrent())
            setUsdc({ owner: scope, status: 'error' });
        } else if (!stopped && isCurrent()) {
          setUsdc({
            owner: scope,
            status: amount.gt(0) ? 'available' : 'empty',
            token: item.info,
          });
        }
      } catch {
        if (!stopped && isCurrent()) setUsdc({ owner: scope, status: 'error' });
      }
      if (!stopped && isCurrent())
        timer = setTimeout(() => void run(), POLL_MS);
    };
    void run();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    accountAddress,
    accountId,
    enabled,
    key,
    networkId,
    scope,
    selectorGuard,
    usable,
    usdcRevision,
  ]);

  useEffect(() => {
    if (!enabled || !usable || !accountId || !selectorGuard.isCurrent())
      return undefined;
    const isScopeCurrent = scope.capture();
    const isCurrent = () => isScopeCurrent() && selectorGuard.isCurrent();
    let stopped = false;
    void backgroundApiProxy.serviceToken
      .getNativeToken({ accountId, networkId })
      .then(
        (token) => {
          if (!stopped && isCurrent())
            setNative({
              owner: scope,
              token:
                token?.isNative &&
                (!token.networkId || token.networkId === networkId)
                  ? token
                  : undefined,
            });
        },
        () => {
          if (!stopped && isCurrent()) setNative({ owner: scope });
        },
      );
    return () => {
      stopped = true;
    };
  }, [accountId, enabled, key, networkId, scope, selectorGuard, usable]);

  useEffect(() => {
    if (!enabled || !usable || !accountId || !selectorGuard.isCurrent())
      return undefined;
    const isScopeCurrent = scope.capture();
    const isCurrent = () => isScopeCurrent() && selectorGuard.isCurrent();
    let stopped = false;
    const requestId = generateUUID();
    setOfferResult(undefined);
    void (async () => {
      try {
        const protocols =
          await backgroundApiProxy.serviceStaking.getProtocolList({
            symbol: EARN_GUIDE_SYMBOL,
            accountId,
            networkId,
            requestId,
          });
        const offers = collectNetworkOffers({
          networkId,
          protocols,
          lendingOffers: [],
        });
        if (!stopped && isCurrent())
          setOfferResult({ owner: scope, status: 'loaded', offers });
      } catch {
        if (!stopped && isCurrent())
          setOfferResult({ owner: scope, status: 'error', offers: [] });
      }
    })();
    return () => {
      stopped = true;
      void backgroundApiProxy.serviceStaking
        .abortPendingRequestsByRequestId({ requestId })
        .catch(() => undefined);
    };
  }, [
    accountId,
    enabled,
    key,
    networkId,
    offerRevision,
    scope,
    selectorGuard,
    usable,
  ]);

  useEffect(() => {
    if (
      !enabled ||
      !usable ||
      !earnAccount?.account ||
      guideHasGas ||
      !selectorGuard.isCurrent()
    )
      return undefined;
    const isScopeCurrent = scope.capture();
    const isCurrent = () => isScopeCurrent() && selectorGuard.isCurrent();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const account = earnAccount.account;
    const run = async () => {
      try {
        const result =
          await backgroundApiProxy.serviceAccountProfile.fetchAccountNativeBalance(
            { account, networkId },
          );
        const amount =
          result.balanceParsed === undefined
            ? undefined
            : new BigNumber(result.balanceParsed);
        const numericAmount = amount?.toNumber();
        if (
          amount?.isFinite() &&
          !amount.isNegative() &&
          numericAmount !== undefined &&
          Number.isFinite(numericAmount) &&
          !stopped &&
          isCurrent()
        )
          earnGuideStore.setPolledGas({
            scope: guide.scope,
            amount: numericAmount,
          });
      } catch {
        /* A failed read is not a zero balance. */
      }
      if (!stopped && isCurrent())
        timer = setTimeout(() => void run(), POLL_MS);
    };
    void run();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    earnAccount?.account,
    enabled,
    guide.scope,
    guideHasGas,
    networkId,
    scope,
    selectorGuard,
    usable,
  ]);

  const captureDepositOrigin = useCallback(() => {
    if (
      !usable ||
      !accountId ||
      !accountAddress ||
      !selectorGuard.isCurrent() ||
      !externalScopeIsCurrent()
    )
      return undefined;
    const isScopeCurrent = scope.capture();
    const ownerIsCurrent = ownerScope.capture();
    const identityGeneration = externalScopeSnapshot.identityGeneration;
    const isOwnerCurrent = () =>
      ownerIsCurrent() &&
      selectorGuard.isOwnerCurrent() &&
      (!external ||
        getExternalGuideScopeSnapshot().identityGeneration ===
          identityGeneration);
    const isCurrent = () =>
      isScopeCurrent() && isOwnerCurrent() && externalScopeIsCurrent();
    if (!isCurrent()) return undefined;
    return {
      scope: guide.scope,
      accountId,
      accountAddress,
      networkId,
      isCurrent,
      isOwnerCurrent,
      isExternal: external,
    };
  }, [
    accountAddress,
    accountId,
    externalScopeIsCurrent,
    external,
    externalScopeSnapshot.identityGeneration,
    guide.scope,
    networkId,
    ownerScope,
    scope,
    selectorGuard,
    usable,
  ]);

  const receive = useCallback(
    (token?: IToken): IEarnGuideTopUpActions['receive'] => ({
      disabled: !enabled || !usable || !token,
      renderTrigger: (render) => {
        let isCurrentAtClick: (() => boolean) | undefined;
        return (
          <HomeTokenListProviderMirror>
            <WalletActionReceive
              customization={{
                onPress: () => {
                  if (
                    !enabledRef.current ||
                    !usable ||
                    !accountId ||
                    !walletId ||
                    !token ||
                    !isCurrentAtClick?.()
                  )
                    return;
                  navigation.pushModal(EModalRoutes.ReceiveModal, {
                    screen: EModalReceiveRoutes.ReceiveToken,
                    params: {
                      networkId,
                      accountId,
                      walletId,
                      indexedAccountId,
                      token,
                      disableSelector: true,
                    },
                  });
                },
              }}
              renderTrigger={({ onPress, disabled }) =>
                render({
                  disabled,
                  onPress: () => {
                    const isScopeCurrent = actionScope.capture();
                    isCurrentAtClick = () =>
                      isScopeCurrent() &&
                      selectorGuard.isCurrent() &&
                      externalScopeIsCurrent();
                    if (isCurrentAtClick()) onPress();
                  },
                })
              }
            />
          </HomeTokenListProviderMirror>
        );
      },
    }),
    [
      accountId,
      enabled,
      indexedAccountId,
      navigation,
      networkId,
      actionScope,
      externalScopeIsCurrent,
      selectorGuard,
      usable,
      walletId,
    ],
  );

  const bridge = useCallback(
    (token?: IToken): IEarnGuideTopUpActions['bridge'] => {
      const disabled =
        !enabled ||
        !usable ||
        !token ||
        !baseSwapEnabled ||
        accountUtils.isUrlAccountFn({
          accountId: activeAccount.account?.id ?? '',
        });
      return {
        disabled,
        onPress: () => {
          const isScopeCurrent = actionScope.capture();
          const isCurrent = () =>
            isScopeCurrent() &&
            selectorGuard.isCurrent() &&
            externalScopeIsCurrent();
          if (disabled || !enabledRef.current || !token || !isCurrent()) return;
          navigation.pushModal(EModalRoutes.SwapModal, {
            screen: EModalSwapRoutes.SwapMainLand,
            params: {
              importNetworkId: networkId,
              importAccountKey:
                buildSwapSelectedTokensColdStartAccountKey(activeAccount),
              importToToken: {
                networkId,
                contractAddress: token.address,
                symbol: token.symbol,
                decimals: token.decimals,
                name: token.name,
                logoURI: token.logoURI,
                isNative: token.isNative,
              },
              swapTabSwitchType: ESwapTabSwitchType.BRIDGE,
              swapSource: ESwapSource.EARN,
            },
          });
        },
      };
    },
    [
      actionScope,
      activeAccount,
      baseSwapEnabled,
      enabled,
      externalScopeIsCurrent,
      selectorGuard,
      navigation,
      networkId,
      usable,
    ],
  );

  const buy = useCallback(
    (
      token: IToken | undefined,
      supported: boolean | undefined,
    ): IEarnGuideTopUpActions['buy'] => {
      const disabled =
        !enabled ||
        !usable ||
        !token ||
        !supported ||
        buying ||
        (isBotWallet && isBotWalletDeactivated);
      return {
        disabled,
        onPress: () => {
          const isScopeCurrent = actionScope.capture();
          const isCurrent = () =>
            isScopeCurrent() &&
            selectorGuard.isCurrent() &&
            externalScopeIsCurrent();
          if (
            disabled ||
            buyingRef.current ||
            !walletId ||
            !accountId ||
            !token ||
            !isCurrent()
          )
            return;
          buyGenerationRef.current += 1;
          const generation = buyGenerationRef.current;
          buyingRef.current = true;
          setBuying(true);
          void (async () => {
            try {
              if (
                await blockIfWalletLocalSecretEnvelopeUnavailable({
                  walletId,
                  accountId,
                })
              )
                return;
              if (!isCurrent() || !enabledRef.current) return;
              if (
                await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp(
                  { walletId },
                )
              )
                return;
              if (!isCurrent() || !enabledRef.current) return;
              const { url, build } =
                await backgroundApiProxy.serviceFiatCrypto.generateWidgetUrl({
                  networkId,
                  tokenAddress: token.address,
                  accountId,
                  type: 'buy',
                });
              if (!isCurrent() || !enabledRef.current) return;
              if (!url || !build) {
                Toast.error({
                  title: intl.formatMessage({
                    id: ETranslations.provider_unavailable,
                  }),
                });
                return;
              }
              openFiatCryptoUrl(url);
            } catch {
              if (isCurrent() && enabledRef.current)
                Toast.error({
                  title: intl.formatMessage({
                    id: ETranslations.global_an_error_occurred,
                  }),
                });
            } finally {
              if (buyGenerationRef.current === generation) {
                buyingRef.current = false;
                if (isCurrent()) setBuying(false);
              }
            }
          })();
        },
      };
    },
    [
      accountId,
      buying,
      enabled,
      externalScopeIsCurrent,
      selectorGuard,
      intl,
      isBotWallet,
      isBotWalletDeactivated,
      networkId,
      actionScope,
      usable,
      walletId,
    ],
  );

  const offers =
    offerResult?.owner === scope && offerResult.status === 'loaded'
      ? offerResult.offers
      : [];
  const offer =
    offers.find((item) => item.key === guide.saved.vaultKey) ??
    offers.find(isGuideVaultOffer) ??
    offers[0];
  let usdcStatus: 'loading' | 'available' | 'empty' | 'error' = 'loading';
  if (usable && usdc?.owner === scope) {
    usdcStatus = usdc.status;
  } else if (
    accountError ||
    (!accountLoading && guide.live?.hasWallet && !earnAccount)
  ) {
    usdcStatus = 'error';
  }
  return {
    gasActions: {
      bridge: bridge(nativeToken),
      buy: buy(nativeToken, canBuyNative),
      receive: receive(nativeToken),
    },
    usdcActions: {
      bridge: bridge(usdcToken),
      buy: buy(usdcToken, canBuyUsdc),
      receive: receive(usdcToken),
    },
    usdcStatus,
    offer,
    offerLoading: usable && offerResult?.owner !== scope,
    offerError:
      usable && offerResult?.owner === scope && offerResult.status === 'error',
    depositReady: usable,
    networkLogoURI,
    captureDepositOrigin,
    onConnectWallet: showAccountSelector,
    onTutorial: () =>
      openUrlExternal(
        'https://help.onekey.so/en/articles/11461138-introduction-to-defi-earn-in-onekey-app',
      ),
    onRetryUsdc: () => {
      setUsdc(undefined);
      setUsdcRevision((n) => n + 1);
      if (accountError || !earnAccount) void refreshAccount();
    },
    onRetryOffer: () => {
      setOfferResult(undefined);
      setOfferRevision((n) => n + 1);
    },
  };
}
