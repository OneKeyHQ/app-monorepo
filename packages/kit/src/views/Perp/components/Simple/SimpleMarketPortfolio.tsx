import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Button, XStack, YStack } from '@onekeyhq/components';
import { perpsActiveAssetCtxAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IPerpSimplePortfolioTab } from '@onekeyhq/shared/src/routes/perp';
import { formatTime } from '@onekeyhq/shared/src/utils/dateUtils';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import { parseDexCoin } from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IPerpsAssetPosition } from '@onekeyhq/shared/types/hyperliquid';

import { usePerpsAccountScopedCacheAddress } from '../../hooks/usePerpsAccountScopedCacheAddress';
import { usePerpsAccountScopedOpenOrdersByCoin } from '../../hooks/usePerpsAccountScopedOpenOrdersByCoin';
import { useShowPositionShare } from '../../hooks/useShowPositionShare';
import { isPerpsAccountAddressMatched } from '../../utils/accountScopedData';
import {
  getSimpleOrderSummary,
  isSimpleLimitOrder,
} from '../../utils/simpleOrderSummary';
import { useOpenOrderActions } from '../OrderInfoPanel/hooks/useOpenOrderActions';
import { canChasePerpsOrder } from '../OrderInfoPanel/utils';
import { selectPositionTpslOrders } from '../OrderInfoPanel/utils/positionTpslSnapshot';

import { SimpleOrderList } from './SimpleOrderList';
import { SimpleOrderSummary } from './SimpleOrderSummary';
import { SimplePortfolioTabs } from './SimplePortfolioTabs';
import { SimplePositionCard } from './SimplePositionCard';

