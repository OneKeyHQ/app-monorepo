import { useCallback, useEffect, useRef } from 'react';

import { useIntl } from 'react-intl';

import { Page, XStack, YStack } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';

import { EarnPhoneContent } from '../../EarnRouter/phone/EarnSheetPhoneLayout';
import { LoanRouteList } from '../LoanRouterParts';

import { useLoanMarketsSheet } from './loanMarketsSheetStore';

/**
 * The Loans panel's markets in the phone design (P432, P433), pushed over its
 * form: the network field (P450), then every market for the pair, the one
 * the form is on checked. A pick goes back to the form, the amounts kept
 */
function LoanMarketsPage() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.EarnLoanMarkets
  >();
  const sheet = useLoanMarketsSheet(route.params.sheetId);
  const hasSheet = Boolean(sheet);
  // Once only: a pop from a page already leaving (its closing animation)
  // would pop the form under it, and with it the panel
  const isLeavingRef = useRef(false);
  const leave = useCallback(() => {
    if (isLeavingRef.current) return;
    isLeavingRef.current = true;
    navigation.pop();
  }, [navigation]);
  // The panel it lists for has closed under it
  useEffect(() => {
    if (!hasSheet) leave();
  }, [hasSheet, leave]);
  const handleSelect = useCallback(
    (key: string) => {
      if (!sheet || sheet.disabled || isLeavingRef.current) return;
      sheet.onSelect(key);
      leave();
    },
    [leave, sheet],
  );
  return (
    <Page scrollEnabled>
      <Page.Header
        // Interim title until earn_loan_markets__title lands (newCopy)
        title={intl.formatMessage({ id: ETranslations.global_market })}
      />
      <Page.Body>
        <EarnPhoneContent>
          {sheet?.networkField ? (
            <XStack px="$5" pb="$3">
              {sheet.networkField}
            </XStack>
          ) : null}
          <YStack testID="earn-loan-phone-markets" px="$5" pb="$5" gap="$3">
            {sheet?.notices}
            {sheet ? (
              <LoanRouteList
                items={sheet.items}
                selectedKey={sheet.selectedKey}
                isLoading={sheet.isLoading}
                comingCount={sheet.comingCount}
                isSettled={sheet.isSettled}
                currency={sheet.currency}
                emptyText={sheet.emptyText}
                failedMarkets={sheet.failedMarkets}
                onRetryFailed={sheet.onRetryFailed}
                onSelect={handleSelect}
              />
            ) : null}
            {sheet?.moreToggle}
          </YStack>
        </EarnPhoneContent>
      </Page.Body>
    </Page>
  );
}

export default LoanMarketsPage;
