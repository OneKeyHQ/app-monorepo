import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { blockIfWalletLocalSecretEnvelopeUnavailable } from '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import { usePrevious } from '@onekeyhq/kit/src/hooks/usePrevious';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useUserWalletProfile } from '@onekeyhq/kit/src/hooks/useUserWalletProfile';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { openFiatCryptoWidget } from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/ActionBuy';
import {
  getFundingTxKey,
  matchesFundingIntent,
  shouldDisarmFundingIntentOnFocus,
  useEModeFundingTx,
} from '@onekeyhq/kit/src/views/Borrow/pages/BorrowEModeNeedAction/useEModeFundingTx';
import type { IEModeFundingIntent } from '@onekeyhq/kit/src/views/Borrow/pages/BorrowEModeNeedAction/useEModeFundingTx';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  filterSwapHistoryPendingList,
  useInAppNotificationAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/InAppNotification';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EModalReceiveRoutes,
  EModalRoutes,
  EModalSwapRoutes,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { createTimeoutPromise } from '@onekeyhq/shared/src/utils/promiseUtils';
import { buildSwapSelectedTokensColdStartAccountKey } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import {
  SWAP_HISTORY_LONG_PENDING_WARNING_THRESHOLD_MS,
  isSwapHistoryTerminalStatus,
} from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type {
  ISwapCheckSupportResponse,
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import type { IToken } from '@onekeyhq/shared/types/token';

import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';

import { showEarnErrorToast } from './earnErrorToast';
import {
  buildEarnTransferKey,
  buildEarnWayNeedKey,
  forgetEarnSentTransfer,
  readEarnSentTransfer,
  recordEarnSentTransfer,
} from './earnSentTransfers';
import {
  buildEarnResumedWays,
  buildEarnTopUpSwapWay,
  buildEarnTransferWays,
  buildEarnWays,
  ceilEarnWayAmount,
  convertEarnWayPrice,
  formatEarnWayAmount,
  getEarnWayTokenAddress,
  isEarnWayNeedShort,
} from './earnWays.utils';
import { useEarnWaysWalletSources } from './useEarnWaysWalletSources';

import type {
  IEarnWay,
  IEarnWayKind,
  IEarnWayNeed,
  IEarnWayPurpose,
  IEarnWaySource,
  IEarnWaysButton,
  IEarnWaysFunding,
  IEarnWaysPhase,
  IEarnWaysState,
} from './earnWays.types';
import type { IEarnWaysSupport } from './earnWays.utils';

const FUNDING_POLL_MS = 8000;
const SETTLE_POLL_MS = 3000;
// A finished bridge or swap can reach the balance indexer a little later.
const SETTLE_MS = 30_000;
// How long balances are polled after Card or Another wallet opened.
const WATCH_MS = 15 * 60_000;
const ADDED_MS = 1600;
// Swap calls an order this old long pending: a bridge or swap holds the row
// at most this long, and an older order is not taken up again.
const LONG_PENDING_MS = SWAP_HISTORY_LONG_PENDING_WARNING_THRESHOLD_MS;

const isOwnWay = (kind: IEarnWayKind) => kind === 'bridge' || kind === 'swap';

// The desktop's button opens the Receive window, as Swap's top up does: it
// swaps, buys and receives
const TOP_UP_WAY: IEarnWay = { key: 'topUp', kind: 'topUp' };
const TOP_UP_WAYS: IEarnWay[] = [TOP_UP_WAY];
const NO_WAYS: IEarnWay[] = [];

type IEarnWayRun = {
  kind: IEarnWayKind;
  way: IEarnWay;
  /** The row when a bridge or swap started: it holds still until the run ends */
  ways: IEarnWay[];
  needKey: string;
  networkId: string;
  accountId: string;
  tokenAddress: string;
  startedAt: number;
  startHeld: string | undefined;
  /** A whole payment's run (12-10): it lands on the growth, not the need */
  isTransfer?: boolean;
  /** Set once the bridge or swap stopped being in flight */
  settleUntil?: number;
  /**
   * What a whole payment's order received, where Swap reports it arrived
   * (12-10): it lands no more than this (Swap writes that over the quote
   * where the service reports it)
   */
  delivery?: { amount: string; matched: boolean };
  /**
   * The order taken up from Swap history when the form opened again. It is
   * followed there alone: no intent was armed for it.
   */
  resumedOrderKey?: string;
  /** A whole payment's own key, kept past the form once it is sent */
  transferKey?: string;
};

// A capability check still unanswered by then counts as a no for its own
// way, so one request that never comes back can't take the others with it:
// Receive needs none of them (OK-69147)
const PROBE_TIMEOUT_MS = 5000;
const PROBE_TIMED_OUT = Symbol('probeTimedOut');

async function answerWithin<T>(
  probe: Promise<T>,
  unanswered: T,
  diagnostic: { reason: string; networkId: string },
): Promise<T> {
  const result = await createTimeoutPromise<T | typeof PROBE_TIMED_OUT>({
    asyncFunc: () => probe,
    timeout: PROBE_TIMEOUT_MS,
    timeoutResult: PROBE_TIMED_OUT,
  });
  if (result !== PROBE_TIMED_OUT) return result;
  defaultLogger.staking.page.workflowDiagnostic({
    flow: 'earn',
    step: 'probeEarnWays',
    ...diagnostic,
  });
  return unanswered;
}

type IEarnWaysAvailability = {
  scopeKey: string;
  swapSupport: Record<string, ISwapCheckSupportResponse | undefined>;
  canBuy: boolean;
  networkNames: Record<string, string>;
};

async function readEarnWaysAvailability({
  networkIds,
  networkId,
  accountId,
  tokenAddress,
}: {
  networkIds: string[];
  networkId: string;
  accountId: string;
  tokenAddress: string;
}): Promise<Omit<IEarnWaysAvailability, 'scopeKey'>> {
  const [supports, canBuy, networks] = await Promise.all([
    Promise.all(
      networkIds.map((id) =>
        answerWithin(
          backgroundApiProxy.serviceSwap
            .checkSupportSwap({ networkId: id })
            .catch((error: unknown) => {
              defaultLogger.staking.page.workflowDiagnostic(
                {
                  flow: 'earn',
                  step: 'probeEarnWays',
                  reason: 'swapSupportFailed',
                  networkId: id,
                },
                error,
              );
              return undefined;
            }),
          undefined,
          { reason: 'swapSupportTimedOut', networkId: id },
        ),
      ),
    ),
    answerWithin(
      backgroundApiProxy.serviceFiatCrypto
        .isTokenSupported({ networkId, accountId, tokenAddress, type: 'buy' })
        .catch((error: unknown) => {
          defaultLogger.staking.page.workflowDiagnostic(
            {
              flow: 'earn',
              step: 'probeEarnWays',
              reason: 'buySupportFailed',
              networkId,
            },
            error,
          );
          return false;
        }),
      false,
      { reason: 'buySupportTimedOut', networkId },
    ),
    answerWithin(
      backgroundApiProxy.serviceNetwork
        .getNetworksByIds({ networkIds })
        .then((result) => result.networks)
        .catch((error: unknown): IServerNetwork[] => {
          defaultLogger.staking.page.workflowDiagnostic(
            {
              flow: 'earn',
              step: 'probeEarnWays',
              reason: 'networkMetaFailed',
              networkId,
            },
            error,
          );
          return [];
        }),
      [] as IServerNetwork[],
      { reason: 'networkMetaTimedOut', networkId },
    ),
  ]);
  return {
    swapSupport: Object.fromEntries(
      networkIds.map((id, index) => [id, supports[index]]),
    ),
    canBuy,
    networkNames: Object.fromEntries(
      networks.map((network) => [network.id, network.name]),
    ),
  };
}

function toEarnWaySwapToken(token: IToken, networkId: string): ISwapToken {
  return {
    networkId,
    contractAddress: token.isNative ? '' : token.address,
    isNative: Boolean(token.isNative),
    symbol: token.symbol,
    name: token.name,
    decimals: token.decimals,
    logoURI: token.logoURI,
  };
}

// An unknown balance on either side cannot rule a landing out.
function hasGrown(now: string | undefined, before: string | undefined) {
  const nowAmount = new BigNumber(now ?? '');
  const beforeAmount = new BigNumber(before ?? '');
  return (
    !nowAmount.isFinite() ||
    !beforeAmount.isFinite() ||
    nowAmount.gt(beforeAmount)
  );
}

// What a balance grew by: undefined unless both sides are known and it grew
function getGrowth(now: string | undefined, before: string | undefined) {
  const nowAmount = new BigNumber(now ?? '');
  const beforeAmount = new BigNumber(before ?? '');
  if (!nowAmount.isFinite() || !beforeAmount.isFinite()) return undefined;
  const grown = nowAmount.minus(beforeAmount);
  return grown.gt(0) ? grown.toFixed() : undefined;
}

// Freeze the evidence before the balance indexer catches up. A second form
// can consume the sent-transfer entry while this form is still settling.
function getDelivery(history?: ISwapTxHistory, txId?: string) {
  if (history?.status !== ESwapTxHistoryStatus.SUCCESS) return undefined;
  const amount = new BigNumber(history.baseInfo.toAmount ?? Number.NaN);
  return amount.isFinite() && amount.gt(0)
    ? { amount: amount.toFixed(), matched: Boolean(txId) }
    : undefined;
}

// An order to the short coin already on its way as the form opens: no
// intent is armed for it, so it is looked for with the funding hook's own
// narrow matcher
function findEarnWayOrder({
  list,
  networkId,
  accountId,
  tokenAddress,
  since,
  txId,
  sourceNetworkId,
}: {
  list: ISwapTxHistory[];
  networkId: string;
  accountId: string;
  tokenAddress: string;
  /** The earliest creation time that counts */
  since: number;
  txId?: string;
  sourceNetworkId?: string;
}) {
  const intent: IEModeFundingIntent = {
    stepKey: '',
    tokenAddress,
    armedAt: since,
    txId,
    sourceNetworkId,
    broadcasted: true,
    broadcastedAt: null,
    seen: false,
  };
  return list.find((history) =>
    matchesFundingIntent({ history, intent, networkId, accountId }),
  );
}

export type IUseEarnWaysParams = {
  /** What is short; pass it whenever the target is known, amount '0' when nothing is */
  need: IEarnWayNeed | undefined;
  purpose: IEarnWayPurpose;
  /**
   * The wallet's balances elsewhere, e.g. Pay with's list across networks;
   * the desktop reads them itself where a form has no such list
   */
  sources?: IEarnWaySource[];
  /** Reads the balances behind `need` again; polled while a way runs */
  refresh?: () => unknown;
  /** The form's scope check: a way only opens while it holds */
  isCurrent?: () => boolean;
  /** Re-verifies an external wallet's owner before a way opens */
  verifyCurrent?: () => Promise<boolean>;
  enabled?: boolean;
  /**
   * The form draws `secondary` beside its own button: Buy and Receive, when
   * they are all there is, stand as its buttons instead of the row (12-10)
   */
  pairOutsideWays?: boolean;
  /**
   * Pay with's token on another network pays the whole amount (12-10): the
   * one way brings exactly `fromAmount` of it, and `need.amount` is all of
   * the payment. Its run lands once the order is over and the need's
   * balance grew, and `landed` says by how much
   */
  transfer?: { source: IEarnWaySource; fromAmount: string; scope?: string };
  /**
   * Sends the whole payment from the form itself (12-11): the press goes
   * straight to the wallet's own confirmation, with no Swap page between.
   * It calls `onBroadcast` the moment the wallet has sent it, and resolves
   * true once Swap's history has the order, false where nothing was sent.
   * Without it the payment opens the Swap modal, as a way from the row does
   */
  sendTransfer?: IEarnWaysSendTransfer;
};

export type IEarnWaysSendTransfer = (
  way: IEarnWay,
  options: { onBroadcast: (txId?: string) => void },
) => Promise<boolean>;

/**
 * The ways row's state: which ways can cover what is short, the pick, the
 * button that runs it, and the wait for the balance. A bridge or swap from
 * the row opens the Swap modal (never a combined order) and locks the row
 * until Swap history and the balance say it is over; a whole payment is sent
 * from the form where it can be; Card and Another wallet open their page and
 * keep polling the balance without locking anything. The desktop has no row:
 * its button tops the coin up in the Receive window, which offers the swap.
 */
export function useEarnWays({
  need,
  purpose,
  sources: formSources,
  refresh,
  isCurrent,
  verifyCurrent,
  enabled = true,
  pairOutsideWays = false,
  transfer,
  sendTransfer,
}: IUseEarnWaysParams): IEarnWaysState {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { isSoftwareWalletOnlyUser } = useUserWalletProfile();
  const { isBotWallet, isBotWalletDeactivated } = useBotWalletDeactivatedStatus(
    { walletId: need?.walletId },
  );
  const isFocused = useRouteIsFocused();
  const previousIsFocused = usePrevious(isFocused);
  const isFocusedRef = useRef(isFocused);
  isFocusedRef.current = isFocused;

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const isCurrentRef = useRef(isCurrent);
  isCurrentRef.current = isCurrent;
  const verifyCurrentRef = useRef(verifyCurrent);
  verifyCurrentRef.current = verifyCurrent;
  const callRefresh = useCallback(() => {
    void Promise.resolve()
      .then(() => refreshRef.current?.())
      .catch((error: unknown) => {
        defaultLogger.staking.page.workflowDiagnostic(
          {
            flow: 'earn',
            step: 'refreshEarnWays',
            reason: 'refreshFailed',
          },
          error,
        );
        return undefined;
      });
  }, []);

  const needNetworkId = need?.networkId;
  const needAccountId = need?.accountId;
  const needTokenAddress = need?.token.address;
  const needKey = need ? buildEarnWayNeedKey(purpose, need) : undefined;
  const canUseWallet = Boolean(
    enabled &&
    need &&
    !accountUtils.isWatchingWallet({ walletId: need.walletId }) &&
    !accountUtils.isUrlAccountFn({ accountId: need.accountId }) &&
    !(isBotWallet && isBotWalletDeactivated),
  );
  const isShort = Boolean(canUseWallet && need && isEarnWayNeedShort(need));

  const isDesktopDesign = useIsEarnDesktopDesign();
  // A whole payment pays from Pay with's own token: nothing to top up
  const isTopUp = isDesktopDesign && !transfer;
  const walletSources = useEarnWaysWalletSources({
    need,
    enabled: isTopUp && isShort && !formSources,
  });
  const sources = isTopUp ? (formSources ?? walletSources) : formSources;

  const sourceNetworkIds = (sources ?? [])
    .map((source) => source.networkId)
    .join(',');
  const networkIds = useMemo(
    () =>
      needNetworkId
        ? [
            ...new Set([
              needNetworkId,
              ...sourceNetworkIds.split(',').filter(Boolean),
            ]),
          ].toSorted()
        : [],
    [needNetworkId, sourceNetworkIds],
  );
  const scopeKey = needKey;
  const fetchKey =
    canUseWallet && scopeKey ? JSON.stringify([scopeKey, networkIds]) : '';
  const [availability, setAvailability] = useState<IEarnWaysAvailability>();
  useEffect(() => {
    if (
      !fetchKey ||
      !scopeKey ||
      !needNetworkId ||
      !needAccountId ||
      needTokenAddress === undefined
    )
      return;
    let active = true;
    void readEarnWaysAvailability({
      networkIds,
      networkId: needNetworkId,
      accountId: needAccountId,
      tokenAddress: needTokenAddress,
    }).then((result) => {
      if (active) setAvailability({ scopeKey, ...result });
    });
    return () => {
      active = false;
    };
  }, [
    fetchKey,
    needAccountId,
    needNetworkId,
    needTokenAddress,
    networkIds,
    scopeKey,
  ]);
  // Networks added later count as unsupported until their answer is in, so
  // the row does not blink while it waits.
  const currentAvailability =
    availability && availability.scopeKey === scopeKey
      ? availability
      : undefined;

  const support = useMemo<IEarnWaysSupport>(() => {
    const swapSupport = currentAvailability?.swapSupport ?? {};
    return {
      canSwapOn: (networkId) => Boolean(swapSupport[networkId]?.isSupportSwap),
      canBridge: (fromNetworkId, toNetworkId) =>
        Boolean(
          swapSupport[fromNetworkId]?.isSupportCrossChain &&
          swapSupport[toNetworkId]?.isSupportCrossChain,
        ),
      canBuy: Boolean(currentAvailability?.canBuy),
      canReceive: true,
    };
  }, [currentAvailability]);

  const transferSource = transfer?.source;
  const transferAmount = transfer?.fromAmount;
  const isTransfer = Boolean(transferSource);
  const isTransferRef = useRef(isTransfer);
  isTransferRef.current = isTransfer;
  const transferRef = useRef(transfer);
  transferRef.current = transfer;
  const sendTransferRef = useRef(sendTransfer);
  sendTransferRef.current = sendTransfer;
  // The form's own send is out with the wallet: its answer ends the run, not
  // the focus coming back from the confirmation
  const isSendingRef = useRef(false);
  const ways = useMemo(() => {
    if (!isShort) return NO_WAYS;
    if (isTopUp) return TOP_UP_WAYS;
    if (!currentAvailability) return NO_WAYS;
    if (transferSource && transferAmount !== undefined)
      return buildEarnTransferWays({
        need,
        source: transferSource,
        fromAmount: transferAmount,
        support,
      });
    return buildEarnWays({ need, purpose, sources, support });
  }, [
    currentAvailability,
    isShort,
    isTopUp,
    need,
    purpose,
    sources,
    support,
    transferAmount,
    transferSource,
  ]);
  // The Receive window offers the swap whatever is held, as Market's does, but
  // on a network Swap is known not to trade
  const needSwapSupport = needNetworkId
    ? currentAvailability?.swapSupport[needNetworkId]
    : undefined;
  const isSwapOffered =
    !needSwapSupport ||
    needSwapSupport.isSupportSwap ||
    needSwapSupport.isSupportCrossChain;

  const [run, setRun] = useState<IEarnWayRun>();
  const fundingRun = run && isOwnWay(run.kind) ? run : undefined;

  // A bridge or swap is followed for the need it started for, not for the
  // need on screen, which can drop out for a while (a fee estimated again,
  // the amount cleared) while the order is still on its way. One started from
  // the Receive window is for the need that window was opened for.
  let activeFundingAddress: string | null = null;
  if (run) {
    activeFundingAddress = run.tokenAddress;
  } else if (need) {
    activeFundingAddress = getEarnWayTokenAddress(need.token, need.networkId);
  }
  const {
    fundingTxKey,
    fundingBroadcasted,
    funding: fundingInFlight,
    fundingResolved,
    fundingHistory: armedFundingHistory,
    armFunding,
    markFundingBroadcasted,
    disarmFunding,
  } = useEModeFundingTx({
    networkId: run?.networkId ?? needNetworkId ?? '',
    accountId: run?.accountId ?? needAccountId ?? '',
    activeStepKey: run?.needKey ?? needKey,
    activeFundingAddress,
  });
  const armFundingRef = useRef(armFunding);
  armFundingRef.current = armFunding;

  // A pick belongs to the need it was made for.
  const [pickState, setPickState] = useState<{
    needKey: string;
    key: string;
  }>();
  const pickedKey =
    pickState && pickState.needKey === needKey ? pickState.key : undefined;
  const isNeedCovered = need ? !isEarnWayNeedShort(need) : false;
  useEffect(() => {
    // Covered, or another need: the next shortfall starts from the best way.
    // A need that is only gone for a moment keeps the pick.
    setPickState((current) =>
      current &&
      (isNeedCovered || (needKey !== undefined && current.needKey !== needKey))
        ? undefined
        : current,
    );
  }, [isNeedCovered, needKey]);

  const [addedAt, setAddedAt] = useState<number>();
  const [landing, setLanded] = useState<{
    amount: string;
    orderAmount?: string;
  }>();
  const stopRun = useCallback(() => {
    setRun(undefined);
    disarmFunding();
  }, [disarmFunding]);
  const stopRunRef = useRef(stopRun);
  stopRunRef.current = stopRun;

  let phase: IEarnWaysPhase = 'idle';
  if (addedAt !== undefined) {
    phase = 'added';
  } else if (run) {
    phase = isOwnWay(run.kind) ? 'funding' : 'watching';
  }
  const locked = phase === 'funding';
  const shownWays = fundingRun ? fundingRun.ways : ways;
  // Only a bridge or swap holds the pick; after Card or Receive opened, the
  // user can still move to another way.
  const pickKey = fundingRun ? fundingRun.way.key : pickedKey;
  const picked = shownWays.find((way) => way.key === pickKey) ?? shownWays[0];

  const [{ swapHistoryPendingList }] = useInAppNotificationAtom();
  const pendingList = useMemo(
    () => filterSwapHistoryPendingList(swapHistoryPendingList),
    [swapHistoryPendingList],
  );
  // The order a bridge or swap placed; it carries the quote's wait. The one
  // this row started is useEModeFundingTx's own match; a resumed one is
  // found by the key that hook gives it, so the two never drift apart
  const fundingHistory = useMemo(() => {
    if (!fundingRun) return undefined;
    const { resumedOrderKey } = fundingRun;
    if (resumedOrderKey && fundingRun.transferKey) {
      const sent = readEarnSentTransfer(fundingRun.transferKey);
      if (sent?.txId)
        return findEarnWayOrder({
          ...fundingRun,
          list: pendingList,
          since: 0,
          txId: sent.txId,
          sourceNetworkId: sent.way.source?.networkId,
        });
    }
    if (resumedOrderKey)
      return pendingList.find(
        (history) => getFundingTxKey(history) === resumedOrderKey,
      );
    return armedFundingHistory ?? undefined;
  }, [armedFundingHistory, fundingRun, pendingList]);
  const fundingSource = fundingRun?.way.source;
  const estimatedSeconds = fundingHistory?.swapInfo.estimatedTimeSeconds;
  const funding = useMemo<IEarnWaysFunding | undefined>(
    () =>
      fundingRun && fundingSource
        ? { kind: fundingRun.kind, source: fundingSource, estimatedSeconds }
        : undefined,
    [estimatedSeconds, fundingRun, fundingSource],
  );

  // A whole payment sent from a form before it closed (12-10): the same
  // need, Pay with and amount opened again
  const sentKey =
    needKey && transferSource && transferAmount !== undefined
      ? buildEarnTransferKey({
          needKey,
          source: transferSource,
          fromAmount: transferAmount,
          scope: transfer?.scope,
        })
      : undefined;
  // A bridge or swap to the short coin still in flight when the form opens
  // again (it was closed while one ran) holds the row as if it had just
  // started, so the user is not offered a second one. A whole payment sent
  // from here is taken up in any state: it may have arrived meanwhile
  const resumable = useMemo(() => {
    if (run || !isShort || !need) return undefined;
    const target = {
      networkId: need.networkId,
      accountId: need.accountId,
      tokenAddress: getEarnWayTokenAddress(need.token, need.networkId),
    };
    const sent = readEarnSentTransfer(sentKey);
    if (sent)
      return {
        sent,
        order: findEarnWayOrder({
          ...target,
          list: pendingList,
          since: sent.txId ? 0 : sent.sentAt,
          txId: sent.txId,
          sourceNetworkId: sent.way.source?.networkId,
        }),
      };
    const order = findEarnWayOrder({
      ...target,
      list: pendingList.filter(
        (history) => !isSwapHistoryTerminalStatus(history.status),
      ),
      // Strictly younger, so a run that just timed out is not taken up again
      since: Date.now() - LONG_PENDING_MS + 1,
    });
    return order ? { order } : undefined;
  }, [isShort, need, pendingList, run, sentKey]);
  useEffect(() => {
    if (!resumable || !need || !needKey) return;
    const { sent, order } = resumable;
    const target = {
      needKey,
      networkId: need.networkId,
      accountId: need.accountId,
      tokenAddress: getEarnWayTokenAddress(need.token, need.networkId),
    };
    if (sent) {
      const isOver = order
        ? isSwapHistoryTerminalStatus(order.status)
        : !sent.txId;
      const delivery = getDelivery(order, sent.txId);
      // Failed while the form was gone: nothing comes to wait on
      if (
        order &&
        isOver &&
        (order.status !== ESwapTxHistoryStatus.SUCCESS ||
          (sent.txId && !delivery))
      ) {
        forgetEarnSentTransfer(sentKey);
        return;
      }
      // Identified orders evicted from the pending list must be checked
      // against stored history before any balance growth counts.
      setRun(
        (current) =>
          current ?? {
            ...target,
            kind: sent.kind,
            way: sent.way,
            ways: sent.ways,
            startedAt: sent.sentAt,
            startHeld: sent.startHeld,
            isTransfer: true,
            transferKey: sentKey,
            resumedOrderKey: order ? getFundingTxKey(order) : sent.txId,
            ...(isOver
              ? {
                  settleUntil: Date.now() + SETTLE_MS,
                  delivery,
                }
              : undefined),
          },
      );
      if (isOver) callRefresh();
      return;
    }
    if (!order || !currentAvailability) return;
    const resumed = buildEarnResumedWays({ order, need, ways, sources });
    setRun(
      (current) =>
        current ?? {
          ...target,
          kind: resumed.way.kind,
          way: resumed.way,
          ways: resumed.ways,
          startedAt: order.date.created,
          startHeld: need.held,
          // A pending order for the same destination can hold the button.
          // Only a matching sent payment may replace this form's amount.
          isTransfer: false,
          resumedOrderKey: getFundingTxKey(order),
        },
    );
  }, [
    callRefresh,
    currentAvailability,
    need,
    needKey,
    resumable,
    sentKey,
    sources,
    ways,
  ]);

  // Back from Swap without a broadcast: the user cancelled. Swap opened from
  // the Receive window leaves that window's other rows to watch for.
  useEffect(() => {
    if (
      !fundingRun ||
      isSendingRef.current ||
      fundingRun.resumedOrderKey ||
      fundingRun.settleUntil ||
      !shouldDisarmFundingIntentOnFocus({
        isFocused,
        previousIsFocused,
        fundingTxKey,
        fundingBroadcasted,
      })
    )
      return;
    stopRun();
    if (isTopUp)
      setRun({
        ...fundingRun,
        kind: TOP_UP_WAY.kind,
        way: TOP_UP_WAY,
        ways: TOP_UP_WAYS,
      });
  }, [
    fundingBroadcasted,
    fundingRun,
    fundingTxKey,
    isFocused,
    isTopUp,
    previousIsFocused,
    stopRun,
  ]);

  // The bridge or swap is over, whatever its outcome: the balance decides.
  // A resumed order is over once it is final or leaves the pending list.
  const isFundingOver = fundingRun?.resumedOrderKey
    ? !fundingHistory || isSwapHistoryTerminalStatus(fundingHistory.status)
    : fundingResolved;
  useEffect(() => {
    if (!fundingRun || !isFundingOver || fundingRun.settleUntil) return;
    // An unrelated order can finish while wallet confirmation is open.
    if (isSendingRef.current && !fundingBroadcasted) return;
    const txId = readEarnSentTransfer(fundingRun.transferKey)?.txId;
    const settle = (history?: ISwapTxHistory) => {
      const delivered = history?.status === ESwapTxHistoryStatus.SUCCESS;
      const delivery = getDelivery(history, txId);
      if (
        fundingRun.isTransfer &&
        ((history && !delivered) || (txId && !delivery))
      ) {
        forgetEarnSentTransfer(fundingRun.transferKey);
        stopRun();
      } else {
        disarmFunding();
        setRun({
          ...fundingRun,
          settleUntil: Date.now() + SETTLE_MS,
          delivery,
        });
      }
      callRefresh();
    };
    if (fundingHistory || !txId) {
      settle(fundingHistory);
      return;
    }
    // A missing row can also be a failed order. A matching wallet balance
    // alone cannot tell us whether this payment succeeded.
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Avoid logging the same read failure every eight seconds.
    let reportedHistoryFailure = false;
    const checkHistory = async () => {
      const stored = await backgroundApiProxy.serviceSwap
        .getSwapHistoryByTxId({
          txId,
          replacementNetworkId: fundingRun.way.source?.networkId,
        })
        .catch((error: unknown) => {
          if (active && !reportedHistoryFailure) {
            reportedHistoryFailure = true;
            defaultLogger.staking.page.workflowDiagnostic(
              {
                flow: 'funding',
                step: 'restoreSwapHistory',
                reason: 'historyReadFailed',
                networkId: fundingRun.way.source?.networkId,
              },
              error,
            );
          }
          return undefined;
        });
      if (!active) return;
      const match =
        stored &&
        findEarnWayOrder({
          list: [stored],
          networkId: fundingRun.networkId,
          accountId: fundingRun.accountId,
          tokenAddress: fundingRun.tokenAddress,
          since: 0,
          txId,
          sourceNetworkId: fundingRun.way.source?.networkId,
        });
      if (match && isSwapHistoryTerminalStatus(match.status)) settle(match);
      else timer = setTimeout(() => void checkHistory(), FUNDING_POLL_MS);
    };
    void checkHistory();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    callRefresh,
    disarmFunding,
    fundingBroadcasted,
    fundingHistory,
    fundingRun,
    isFundingOver,
    stopRun,
  ]);

  const isPolling = Boolean(
    enabled &&
    run &&
    (!isOwnWay(run.kind) ||
      run.settleUntil ||
      run.resumedOrderKey ||
      fundingInFlight),
  );
  useEffect(() => {
    if (!run || !isPolling) return;
    const timer = setInterval(
      callRefresh,
      run.settleUntil ? SETTLE_POLL_MS : FUNDING_POLL_MS,
    );
    return () => clearInterval(timer);
  }, [callRefresh, isPolling, run]);

  useEffect(() => {
    if (!run) return;
    const isOwn = isOwnWay(run.kind);
    let end = run.startedAt + WATCH_MS;
    if (run.settleUntil) {
      end = run.settleUntil;
    } else if (isOwn) {
      end = run.startedAt + LONG_PENDING_MS;
    }
    // A new run clears this timer, so it always ends the run it was set for.
    const timer = setTimeout(
      () => {
        if (isOwn && run.isTransfer && !run.settleUntil) {
          defaultLogger.staking.page.workflowDiagnostic({
            flow: 'funding',
            step: 'waitForPayment',
            reason: 'paymentWaitExpired',
            networkId: run.way.source?.networkId,
          });
        }
        if (isOwn) disarmFunding();
        forgetEarnSentTransfer(run.transferKey);
        setRun((current) => (current === run ? undefined : current));
      },
      Math.max(0, end - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [disarmFunding, run]);

  const needAmount = need?.amount;
  const needHeld = need?.held;
  const needOpen = need?.open;
  useEffect(() => {
    if (!run) return;
    // A form that turned the ways off ends the run, need or none
    if (!enabled) {
      stopRun();
      return;
    }
    // A need gone for a moment (a fee estimate being redone) keeps the run;
    // another need, or a wallet the ways cannot serve, ends it.
    if (needKey === undefined) return;
    if (!canUseWallet || needKey !== run.needKey) {
      stopRun();
      return;
    }
    if (run.isTransfer) {
      if (run.transferKey && run.transferKey !== sentKey) {
        if (sentKey) stopRun();
        return;
      }
      // A whole payment lands once its order is over and the balance it goes
      // to grew: by what it brought, which the form goes on with
      const grown = run.settleUntil
        ? getGrowth(needHeld, run.startHeld)
        : undefined;
      if (!grown) return;
      stopRun();
      forgetEarnSentTransfer(run.transferKey);
      // Keep the receipt with the balance delta. A spent payer may no
      // longer have a live quote by the time the form consumes it.
      const { delivery } = run;
      setLanded({
        amount:
          delivery && new BigNumber(grown).gt(delivery.amount)
            ? delivery.amount
            : grown,
        orderAmount: delivery?.matched ? delivery.amount : undefined,
      });
      setAddedAt(Date.now());
      return;
    }
    if (
      isEarnWayNeedShort({
        amount: needAmount ?? '',
        held: needHeld,
        open: needOpen,
      })
    )
      return;
    stopRun();
    if (hasGrown(needHeld, run.startHeld)) {
      setLanded(undefined);
      setAddedAt(Date.now());
    }
  }, [
    canUseWallet,
    enabled,
    needAmount,
    needHeld,
    needKey,
    needOpen,
    run,
    sentKey,
    stopRun,
  ]);

  useEffect(() => {
    if (addedAt === undefined) return;
    const timer = setTimeout(
      () => setAddedAt(undefined),
      Math.max(0, addedAt + ADDED_MS - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [addedAt]);

  let amountText = '';
  if (need) {
    amountText = need.open
      ? need.token.symbol
      : formatEarnWayAmount(need.amount, need.token);
  }
  const getActionLabel = (way: IEarnWay, target: IEarnWayNeed) => {
    switch (way.kind) {
      // Interim until earn_ways_bridge_amount__action ('Bridge {amount}') and
      // earn_ways_swap_for_amount__action ('Swap for {amount}') land
      case 'bridge':
      case 'swap':
        return intl.formatMessage(
          { id: ETranslations.defi_emode_get_symbol__action },
          { symbol: amountText },
        );
      case 'card':
        return intl.formatMessage(
          { id: ETranslations.dexmarket_buy_token_default },
          { TokenName: target.token.symbol },
        );
      case 'topUp':
        return intl.formatMessage(
          { id: ETranslations.swap_top_up_token__action },
          { token: target.token.symbol },
        );
      default:
        return intl.formatMessage(
          { id: ETranslations.receive_token__title },
          { token: amountText },
        );
    }
  };
  // Nothing held covers the need: where the form draws two buttons, Buy and
  // Receive are its buttons, Buy the main one, and the row shows neither; a
  // lone one is the button alone (12-10)
  const cardWay = shownWays.find((way) => way.kind === 'card');
  const receiveWay = shownWays.find((way) => way.kind === 'receive');
  const isOutsideOnly =
    pairOutsideWays &&
    shownWays.length > 0 &&
    shownWays.every((way) => way.kind === 'card' || way.kind === 'receive');
  const isOutsidePair =
    isOutsideOnly && Boolean(cardWay) && Boolean(receiveWay);
  const buttonWay = isOutsidePair ? cardWay : picked;
  let button: IEarnWaysButton | undefined;
  if (phase === 'added') {
    // Interim until earn_ways_token_added__msg ('{token} added') lands
    button = {
      label: intl.formatMessage({ id: ETranslations.added }),
      loading: false,
      disabled: true,
      icon: 'CheckLargeOutline',
    };
  } else if (phase === 'funding') {
    // Interim until earn_ways_bridging__msg ('Bridging') and
    // earn_ways_swapping__msg ('Swapping') land
    button = {
      label: intl.formatMessage({ id: ETranslations.global_processing }),
      loading: true,
      disabled: true,
    };
  } else if (buttonWay && need && isShort) {
    button = {
      label: getActionLabel(buttonWay, need),
      loading: false,
      disabled: false,
    };
  }
  // Kept while what Buy or Receive opened is watched: the row stays hidden
  // then too, as its pick would not move the main button
  const secondary =
    isOutsidePair &&
    receiveWay &&
    need &&
    isShort &&
    (phase === 'idle' || phase === 'watching')
      ? { key: receiveWay.key, label: getActionLabel(receiveWay, need) }
      : undefined;

  const topUpFrom = { sources, support };
  const latest = useRef({
    picked,
    ways,
    need,
    needKey,
    sentKey,
    purpose,
    locked,
    isSwapOffered,
    topUpFrom,
  });
  latest.current = {
    picked,
    ways,
    need,
    needKey,
    sentKey,
    purpose,
    locked,
    isSwapOffered,
    // What that swap can pay with, read as it is pressed: the balances may
    // still be on their way as the window opens. Kept while the form under it
    // has no top-up
    topUpFrom: isTopUp && isShort ? topUpFrom : latest.current.topUpFrom,
  };
  const runningRef = useRef(false);
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();

  const openOwnWay = useCallback(
    (
      way: IEarnWay,
      target: IEarnWayNeed,
      wayNeedKey: string,
      rowWays: IEarnWay[],
      // Given by the Receive window's row: a top-up, though the form may have
      // turned to a whole payment of its own since the window opened
      onSwapBroadcast?: () => void,
    ) => {
      const { source } = way;
      const fromNetworkId = source?.networkId ?? target.networkId;
      const tradeType =
        fromNetworkId === target.networkId
          ? ESwapTabSwitchType.SWAP
          : ESwapTabSwitchType.BRIDGE;
      // Armed with the need on screen, which the caller checked is this one
      armFundingRef.current();
      setPickState({ needKey: wayNeedKey, key: way.key });
      const startedAt = Date.now();
      const isTransferNow = isTransferRef.current && !onSwapBroadcast;
      const transferNow = isTransferNow ? transferRef.current : undefined;
      const transferKey = transferNow
        ? buildEarnTransferKey({ needKey: wayNeedKey, ...transferNow })
        : undefined;
      setRun({
        kind: way.kind,
        way,
        ways: rowWays,
        needKey: wayNeedKey,
        networkId: target.networkId,
        accountId: target.accountId,
        tokenAddress: getEarnWayTokenAddress(target.token, target.networkId),
        startedAt,
        startHeld: target.held,
        isTransfer: isTransferNow,
        transferKey,
      });
      setLanded(undefined);
      defaultLogger.wallet.walletActions.actionTrade({
        walletType: activeAccount.wallet?.type ?? '',
        networkId: fromNetworkId,
        source: 'earn',
        tradeType,
        isSoftwareWalletOnlyUser,
      });
      // Sent: kept past this form, for one opened again on it
      const markSent = (txId?: string) => {
        if (transferKey)
          recordEarnSentTransfer(transferKey, {
            kind: way.kind,
            way,
            ways: rowWays,
            sentAt: startedAt,
            txId,
            startHeld: target.held,
          });
        markFundingBroadcasted(txId, txId ? fromNetworkId : undefined);
        onSwapBroadcast?.();
      };
      // The whole payment goes from the form itself: the wallet confirms
      // it there, and its answer ends the run where nothing was sent (12-11)
      const sendNow = transferNow ? sendTransferRef.current : undefined;
      if (sendNow) {
        isSendingRef.current = true;
        const end = (sent: boolean) => {
          isSendingRef.current = false;
          if (!sent) stopRunRef.current();
        };
        void sendNow(way, { onBroadcast: markSent }).then(end, () =>
          end(false),
        );
        return;
      }
      navigation.pushModal(EModalRoutes.SwapModal, {
        screen: EModalSwapRoutes.SwapMainLand,
        params: {
          importFromToken:
            source && toEarnWaySwapToken(source.token, source.networkId),
          importToToken: toEarnWaySwapToken(target.token, target.networkId),
          importNetworkId: fromNetworkId,
          importAccountKey:
            buildSwapSelectedTokensColdStartAccountKey(activeAccount),
          fromAmount: way.fromAmount,
          swapTabSwitchType: tradeType,
          swapSource: ESwapSource.EARN,
          closeModalAfterSwapBroadcast: true,
          onSwapBroadcast: markSent,
        },
      });
    },
    [
      activeAccount,
      isSoftwareWalletOnlyUser,
      markFundingBroadcasted,
      navigation,
    ],
  );

  const runWay = useCallback(
    async (key?: string) => {
      const {
        picked: pickedWay,
        ways: rowWays,
        need: target,
        needKey: wayNeedKey,
        purpose: wayPurpose,
        sentKey: paymentKey,
        locked: isLocked,
      } = latest.current;
      const way = key ? rowWays.find((item) => item.key === key) : pickedWay;
      if (!way || !target || !wayNeedKey || isLocked || runningRef.current)
        return;
      runningRef.current = true;
      const isFormCurrent = () => isCurrentRef.current?.() !== false;
      // Nothing opens over a screen the user moved to while a guard waited, or
      // for a need the form left (one only gone for a moment still counts).
      const canOpen = () => {
        const currentNeedKey = latest.current.needKey;
        return (
          isFocusedRef.current &&
          isFormCurrent() &&
          latest.current.sentKey === paymentKey &&
          (currentNeedKey === undefined || currentNeedKey === wayNeedKey)
        );
      };
      const verifyStillCurrent = async () =>
        verifyCurrentRef.current ? verifyCurrentRef.current() : true;
      const showFailed = (error: unknown) =>
        showEarnErrorToast(
          error,
          intl.formatMessage({ id: ETranslations.global_failed }),
        );
      // The shortfall rides along; an open need names no amount (D122)
      const requestedAmount = target.open
        ? undefined
        : ceilEarnWayAmount(target.amount, target.token.decimals);
      const openTopUpSwap = async ({
        onSwapBroadcast,
      }: {
        onSwapBroadcast: () => void;
      }) => {
        if (runningRef.current) return;
        runningRef.current = true;
        try {
          // An external wallet can change account while that window is open
          if (
            !isFormCurrent() ||
            !(await verifyStillCurrent()) ||
            !isFormCurrent()
          )
            return;
          const priceUsd =
            target.priceUsd ??
            convertEarnWayPrice({
              price: target.price,
              sourceCurrency: currencyInfo.id,
              targetCurrency: USD_CURRENCY_ID,
              currencyMap,
            })?.toFixed();
          const swapWay = buildEarnTopUpSwapWay({
            need: { ...target, priceUsd },
            purpose: wayPurpose,
            ...latest.current.topUpFrom,
          });
          openOwnWay(swapWay, target, wayNeedKey, rowWays, onSwapBroadcast);
        } catch (error) {
          showFailed(error);
        } finally {
          runningRef.current = false;
        }
      };
      try {
        if (!canOpen() || !(await verifyStillCurrent()) || !canOpen()) return;
        if (isOwnWay(way.kind)) {
          // Swap history is matched against the need on screen, so it has to
          // be this one now.
          if (latest.current.needKey !== wayNeedKey) return;
          openOwnWay(way, target, wayNeedKey, rowWays);
          return;
        }
        if (
          await blockIfWalletLocalSecretEnvelopeUnavailable({
            walletId: target.walletId,
            accountId: target.accountId,
          })
        )
          return;
        if (!canOpen()) return;
        if (way.kind === 'card') {
          // A widget that opened nothing (a wallet not backed up, the form
          // gone meanwhile) leaves the row as it was
          const opened = await openFiatCryptoWidget({
            type: 'buy',
            networkId: target.networkId,
            tokenAddress: target.token.address,
            tokenSymbol: target.token.symbol,
            accountId: target.accountId,
            walletId: target.walletId,
            walletType: activeAccount.wallet?.type,
            source: 'earn',
            isSoftwareWalletOnlyUser,
            actionGuard: {
              isCurrent: canOpen,
              verifyCurrent: verifyStillCurrent,
            },
          });
          if (!opened || !isFormCurrent()) return;
        } else if (way.kind === 'topUp') {
          navigation.pushModal(EModalRoutes.ReceiveModal, {
            screen: EModalReceiveRoutes.ReceiveSelector,
            params: {
              networkId: target.networkId,
              accountId: target.accountId,
              walletId: target.walletId,
              indexedAccountId: target.indexedAccountId,
              token: target.token,
              amount: requestedAmount,
              preserveAccountForNetwork: true,
              openSwap: latest.current.isSwapOffered
                ? openTopUpSwap
                : undefined,
              onClose: callRefresh,
              showDoneButton: true,
            },
          });
          defaultLogger.wallet.walletActions.buyOnLowBalance({
            source: 'earn',
            networkId: target.networkId,
            tokenSymbol: target.token.symbol,
            tokenAddress: target.token.address,
            walletType: activeAccount.wallet?.type ?? '',
          });
        } else {
          navigation.pushModal(EModalRoutes.ReceiveModal, {
            screen: EModalReceiveRoutes.ReceiveToken,
            params: {
              networkId: target.networkId,
              accountId: target.accountId,
              walletId: target.walletId,
              indexedAccountId: target.indexedAccountId,
              token: target.token,
              amount: requestedAmount,
              disableSelector: true,
              source: 'earn',
            },
          });
        }
        setPickState({ needKey: wayNeedKey, key: way.key });
        setRun({
          kind: way.kind,
          way,
          ways: rowWays,
          needKey: wayNeedKey,
          networkId: target.networkId,
          accountId: target.accountId,
          tokenAddress: getEarnWayTokenAddress(target.token, target.networkId),
          startedAt: Date.now(),
          startHeld: target.held,
        });
      } catch (error) {
        showFailed(error);
      } finally {
        runningRef.current = false;
      }
    },
    [
      activeAccount.wallet?.type,
      callRefresh,
      currencyInfo.id,
      currencyMap,
      intl,
      isSoftwareWalletOnlyUser,
      navigation,
      openOwnWay,
    ],
  );

  // The main button runs Buy where Buy and Receive are both buttons
  const buttonWayKey = isOutsidePair ? cardWay?.key : undefined;
  const runPicked = useCallback(
    () => runWay(buttonWayKey),
    [buttonWayKey, runWay],
  );
  const runByKey = useCallback((key: string) => runWay(key), [runWay]);

  const pick = useCallback((key: string) => {
    const { locked: isLocked, needKey: currentNeedKey } = latest.current;
    if (isLocked || !currentNeedKey) return;
    setPickState({ needKey: currentNeedKey, key });
  }, []);

  return {
    need,
    purpose,
    ways: shownWays,
    picked,
    pick,
    phase,
    locked,
    funding,
    visible: !isTopUp && phase !== 'added' && shownWays.length > 0,
    active: phase === 'added' || phase === 'funding' || shownWays.length > 0,
    button,
    run: runPicked,
    secondary,
    buttonsOnly: isOutsideOnly,
    runWay: runByKey,
    landed: landing?.amount,
    landedOrderAmount: landing?.orderAmount,
    networkNames: currentAvailability?.networkNames ?? {},
  };
}
