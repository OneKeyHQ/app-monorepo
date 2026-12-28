import { useCallback } from 'react';

import type { IPageNavigationProp } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  ETabMarketRoutes,
  type ITabMarketParamList,
} from '@onekeyhq/shared/src/routes';
import type { IMarketBannerItem } from '@onekeyhq/shared/types/marketV2';

import { useMarketSideListPageOpener } from '../../../MarketTabLayout/MarketTwoColumnContext';
import { isMarketIndexQuoteBanner } from '../../../utils/marketBannerUtils';

export function useToMarketBannerDetail() {
  const navigation =
    useAppNavigation<IPageNavigationProp<ITabMarketParamList>>();
  const openListPage = useMarketSideListPageOpener();

  const toMarketBannerDetail = useCallback(
    (item: IMarketBannerItem) => {
      if (isMarketIndexQuoteBanner(item)) return;
      defaultLogger.dex.banner.dexBannerEnter({ bannerId: item._id });

      const params = {
        tokenListId: item.tokenListId,
        title: item.title,
        type: item.type,
        assetType: item.assetType,
      };

      if (openListPage) {
        openListPage(params);
      } else {
        navigation.push(ETabMarketRoutes.MarketBannerDetail, params);
      }
    },
    [navigation, openListPage],
  );

  return toMarketBannerDetail;
}
