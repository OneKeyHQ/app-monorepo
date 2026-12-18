import type { PropsWithChildren } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
} from 'react';

import { useIntl } from 'react-intl';

import { Checkbox, SizableText, XStack, YStack } from '@onekeyhq/components';
import { MOBILE_TRADING_FILTER_CHECKBOX_PROPS } from '@onekeyhq/kit/src/components/mobileTradingFilter';
import { useMobileTradingTabs } from '@onekeyhq/kit/src/components/MobileTradingTabBar';
import {
  ETabName,
  tabNameToTranslationKey,
} from '@onekeyhq/kit/src/components/tradingTabNames';
import { TradingTabs } from '@onekeyhq/kit/src/components/TradingTabs';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useSwapProEnableCurrentSymbolAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { useStockDetail } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext';
import {
  buildMarketStockTokenMetadata,
  resolveMarketStockId,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/resolveIsStockToken';
import type { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IMarketBasicConfigNetwork } from '@onekeyhq/shared/types/marketV2';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import { EProtocolOfExchange } from '@onekeyhq/shared/types/swap/types';

import {
  useSwapProPositionsListFilter,
  useSwapProSupportNetworksTokenList,
} from '../../hooks/useSwapPro';
import { useSwapProPositionsPnl } from '../../hooks/useSwapProPositionsPnl';
import { useSwapStockPortfolioData } from '../../hooks/useSwapStockPortfolioData';
import {
  SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE,
  SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
} from '../../utils/swapDesktopCardShadow';

import SwapHistoryClearButton from './SwapHistoryClearButton';
import SwapMarketHistoryList from './SwapMarketHistoryList';
import SwapPendingHistoryListComponent from './SwapPendingHistoryList';
import SwapProPositionsList from './SwapProPositionsList';
import { useSwapStockSelection } from './SwapStockMarketProvider';
import { useSwapStockTradeContext } from './SwapStockTradeProvider';

type IPositions = ReturnType<typeof useSwapProSupportNetworksTokenList> & {
  pnlMap: ReturnType<typeof useSwapProPositionsPnl>;
  portfolio: ReturnType<typeof useSwapStockPortfolioData>;
  displayPortfolio: ReturnType<typeof useSwapStockPortfolioData>;
};
const PositionsContext = createContext<IPositions | undefined>(undefined);

// The loader's runtime window decides whether a check needs a new request.
const STOCK_POSITIONS_REFRESH_INTERVAL_MS = 15_000;

export function SwapStockPositionsProvider({
  children,
  networks,
  ready,
}: PropsWithChildren<{
  networks: (IMarketBasicConfigNetwork | ISwapNetwork)[];
  ready: boolean;
}>) {
  const positions = useSwapProSupportNetworksTokenList(networks, ready, {
    stockOnly: true,
  });
  const { finallyTokenList } = useSwapProPositionsListFilter(
    undefined,
    positions.positionTokenList,
    true,
  );
  const pnlMap = useSwapProPositionsPnl(finallyTokenList);
  const portfolio = useSwapStockPortfolioData({ ...positions, pnlMap });
  const selection = useSwapStockSelection();
  const displayPortfolio = useSwapStockPortfolioData(
    { ...positions, pnlMap },
    selection
      ? {
          stockId: selection.displayStockId,
          tokenVariants: selection.displayTokenVariants,
        }
      : undefined,
  );
  const value = useMemo(
    () => ({ ...positions, pnlMap, portfolio, displayPortfolio }),
    [positions, pnlMap, portfolio, displayPortfolio],
  );
  const isFocused = useRouteIsFocused();
  const { swapProLoadSupportNetworksTokenListRun } = positions;
  useEffect(() => {
    if (!ready || !isFocused) {
      return;
    }
    const timer = setInterval(() => {
      void swapProLoadSupportNetworksTokenListRun(networks, {
        stockOnly: true,
      });
    }, STOCK_POSITIONS_REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isFocused, networks, ready, swapProLoadSupportNetworksTokenListRun]);
  return (
    <PositionsContext.Provider value={value}>
      {children}
    </PositionsContext.Provider>
  );
}

export function useSwapStockPositions() {
  return useContext(PositionsContext);
}

const STOCK_TABS = [ETabName.Positions, ETabName.SwapOrderHistory] as const;
// The trade form above renders on every keystroke and quote. Hold the
// history's props steady so those renders do not draw every trade again.
const STOCK_HISTORY_CLEAR_ACTION = (
  <SwapHistoryClearButton scope="stock" triggerVariant="icon" />
);

export function SwapStockMobilePositions({
  networks,
  storeName,
  lockToCurrentStock,
}: {
  networks: (IMarketBasicConfigNetwork | ISwapNetwork)[];
  storeName: EJotaiContextStoreNames;
  lockToCurrentStock?: boolean;
}) {
  const intl = useIntl();
  const { activeTab, setActiveTab, pagerProps } =
    useMobileTradingTabs<ETabName>(ETabName.Positions);
  return (
    <YStack mt="$2">
      <TradingTabs
        tabs={STOCK_TABS}
        autoHeight={{ ...pagerProps, pageInset: '$5' }}
        getLabel={(tab) =>
          intl.formatMessage({ id: tabNameToTranslationKey[tab] })
        }
        activeTab={activeTab}
        onTabChange={setActiveTab}
      >
        {(tab, isVisible) => {
          if (!isVisible) return null;
          return tab === ETabName.Positions ? (
            <YStack gap="$2" pt={lockToCurrentStock ? '$2' : undefined}>
              <SwapStockPositions
                mobile
                networks={networks}
                lockToCurrentStock={lockToCurrentStock}
              />
              <SwapPendingHistoryListComponent
                storeName={storeName}
                protocol={EProtocolOfExchange.STOCK}
              />
            </YStack>
          ) : (
            <XStack flexGrow={1} minHeight={180} mx="$-6">
              <SwapMarketHistoryList
                protocol={EProtocolOfExchange.STOCK}
                isEmbeddedTab
                firstSectionRightAction={STOCK_HISTORY_CLEAR_ACTION}
              />
            </XStack>
          );
        }}
      </TradingTabs>
    </YStack>
  );
}

export function SwapStockPositions({
  mobile = false,
  networks,
  lockToCurrentStock,
}: {
  mobile?: boolean;
  networks: (IMarketBasicConfigNetwork | ISwapNetwork)[];
  lockToCurrentStock?: boolean;
}) {
  const intl = useIntl();
  const positions = useSwapStockPositions();
  const { stockId, tokenVariants } = useStockDetail();
  const { currentStockToken } = useSwapStockTradeContext();
  const selection = useSwapStockSelection();
  const [onlyCurrent, setOnlyCurrent] = useSwapProEnableCurrentSymbolAtom();
  const matchesListing = useCallback(
    (token: ISwapToken, includeTicker: boolean) =>
      Boolean(
        stockId &&
        (resolveMarketStockId(token) === stockId ||
          (includeTicker &&
            token.stock?.underlyingAssetTicker?.trim().toUpperCase() ===
              stockId)),
      ) ||
      tokenVariants.some((variant) =>
        equalTokenNoCaseSensitive({ token1: variant, token2: token }),
      ),
    [stockId, tokenVariants],
  );
  const selectPositionToken = useCallback(
    (token: ISwapToken) => {
      const matchesTicket =
        lockToCurrentStock &&
        currentStockToken &&
        equalTokenNoCaseSensitive({ token1: token, token2: currentStockToken });
      const listingId = matchesTicket
        ? (resolveMarketStockId(currentStockToken) ?? stockId)
        : stockId;
      const shouldFillStockId =
        !resolveMarketStockId(token) &&
        listingId &&
        (matchesTicket || (token.stock && matchesListing(token, true)));
      void selection?.selectToken(
        shouldFillStockId
          ? {
              ...token,
              stock: buildMarketStockTokenMetadata(token.stock, listingId),
            }
          : token,
      );
    },
    [matchesListing, currentStockToken, lockToCurrentStock, selection, stockId],
  );
  const filterToken = useMemo(
    () =>
      lockToCurrentStock || (mobile && onlyCurrent && currentStockToken)
        ? positions?.positionTokenList.filter(
            (token) =>
              equalTokenNoCaseSensitive({
                token1: token,
                token2: currentStockToken,
              }) ||
              ((!lockToCurrentStock || stockId) &&
                matchesListing(token, Boolean(lockToCurrentStock))),
          )
        : undefined,
    [
      currentStockToken,
      lockToCurrentStock,
      matchesListing,
      mobile,
      onlyCurrent,
      positions?.positionTokenList,
      stockId,
    ],
  );
  if (!positions) return null;
  return (
    <YStack
      testID={mobile ? 'swap-stock-my-positions' : 'swap-stock-all-positions'}
      p={mobile ? '$0' : '$4'}
      borderWidth={mobile ? 0 : 1}
      borderColor="$borderSubdued"
      borderRadius={mobile ? '$0' : '$5'}
      gap={mobile ? '$0' : '$3'}
      elevationAndroid={mobile ? undefined : '$1'}
      $platform-web={mobile ? undefined : SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE}
      style={mobile ? undefined : SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE}
    >
      {!mobile ? (
        <SizableText size="$bodyLgMedium">
          {intl.formatMessage({ id: ETranslations.title_all_positions })}
        </SizableText>
      ) : null}
      {mobile && !lockToCurrentStock ? (
        <Checkbox
          {...MOBILE_TRADING_FILTER_CHECKBOX_PROPS}
          testID="swap-toggle-swap-pro-enable-current-symbol-checkbox"
          label={intl.formatMessage({ id: ETranslations.stocks_current_stock })}
          value={onlyCurrent}
          onChange={(value) => setOnlyCurrent(value === true)}
          containerProps={{
            ...MOBILE_TRADING_FILTER_CHECKBOX_PROPS.containerProps,
            pt: '$2',
            pb: '$1',
          }}
          shouldStopPropagation
        />
      ) : null}
      <SwapProPositionsList
        positionTokenList={positions.positionTokenList}
        positionLoading={positions.positionLoading}
        positionLoadError={positions.positionLoadError}
        pnlMap={positions.pnlMap}
        filterToken={filterToken}
        onTokenPress={selectPositionToken}
        onRetry={() =>
          void positions.swapProLoadSupportNetworksTokenListRun(networks, {
            forceRefresh: true,
            stockOnly: true,
          })
        }
        stockOnly
        stockLayout
        hideSearch
      />
    </YStack>
  );
}