export function SimpleMarketPortfolio({
  coin,
  assetId,
  position,
  positionAccountAddress,
  entry,
  initialTab,
}: {
  coin: string;
  assetId?: number;
  position?: IPerpsAssetPosition;
  positionAccountAddress?: string;
  entry?: object;
  initialTab?: IPerpSimplePortfolioTab;
}) {
  const intl = useIntl();
  const { showPositionShare } = useShowPositionShare();
  const handleShare = async () => {
    if (!position || !positionAccountAddress) return;
    defaultLogger.perp.common.perpShareClick({ source: 'position' });
    const currentPosition = position.position;
    try {
      const quote = await perpsActiveAssetCtxAtom.get();
      const markPrice = new BigNumber(
        quote?.coin === currentPosition.coin ? (quote.ctx.markPrice ?? '') : '',
      );
      showPositionShare(
        {
          side: new BigNumber(currentPosition.szi).gt(0) ? 'long' : 'short',
          token: currentPosition.coin,
          tokenDisplayName: parseDexCoin(currentPosition.coin).displayName,
          pnl: currentPosition.unrealizedPnl,
          pnlPercent: new BigNumber(currentPosition.returnOnEquity)
            .times(100)
            .toFixed(1),
          leverage: currentPosition.leverage.value,
          entryPrice: currentPosition.entryPx,
          markPrice:
            markPrice.isFinite() && markPrice.gt(0)
              ? markPrice.toFixed()
              : '--',
          priceType: 'mark',
        },
        'position',
      );
    } catch (error) {
      errorToastUtils.toastIfError(error);
    }
  };

  const scopedOrders = usePerpsAccountScopedOpenOrdersByCoin(coin);
  const accountAddress = usePerpsAccountScopedCacheAddress();
  const {
    canMutateScopedOrders,
    chasingOrderIds,
    handleCancelOrder,
    handleChaseOrderPress,
  } = useOpenOrderActions(accountAddress, 'simple');
  const hasLiveOwner = isPerpsAccountAddressMatched({
    activeAccountAddress: accountAddress,
    dataAccountAddress: positionAccountAddress,
  });
  // Orders can refresh before positions after a reversal. Only show triggers
  // that reduce the displayed position.
  const closingSide = new BigNumber(position?.position.szi ?? '0').gt(0)
    ? 'A'
    : 'B';
  const tpslOrders =
    position?.position.coin === coin &&
    (!positionAccountAddress || hasLiveOwner)
      ? selectPositionTpslOrders(
          scopedOrders.filter((order) => order.side === closingSide),
          coin,
        )
      : undefined;
  const orders = scopedOrders.filter(isSimpleLimitOrder);
  const symbol = parseDexCoin(coin).displayName;
  const quantity = (remaining: string, total: string) => {
    const size = new BigNumber(remaining);
    const original = new BigNumber(total);
    return size.isFinite() && original.isFinite()
      ? `${formatLocalizedNumberString(size.toFixed())} / ${formatLocalizedNumberString(original.toFixed())} ${symbol}`
      : '--';
  };
  const detail = (id: ETranslations, value: string) => ({
    label: intl.formatMessage({ id }),
    value,
  });
  const time = (timestamp: number) =>
    formatTime(new Date(timestamp), {
      formatTemplate: 'yyyy-LL-dd HH:mm:ss',
    });
  let positionCount: number | undefined = position ? 1 : 0;
  if (!position && accountAddress && !positionAccountAddress)
    positionCount = undefined;
  if (positionCount === 0 && orders.length === 0) return null;
  return (
    <YStack gap="$3">
      <SimplePortfolioTabs
        key={accountAddress}
        positionCount={positionCount}
        orderCount={orders.length}
        testIDPrefix="perps-simple-market"
        entry={entry}
        initialTab={initialTab}
      >
        {(activePortfolioTab) => (
          <>
            {activePortfolioTab === 'positions' && position ? (
              <SimplePositionCard
                item={position}
                assetId={assetId}
                accountAddress={positionAccountAddress}
                onShare={handleShare}
                tpslOrders={tpslOrders}
              />
            ) : null}
            {activePortfolioTab === 'orders' ? (
              <SimpleOrderList>
                {orders.map((order) => (
                  <SimpleOrderSummary
                    key={order.oid}
                    {...getSimpleOrderSummary(order)}
                    accountAddress={
                      !hasLiveOwner && position?.position.coin === order.coin
                        ? null
                        : accountAddress
                    }
                    leverage={
                      hasLiveOwner
                        ? position?.position.leverage.value
                        : undefined
                    }
                    details={[
                      detail(
                        ETranslations.perp_position_mobile_fill,
                        quantity(order.sz, order.origSz),
                      ),
                      detail(
                        ETranslations.perp_open_orders_time,
                        time(order.timestamp),
                      ),
                    ]}
                    actions={
                      <XStack gap="$3">
                        {canChasePerpsOrder(order) ? (
                          <Button
                            testID={`perps-simple-chase-order-${order.oid}`}
                            flex={1}
                            variant="secondary"
                            borderRadius="$full"
                            disabled={
                              !canMutateScopedOrders ||
                              chasingOrderIds.has(order.oid)
                            }
                            loading={chasingOrderIds.has(order.oid)}
                            onPressLoadingEnabled
                            onPress={() => handleChaseOrderPress(order)}
                          >
                            {intl.formatMessage({
                              id: ETranslations.chase__action,
                            })}
                          </Button>
                        ) : null}
                        <Button
                          testID={`perps-simple-close-order-${order.oid}`}
                          flex={1}
                          variant="primary"
                          borderRadius="$full"
                          disabled={
                            !canMutateScopedOrders ||
                            chasingOrderIds.has(order.oid)
                          }
                          onPressLoadingEnabled
                          onPress={() => handleCancelOrder(order)}
                        >
                          {intl.formatMessage({
                            id: ETranslations.perp_open_orders_cancel,
                          })}
                        </Button>
                      </XStack>
                    }
                  />
                ))}
              </SimpleOrderList>
            ) : null}
          </>
        )}
      </SimplePortfolioTabs>
    </YStack>
  );
}
