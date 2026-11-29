import { useCallback, useRef } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  type IPerpsActiveTwapOrder,
  useHyperliquidActions,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { useGetBboForOrderPrice } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import type { IPerpsL2BookWorkerTiming } from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquid';
import {
  usePerpsActiveAccountAtom,
  usePerpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS } from '@onekeyhq/shared/src/consts/perpCache';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { normalizePerpsAccountAddress } from '@onekeyhq/shared/src/utils/perpsUtils';
import {
  type IServerTimeBounds,
  getLocalMonotonicTimeMs,
} from '@onekeyhq/shared/src/utils/systemTimeUtils';
import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';
import type { IPerpsTradingUiMode } from '@onekeyhq/shared/types/hyperliquid/types';

import { useEnsureTradingEnabled } from '../../../hooks/useEnableTradingWithDepositFallback';
import { getCurrentPerpsMarketDataFreshness } from '../../../hooks/usePerpsMarketDataFreshness';
import { isPerpsAccountAddressMatched } from '../../../utils/accountScopedData';
import { showChaseOrderConfirmDialog } from '../ChaseOrderConfirmModal';
import {
  type IChaseOrderQuote,
  canChasePerpsOrder,
  getChaseQueuePrice,
  resolveLiveChaseOrderQuote,
} from '../utils';

import { useChasingOrderTask } from './useChasingOrderTask';

import type { IntlShape } from 'react-intl';

function getRestChaseQuoteAgeAtReceipt({
  bookTime,
  clock,
  workerTiming,
  requestedAt,
  receivedAt,
  receivedAtWallTime,
}: {
  bookTime: number;
  clock: IServerTimeBounds | undefined;
  workerTiming: IPerpsL2BookWorkerTiming | undefined;
  requestedAt: number;
  receivedAt: number;
  receivedAtWallTime: number;
}): number | undefined {
  if (!clock || receivedAt < requestedAt) {
    return undefined;
  }

  const { earliestMs, latestMs, localTimeMs, localMonotonicTimeMs } = clock;
  if (
    !Number.isSafeInteger(bookTime) ||
    bookTime <= 0 ||
    !Number.isSafeInteger(earliestMs) ||
    !Number.isSafeInteger(latestMs) ||
    earliestMs <= 0 ||
    earliestMs > latestMs ||
    !Number.isSafeInteger(localTimeMs)
  ) {
    return undefined;
  }

  // Compare both clocks over the same segment. Time before the sample is
  // outside the quote window and cannot cancel a discontinuity after it.
  let minDelivery: number;
  let maxDelivery: number;
  if (platformEnv.isExtension) {
    if (!workerTiming) return undefined;
    // Worker and UI origins can change independently. Only durations within
    // this reply constrain how much of the UI round trip followed the sample.
    const { beforeSampleMs, afterSampleMs } = workerTiming;
    const remaining = receivedAt - requestedAt - beforeSampleMs;
    if (
      !Number.isFinite(beforeSampleMs) ||
      !Number.isFinite(afterSampleMs) ||
      beforeSampleMs < 0 ||
      afterSampleMs < 0 ||
      remaining < afterSampleMs - 1
    )
      return undefined;
    minDelivery = afterSampleMs;
    maxDelivery = Math.max(afterSampleMs, remaining);
  } else {
    if (
      localMonotonicTimeMs === undefined ||
      !Number.isFinite(localMonotonicTimeMs) ||
      localMonotonicTimeMs < requestedAt - 1 ||
      localMonotonicTimeMs > receivedAt + 1
    )
      return undefined;
    minDelivery = receivedAt - localMonotonicTimeMs;
    maxDelivery = minDelivery;
  }
  const wallElapsed = receivedAtWallTime - localTimeMs;
  if (
    !(wallElapsed >= minDelivery - 1000 && wallElapsed <= maxDelivery + 1000)
  ) {
    return undefined;
  }
  // Round outwards to allow for millisecond clock precision at either end.
  const longestElapsed = Math.max(
    0,
    Math.ceil(Math.max(maxDelivery, wallElapsed) + 1),
  );
  const shortestElapsed = Math.max(
    0,
    Math.floor(Math.min(minDelivery, wallElapsed) - 1),
  );
  const latestAtReceipt = latestMs + longestElapsed;
  const oldestAge = latestAtReceipt - bookTime;
  if (
    !Number.isSafeInteger(latestAtReceipt) ||
    longestElapsed > PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS ||
    oldestAge > PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS ||
    bookTime - (earliestMs + shortestElapsed) >
      PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS
  ) {
    return undefined;
  }
  return Math.max(0, oldestAge);
}

