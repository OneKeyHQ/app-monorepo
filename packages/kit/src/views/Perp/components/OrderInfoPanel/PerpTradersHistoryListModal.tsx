import { useCallback, useEffect, useState } from 'react';

import { useNavigation, useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  Button,
  type IPageNavigationProp,
  Page,
  Stack,
  XStack,
  YStack,
  switchTabAsync,
} from '@onekeyhq/components';
import { PageBody } from '@onekeyhq/components/src/layouts/Page/PageBody';
import { PageHeader } from '@onekeyhq/components/src/layouts/Page/PageHeader';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { NotificationEnableAlert } from '@onekeyhq/kit/src/components/NotificationEnableAlert';
import { TradingTabs } from '@onekeyhq/kit/src/components/TradingTabs';
import { usePerpTabConfig } from '@onekeyhq/kit/src/hooks/usePerpTabConfig';
import { usePerpsNavigation } from '@onekeyhq/kit/src/views/Market/hooks/usePerpsNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import {
  EModalPerpRoutes,
  type IModalPerpParamList,
  type IPerpHistoryTab,
} from '@onekeyhq/shared/src/routes/perp';

import { usePerpGoToTrade } from '../../hooks/usePerpGoToTrade';
import {
  usePerpFundingHistoryViewAllUrl,
  usePerpTradesHistoryViewAllUrl,
  usePerpTwapHistoryViewAllUrl,
} from '../../hooks/usePerpOrderInfoPanel';
import { usePerpsTradingUiMode } from '../../hooks/usePerpsTradingUiMode';
import { useUnifoldDepositTrackerAvailability } from '../../hooks/useShowDepositWithdrawModal';
import { useTradeHistoryFilters } from '../../hooks/useTradeHistoryFilters';
import { useVisitedTabs } from '../../hooks/useVisitedTabs';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';

import { FundingHistoryFilterToolbar } from './Components/FundingHistoryFilterToolbar';
import { TradesHistoryFilterToolbar } from './Components/TradesHistoryFilterToolbar';
import {
  type IFundingHistoryMarketOption,
  type IFundingHistorySideFilter,
  reconcileFundingHistoryMarketOptions,
} from './fundingHistoryDisplay';
import { PerpAccountList } from './List/PerpAccountList';
import {
  FundingHistoryExportAction,
  PerpFundingHistoryList,
} from './List/PerpFundingHistoryList';
import { PerpTradesHistoryList } from './List/PerpTradesHistoryList';
import { PerpTwapList } from './List/PerpTwapList';

import type { RouteProp } from '@react-navigation/native';

type ITabName = IPerpHistoryTab;

const HISTORY_LABELS: Record<ITabName, ETranslations> = {
  Trades: ETranslations.perp_trades_history_title,
  Twap: ETranslations.perp_twap_orders__title,
  Funding: ETranslations.perp_position_funding_2,
  Account: ETranslations.perp_account_history,
};
const HISTORY_TAB_KEYS = Object.keys(HISTORY_LABELS) as ITabName[];

function returnToProTrade() {
  void switchTabAsync(ETabRoutes.Perp);
}

