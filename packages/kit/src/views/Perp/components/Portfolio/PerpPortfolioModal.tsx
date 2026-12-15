import { useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { Page, ScrollView, useSafeAreaInsets } from '@onekeyhq/components';
import type { useInTabDialog } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EModalPerpRoutes,
  IModalPerpParamList,
  IPerpPortfolioParams,
} from '@onekeyhq/shared/src/routes/perp';

import { usePerpGoToTrade } from '../../hooks/usePerpGoToTrade';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';

import { PerpPortfolioContent } from './PerpPortfolioContent';

import type { RouteProp } from '@react-navigation/core';
import type { IntlShape } from 'react-intl';

export function getPortfolioTitle(intl: IntlShape) {
  return intl.formatMessage({
    id: ETranslations.perp_portfolio_pnl_title,
  });
}

export function showPerpPortfolioDialog(
  dialogInTab: ReturnType<typeof useInTabDialog>,
  intl: IntlShape,
  params: IPerpPortfolioParams = {},
) {
  const dialogRef = dialogInTab.show({
    title: getPortfolioTitle(intl),
    showFooter: false,
    floatingPanelProps: { width: 960 },
    // Reserve the dialog header (70px) within the card's 90vh height limit.
    contentContainerProps: platformEnv.isNative
      ? undefined
      : { maxHeight: 'calc(90vh - 70px)', overflow: 'scroll' },
    renderContent: (
      // In-tab dialogs render through the IN_PAGE_TAB_CONTAINER portal at the
      // TabNavigator root, so they do NOT inherit the page/header providers.
      // Web-dapp /perps opens this from the header pill (no perps page tree), so
      // mirror the native page nesting for dialog flows started from this content.
      <PerpsAccountSelectorProviderMirror>
        <PerpsProviderMirror>
          <PerpPortfolioContent
            isMobile={false}
            {...params}
            onStartTrading={() => {
              void dialogRef.close();
            }}
          />
        </PerpsProviderMirror>
      </PerpsAccountSelectorProviderMirror>
    ),
  });
  return dialogRef;
}

function PerpPortfolioPageContent() {
  const intl = useIntl();
  const { bottom } = useSafeAreaInsets();
  const { goToTrade } = usePerpGoToTrade();
  const route =
    useRoute<
      RouteProp<IModalPerpParamList, EModalPerpRoutes.MobilePortfolioPage>
    >();
  return (
    <Page safeAreaEnabled={false}>
      <Page.Header title={getPortfolioTitle(intl)} />
      <Page.Body>
        <ScrollView
          flex={1}
          contentContainerStyle={{ paddingBottom: Math.max(bottom, 20) }}
        >
          <PerpPortfolioContent
            isMobile
            {...route.params}
            onStartTrading={() => {
              void goToTrade();
            }}
          />
        </ScrollView>
      </Page.Body>
    </Page>
  );
}

export function PerpPortfolioPage() {
  return (
    <PerpsProviderMirror>
      <PerpPortfolioPageContent />
    </PerpsProviderMirror>
  );
}

export default PerpPortfolioPage;
