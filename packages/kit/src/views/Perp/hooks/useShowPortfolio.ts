import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { useInTabDialog, useMedia } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import type { IPerpPortfolioParams } from '@onekeyhq/shared/src/routes/perp';

export function useShowPortfolio({
  initialChartType,
  initialTimePeriod,
}: IPerpPortfolioParams = {}) {
  const navigation = useAppNavigation();
  const { gtMd } = useMedia();
  const dialogInTab = useInTabDialog();
  const intl = useIntl();

  const showPortfolio = useCallback(async () => {
    const params = { initialChartType, initialTimePeriod };
    if (gtMd) {
      const { showPerpPortfolioDialog } =
        await import('../components/Portfolio/PerpPortfolioModal');
      showPerpPortfolioDialog(dialogInTab, intl, params);
    } else {
      navigation.pushModal(EModalRoutes.PerpModal, {
        screen: EModalPerpRoutes.MobilePortfolioPage,
        params,
      });
    }
  }, [
    dialogInTab,
    gtMd,
    initialChartType,
    initialTimePeriod,
    intl,
    navigation,
  ]);

  return { showPortfolio };
}