function isChaseOrderQuoteFresh(quote: IChaseOrderQuote) {
  const wallElapsed = Date.now() - quote.receivedAtWallTime;
  const monotonicElapsed =
    quote.receivedAtMonotonic === undefined
      ? wallElapsed
      : (getLocalMonotonicTimeMs() ?? NaN) - quote.receivedAtMonotonic;
  // Sleep can pause the monotonic clock; a wall-clock rollback cannot renew a quote.
  const elapsed = Math.max(wallElapsed, monotonicElapsed);
  return (
    elapsed >= 0 &&
    quote.ageAtReceiptMs + elapsed <= PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS &&
    (quote.source === 'rest' || getCurrentPerpsMarketDataFreshness().isReady)
  );
}

function getChasePriceUnavailableError(intl: IntlShape) {
  return new OneKeyLocalError(
    intl.formatMessage({
      id: ETranslations.current_best_price_unavailable__msg,
    }),
  );
}

export function useOpenOrderActions(
  accountScopedAddress?: string | null,
  tradingUiMode: IPerpsTradingUiMode = 'pro',
) {
  const intl = useIntl();
  const [currentUser] = usePerpsActiveAccountAtom();
  const [perpsCustomSettings] = usePerpsCustomSettingsAtom();
  const actions = useHyperliquidActions();
  const getBbo = useGetBboForOrderPrice();
  const ensureTradingEnabled = useEnsureTradingEnabled();
  const { chasingOrderIds, runChasingOrderTask } = useChasingOrderTask();
  const canMutateScopedOrders = isPerpsAccountAddressMatched({
    activeAccountAddress: currentUser?.accountAddress,
    dataAccountAddress: accountScopedAddress,
  });
  const expectedAddress = normalizePerpsAccountAddress(accountScopedAddress);
  const activeAddress = canMutateScopedOrders ? expectedAddress : undefined;
  const activeAddressRef = useRef(activeAddress);
  activeAddressRef.current = activeAddress;
  const assertCurrentAccount = useCallback(() => {
    if (!expectedAddress || activeAddressRef.current !== expectedAddress) {
      throw new OneKeyLocalError(
        intl.formatMessage({
          id: ETranslations.active_trading_account_changed__msg,
        }),
      );
    }
    return expectedAddress;
  }, [expectedAddress, intl]);

  const handleCancelOrder = useCallback(
    async (order: IPerpsFrontendOrder) => {
      try {
        assertCurrentAccount();
        await ensureTradingEnabled();
        const symbolMeta =
          await backgroundApiProxy.serviceHyperliquid.getSymbolMeta({
            coin: order.coin,
          });
        const tokenInfo = symbolMeta;
        if (!tokenInfo) {
          Toast.message({
            title: intl.formatMessage({
              id: ETranslations.perp_token_info_not_found__msg,
            }),
          });
          return;
        }
        assertCurrentAccount();
        await actions.current
          .cancelOrder({
            tradingUiMode,
            expectedAccountAddress: accountScopedAddress ?? undefined,
            orders: [
              {
                assetId: tokenInfo.assetId,
                oid: order.oid,
              },
            ],
          })
          .catch(() => undefined);
      } catch (error) {
        Toast.error({
          title:
            error instanceof Error
              ? error.message
              : intl.formatMessage({
                  id: ETranslations.perp_simple_failed_cancel_order__msg,
                }),
        });
      }
    },
    [
      tradingUiMode,
      accountScopedAddress,
      actions,
      assertCurrentAccount,
      ensureTradingEnabled,
      intl,
    ],
  );

  const handleCancelTwapOrder = useCallback(
    async (order: IPerpsActiveTwapOrder) => {
      try {
        assertCurrentAccount();
        await ensureTradingEnabled();
        const symbolMeta =
          await backgroundApiProxy.serviceHyperliquid.getSymbolMeta({
            coin: order.state.coin,
          });
        if (!symbolMeta) {
          Toast.message({
            title: intl.formatMessage({
              id: ETranslations.perp_token_info_not_found__msg,
            }),
          });
          return;
        }
        assertCurrentAccount();
        await actions.current
          .cancelTwapOrder({
            assetId: symbolMeta.assetId,
            twapId: order.twapId,
            expectedAccountAddress: accountScopedAddress ?? undefined,
          })
          .catch(() => undefined);
      } catch (error) {
        Toast.error({
          title:
            error instanceof Error
              ? error.message
              : intl.formatMessage({
                  id: ETranslations.perp_failed_cancel_twap_order__msg,
                }),
        });
      }
    },
    [
      accountScopedAddress,
      actions,
      assertCurrentAccount,
      ensureTradingEnabled,
      intl,
    ],
  );

  const resolveChaseTargetQuote = useCallback(
    async (
      order: IPerpsFrontendOrder,
      szDecimals: number,
      after?: number,
    ): Promise<IChaseOrderQuote> => {
      if (getCurrentPerpsMarketDataFreshness().isReady) {
        const quote = resolveLiveChaseOrderQuote({
          bbo: getBbo(),
          order,
          szDecimals,
          minBboTime: after,
        });
        if (quote && (after === undefined || quote.time > after)) {
          return quote;
        }
      }

      const requestedAt = getLocalMonotonicTimeMs();
      if (requestedAt === undefined) {
        throw getChasePriceUnavailableError(intl);
      }
      const book = await backgroundApiProxy.serviceHyperliquid
        .fetchL2BookByCoin({ coin: order.coin, includeServerTime: true })
        .catch(() => null);
      const receivedAt = getLocalMonotonicTimeMs();
      const receivedAtWallTime = Date.now();
      const ageAtReceiptMs =
        book && receivedAt !== undefined
          ? getRestChaseQuoteAgeAtReceipt({
              bookTime: book.time,
              clock: book.serverTimeBounds,
              workerTiming: book.workerTiming,
              requestedAt,
              receivedAt,
              receivedAtWallTime,
            })
          : undefined;
      const price = getChaseQueuePrice(
        order,
        szDecimals,
        book?.levels[0]?.[0]?.px,
        book?.levels[1]?.[0]?.px,
      );
      if (
        !book ||
        book.coin !== order.coin ||
        !price ||
        receivedAt === undefined ||
        ageAtReceiptMs === undefined ||
        (after !== undefined && book.time <= after)
      ) {
        throw getChasePriceUnavailableError(intl);
      }
      return {
        price,
        time: book.time,
        source: 'rest',
        ageAtReceiptMs,
        receivedAtWallTime,
        receivedAtMonotonic: receivedAt,
      };
    },
    [getBbo, intl],
  );

  const handleChaseOrderPress = useCallback(
    async (order: IPerpsFrontendOrder) => {
      if (!canMutateScopedOrders || !canChasePerpsOrder(order)) return;

      // Opening, bypass and confirmation share one single-flight guard per order.
      const runTask = (task: () => Promise<void>) =>
        runChasingOrderTask(order.oid, async () => {
          try {
            assertCurrentAccount();
            await task();
          } catch (error) {
            Toast.error({
              title:
                error instanceof Error
                  ? error.message
                  : intl.formatMessage({
                      id: ETranslations.perp_toast_modifying_order,
                    }),
            });
          }
        });

      await runTask(async () => {
        const { coin, oid } = order;
        const meta = await backgroundApiProxy.serviceHyperliquid.getSymbolMeta({
          coin,
        });
        const szDecimals = meta?.universe?.szDecimals;
        if (!meta || meta.isSpot || szDecimals === undefined) {
          throw new OneKeyLocalError(
            intl.formatMessage({
              id: ETranslations.perp_token_info_not_found__msg,
            }),
          );
        }
        const resolveQuote = (after?: number) =>
          resolveChaseTargetQuote(order, szDecimals, after);
        const quote = await resolveQuote();
        assertCurrentAccount();

        const submitIfFresh = async (
          target: IChaseOrderQuote,
          isOpen?: () => boolean,
        ) => {
          if (!isChaseOrderQuoteFresh(target)) return false;
          await ensureTradingEnabled();
          const expectedAccountAddress = assertCurrentAccount();
          if (isOpen && !isOpen()) return true;
          if (!isChaseOrderQuoteFresh(target)) return false;
          await actions.current
            .chaseOrder({
              tradingUiMode,
              coin,
              oid,
              newPrice: target.price,
              expectedAccountAddress,
            })
            .catch(() => undefined);
          return true;
        };

        if (perpsCustomSettings.skipOrderConfirm) {
          if (!(await submitIfFresh(quote)))
            throw getChasePriceUnavailableError(intl);
          return;
        }
        showChaseOrderConfirmDialog({
          order,
          targetQuote: quote,
          szDecimals,
          intl,
          onConfirm: async (rendered, updateQuote, isOpen) => {
            let expired = false;
            const started = await runTask(async () => {
              if (await submitIfFresh(rendered, isOpen)) return;
              expired = true;
              const replacement = await resolveQuote(rendered.time);
              assertCurrentAccount();
              updateQuote(replacement);
            });
            return started && !expired;
          },
        });
      });
    },
    [
      actions,
      assertCurrentAccount,
      canMutateScopedOrders,
      ensureTradingEnabled,
      intl,
      perpsCustomSettings.skipOrderConfirm,
      resolveChaseTargetQuote,
      runChasingOrderTask,
      tradingUiMode,
    ],
  );

  return {
    canMutateScopedOrders,
    chasingOrderIds,
    handleCancelOrder,
    handleCancelTwapOrder,
    handleChaseOrderPress,
  };
}
