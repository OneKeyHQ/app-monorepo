import { useCallback, useRef } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  type IPerpsActiveTwapOrder,
  useHyperliquidActions,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { useGetBboForOrderPrice } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  usePerpsActiveAccountAtom,
  usePerpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS } from '@onekeyhq/shared/src/consts/perpCache';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { normalizePerpsAccountAddress } from '@onekeyhq/shared/src/utils/perpsUtils';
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

function isChaseOrderQuoteFresh(quote: IChaseOrderQuote) {
  return (
    Date.now() - quote.receivedAt <= PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS &&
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
        const expectedAccountAddress = assertCurrentAccount();
        const expectedSigner = actions.current.captureOrderSigner();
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
            expectedAccountAddress,
            expectedSigner,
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
    [tradingUiMode, actions, assertCurrentAccount, ensureTradingEnabled, intl],
  );

  const handleCancelTwapOrder = useCallback(
    async (order: IPerpsActiveTwapOrder) => {
      try {
        const expectedAccountAddress = assertCurrentAccount();
        const expectedSigner = actions.current.captureOrderSigner();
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
            expectedAccountAddress,
            expectedSigner,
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
    [actions, assertCurrentAccount, ensureTradingEnabled, intl],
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
        });
        if (quote && (after === undefined || quote.time > after)) {
          return quote;
        }
      }

      const book = await backgroundApiProxy.serviceHyperliquid
        .fetchL2BookByCoin({ coin: order.coin })
        .catch(() => null);
      const receivedAt = Date.now();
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
        !Number.isSafeInteger(book.time) ||
        book.time <= 0 ||
        (after !== undefined && book.time <= after)
      ) {
        throw getChasePriceUnavailableError(intl);
      }
      return {
        price,
        time: book.time,
        source: 'rest',
        receivedAt,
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
                error instanceof Error && error.message
                  ? error.message
                  : intl.formatMessage({
                      id: ETranslations.global_unknown_error_retry_message,
                    }),
            });
          }
        });

      await runTask(async () => {
        const { coin, oid } = order;
        const expectedSigner = actions.current.captureOrderSigner();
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
          const result = await actions.current
            .chaseOrder({
              tradingUiMode,
              coin,
              oid,
              newPrice: target.price,
              expiresAfter: target.time + PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS,
              expectedAccountAddress,
              expectedSigner,
            })
            .catch(() => undefined);
          return result !== 'expired';
        };

        if (perpsCustomSettings.skipOrderConfirm) {
          if (!(await submitIfFresh(quote)))
            throw getChasePriceUnavailableError(intl);
          return;
        }
        // A failed refresh must not make an exchange-rejected quote eligible again.
        let expiredQuoteTime: number | undefined;
        showChaseOrderConfirmDialog({
          order,
          targetQuote: quote,
          szDecimals,
          intl,
          onConfirm: async (rendered, updateQuote, isOpen) => {
            const started = await runTask(async () => {
              if (
                rendered.time !== expiredQuoteTime &&
                (await submitIfFresh(rendered, isOpen))
              ) {
                return;
              }
              expiredQuoteTime = rendered.time;
              if (!isOpen()) return;
              try {
                const replacement = await resolveQuote(rendered.time);
                assertCurrentAccount();
                updateQuote(replacement);
              } catch (error) {
                if (isOpen()) throw error;
              }
            });
            return started && rendered.time !== expiredQuoteTime;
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
