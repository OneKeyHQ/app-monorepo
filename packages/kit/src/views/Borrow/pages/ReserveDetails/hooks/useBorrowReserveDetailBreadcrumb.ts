import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { EarnNavigation } from '@onekeyhq/kit/src/views/Earn/earnUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { normalizeToEarnProvider } from '@onekeyhq/shared/types/earn/earnProvider.constants';

interface IUseBorrowReserveDetailBreadcrumbParams {
  symbol: string;
  provider: string;
  // The market's short name ("Aave Core"), once the market list is in
  marketLabel?: string;
}

// DeFi › USDC › Aave Core (12-04), as a vault's page reads DeFi › USDC ›
// Morpho: home, the token, then the market. The market's own page is retired
// (demo 11-10): it goes to the home's Loans tab, where loans start
// (PHONE-BUILD-PLAN Phase 5). Only the wide layout shows it
export function useBorrowReserveDetailBreadcrumb({
  symbol,
  provider,
  marketLabel,
}: IUseBorrowReserveDetailBreadcrumbParams) {
  const appNavigation = useAppNavigation();
  const intl = useIntl();

  const breadcrumbProps = useMemo(
    () => ({
      items: [
        {
          label: intl.formatMessage({ id: ETranslations.global_earn }),
          onClick: () => {
            void EarnNavigation.popToEarnHome(appNavigation);
          },
        },
        {
          label: symbol,
          // The desktop home lists every offer for the token under its row,
          // the lending markets with them
          onClick: () => {
            void EarnNavigation.popToEarnHome(appNavigation, {
              openSymbol: symbol,
            });
          },
        },
        {
          label: marketLabel || normalizeToEarnProvider(provider) || provider,
          onClick: () => {
            void EarnNavigation.popToEarnHome(appNavigation, {
              mode: 'borrow',
            });
          },
        },
      ],
    }),
    [appNavigation, intl, marketLabel, provider, symbol],
  );

  return {
    breadcrumbProps,
  };
}
