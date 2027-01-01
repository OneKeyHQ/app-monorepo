import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Page,
  ScrollView,
  YStack,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  EJotaiContextStoreNames,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import {
  EarnDesktopBorrowTab,
  useEarnDesktopOpenLoanPair,
} from '../../components/desktopHome/EarnDesktopBorrowTab';
import { useEarnDesktopOpenYourLoan } from '../../components/desktopHome/EarnDesktopYourLoans';
import {
  useEarnDesktopAccountMarkets,
  useEarnDesktopMarkets,
  useEarnDesktopWalletHoldings,
} from '../../components/desktopHome/useEarnDesktopHomeData';
import { EarnProviderMirror } from '../../EarnProviderMirror';
import {
  useIsEarnDesktopDesign,
  usesDesktopEarnReads,
} from '../../hooks/useEarnLayout';

/**
 * Loans on a phone-wide screen: the Loans list the wide home has as a tab,
 * its filters and sort included, which the phone home shows the first pairs
 * of. A row opens the Loans router on its pair
 */
function EarnLoansContent() {
  const intl = useIntl();
  const tabBarHeight = useScrollContentTabBarOffset();
  const isActive = useRouteIsFocused();
  const wide = useIsEarnDesktopDesign();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const {
    marketList,
    isListReady,
    markets,
    isLoaded,
    listGeneration,
    isListGenerationCurrent,
    hasListError,
    retryList,
    retryFailedReserves,
  } = useEarnDesktopMarkets({
    isActive,
    enabled: !wide,
    useStrictDesktop: true,
  });
  // The account's loans, over the list
  const accountMarkets = useEarnDesktopAccountMarkets({
    markets: marketList,
    sharedCurrency: usesDesktopEarnReads(wide) ? currencyInfo.id : undefined,
    isListReady,
    isActive,
    listGeneration,
    isListGenerationCurrent,
  });
  const refreshAccount = accountMarkets.refresh;
  const retry = useCallback(async () => {
    if (hasListError) await retryList();
    else await refreshAccount();
  }, [hasListError, refreshAccount, retryList]);
  // A loan's card opens its market's card on My portfolio
  const handleOpenMarket = useEarnDesktopOpenYourLoan();
  const yourLoans = useMemo(
    () => ({
      loans: accountMarkets.loans,
      isLoaded: accountMarkets.isLoaded,
      hasError: hasListError || accountMarkets.hasError,
      onRetry: retry,
      accountScope: accountMarkets.accountScope,
      onOpenMarket: handleOpenMarket,
    }),
    [
      accountMarkets.accountScope,
      accountMarkets.isLoaded,
      accountMarkets.hasError,
      hasListError,
      retry,
      accountMarkets.loans,
      handleOpenMarket,
    ],
  );
  // The wallet's balances where the markets are, for the collateral it holds
  const marketNetworkIds = useMemo(
    () =>
      Array.from(
        new Set(marketList.map((market) => market.networkId)),
      ).toSorted(),
    [marketList],
  );
  const wallet = useEarnDesktopWalletHoldings({
    isActive,
    refreshNetworkIds: marketNetworkIds,
  });
  const handleOpenPair = useEarnDesktopOpenLoanPair();

  // A page of its own, as My portfolio: the back button and the title in
  // the page header on every width
  return (
    <Page>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.earn_loans__action })}
      />
      <Page.Body>
        <ScrollView
          flex={1}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: tabBarHeight }}
        >
          <YStack px="$pagePadding" pt="$2" pb="$10">
            <EarnDesktopBorrowTab
              isActive={isActive}
              markets={markets}
              isLoaded={isLoaded}
              hasListError={hasListError}
              retryList={retryList}
              retryFailedReserves={retryFailedReserves}
              walletNetworkGroups={wallet.networkGroups}
              isWalletLoaded={wallet.isLoaded}
              hasWalletError={wallet.hasError}
              retryWallet={wallet.refresh}
              onOpenPair={handleOpenPair}
              yourLoans={yourLoans}
            />
          </YStack>
        </ScrollView>
      </Page.Body>
    </Page>
  );
}

export default function EarnLoans() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <EarnProviderMirror storeName={EJotaiContextStoreNames.earn}>
        <EarnLoansContent />
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}
