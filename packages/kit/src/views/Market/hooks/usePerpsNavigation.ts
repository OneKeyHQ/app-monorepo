import { useCallback, useLayoutEffect, useRef } from 'react';

import { findFocusedRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  Toast,
  getIsInPageTwoColumn,
  rootNavigationRef,
  tabletMainViewNavigationRef,
  useIsSplitView,
} from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePerpTabConfig } from '@onekeyhq/kit/src/hooks/usePerpTabConfig';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { EPerpPageEnterSource } from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { EModalMarketRoutes } from '../router/types';

let latestPerpsNavigationRequestId: string | undefined;

export function usePerpsNavigation(source?: EPerpPageEnterSource) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const splitVisible = useIsSplitView();
  const splitVisibleRef = useRef(splitVisible);
  const { perpDisabled, perpTabShowWeb } = usePerpTabConfig();

  useLayoutEffect(() => {
    splitVisibleRef.current = splitVisible;
  }, [splitVisible]);

  const navigateToPerpsAsync = useCallback(
    async (
      coin: string | undefined,
      options?: { dismissOverlays?: boolean },
    ) => {
      if (perpDisabled || (coin !== undefined && !coin.trim())) return;
      const requestId = generateUUID();
      latestPerpsNavigationRequestId = requestId;
      const entryRoute = rootNavigationRef.current?.getCurrentRoute();
      const closingSelector =
        !options?.dismissOverlays &&
        entryRoute?.name === EModalMarketRoutes.MobileTokenSelector;
      const entryState = closingSelector
        ? rootNavigationRef.current?.getRootState()
        : undefined;
      const routeBelowSelector = entryState?.routes[entryState.index - 1];
      const entryRouteKey = routeBelowSelector?.state
        ? findFocusedRoute(routeBelowSelector.state)?.key
        : (routeBelowSelector?.key ?? entryRoute?.key);
      if (closingSelector && entryRouteKey === entryRoute.key) return;
      const isCurrentRequest = () =>
        latestPerpsNavigationRequestId === requestId;
      const isCurrentNavigation = () =>
        isCurrentRequest() &&
        (!entryRouteKey ||
          rootNavigationRef.current?.getCurrentRoute()?.key === entryRouteKey);
      // A direct native coin entry already has route and request guards.
      // Keep the existing transition window for selectors and overlays.
      if (
        !coin ||
        perpTabShowWeb ||
        closingSelector ||
        options?.dismissOverlays
      ) {
        await timerUtils.wait(80);
      }
      try {
        const { navigateToPerps: navigate } =
          await import('../utils/navigateToPerps');
        return await navigate({
          coin,
          dismissOverlays: options?.dismissOverlays,
          requestId,
          entryRouteKey,
          closingSelectorKey: closingSelector ? entryRoute.key : undefined,
          isCurrentRequest,
          isCurrentNavigation,
          navigation,
          isSplitView: () =>
            getIsInPageTwoColumn() ||
            (splitVisibleRef.current && !!tabletMainViewNavigationRef.current),
          source,
          perpTabShowWeb,
          intl,
        });
      } catch (error) {
        if (!isCurrentNavigation()) return;
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          }),
        });
        defaultLogger.app.error.log(
          `Failed to load Perps navigation: ${String(error)}`,
        );
      }
    },
    [intl, navigation, source, perpDisabled, perpTabShowWeb],
  );

  const navigateToPerps = useCallback(
    (coin: string, options?: { dismissOverlays?: boolean }) => {
      void navigateToPerpsAsync(coin, options);
    },
    [navigateToPerpsAsync],
  );

  return { navigateToPerps, navigateToPerpsAsync };
}