export function PerpTradersHistoryListModal() {
  const tradingUiMode = usePerpsTradingUiMode();
  const intl = useIntl();
  const { perpTabShowWeb } = usePerpTabConfig();
  const navigation = useNavigation<IPageNavigationProp<IModalPerpParamList>>();
  const route =
    useRoute<
      RouteProp<IModalPerpParamList, EModalPerpRoutes.PerpTradersHistoryList>
    >();
  const { goToTrade } = usePerpGoToTrade(
    route.params?.sourceSimpleMarketCoin,
    returnToProTrade,
  );
  const { navigateToPerps } = usePerpsNavigation();
  const handleSwitchInstrument = useCallback(
    (coin: string) => {
      if (perpTabShowWeb) navigateToPerps(coin, { dismissOverlays: true });
      else void goToTrade(coin);
    },
    [goToTrade, navigateToPerps, perpTabShowWeb],
  );
  const initialTab = route.params?.initialTab ?? 'Trades';
  const { onViewAllUrl } = usePerpTradesHistoryViewAllUrl();
  const { onViewAllUrl: onViewAllTwapUrl } = usePerpTwapHistoryViewAllUrl();
  const { onViewAllUrl: onViewAllFundingUrl } =
    usePerpFundingHistoryViewAllUrl();
  const [activeTab, setActiveTab] = useState<ITabName>(initialTab);
  const visitedTabs = useVisitedTabs(activeTab);
  const tradeHistoryFilters = useTradeHistoryFilters(route.params?.coin);
  const [fundingHistorySideFilter, setFundingHistorySideFilter] =
    useState<IFundingHistorySideFilter>('all');
  const [fundingHistoryMarketFilter, setFundingHistoryMarketFilter] = useState<
    string | undefined
  >();
  const [fundingHistoryMarketOptions, setFundingHistoryMarketOptions] =
    useState<IFundingHistoryMarketOption[]>([]);
  const [hasFundingHistoryRecords, setHasFundingHistoryRecords] =
    useState(false);
  const { isUnifoldDepositTrackerAvailable, safeRecipient } =
    useUnifoldDepositTrackerAvailability();

  useEffect(() => {
    if (
      fundingHistoryMarketFilter &&
      !fundingHistoryMarketOptions.some(
        (option) => option.coin === fundingHistoryMarketFilter,
      )
    ) {
      setFundingHistoryMarketFilter(undefined);
    }
  }, [fundingHistoryMarketFilter, fundingHistoryMarketOptions]);

  const handleFundingHistoryMarketOptionsChange = useCallback(
    (nextOptions: IFundingHistoryMarketOption[]) => {
      setFundingHistoryMarketOptions((currentOptions) =>
        reconcileFundingHistoryMarketOptions({
          currentOptions,
          nextOptions,
        }),
      );
    },
    [],
  );

  const handleViewCryptoDeposits = useCallback(() => {
    if (!safeRecipient) {
      return;
    }
    navigation.push(EModalPerpRoutes.MobileUnifoldDepositTracker, {
      expectedRecipient: safeRecipient,
      tradingUiMode,
      analyticsEntrySource: 'depositHistory',
    });
  }, [navigation, safeRecipient, tradingUiMode]);

  useEffect(() => {
    if (activeTab === 'Account') {
      void backgroundApiProxy.serviceHyperliquidSubscription.enableLedgerUpdatesSubscription();
    }
  }, [activeTab]);

  const hasActiveTradeFilter =
    tradeHistoryFilters.filters.type !== 'all' ||
    tradeHistoryFilters.filters.side !== 'all' ||
    tradeHistoryFilters.filters.market !== undefined;

  const headerRight = useCallback(() => {
    if (activeTab === 'Trades' && hasActiveTradeFilter) return null;
    if (activeTab === 'Funding') {
      return (
        <Button
          onPress={onViewAllFundingUrl}
          variant="tertiary"
          size="small"
          testID="perps-mobile-funding-history-view-more"
        >
          {intl.formatMessage({ id: ETranslations.global_view_more })}
        </Button>
      );
    }
    if (activeTab === 'Account' && isUnifoldDepositTrackerAvailable) {
      return (
        <Button
          onPress={handleViewCryptoDeposits}
          variant="tertiary"
          size="small"
          testID="perps-mobile-account-history-crypto-deposits"
        >
          {intl.formatMessage({
            id: ETranslations.perp_unifold_crypto_deposits__title,
          })}
        </Button>
      );
    }
    if (activeTab === 'Trades' || activeTab === 'Twap') {
      return (
        <Button
          onPress={activeTab === 'Twap' ? onViewAllTwapUrl : onViewAllUrl}
          variant="tertiary"
          size="small"
          testID="perp-header-right-btn"
        >
          {intl.formatMessage({
            id: ETranslations.global_view_more,
          })}
        </Button>
      );
    }
    return null;
  }, [
    activeTab,
    handleViewCryptoDeposits,
    hasActiveTradeFilter,
    intl,
    isUnifoldDepositTrackerAvailable,
    onViewAllFundingUrl,
    onViewAllTwapUrl,
    onViewAllUrl,
  ]);

  return (
    <Page>
      <PageHeader
        title={intl.formatMessage({
          id: ETranslations.global_history,
        })}
        headerRight={headerRight}
      />
      <PageBody>
        <YStack flex={1}>
          <TradingTabs
            keepPagesMounted
            tabs={HISTORY_TAB_KEYS}
            barHeight={46}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            getLabel={(key) =>
              intl.formatMessage({
                id: HISTORY_LABELS[key],
              })
            }
          >
            {(tab, isVisible) => {
              const keepList = !platformEnv.isNative && visitedTabs.has(tab);
              if (!isVisible && !keepList && tab !== 'Funding') return null;
              if (tab === 'Trades')
                return (
                  <YStack flex={1}>
                    <XStack mt="$2" px="$5" py="$1.5" alignItems="center">
                      <TradesHistoryFilterToolbar
                        isMobile
                        {...tradeHistoryFilters}
                      />
                    </XStack>
                    <PerpTradesHistoryList
                      isMobile
                      sourceSimpleMarketCoin={
                        route.params?.sourceSimpleMarketCoin
                      }
                      filters={tradeHistoryFilters.filters}
                      onMarketOptionsChange={
                        tradeHistoryFilters.onMarketOptionsChange
                      }
                    />
                  </YStack>
                );
              if (tab === 'Twap')
                return (
                  <PerpTwapList
                    isMobile
                    onSwitchInstrument={handleSwitchInstrument}
                    initialTab="history"
                    enabledTabs={['history', 'fills']}
                  />
                );
              if (tab === 'Funding')
                return (
                  <YStack flex={1}>
                    <XStack
                      mt="$2"
                      px="$5"
                      py="$1.5"
                      alignItems="center"
                      justifyContent="space-between"
                    >
                      <FundingHistoryFilterToolbar
                        isMobile
                        sideFilter={fundingHistorySideFilter}
                        marketFilter={fundingHistoryMarketFilter}
                        marketOptions={fundingHistoryMarketOptions}
                        onSideFilterChange={setFundingHistorySideFilter}
                        onMarketFilterChange={setFundingHistoryMarketFilter}
                      />
                      {hasFundingHistoryRecords ? (
                        <FundingHistoryExportAction
                          isMobile
                          sideFilter={fundingHistorySideFilter}
                          marketFilter={fundingHistoryMarketFilter}
                        />
                      ) : null}
                    </XStack>
                    <PerpFundingHistoryList
                      isMobile
                      isActive={activeTab === 'Funding'}
                      sideFilter={fundingHistorySideFilter}
                      marketFilter={fundingHistoryMarketFilter}
                      onMarketOptionsChange={
                        handleFundingHistoryMarketOptionsChange
                      }
                      onHasFilteredRecordsChange={setHasFundingHistoryRecords}
                    />
                  </YStack>
                );
              return (
                <PerpAccountList
                  isActive={activeTab === 'Account'}
                  isMobile
                  ListHeaderComponent={
                    <Stack pt="$2">
                      <NotificationEnableAlert scene="perpHistory" />
                    </Stack>
                  }
                />
              );
            }}
          </TradingTabs>
        </YStack>
      </PageBody>
    </Page>
  );
}

const PerpTradersHistoryListModalWithProvider = () => {
  return (
    <PerpsProviderMirror>
      <PerpTradersHistoryListModal />
    </PerpsProviderMirror>
  );
};

export default function PerpTradersHistoryModal() {
  return (
    <PerpsAccountSelectorProviderMirror>
      <PerpTradersHistoryListModalWithProvider />
    </PerpsAccountSelectorProviderMirror>
  );
}
