import { useCallback, useEffect, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapStockFundingAmount,
  buildSwapStockFundingRoute,
} from '../utils/swapStockFundingEntryUtils';

import { getTokenIdentityKey } from './swapStockChannelUtils';
import { useSwapStockFundingAccount } from './useSwapStockFundedNetworks';

// The source lookup scans the account's holdings on every network, which can
// take several seconds cold. A press that arrives before the first answer
// waits this long, with the button loading, before it settles for the
// ordinary deposit entry.
const STOCK_FUNDING_SOURCE_WAIT_MS = 10 * 1000;
// The background keeps a scan for 60 seconds. Asking again a little sooner
// keeps it warm for as long as the button offers the top-up.
const STOCK_FUNDING_SOURCE_REFRESH_MS = 50 * 1000;

/**
 * Press handler for the "not enough {token}" action of a stock buy. When the
 * account holds a stable coin on another chain it opens the cross-chain swap
 * that tops the pay token up, prefilled, and comes back here once that swap
 * is broadcast. Without such a source, or outside a stock buy, it is the
 * ordinary deposit entry (`onDeposit`).
 *
 * `active` is true while the button actually is that action: the lookup only
 * runs then. Whether a source exists is remembered per account and pay token,
 * so a press answers at once however long the page has been open; the funding
 * swap picks the source itself when it opens. `isResolving` is true while a
 * press waits for the very first answer.
 */
export function useSwapStockFundingEntryPress({
  enabled,
  active,
  payToken,
  amount,
  balance,
  onDeposit,
}: {
  enabled: boolean;
  active: boolean;
  payToken?: ISwapToken;
  amount?: string;
  balance?: string;
  onDeposit: () => void;
}) {
  const navigation = useAppNavigation();
  const account = useSwapStockFundingAccount();
  const latest = useRef({ payToken, amount, balance, onDeposit });
  latest.current = { payToken, amount, balance, onDeposit };
  const selectionKey = `${account.accountKey}|${getTokenIdentityKey(payToken)}`;
  const selectionKeyRef = useRef(selectionKey);
  selectionKeyRef.current = selectionKey;
  // The last answer for a selection, and the request that will produce the
  // next one.
  const knownRef = useRef<{ key: string; hasSource: boolean } | undefined>(
    undefined,
  );
  const pendingRef = useRef<
    { key: string; request: Promise<boolean | undefined> } | undefined
  >(undefined);
  const [resolvingKey, setResolvingKey] = useState('');
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const canFund = Boolean(
    enabled &&
    payToken &&
    account.accountKey &&
    (account.indexedAccountId || account.otherWalletTypeAccountId),
  );

  // Whether a source exists, or undefined when the lookup failed. Callers
  // for the same selection share one request.
  const lookup = useCallback(() => {
    const key = selectionKeyRef.current;
    const toToken = latest.current.payToken;
    if (!toToken) return Promise.resolve(undefined);
    if (pendingRef.current?.key === key) return pendingRef.current.request;
    const request = backgroundApiProxy.serviceSwap
      .getStockFundingFromToken({ stockFunding: account, toToken })
      .then(
        (source) => {
          knownRef.current = { key, hasSource: Boolean(source) };
          return Boolean(source);
        },
        // A failed lookup keeps the last answer.
        () => undefined,
      )
      .finally(() => {
        if (pendingRef.current?.request === request) {
          pendingRef.current = undefined;
        }
      });
    pendingRef.current = { key, request };
    return request;
  }, [account]);

  useEffect(() => {
    if (!canFund || !active) return;
    void lookup();
    const timer = setInterval(() => {
      void lookup();
    }, STOCK_FUNDING_SOURCE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [active, canFund, lookup, selectionKey]);

  const openFunding = useCallback(() => {
    const { payToken: token, amount: typed, balance: held } = latest.current;
    if (!token) return;
    navigation.pushModal(
      ...buildSwapStockFundingRoute({
        account,
        token,
        fromAmount: buildSwapStockFundingAmount({
          amount: typed,
          balance: held,
        }),
        closeModalAfterSwapBroadcast: true,
      }),
    );
  }, [account, navigation]);

  const onPress = useCallback(() => {
    if (!canFund) {
      latest.current.onDeposit();
      return;
    }
    const pressedKey = selectionKeyRef.current;
    const known =
      knownRef.current?.key === pressedKey ? knownRef.current : undefined;
    if (known) {
      if (known.hasSource) {
        openFunding();
      } else {
        latest.current.onDeposit();
      }
      return;
    }
    setResolvingKey(pressedKey);
    void (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const hasSource = await Promise.race([
        lookup(),
        new Promise<undefined>((resolve) => {
          timer = setTimeout(
            () => resolve(undefined),
            STOCK_FUNDING_SOURCE_WAIT_MS,
          );
        }),
      ]);
      clearTimeout(timer);
      if (!mountedRef.current) return;
      setResolvingKey((current) => (current === pressedKey ? '' : current));
      // The pay token or account changed while the lookup ran: the press
      // belonged to a selection that is gone.
      if (selectionKeyRef.current !== pressedKey) return;
      if (hasSource) {
        openFunding();
      } else {
        latest.current.onDeposit();
      }
    })();
  }, [canFund, lookup, openFunding]);

  return {
    onPress,
    isResolving: Boolean(resolvingKey) && resolvingKey === selectionKey,
  };
}
