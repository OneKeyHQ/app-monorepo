import { memo, useMemo } from 'react';
import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';

import { Empty, YStack, useMedia } from '@onekeyhq/components';
import {
  compareTradePositionFiatValues,
  hasTradePositionBalance,
  isTradePositionVisible,
} from '@onekeyhq/kit/src/views/Swap/utils/tradePositionUtils';
import { useCurrencyPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import type { ICurrencyItem } from '@onekeyhq/shared/types';
import type { IMarketAccountPortfolioDisplayItem } from '@onekeyhq/shared/types/marketV2';

import {
  PnlUnsupportedHint,
  hasPnlUnsupportedPosition,
} from './components/PnlUnsupportedHint';
import { PortfolioSkeleton } from './components/PortfolioSkeleton';
import { PortfolioHeaderNormal } from './layout/PortfolioHeaderNormal';
import { PortfolioHeaderSmall } from './layout/PortfolioHeaderSmall';
import { PortfolioItemNormal } from './layout/PortfolioItemNormal';
import { PortfolioItemSmall } from './layout/PortfolioItemSmall';
import { portfolioItemKey } from './portfolioItemKey';
import { PortfolioList } from './PortfolioList';

interface IPortfolioProps {
  accountAddress?: string;
  hasAccount?: boolean;
  portfolioData: IMarketAccountPortfolioDisplayItem[];
  isRefreshing?: boolean;
  // True until the page knows whether the asset has a position (account still
  // loading, or the first request for it not back yet).
  isPending?: boolean;
  // A holdings request failed with nothing to fall back on, so an empty list
  // means unknown rather than no positions.
  isFailed?: boolean;
  tokenLogoUrl?: string;
  scrollEnabled?: boolean;
  standalone?: boolean;
  isStock?: boolean;
  onItemPress?: (item: IMarketAccountPortfolioDisplayItem) => void;
  // Market detail pages show a "No positions" empty state, and a hint below
  // the list when a holding has no PnL. Swap keeps the plain empty state.
  isMarketDetail?: boolean;
}

export interface IPortfolioListProps extends Pick<
  IPortfolioProps,
  'accountAddress' | 'onItemPress' | 'tokenLogoUrl'
> {
  data: IMarketAccountPortfolioDisplayItem[];
  currencyMap: Record<string, ICurrencyItem>;
  isStock: boolean;
  wide: boolean;
  scrollEnabled: boolean;
  listEmpty: ReactElement;
  listFooter?: ReactElement;
}

function PortfolioBase({
  accountAddress,
  hasAccount,
  portfolioData,
  isRefreshing,
  isPending = false,
  isFailed = false,
  tokenLogoUrl,
  scrollEnabled = true,
  standalone = false,
  isStock = false,
  onItemPress,
  isMarketDetail = false,
}: IPortfolioProps) {
  const intl = useIntl();
  const { gtLg } = useMedia();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const canShowPortfolio = hasAccount ?? Boolean(accountAddress);
  const isMobileStock = Boolean(platformEnv.isNative && isStock);
  const wide = gtLg && !isMobileStock;

  let emptyContent: ReactElement;
  if (isPending || (!isMarketDetail && canShowPortfolio && isRefreshing)) {
    emptyContent = <PortfolioSkeleton />;
  } else if (isMarketDetail && !isFailed) {
    // Same illustration and title as the Perps positions empty state, without
    // its CTAs since the trade panel is already on the page.
    emptyContent = (
      <Empty
        testID="market-detail-portfolio-empty"
        illustration="Orders"
        illustrationProps={{ size: gtLg ? 100 : 88, mb: -12 }}
        title={intl.formatMessage({ id: ETranslations.market_no_positions })}
        titleProps={{ size: '$headingSm', color: '$text', mb: 0 }}
        justifyContent="flex-start"
        py="$6"
      />
    );
  } else {
    emptyContent = (
      <Empty
        description={intl.formatMessage({
          id: ETranslations.dexmarket_details_nodata,
        })}
        pt="$16"
      />
    );
  }

  const data = useMemo(() => {
    if (!canShowPortfolio) return [];
    const visibleItems = portfolioData.filter((item) => {
      if (isXmrSwapNetwork(item.networkId) && item.totalPrice === '') {
        return hasTradePositionBalance(item.amount);
      }
      return isTradePositionVisible({
        balance: item.amount,
        isStock,
        fiatValue: item.totalPrice,
        currency: item.currency ?? 'usd',
        currencyMap,
      });
    });
    return isMarketDetail
      ? visibleItems.toSorted((left, right) =>
          compareTradePositionFiatValues(left.totalPrice, right.totalPrice),
        )
      : visibleItems;
  }, [canShowPortfolio, currencyMap, isMarketDetail, isStock, portfolioData]);

  const pnlUnsupportedHint =
    isMarketDetail && hasPnlUnsupportedPosition(data) ? (
      <PnlUnsupportedHint />
    ) : undefined;

  if (standalone) {
    const Item = wide ? PortfolioItemNormal : PortfolioItemSmall;
    return (
      <YStack>
        {wide ? (
          <PortfolioHeaderNormal />
        ) : (
          <PortfolioHeaderSmall isStock={isMobileStock} />
        )}
        {data.length > 0
          ? data.map((item) => (
              <Item
                key={portfolioItemKey(item)}
                item={item}
                tokenLogoUrl={tokenLogoUrl}
                isStock={isMobileStock}
                onPress={onItemPress}
              />
            ))
          : emptyContent}
        {pnlUnsupportedHint}
      </YStack>
    );
  }

  return (
    <PortfolioList
      data={data}
      currencyMap={currencyMap}
      accountAddress={accountAddress}
      tokenLogoUrl={tokenLogoUrl}
      isStock={isMobileStock}
      wide={wide}
      onItemPress={onItemPress}
      scrollEnabled={scrollEnabled}
      listEmpty={emptyContent}
      listFooter={pnlUnsupportedHint}
    />
  );
}

const Portfolio = memo(PortfolioBase);

export { Portfolio };
