import { useEffect, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import {
  SENT_DEPOSIT_RETAIN_MS,
  isSameSentDeposits,
  landedCardKeys,
  trackSentDeposits,
} from './sentDeposits.utils';

import type { IEarnProtocolView } from './earnPositionModel';
import type { IEarnSentDeposit } from './sentDeposits.utils';
import type { IStakePendingTx } from '../../../hooks/useStakingPendingTxs';

const NO_DEPOSITS: IEarnSentDeposit[] = [];
const NO_IDS: ReadonlySet<string> = new Set();
// How a send ends without going through
const ENDED_UNSENT_STATUSES: ReadonlySet<EDecodedTxStatus> = new Set([
  EDecodedTxStatus.Failed,
  EDecodedTxStatus.Dropped,
  EDecodedTxStatus.Removed,
]);

export type IEarnCardLanding = { cardKeys: string[]; at: number };

// The deposits each account's page showed, kept for this runtime: My
// portfolio opened again within a deposit's wait still shows its Pending
// card, which the pending list no longer has (PORT-08)
const sentDepositsByAccount = new Map<string, IEarnSentDeposit[]>();

function rememberSentDeposits(
  accountKey: string,
  deposits: IEarnSentDeposit[],
) {
  if (deposits.length) {
    sentDepositsByAccount.set(accountKey, deposits);
  } else {
    sentDepositsByAccount.delete(accountKey);
  }
}

export function resetSentDepositsForTest() {
  sentDepositsByAccount.clear();
}

/**
 * My portfolio's first deposits (D174, D173): the deposits standing on a
 * Pending card until their holdings are read, and the cards to flash once as
 * holdings land. A card lands when a read brings in the holding of a deposit
 * the page was showing as sent, or when the page had settled with nothing in
 * it and its first cards come in. Kept per account; while the positions are
 * still being read nothing is decided
 */
export function useSentDepositCards({
  accountKey,
  pendingTxs,
  positions,
  protocols,
  isSettled,
}: {
  accountKey: string;
  pendingTxs: IStakePendingTx[];
  /** every position read, the lending markets' included */
  positions: IEarnPortfolioPosition[];
  /** the page's cards, unfiltered: where a holding has landed */
  protocols: IEarnProtocolView[];
  /** the positions (and the lending markets) have been read, without error */
  isSettled: boolean;
}): { deposits: IEarnSentDeposit[]; landing: IEarnCardLanding | undefined } {
  const [tracked, setTracked] = useState<{
    accountKey: string;
    deposits: IEarnSentDeposit[];
  }>(() => ({
    accountKey,
    deposits: sentDepositsByAccount.get(accountKey) ?? NO_DEPOSITS,
  }));
  const deposits =
    tracked.accountKey === accountKey
      ? tracked.deposits
      : (sentDepositsByAccount.get(accountKey) ?? NO_DEPOSITS);
  const depositsRef = useRef(deposits);
  depositsRef.current = deposits;
  // Per account, so an answer for the account left behind lands on its own
  const [failedByAccount, setFailedByAccount] = useState<
    ReadonlyMap<string, ReadonlySet<string>>
  >(() => new Map());
  const failedIds = failedByAccount.get(accountKey) ?? NO_IDS;
  const [landing, setLanding] = useState<
    { accountKey: string; request: IEarnCardLanding } | undefined
  >();
  // Bumped when a confirmed deposit's wait runs out, to drop its card
  const [expiryTick, setExpiryTick] = useState(0);

  useEffect(() => {
    if (!isSettled) {
      return;
    }
    const { deposits: next, landedHoldings } = trackSentDeposits({
      previous: depositsRef.current,
      pendingTxs,
      positions,
      failedTxIds: failedIds,
      now: Date.now(),
    });
    if (!isSameSentDeposits(depositsRef.current, next)) {
      rememberSentDeposits(accountKey, next);
      setTracked({ accountKey, deposits: next });
    }
    const cardKeys = landedCardKeys(protocols, landedHoldings);
    if (cardKeys.length) {
      setLanding({ accountKey, request: { cardKeys, at: Date.now() } });
    }
  }, [
    accountKey,
    expiryTick,
    failedIds,
    isSettled,
    pendingTxs,
    positions,
    protocols,
  ]);

  useEffect(() => {
    const confirmed = deposits.filter((deposit) => !deposit.isPending);
    if (!confirmed.length) {
      return undefined;
    }
    const expiresAt = Math.min(
      ...confirmed.map((deposit) => deposit.seenAt + SENT_DEPOSIT_RETAIN_MS),
    );
    const timer = setTimeout(
      () => setExpiryTick((tick) => tick + 1),
      Math.max(0, expiresAt - Date.now()) + 1,
    );
    return () => clearTimeout(timer);
  }, [deposits]);

  // A deposit that left the pending list keeps its card only if it went
  // through: the wallet's history says how it ended
  const checkedIdsRef = useRef(new Set<string>());
  useEffect(() => {
    deposits.forEach(({ tx, isPending }) => {
      if (isPending || checkedIdsRef.current.has(tx.id)) {
        return;
      }
      checkedIdsRef.current.add(tx.id);
      void backgroundApiProxy.serviceHistory
        .getLocalHistoryTxById({
          accountId: tx.decodedTx.accountId,
          networkId: tx.decodedTx.networkId,
          historyId: tx.id,
        })
        .then((historyTx) => historyTx?.decodedTx.status)
        .catch(() => undefined)
        .then((status) => {
          if (status === EDecodedTxStatus.Confirmed) {
            return;
          }
          if (!status || !ENDED_UNSENT_STATUSES.has(status)) {
            // Still pending, or the history couldn't tell: the card stays,
            // and a later change asks again
            checkedIdsRef.current.delete(tx.id);
            return;
          }
          setFailedByAccount((previous) => {
            const ids = new Set(previous.get(accountKey) ?? NO_IDS);
            ids.add(tx.id);
            return new Map(previous).set(accountKey, ids);
          });
        });
    });
  }, [accountKey, deposits]);

  // The page settled with nothing in it: the first cards to come in are a
  // first deposit landing. Pending cards don't count, and neither does a
  // network filter (these are the unfiltered cards)
  const settledEmptyAccountRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (settledEmptyAccountRef.current !== accountKey) {
      settledEmptyAccountRef.current = undefined;
    }
    if (!protocols.length) {
      if (isSettled) {
        settledEmptyAccountRef.current = accountKey;
      }
      return;
    }
    if (settledEmptyAccountRef.current === accountKey) {
      setLanding({
        accountKey,
        request: {
          cardKeys: protocols.map((card) => card.key),
          at: Date.now(),
        },
      });
    }
    settledEmptyAccountRef.current = undefined;
  }, [accountKey, isSettled, protocols]);

  return {
    deposits,
    landing: landing?.accountKey === accountKey ? landing.request : undefined,
  };
}
