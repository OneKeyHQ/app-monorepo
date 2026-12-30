import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { preloadEarnPayWithTokenSelect } from '@onekeyhq/kit/src/routes/lazyEarnPayWithTokenSelect';
import { isTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAccount';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
  useTokenSelectorFilterPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalRoutes, EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import type { IEarnPayWithToken } from '@onekeyhq/shared/src/routes';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import type { IFetchQuoteResult } from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';
import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';
import {
  EarnFundingUnavailableError,
  getEarnFunding,
  isEarnFundingActive,
  readHeldEarnFunding,
  recoverEarnSwapFunding,
  refreshEarnFunding,
  releaseEarnFunding,
  reserveEarnFunding,
  useEarnFunding,
} from '../EarnRouter/earnFundingRegistry';
import {
  readPayWithPickerAccountAddress,
  readPayWithPickerNetwork,
  warmPayWithPickerTokens,
} from '../EarnRouter/earnPayWithPickerData';
import {
  buildEarnSwapToken,
  buildLoanSwapOutput,
  canVerifyEarnBridgeAmounts,
  canVerifyEarnStandaloneSwapOutput,
  canVerifyEarnSwapOutput,
  findPayToken,
  getEarnSwapDepositAmount,
  getEarnSwapPayMax,
  getPayTokenAddress,
  toPayTokenSwapToken,
  toPickedPayToken,
} from '../EarnRouter/earnRouter.utils';
import {
  refreshPickedPayToken,
  rememberPickedPayToken,
  rememberPickedPayTokenIfMissing,
  usePayTokens,
} from '../EarnRouter/EarnRouterPayWith';
import {
  EarnSwapError,
  confirmEarnSwap,
  fetchEarnSwapQuote,
  finishUnquantifiedEarnSwap,
  prepareEarnSwap,
  readEarnSwapBalance,
  readEarnSwapCredit,
  reconcileEarnSwapFunding,
  waitForEarnSwap,
  waitForEarnSwapBalance,
} from '../EarnRouter/earnRouterSwap';
import {
  createEarnSwapRecovery,
  persistEarnSwapHistory,
} from '../EarnRouter/earnRouterSwapHistory';
import { sendEarnTransfer } from '../EarnRouter/earnTransferSend';

import { loanOperationKeys, pickLoanPayToken } from './loanRouter.utils';
import {
  getLoanPayPathForToken,
  getLoanWrappedFundingToken,
} from './loanWrappedFunding';
import { getLoanNetworkAccountId } from './useLoanRouterFacts';

import type { ILoanRoute } from './loanRouter.utils';
import type { ILoanRouterAccount } from './useLoanRouterFacts';
import type { IEarnDesktopMarketReserves } from '../../components/desktopHome/earnDesktopHome.utils';
import type { IEarnWaysSendTransfer } from '../../components/EarnWaysRow';
import type { IEarnRouterPayToken } from '../EarnRouter/earnRouter.utils';
import type {
  IEarnSwapAccount,
  IEarnSwapPrepared,
  IEarnSwapReason,
} from '../EarnRouter/earnRouterSwap';

// The Loans window's Pay with, as the deposit modal's: what leaves the
// wallet for the collateral. Since 11-05 it pays from any network: the
// wallet's largest holding of the collateral wherever it is, else what it
// holds most of, or a token picked in Swap's picker. Paid with another token
// on the market's network, a swap comes first; from another network, a
// bridge to the market's (a swap on the way where it is another token). What
// either brings is supplied

// Typing settles before the swap service is asked, as in the deposit modal
const QUOTE_DEBOUNCE_MS = 500;

const SWAP_ERROR_MESSAGE: Record<IEarnSwapReason, ETranslations | undefined> = {
  noRoute: ETranslations.swap_page_alert_no_provider_supports_trade,
  unsupported: ETranslations.swap_page_alert_no_provider_supports_trade,
  failed: ETranslations.swap_page_toast_swap_failed,
  expired: ETranslations.global_try_again,
  cancelled: undefined,
  unknown: undefined,
};

export type ILoanSwapQuote = {
  amount: string;
  // The pay and collateral tokens the quote was asked for
  tokensKey: string;
  quote?: IFetchQuoteResult;
  // What the quote answered: an earlier request's quote stays on screen
  // while the next one loads, never as the estimate for the new request
  quoteAmount?: string;
  quoteTokensKey?: string;
  isLoading: boolean;
  reason?: IEarnSwapReason;
};

const NO_QUOTE: ILoanSwapQuote = {
  amount: '',
  tokensKey: '',
  isLoading: false,
};

// Keep a Loan window's zero-balance fallback when its route is reopened,
// without changing the shared picker balance used by other Earn views.
let loanPinnedPayers = new Map<string, IEarnRouterPayToken>();
const loanPinnedPayerListeners = new Set<() => void>();
const pinnedPayerKey = (walletKey: string, tokenKey: string) =>
  JSON.stringify([walletKey, tokenKey]);
function updatePinnedPayer(key: string, payer?: IEarnRouterPayToken) {
  const next = new Map(loanPinnedPayers);
  if (payer) next.set(key, payer);
  else next.delete(key);
  loanPinnedPayers = next;
  loanPinnedPayerListeners.forEach((listener) => listener());
}
function subscribePinnedPayers(listener: () => void) {
  loanPinnedPayerListeners.add(listener);
  return () => loanPinnedPayerListeners.delete(listener);
}
const readPinnedPayers = () => loanPinnedPayers;

export type ILoanSwapPhase = 'idle' | 'preparing' | 'confirming' | 'landing';

// The pay token's own token, as the swap service takes it
const toSwapToken = (networkId: string, item: IEarnRouterPayToken) =>
  buildEarnSwapToken({
    networkId,
    token: item.token,
    priceUsd: item.priceUsd,
  });

function supplyScopes(route: ILoanRoute, account: IEarnSwapAccount) {
  return loanOperationKeys(
    {
      route,
      networkAccountId: account.accountId,
      accountAddress: account.address,
    },
    'supply',
  );
}

async function hasPriorSupply(keys: string[]) {
  const supplies = await Promise.all(
    keys.map((key) => readHeldEarnFunding(key)),
  );
  return supplies.some(Boolean);
}

export function useLoanPayWith({
  route,
  networkAccountId,
  expectedAccountAddress,
  areFactsCurrent = true,
  loanAccount,
  typedAmount,
  isLocked,
  canQuoteBridge = false,
  startKey,
  startWalletKey,
  markets,
}: {
  route?: ILoanRoute;
  // The account on the market's network: where the collateral lands and is
  // supplied from
  networkAccountId?: string;
  expectedAccountAddress?: string;
  areFactsCurrent?: boolean;
  // The wallet's account, for its account on a network it holds nothing on
  loanAccount: ILoanRouterAccount;
  // What the box holds: an amount of the pay token
  typedAmount: string;
  isLocked: boolean;
  // A bridge is quoted too where the form runs the whole payment across, so
  // its line says what lands (12-10)
  canQuoteBridge?: boolean;
  // The token to start on (the window opened again as it was left)
  startKey?: string;
  startWalletKey?: string;
  markets: IEarnDesktopMarketReserves[];
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const networkId = route?.market.networkId ?? '';
  const accountId = networkAccountId ?? '';
  const collateral = route?.collateral;
  const legacyWalletKey = JSON.stringify([
    loanAccount.accountId,
    loanAccount.indexedAccountId,
  ]);
  const depositToken = useMemo(
    () =>
      collateral && {
        address: collateral.address,
        isNative: !collateral.address,
      },
    [collateral],
  );
  const pay = usePayTokens({
    accountId,
    indexedAccountId: loanAccount.indexedAccountId,
    networkId,
    depositSymbol: collateral?.symbol ?? '',
    depositToken,
    supportsStandaloneSwap: canQuoteBridge,
    enabled: Boolean(route),
    acrossNetworks: true,
  });
  const ownerReady = Boolean(
    !pay.isExternalOwner || (pay.owner && pay.owner.isCurrent()),
  );
  const isPayBalanceCurrent = useCallback(
    () =>
      !pay.isExternalOwner || Boolean(pay.isLoaded && pay.owner?.isCurrent()),
    [pay.isExternalOwner, pay.isLoaded, pay.owner],
  );
  const walletKey = pay.isExternalOwner
    ? JSON.stringify([legacyWalletKey, pay.owner?.token ?? null])
    : legacyWalletKey;
  const requestScope = pay.isExternalOwner
    ? JSON.stringify([walletKey, pay.owner?.revision ?? null])
    : walletKey;
  // A token picked in the picker, kept on every market: one on another
  // network than the market's is bridged there
  const [pickedKeys, setPickedKeys] = useState(
    () =>
      new Map<string, string | undefined>([
        [startWalletKey ?? walletKey, startKey],
      ]),
  );
  useEffect(() => {
    if (
      !startKey ||
      !startWalletKey ||
      startWalletKey !== walletKey ||
      !ownerReady ||
      (pay.owner && !pay.owner.isCurrent())
    )
      return;
    setPickedKeys((current) =>
      current.has(walletKey)
        ? current
        : new Map(current).set(walletKey, startKey),
    );
  }, [ownerReady, pay.owner, startKey, startWalletKey, walletKey]);
  const pickRevisionRef = useRef(0);
  const pinnedPayers = useSyncExternalStore(
    subscribePinnedPayers,
    readPinnedPayers,
  );
  const pickedKey = ownerReady ? pickedKeys.get(walletKey) : undefined;
  const setPickedKey = useCallback(
    (key: string | undefined) => {
      pickRevisionRef.current += 1;
      setPickedKeys((current) => new Map(current).set(walletKey, key));
      if (key) updatePinnedPayer(pinnedPayerKey(walletKey, key));
    },
    [walletKey],
  );
  const pinPayer = useCallback(
    (payer: IEarnRouterPayToken) => {
      if (!ownerReady || (pay.owner && !pay.owner.isCurrent())) return;
      setPickedKey(payer.key);
      updatePinnedPayer(pinnedPayerKey(walletKey, payer.key), payer);
      rememberPickedPayTokenIfMissing(
        payer.networkId,
        payer,
        pay.owner,
        pay.pickerOwnerKey,
      );
    },
    [ownerReady, pay.owner, pay.pickerOwnerKey, setPickedKey, walletKey],
  );
  const [keptWrappedPick, setKeptWrappedPick] = useState<{
    walletKey: string;
    key: string;
    token: IEarnRouterPayToken;
  }>();
  const [pendingPick, setPendingPick] = useState<{
    requestScope: string;
    token: IEarnRouterPayToken;
    isResolving: boolean;
  }>();
  const isPayerSelectionPending =
    pendingPick?.requestScope === requestScope && pendingPick.isResolving;
  const selectionRevisionRef = useRef(0);
  const [selectionRevision, setSelectionRevision] = useState(0);
  const isPaymentSelectionCurrent = useCallback(
    () => selectionRevisionRef.current === selectionRevision,
    [selectionRevision],
  );
  const [swapPhase, setSwapPhase] = useState<ILoanSwapPhase>('idle');
  const isFrozen = isLocked || swapPhase !== 'idle';
  const pinnedPayer = pickedKey
    ? pinnedPayers.get(pinnedPayerKey(walletKey, pickedKey))
    : undefined;
  const picked =
    (pendingPick?.requestScope === requestScope &&
    pendingPick.token.key === pickedKey
      ? pendingPick.token
      : undefined) ??
    (pinnedPayer?.key === pickedKey
      ? (findPayToken(pay.heldTokens, pickedKey) ?? pinnedPayer)
      : findPayToken(pay.tokens, pickedKey)) ??
    (keptWrappedPick &&
    keptWrappedPick.walletKey === walletKey &&
    keptWrappedPick.key === pickedKey &&
    keptWrappedPick.token.accountId === accountId &&
    keptWrappedPick.token.networkId === networkId
      ? keptWrappedPick.token
      : undefined);
  // What pays for a market's collateral: the token picked, else what the
  // wallet holds on the market's network, the collateral first, and only
  // then another network (LOANS-01). The window asks for each market's card
  // too
  const { heldTokens } = pay;
  const payTokenFor = useCallback(
    (collateralSymbol: string, marketNetworkId?: string) =>
      picked ?? pickLoanPayToken(heldTokens, collateralSymbol, marketNetworkId),
    [heldTokens, picked],
  );
  const payToken = collateral
    ? payTokenFor(collateral.symbol, networkId || undefined)
    : undefined;
  const candidateWrappedFundingToken = useMemo(
    () => getLoanWrappedFundingToken({ route, payToken, accountId, markets }),
    [route, payToken, accountId, markets],
  );
  // From another network what pays is bridged, whatever token it is (a
  // wrapped pay is on the market's own network), so the swap's accounts and
  // its funding record do not depend on the wrapped pick
  const isBridging = Boolean(
    route && payToken && payToken.networkId !== route.collateral.networkId,
  );
  const canSpendPayToken =
    (!isBridging && !payToken?.isHoldingFallback) ||
    new BigNumber(payToken?.amount ?? '0').gt(0);
  // Where what pays is: the market's network unless it bridges
  const payNetworkId = isBridging
    ? payToken?.networkId || networkId
    : networkId;

  // The account on the market's network: where a bridge's tokens land, and
  // the one that pays a swap there
  const { result: marketAccount } = usePromiseResult(async () => {
    if (!accountId || !networkId) return undefined;
    if (
      pay.isExternalOwner &&
      (!pay.owner ||
        !pay.owner.isCurrent() ||
        !(await pay.owner.verifyCurrent()) ||
        !pay.owner.isCurrent())
    )
      return undefined;
    const address = await backgroundApiProxy.serviceAccount
      .getAccountAddressForApi({ accountId, networkId })
      .catch(() => undefined);
    if (
      pay.isExternalOwner &&
      (!pay.owner ||
        !pay.owner.isCurrent() ||
        !(await pay.owner.verifyCurrent()) ||
        !pay.owner.isCurrent())
    )
      return undefined;
    if (
      address &&
      expectedAccountAddress &&
      !isTaskAccountAddress(
        { accountAddress: expectedAccountAddress, networkId },
        address,
      )
    )
      return undefined;
    return address
      ? { account: { accountId, networkId, address }, requestScope }
      : undefined;
  }, [
    accountId,
    networkId,
    expectedAccountAddress,
    pay.isExternalOwner,
    pay.owner,
    requestScope,
  ]);
  const account =
    marketAccount?.account.accountId === accountId &&
    marketAccount.account.networkId === networkId &&
    marketAccount.requestScope === requestScope &&
    (!pay.isExternalOwner || Boolean(pay.owner?.isCurrent())) &&
    (!expectedAccountAddress ||
      isTaskAccountAddress(
        { accountAddress: expectedAccountAddress, networkId },
        marketAccount.account.address,
      ))
      ? marketAccount.account
      : undefined;
  // Picker entries can outlive a wallet switch. Bind the payer to the
  // current wallet before using the pick for a quote or a transaction.
  const payTokenAccountId = payToken?.accountId;
  const [bridgePayerRetry, setBridgePayerRetry] = useState(0);
  const { result: bridgePayer } = usePromiseResult(async () => {
    if (
      !isBridging ||
      !payNetworkId ||
      !payTokenAccountId ||
      networkUtils.isAllNetwork({ networkId: payNetworkId })
    ) {
      return undefined;
    }
    if (
      pay.isExternalOwner &&
      (!pay.owner ||
        !pay.owner.isCurrent() ||
        !(await pay.owner.verifyCurrent()) ||
        !pay.owner.isCurrent())
    )
      return undefined;
    const payer = await backgroundApiProxy.serviceAccount
      .getAccountAddressInfoForApi({
        accountId: payTokenAccountId,
        networkId: payNetworkId,
      })
      .catch(() => undefined);
    if (
      pay.isExternalOwner &&
      (!pay.owner ||
        !pay.owner.isCurrent() ||
        !(await pay.owner.verifyCurrent()) ||
        !pay.owner.isCurrent())
    )
      return undefined;
    const matchesWallet = loanAccount.accountId
      ? payTokenAccountId === loanAccount.accountId
      : Boolean(
          loanAccount.indexedAccountId &&
          payer?.account.indexedAccountId === loanAccount.indexedAccountId,
        );
    if (
      !matchesWallet ||
      payer?.account.id !== payTokenAccountId ||
      !payer.address
    ) {
      return undefined;
    }
    return {
      walletKey: requestScope,
      revision: bridgePayerRetry,
      account: {
        accountId: payTokenAccountId,
        networkId: payNetworkId,
        address: payer.address,
      },
    };
  }, [
    bridgePayerRetry,
    isBridging,
    loanAccount,
    payNetworkId,
    payTokenAccountId,
    pay.isExternalOwner,
    pay.owner,
    requestScope,
  ]);
  let fromAccount = account;
  if (isBridging) {
    fromAccount =
      bridgePayer?.walletKey === requestScope &&
      (!pay.isExternalOwner || Boolean(pay.owner?.isCurrent())) &&
      bridgePayer.revision === bridgePayerRetry &&
      bridgePayer.account.networkId === payNetworkId &&
      bridgePayer.account.accountId === payTokenAccountId
        ? bridgePayer.account
        : undefined;
  }
  const toAccount = isBridging ? account : undefined;
  const isPayerBound = Boolean(
    payToken &&
    fromAccount &&
    payToken.networkId === fromAccount.networkId &&
    (!payToken.accountId || payToken.accountId === fromAccount.accountId),
  );
  // What the pay token's network's coin keeps back for fees, as the Swap
  // page's Max does
  const isNativePay = Boolean(
    payToken ? payToken.token.isNative : collateral && !collateral.address,
  );
  const { result: nativeConfig } = usePromiseResult(async () => {
    if (!isNativePay || !payNetworkId) return undefined;
    const config = await backgroundApiProxy.serviceSwap
      .fetchSwapNativeTokenConfig({ networkId: payNetworkId })
      .catch(() => undefined);
    return { networkId: payNetworkId, config };
  }, [isNativePay, payNetworkId]);
  const isNativeReserveReady = Boolean(
    !isNativePay ||
    (nativeConfig?.networkId === payNetworkId && nativeConfig.config),
  );
  const nativeReserveGas =
    nativeConfig?.networkId === payNetworkId
      ? nativeConfig.config?.reserveGas
      : undefined;
  let payMax: string | undefined;
  if (payToken && isNativePay && new BigNumber(payToken.amount).isZero()) {
    payMax = '0';
  } else if (payToken && isNativeReserveReady) {
    payMax = getEarnSwapPayMax({
      balance: payToken.amount,
      isNative: payToken.token.isNative,
      reserveGas: nativeReserveGas,
      decimals: Math.min(payToken.token.decimals, 8),
    });
  }

  // The swap's two tokens, each on its own network
  const fromToken = useMemo(
    () =>
      payToken && payNetworkId
        ? toSwapToken(payNetworkId, payToken)
        : undefined,
    [payNetworkId, payToken],
  );
  const toToken = useMemo(
    () =>
      collateral && networkId
        ? buildLoanSwapOutput({ networkId, collateral, heldTokens, accountId })
        : undefined,
    [accountId, collateral, heldTokens, networkId],
  );
  const fundingKey = useMemo(() => {
    if (!route || !fromAccount || !account || !fromToken || !toToken) return '';
    return JSON.stringify([
      'loan',
      fromAccount.accountId,
      fromAccount.networkId,
      normalizeTaskAccountAddress(fromAccount.networkId, fromAccount.address),
      account.accountId,
      account.networkId,
      normalizeTaskAccountAddress(account.networkId, account.address),
      normalizeTaskAccountAddress(
        fromToken.networkId,
        fromToken.contractAddress,
      ),
      fromToken.isNative,
      normalizeTaskAccountAddress(toToken.networkId, toToken.contractAddress),
      toToken.isNative,
      route.market.provider.toLowerCase(),
      normalizeTaskAccountAddress(
        account.networkId,
        route.market.marketAddress,
      ),
      normalizeTaskAccountAddress(
        account.networkId,
        route.collateral.reserveAddress,
      ),
      normalizeTaskAccountAddress(
        account.networkId,
        route.borrow.reserveAddress,
      ),
    ]);
  }, [account, fromAccount, fromToken, route, toToken]);
  const retainedFunding = useEarnFunding(fundingKey);
  // Recovery can run after the local confirmation closes without unlocking the scope.
  const staleClaimUuid =
    retainedFunding?.status === 'unknown' &&
    fundingKey &&
    !isEarnFundingActive(fundingKey)
      ? retainedFunding.swapTxUuid
      : undefined;
  useEffect(() => {
    if (!fundingKey || !staleClaimUuid) return;
    void recoverEarnSwapFunding(fundingKey).catch(() => undefined);
  }, [fundingKey, staleClaimUuid]);
  // A retained conversion keeps its receipt until it is consumed, released
  // (releaseFundedSwap); the wrapped token is supplied directly
  // only after that
  const wrappedFundingToken = retainedFunding
    ? undefined
    : candidateWrappedFundingToken;
  const keepWrappedPick = useCallback(() => {
    // The wallet omits zero-balance holdings after a full supply.
    if (wrappedFundingToken && picked && pickedKey) {
      setKeptWrappedPick({ walletKey, key: pickedKey, token: picked });
    }
  }, [picked, pickedKey, walletKey, wrappedFundingToken]);
  const path = route
    ? getLoanPayPathForToken({ route, payToken, wrappedFundingToken })
    : 'direct';
  const isSwapping = path !== 'direct';
  // A new combined same-network swap only where its own receipt proves what it
  // delivered; where the ways row runs, a standalone two-step swap (12-10) can
  // also bring a contract token on non-EVM networks such as Solana Kamino
  const canVerifyCombinedSwapOutput = Boolean(
    !isBridging &&
    fromToken &&
    toToken &&
    !tokenRebaseUtils.isScalingBalanceMultiplier(fromToken.balanceMultiplier) &&
    canVerifyEarnSwapOutput({
      payNetworkId: fromToken.networkId,
      token: toToken,
    }),
  );
  const canRunStandaloneSwap = Boolean(
    !isBridging &&
    canQuoteBridge &&
    fromToken &&
    toToken &&
    !tokenRebaseUtils.isScalingBalanceMultiplier(fromToken.balanceMultiplier) &&
    canVerifyEarnStandaloneSwapOutput({
      payNetworkId: fromToken.networkId,
      token: toToken,
    }),
  );
  const isStandaloneSwap =
    isSwapping &&
    !isBridging &&
    !canVerifyCombinedSwapOutput &&
    canRunStandaloneSwap;
  const canVerifySwapOutput = isBridging
    ? Boolean(
        fromToken && toToken && canVerifyEarnBridgeAmounts(fromToken, toToken),
      )
    : canVerifyCombinedSwapOutput || canRunStandaloneSwap;
  // A refreshed multiplier may invalidate an in-flight quote without changing
  // the recovery key for payments that already went out.
  const scope = useCommittedEarnScopeGuard(
    JSON.stringify([fundingKey, canVerifySwapOutput]),
  );
  const releaseFundedSwap = useCallback(async () => {
    if (fundingKey && getEarnFunding(fundingKey)?.status === 'funded') {
      await releaseEarnFunding(fundingKey);
    }
  }, [fundingKey]);
  const [isRecheckingFunding, setIsRecheckingFunding] = useState(false);
  const reconcileFunding = useCallback(async () => {
    if (!fundingKey || !fromToken || !toToken || !fromAccount || !account)
      return;
    const isCurrent = scope.capture();
    setIsRecheckingFunding(true);
    try {
      await reconcileEarnSwapFunding({
        scope: fundingKey,
        fromToken,
        toToken,
        account: fromAccount,
        toAccount,
      });
    } catch {
      if (isCurrent()) {
        Toast.error({
          title: intl.formatMessage({ id: ETranslations.global_failed }),
        });
      }
    } finally {
      if (isCurrent()) setIsRecheckingFunding(false);
    }
  }, [
    account,
    fromAccount,
    fromToken,
    fundingKey,
    intl,
    scope,
    toAccount,
    toToken,
  ]);

  // What the swap service quotes for the amount, asked again as it changes.
  // Asked for the tokens and the amount, not for the token objects: a
  // refresh that builds them again asks nothing new
  const [quoteState, setQuoteState] = useState<ILoanSwapQuote>(NO_QUOTE);
  const amount = new BigNumber(typedAmount);
  const hasAmount = amount.isFinite() && amount.gt(0);
  const amountKey = hasAmount ? amount.toFixed() : '';
  const tokensRef = useRef({ fromToken, toToken });
  tokensRef.current = { fromToken, toToken };
  const tokensKey = [fromToken, toToken]
    .map((token) =>
      token
        ? [
            token.networkId,
            token.contractAddress,
            token.isNative ? 'native' : '',
            token.decimals,
          ].join(':')
        : '',
    )
    .join('>');
  const canQuote =
    areFactsCurrent &&
    (!isBridging || canQuoteBridge) &&
    !isPayerSelectionPending &&
    ownerReady &&
    (!pay.isExternalOwner || pay.isLoaded) &&
    isSwapping &&
    canVerifySwapOutput &&
    canSpendPayToken &&
    isPayerBound &&
    Boolean(amountKey && toToken && fromAccount && account);
  useEffect(() => {
    // While the press runs the estimate stays as it went to the wallet
    if (isFrozen) {
      return undefined;
    }
    if (!canQuote) {
      setQuoteState(NO_QUOTE);
      return undefined;
    }
    const controller = new AbortController();
    const isQuoteCurrent = () =>
      !controller.signal.aborted &&
      (!pay.isExternalOwner || Boolean(pay.owner?.isCurrent()));
    setQuoteState((prev) => ({
      amount: amountKey,
      tokensKey,
      // Another amount's quote stays (dimmed) while this one's is asked for
      quote: prev.quote,
      quoteAmount: prev.quoteAmount,
      quoteTokensKey: prev.quoteTokensKey,
      isLoading: true,
    }));
    const timer = setTimeout(() => {
      if (!isQuoteCurrent()) return;
      const tokens = tokensRef.current;
      if (!tokens.fromToken || !tokens.toToken) {
        return;
      }
      fetchEarnSwapQuote({
        fromToken: tokens.fromToken,
        toToken: tokens.toToken,
        amount: amountKey,
        account: fromAccount,
        toAccount,
        signal: controller.signal,
        standalone: isBridging || isStandaloneSwap,
        onBest: (quote) => {
          if (isQuoteCurrent())
            setQuoteState({
              amount: amountKey,
              tokensKey,
              quote,
              quoteAmount: amountKey,
              quoteTokensKey: tokensKey,
              isLoading: true,
            });
        },
      })
        .then((quote) => {
          if (isQuoteCurrent())
            setQuoteState({
              amount: amountKey,
              tokensKey,
              quote,
              quoteAmount: amountKey,
              quoteTokensKey: tokensKey,
              isLoading: false,
            });
        })
        .catch((error: unknown) => {
          if (isQuoteCurrent()) {
            setQuoteState({
              amount: amountKey,
              tokensKey,
              isLoading: false,
              reason: error instanceof EarnSwapError ? error.reason : 'noRoute',
            });
          }
        });
    }, QUOTE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    amountKey,
    canQuote,
    fromAccount,
    isBridging,
    isFrozen,
    isStandaloneSwap,
    pay.isExternalOwner,
    pay.owner,
    toAccount,
    tokensKey,
  ]);
  // The collateral the amount brings, once quoted for exactly this amount
  // between exactly these tokens
  const isQuoteFor = (value: string) =>
    quoteState.amount === value && quoteState.tokensKey === tokensKey;
  const quoteFor = (value: string) =>
    canVerifySwapOutput &&
    (!pay.isExternalOwner || pay.owner?.isCurrent()) &&
    quoteState.quoteAmount === value &&
    quoteState.quoteTokensKey === tokensKey &&
    quoteState.quote?.toAmount
      ? quoteState.quote.toAmount
      : undefined;
  const estimatedSupply = canQuote ? quoteFor(amountKey) : undefined;
  // Keep the last amount's estimate dimmed while this one's is quoted; a
  // quote between other tokens says nothing about this pair
  const shownSupply =
    (canQuote &&
      quoteState.quoteTokensKey === tokensKey &&
      quoteState.quote?.toAmount) ||
    undefined;
  const isQuoting =
    canQuote && (quoteState.isLoading || !isQuoteFor(amountKey));
  const hasNoRoute =
    canQuote &&
    !quoteState.isLoading &&
    isQuoteFor(amountKey) &&
    Boolean(quoteState.reason) &&
    quoteState.reason !== 'cancelled';

  // ---------- The picker ----------

  const [{ currencyInfo, useGasAccountByDefault }] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [{ swapShowLpTokensOnly }] = useTokenSelectorFilterPersistAtom();
  const isWide = useIsEarnDesktopDesign();
  // The picker opens on the market's network: the wallet's tokens there
  const payTokenAddressesKey = useMemo(
    () =>
      heldTokens
        .filter((item) => item.networkId === networkId)
        .map(getPayTokenAddress)
        .filter(Boolean)
        .join(','),
    [heldTokens, networkId],
  );
  // Read ahead, so the picker's first open is complete
  useEffect(() => {
    if (!networkId) {
      return;
    }
    void preloadEarnPayWithTokenSelect();
    void readPayWithPickerNetwork(networkId);
    if (pay.isExternalOwner) return;
    if (accountId) {
      void readPayWithPickerAccountAddress({ accountId, networkId });
    }
    void warmPayWithPickerTokens({
      accountId,
      networkId,
      currencyId: currencyInfo.id,
      showLpTokensOnly: swapShowLpTokensOnly,
      isWide,
      payTokenAddresses: payTokenAddressesKey
        ? payTokenAddressesKey.split(',')
        : [],
    });
    // Read once per network and account: the picker reads its own after
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, networkId, pay.isExternalOwner]);

  // Picking another token starts the amount over, as an amount of the last
  // token means nothing in this one: `onPicked` hears whether it changed
  const pickerScope = useCommittedEarnScopeGuard(
    JSON.stringify([requestScope, accountId, networkId, route?.key]),
  );
  const pickerRevisionRef = useRef(0);
  const openPicker = useCallback(
    (
      onPicked: (isNewToken: boolean) => void,
      verifiedWrappedBalance?: string,
    ) => {
      if (!networkId) {
        return;
      }
      if (!ownerReady || (pay.owner && !pay.owner.isCurrent())) return;
      pickerRevisionRef.current += 1;
      const pickerRevision = pickerRevisionRef.current;
      const isPickerCurrent = pickerScope.capture();
      navigation.pushModal(EModalRoutes.StakingModal, {
        screen: EModalStakingRoutes.EarnPayWithTokenSelect,
        params: {
          accountId,
          networkId,
          payTokenAddresses: payTokenAddressesKey
            ? payTokenAddressesKey.split(',')
            : [],
          selectedToken: payToken
            ? {
                address: payToken.token.address,
                isNative: Boolean(payToken.token.isNative),
                networkId: payToken.networkId,
                payWithAccountId:
                  fromAccount?.accountId === payToken.accountId
                    ? fromAccount?.accountId
                    : undefined,
              }
            : undefined,
          selectedPayWithAccountId: payToken?.accountId,
          verifiedBalance:
            wrappedFundingToken && verifiedWrappedBalance !== undefined
              ? {
                  address: wrappedFundingToken.address,
                  amount: verifiedWrappedBalance,
                }
              : undefined,
          // Swap's network column too: a token on another network is bridged
          // to the market's first (11-05). All Networks lists the wallet's
          // tokens and the column sums them, as the deposit modal's picker
          acrossNetworks: true,
          externalOwner: pay.owner,
          heldTokens: heldTokens.map((item) => ({
            ...toPayTokenSwapToken(item),
            payWithAccountId: item.accountId,
            payerLabel: item.payerLabel,
          })),
          accountIdByNetwork: Object.fromEntries(
            heldTokens.flatMap((item) =>
              item.accountId ? [[item.networkId, item.accountId]] : [],
            ),
          ),
          onSelect: (token: IEarnPayWithToken) => {
            void (async () => {
              if (
                pickerRevision !== pickerRevisionRef.current ||
                !isPickerCurrent() ||
                (pay.owner && !pay.owner.isCurrent())
              ) {
                return;
              }
              pickerScope.invalidate();
              scope.invalidate();
              selectionRevisionRef.current += 1;
              setSelectionRevision(selectionRevisionRef.current);
              const isSelectionCurrent = pickerScope.capture();
              let tokenAccountId =
                token.payWithAccountId ??
                (token.networkId === networkId
                  ? accountId
                  : heldTokens.find(
                      (held) => held.networkId === token.networkId,
                    )?.accountId);
              const pickOptions = {
                depositToken: collateral
                  ? {
                      address: collateral.address,
                      isNative: !collateral.address,
                    }
                  : undefined,
                depositSymbol: collateral?.symbol ?? '',
                depositNetworkId: networkId,
              };
              const tokenWithoutBalance = {
                ...token,
                balanceParsed: '0',
                fiatValue: '0',
              };
              let reportedSelection = false;
              if (!tokenAccountId) {
                const pending = toPickedPayToken({
                  ...pickOptions,
                  token: tokenWithoutBalance,
                  tokens: [],
                });
                setPendingPick({
                  requestScope,
                  token: pending,
                  isResolving: true,
                });
                setPickedKey(pending.key);
                reportedSelection = true;
                onPicked(pending.key !== payToken?.key);
                const owner = pay.owner;
                const verifyOwner = async () =>
                  owner?.isCurrent() &&
                  (await owner.verifyCurrent()) &&
                  owner.isCurrent();
                try {
                  if (
                    (pay.isExternalOwner && !(await verifyOwner())) ||
                    !isSelectionCurrent()
                  )
                    return;
                  const source = await getLoanNetworkAccountId({
                    account: loanAccount,
                    networkId: token.networkId,
                  });
                  if (
                    (pay.isExternalOwner && !(await verifyOwner())) ||
                    !isSelectionCurrent()
                  )
                    return;
                  if (
                    !source ||
                    (pay.isExternalOwner &&
                      loanAccount.accountId &&
                      source !== loanAccount.accountId)
                  ) {
                    Toast.error({
                      title: intl.formatMessage({
                        id: ETranslations.global_failed,
                      }),
                    });
                    return;
                  }
                  tokenAccountId = source;
                } catch {
                  if (isSelectionCurrent() && (!owner || owner.isCurrent())) {
                    Toast.error({
                      title: intl.formatMessage({
                        id: ETranslations.global_failed,
                      }),
                    });
                  }
                  return;
                } finally {
                  setPendingPick((current) =>
                    current?.token === pending
                      ? { ...current, isResolving: false }
                      : current,
                  );
                }
              }
              const item = toPickedPayToken({
                ...pickOptions,
                accountId: tokenAccountId,
                token:
                  token.payWithAccountId || token.networkId === networkId
                    ? token
                    : tokenWithoutBalance,
                tokens: heldTokens,
              });
              const isCachedPick = !heldTokens.some(
                (holding) => holding.key === item.key,
              );
              // Keep the exact source when a refreshed list drops its zero balance.
              const selection =
                !isCachedPick && token.payWithAccountId
                  ? {
                      ...toPickedPayToken({
                        ...pickOptions,
                        accountId: tokenAccountId,
                        token: { ...token, balanceParsed: '0', fiatValue: '0' },
                        tokens: [],
                      }),
                      isHoldingFallback: true,
                    }
                  : item;
              if (selection !== item) {
                pinPayer(selection);
              } else {
                if (isCachedPick) {
                  rememberPickedPayToken(
                    token.networkId,
                    selection,
                    undefined,
                    pay.owner,
                    pay.pickerOwnerKey,
                  );
                }
                setPickedKey(selection.key);
              }
              setPendingPick(undefined);
              if (!reportedSelection) onPicked(item.key !== payToken?.key);
              if (item.accountId) {
                if (isCachedPick) {
                  void refreshPickedPayToken({
                    accountId: item.accountId,
                    networkId: token.networkId,
                    item,
                    owner: pay.owner,
                    pickerOwnerKey: pay.pickerOwnerKey,
                  });
                }
                if (
                  isBridging &&
                  !fromAccount &&
                  item.networkId === payNetworkId &&
                  item.accountId === payTokenAccountId
                ) {
                  setBridgePayerRetry((revision) => revision + 1);
                }
              }
            })();
          },
        },
      });
    },
    [
      accountId,
      collateral,
      fromAccount,
      heldTokens,
      isBridging,
      intl,
      loanAccount,
      navigation,
      networkId,
      ownerReady,
      pay.owner,
      pay.pickerOwnerKey,
      pay.isExternalOwner,
      payNetworkId,
      payToken,
      payTokenAccountId,
      payTokenAddressesKey,
      pinPayer,
      pickerScope,
      requestScope,
      scope,
      setPickedKey,
      wrappedFundingToken,
    ],
  );

  // ---------- The swap or the bridge ----------

  // Signed where it pays: the pay token's network
  const { navigationToTxConfirm } = useSignatureConfirm({
    accountId: fromAccount?.accountId ?? accountId,
    networkId: fromAccount?.networkId ?? networkId,
  });
  // In the Swap history, as any swap: the in-app notice follows it to the end
  const recordSwap = useCallback(
    async (
      txId: string,
      prepared: IEarnSwapPrepared,
      sent?: ISendTxOnSuccessData,
    ) => {
      await persistEarnSwapHistory({
        txId,
        swapInfo: prepared.execution.swapInfo,
        sent,
        currencyInfo,
      });
    },
    [currencyInfo],
  );

  const runRef = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    runRef.current?.abort();
    setSwapPhase('idle');
    setIsRecheckingFunding(false);
    return () => runRef.current?.abort();
  }, [scope]);
  // What pays stays the pick while a payment it starts is out (a swap, or
  // the whole payment across, 12-10): a balance spent to zero, or what lands
  // on the market's network, leaves Pay with where it was
  const heldDefaultRef = useRef<
    { wasDefault: boolean; revision: number } | undefined
  >(undefined);
  const holdPayer = useCallback(() => {
    if (!payToken || !collateral || !fromAccount) return;
    const wasDefault = pickedKey === undefined;
    if (heldTokens.includes(payToken)) {
      pinPayer({
        ...toPickedPayToken({
          token: {
            ...toPayTokenSwapToken(payToken),
            payWithAccountId: fromAccount.accountId,
            balanceParsed: '0',
            fiatValue: '0',
          },
          tokens: [],
          depositToken: {
            address: collateral.address,
            isNative: !collateral.address,
          },
          depositSymbol: collateral.symbol,
          depositNetworkId: networkId,
          accountId: fromAccount.accountId,
        }),
        isHoldingFallback: true,
      });
    } else {
      setPickedKey(payToken.key);
    }
    heldDefaultRef.current = {
      wasDefault,
      revision: pickRevisionRef.current,
    };
  }, [
    collateral,
    fromAccount,
    heldTokens,
    networkId,
    payToken,
    pickedKey,
    pinPayer,
    setPickedKey,
  ]);
  const releaseHeldPayer = useCallback(() => {
    const held = heldDefaultRef.current;
    heldDefaultRef.current = undefined;
    if (
      held?.wasDefault &&
      pickRevisionRef.current === held.revision &&
      !getEarnFunding(fundingKey)
    ) {
      setPickedKey(undefined);
    }
  }, [fundingKey, setPickedKey]);
  /**
   * One press's swap or bridge: a fresh quote, the wallet's confirm on the
   * pay token's network, the wait for what it brings to land on the market's
   * (a bridge, until it is out on the other side). What it brought (rounded
   * down to what the market takes), or nothing when it was rejected or failed
   * (a toast says why)
   */
  const swap = useCallback(
    async ({
      payAmount,
      isSendCurrent,
    }: {
      payAmount: string;
      isSendCurrent?: () => boolean;
    }): Promise<
      | {
          amount: string;
          balance?: string;
          receipt: { scope: string; txId: string };
        }
      | undefined
    > => {
      if (
        !route ||
        isPayerSelectionPending ||
        !isPaymentSelectionCurrent() ||
        !fromAccount ||
        !account ||
        !fromToken ||
        !toToken ||
        !collateral ||
        !payToken ||
        !isPayerBound
      ) {
        return undefined;
      }
      if (!fundingKey) return undefined;
      const isCurrent = scope.capture();
      if (!isCurrent() || (isSendCurrent && !isSendCurrent())) return undefined;
      const wasDefaultPayer = pickedKey === undefined;
      holdPayer();
      const pinnedRevision = pickRevisionRef.current;
      const restoreDefaultPayer = () => {
        if (
          wasDefaultPayer &&
          isCurrent() &&
          pickRevisionRef.current === pinnedRevision
        ) {
          setPickedKey(undefined);
        }
      };
      const conflictScopes = supplyScopes(route, account);
      let retained: Awaited<ReturnType<typeof readHeldEarnFunding>>;
      try {
        const priorSupply = await hasPriorSupply(conflictScopes);
        if (!isCurrent() || (isSendCurrent && !isSendCurrent()))
          return undefined;
        if (priorSupply) {
          restoreDefaultPayer();
          return undefined;
        }
        retained = await readHeldEarnFunding(fundingKey);
      } catch {
        if (isCurrent()) {
          restoreDefaultPayer();
          Toast.error({
            title: intl.formatMessage({ id: ETranslations.global_failed }),
          });
        }
        return undefined;
      }
      if (!isCurrent() || (isSendCurrent && !isSendCurrent())) return undefined;
      if (retained?.status === 'funded') {
        const previous = retained;
        try {
          const canContinue = () => {
            const current = getEarnFunding(fundingKey);
            return (
              isCurrent() &&
              (!isSendCurrent || isSendCurrent()) &&
              current?.status === 'funded' &&
              current.txId === previous.txId &&
              current.receivedAmount === previous.receivedAmount
            );
          };

          // Do not resume an old service-only amount without verifying the credit.
          const evidence = await readEarnSwapCredit({
            txId: previous.txId,
            sender: fromAccount,
            receiver: account,
            token: toToken,
          });
          if (!canContinue()) return undefined;
          if (!evidence && !isBridging && canVerifyCombinedSwapOutput)
            throw new EarnSwapError('unknown');
          const balance = await readEarnSwapBalance({
            token: toToken,
            account,
          });
          if (!canContinue()) return undefined;
          let receivedAmount = '0';
          if (evidence?.type === 'credit')
            receivedAmount = BigNumber.min(
              previous.receivedAmount,
              evidence.amount,
            ).toFixed();

          const resumedAmount = getEarnSwapDepositAmount({
            receivedAmount,
            balanceAfter: balance,
            decimals: Math.min(collateral.decimals, 8),
          });
          if (new BigNumber(resumedAmount).gt(0)) {
            return {
              amount: resumedAmount,
              balance,
              receipt: { scope: fundingKey, txId: previous.txId },
            };
          }
          if (balance !== undefined) {
            // Nothing to carry on with: the swap's tokens have left the wallet,
            // or its receipt shows it brought none
            await finishUnquantifiedEarnSwap({
              scope: fundingKey,
              txId: previous.txId,
              account: fromAccount,
              receiver: account,
              expectedStatus: 'funded',
              isCurrent: canContinue,
            });
            if (!getEarnFunding(fundingKey)) restoreDefaultPayer();
            return undefined;
          }
        } catch {
          if (!isCurrent()) return undefined;
        }
        Toast.error({
          title: intl.formatMessage({ id: ETranslations.global_failed }),
        });
        return undefined;
      }
      // A destination transaction can batch multiple orders. The retained
      // record above can still be reconciled without starting another bridge.
      if (
        retained ||
        !canSpendPayToken ||
        isBridging ||
        !canVerifyCombinedSwapOutput
      ) {
        if (!retained) restoreDefaultPayer();
        return undefined;
      }
      const reservation = reserveEarnFunding(fundingKey, {
        amount: payAmount,
        conflictScopes,
      });
      if (!reservation) {
        restoreDefaultPayer();
        return undefined;
      }
      const controller = new AbortController();
      runRef.current = controller;
      const { signal } = controller;
      setSwapPhase('preparing');
      let confirmationOwnsReservation = false;
      let txId: string | undefined;
      try {
        // The one on screen may be a while old
        const freshQuote = await fetchEarnSwapQuote({
          fromToken,
          toToken,
          amount: payAmount,
          account: fromAccount,
          toAccount,
          signal,
        });
        if (
          !isCurrent() ||
          signal.aborted ||
          (isSendCurrent && !isSendCurrent())
        )
          throw new EarnSwapError('cancelled');
        setQuoteState({
          amount: payAmount,
          tokensKey,
          quote: freshQuote,
          quoteAmount: payAmount,
          quoteTokensKey: tokensKey,
          isLoading: false,
        });
        const prepared = await prepareEarnSwap({
          quote: freshQuote,
          fromToken,
          toToken,
          amount: payAmount,
          account: fromAccount,
          toAccount,
        });
        if (
          signal.aborted ||
          !isCurrent() ||
          (isSendCurrent && !isSendCurrent())
        ) {
          throw new EarnSwapError('cancelled');
        }
        setSwapPhase('confirming');
        let activePrepared = prepared;
        let waitPromise: ReturnType<typeof waitForEarnSwap> | undefined;
        const swapRecovery = createEarnSwapRecovery({
          prepared: activePrepared,
          currencyInfo,
        });
        confirmationOwnsReservation = true;
        const sent = await confirmEarnSwap({
          prepared: activePrepared,
          reservation,
          fundingKey,
          isCurrent,
          isSendCurrent,
          signal,
          navigateToConfirm: navigationToTxConfirm,
          swapRecovery,
          onPreparedChange: (nextPrepared) => {
            activePrepared = nextPrepared;
          },
          reviewDialog: {
            intl,
            currencyInfo,
            currencyMap,
            useGasAccountByDefault,
            rebuildPrepared: async (slippagePercentage) => {
              const rebuiltPrepared = await prepareEarnSwap({
                quote: freshQuote,
                fromToken,
                toToken,
                amount: payAmount,
                account: fromAccount,
                toAccount,
                slippageOverride: slippagePercentage,
              });
              return {
                prepared: rebuiltPrepared,
                swapRecovery: createEarnSwapRecovery({
                  prepared: rebuiltPrepared,
                  currencyInfo,
                }),
              };
            },
          },
          onAccepted: async (acceptedId, accepted) => {
            try {
              await recordSwap(acceptedId, activePrepared, accepted);
            } catch {
              throw new EarnSwapError('unknown');
            }
            if (!accepted || !isCurrent() || signal.aborted) return;
            setSwapPhase('landing');
            waitPromise = waitForEarnSwap({
              txId: acceptedId,
              prepared: activePrepared,
              toToken,
              account: fromAccount,
              toAccount,
              signal,
            });
            void waitPromise.catch(() => undefined);
          },
        });
        if (!sent) {
          if (isCurrent()) setSwapPhase('idle');
          // Nothing went out: the default payer is back in charge
          if (!getEarnFunding(fundingKey)) restoreDefaultPayer();
          return undefined;
        }
        if (!isCurrent()) return undefined;
        txId = sent.signedTx.txid;
        setSwapPhase('landing');
        const { receivedAmount } = await (waitPromise ??
          waitForEarnSwap({
            txId,
            prepared: activePrepared,
            toToken,
            account: fromAccount,
            toAccount,
            signal,
          }));
        if (!receivedAmount) {
          // Landed with no amount to carry on with: its tokens are in the
          // wallet, for the form to take as any balance
          await finishUnquantifiedEarnSwap({
            scope: fundingKey,
            txId,
            account: fromAccount,
            receiver: account,
            isCurrent,
          });
          if (!getEarnFunding(fundingKey)) restoreDefaultPayer();
          if (isCurrent()) setSwapPhase('idle');
          return undefined;
        }
        const balanceAfter = await waitForEarnSwapBalance({
          token: toToken,
          atLeast: receivedAmount,
          account,
          signal,
        });
        const received = getEarnSwapDepositAmount({
          receivedAmount,
          balanceAfter,
          decimals: Math.min(collateral.decimals, 8),
        });
        if (!new BigNumber(received).gt(0)) throw new EarnSwapError('unknown');
        await reservation.markFunded(received);
        const funded = getEarnFunding(fundingKey);
        if (funded?.status !== 'funded' || funded.txId !== txId) {
          throw new EarnSwapError('unknown');
        }
        if (!isCurrent()) return undefined;
        setSwapPhase('idle');
        // A bridge moved its own network's balances too
        void pay.refresh(
          toAccount && fromAccount ? [fromAccount.networkId] : undefined,
          fromAccount,
        );
        return {
          amount: received,
          balance: balanceAfter,
          receipt: { scope: fundingKey, txId },
        };
      } catch (error: unknown) {
        const isSwapError = error instanceof EarnSwapError;
        const reason: IEarnSwapReason = isSwapError ? error.reason : 'failed';
        try {
          if (!confirmationOwnsReservation) await reservation.release();
          // Once sent, only the swap's own failure lets its record go
          if (txId && isSwapError && reason === 'failed') {
            await releaseEarnFunding(fundingKey, txId);
          }
        } catch {
          // The record stays, and the form shows it
        }
        // The payer stays pinned only while a record keeps the send
        if (!getEarnFunding(fundingKey)) restoreDefaultPayer();
        if (signal.aborted || !isCurrent()) return undefined;
        setSwapPhase('idle');
        // Errors the swap service raised have shown their own toast
        if ((error as IOneKeyError | undefined)?.autoToast) {
          return undefined;
        }
        if (error instanceof EarnFundingUnavailableError) {
          // A swap of this supply is already on its way: the form shows it
          void refreshEarnFunding(fundingKey).catch(() => undefined);
          return undefined;
        }
        // What stays on record is not known to have failed
        if (!isSwapError && getEarnFunding(fundingKey)) return undefined;
        let messageId = SWAP_ERROR_MESSAGE[reason];
        // A bridge that failed says so in the Swap history's words
        if (reason === 'failed' && toAccount)
          messageId = ETranslations.swap_history_detail_badge_bridge_failed;
        if (messageId) {
          Toast.error({
            title: intl.formatMessage({ id: messageId }),
            message:
              error instanceof EarnSwapError && error.message !== reason
                ? error.message
                : undefined,
          });
        }
        return undefined;
      } finally {
        if (runRef.current === controller) runRef.current = undefined;
      }
    },
    [
      account,
      canSpendPayToken,
      canVerifyCombinedSwapOutput,
      collateral,
      currencyInfo,
      currencyMap,
      fromAccount,
      fromToken,
      fundingKey,
      holdPayer,
      intl,
      isBridging,
      isPayerBound,
      isPayerSelectionPending,
      isPaymentSelectionCurrent,
      navigationToTxConfirm,
      pay,
      payToken,
      pickedKey,
      recordSwap,
      route,
      scope,
      setPickedKey,
      toAccount,
      toToken,
      tokensKey,
      useGasAccountByDefault,
    ],
  );

  // The whole payment across, sent from the window itself (12-11,
  // sendEarnTransfer): the press goes to the wallet's own confirmation, with
  // no Swap page between. The ways follow its order to the landing, and the
  // next press supplies what landed
  const sendTransfer = useCallback(
    async (
      way: Parameters<IEarnWaysSendTransfer>[0],
      { onBroadcast }: Parameters<IEarnWaysSendTransfer>[1],
      options?: {
        beforeSend?: (
          minToAmount: string,
          toAmount?: string,
        ) => Promise<boolean>;
      },
    ) => {
      if (!scope.isCurrent()) return false;
      const sendAmount = way.fromAmount;
      if (
        !sendAmount ||
        !route ||
        !account ||
        !fromAccount ||
        !fromToken ||
        !toToken ||
        !isPayerBound ||
        !canVerifySwapOutput ||
        (isBridging && !toAccount)
      ) {
        releaseHeldPayer();
        return false;
      }
      const isScopeCurrent = scope.capture();
      const isSendCurrent = () =>
        isScopeCurrent() && isPaymentSelectionCurrent();
      const conflictScopes = supplyScopes(route, account);
      let broadcasted = false;
      try {
        const sent = await sendEarnTransfer({
          conflictScopes,
          amount: sendAmount,
          fromToken,
          toToken,
          account: fromAccount,
          toAccount,
          currencyInfo,
          navigateToConfirm: navigationToTxConfirm,
          isCurrent: isSendCurrent,
          // Restore an existing transfer as usual. For a new payment check
          // the receiving market again after its risk and account review.
          beforeSend: async (minimum, quoted) => {
            if (
              options?.beforeSend &&
              !(await options.beforeSend(minimum || quoted || '0', quoted))
            )
              return false;
            return isSendCurrent() && !(await hasPriorSupply(conflictScopes));
          },
          onQuote: (freshQuote) => {
            if (sendAmount === amountKey) {
              setQuoteState({
                amount: sendAmount,
                tokensKey,
                quote: freshQuote,
                quoteAmount: sendAmount,
                quoteTokensKey: tokensKey,
                isLoading: false,
              });
            }
          },
          onBroadcast: (txId) => {
            broadcasted = true;
            onBroadcast(txId);
          },
          reviewDialog: {
            intl,
            currencyInfo,
            currencyMap,
            useGasAccountByDefault,
          },
        });
        if (!sent && !broadcasted && isScopeCurrent()) {
          releaseHeldPayer();
        }
        return sent;
      } catch (error: unknown) {
        if (!broadcasted && isScopeCurrent()) {
          releaseHeldPayer();
        }
        if (!isSendCurrent()) return false;
        // Errors the swap service raised have shown their own toast
        if ((error as IOneKeyError | undefined)?.autoToast) return false;
        const reason =
          error instanceof EarnSwapError ? error.reason : 'unknown';
        const messageId = SWAP_ERROR_MESSAGE[reason];
        if (messageId)
          Toast.error({ title: intl.formatMessage({ id: messageId }) });
        return false;
      }
    },
    [
      account,
      amountKey,
      canVerifySwapOutput,
      currencyInfo,
      currencyMap,
      fromAccount,
      fromToken,
      intl,
      isBridging,
      isPayerBound,
      isPaymentSelectionCurrent,
      navigationToTxConfirm,
      releaseHeldPayer,
      route,
      scope,
      toAccount,
      toToken,
      tokensKey,
      useGasAccountByDefault,
    ],
  );

  return {
    sendTransfer,
    payToken,
    // What the wallet holds that Pay with lists, for the ways to bring in
    // what the box is short of
    payTokens: pay.heldTokens,
    wrappedFundingToken,
    keepWrappedPick,
    // What pays for a market's collateral, for the markets' cards
    payTokenFor,
    // What comes before the supply: nothing, a swap, or a bridge
    path,
    // A swap or a bridge brings the collateral first
    isSwapping,
    isBridging,
    isStandaloneSwap,
    // A same-network swap whose delivered amount cannot be proven:
    // not offered, as in the deposit modal
    isSwapFundingUnavailable: isSwapping && !canVerifySwapOutput,
    payMax,
    nativeReserveGas,
    isNativeReserveReady,
    // Picked in the picker, against the default
    isPicked: Boolean(picked),
    pickedKey,
    setPickedKey,
    // What pays stays the pick while a payment it starts is out
    holdPayer,
    openPicker,
    estimatedSupply,
    shownSupply,
    isQuoting,
    isPayerSelectionPending,
    isPaymentSelectionCurrent,
    hasNoRoute,
    noRouteReason: hasNoRoute ? quoteState.reason : undefined,
    hasFundedSwap: areFactsCurrent && retainedFunding?.status === 'funded',
    fundedReceipt:
      areFactsCurrent && retainedFunding?.status === 'funded'
        ? { scope: fundingKey, txId: retainedFunding.txId }
        : undefined,
    canReconcileFunding:
      retainedFunding?.status === 'submitted' || Boolean(staleClaimUuid),
    reconcileFunding,
    isRecheckingFunding,
    quoteFor,
    swap,
    swapPhase: retainedFunding?.status === 'submitted' ? 'landing' : swapPhase,
    isSwapRunning:
      swapPhase !== 'idle' ||
      Boolean(retainedFunding && retainedFunding.status !== 'funded'),
    fundingKey,
    releaseFundedSwap,
    canSwap: Boolean(
      areFactsCurrent &&
      !isPayerSelectionPending &&
      ownerReady &&
      (!pay.isExternalOwner || pay.isLoaded) &&
      canSpendPayToken &&
      isPayerBound &&
      fromAccount &&
      fromToken &&
      toToken &&
      (!isBridging || toAccount),
    ),
    isLoaded: pay.isLoaded,
    hasError: pay.hasError,
    isPayBalanceCurrent,
    refresh: pay.refresh,
  };
}

export type ILoanPayWith = ReturnType<typeof useLoanPayWith>;
