import { useCallback } from 'react';
import type { ReactNode } from 'react';

import type { INotificationPresentation } from '@onekeyhq/shared/src/utils/notificationsUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import type useAppNavigation from '../../../hooks/useAppNavigation';

type IAppNavigation = ReturnType<typeof useAppNavigation>;

export function useNotificationDappNavigation(_navigation: IAppNavigation) {
  return useCallback(
    (
      url: string,
      _isForegroundDelivery?: boolean,
      presentation?: INotificationPresentation,
    ) => {
      if (presentation?.canPresent() === false) return false;
      openUrlExternal(url);
      presentation?.onPresented();
    },
    [],
  );
}

export function NotificationHandlerDiscoveryProvider({
  children,
}: {
  children: ReactNode;
}) {
  return <>{children}</>;
}
