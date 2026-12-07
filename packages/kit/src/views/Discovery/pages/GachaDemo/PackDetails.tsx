import { useEffect } from 'react';

import { Page, Spinner } from '@onekeyhq/components';
import type { IPageScreenProps } from '@onekeyhq/components';
import { EDiscoveryModalRoutes } from '@onekeyhq/shared/src/routes';
import type { IDiscoveryModalParamList } from '@onekeyhq/shared/src/routes';

// Old navigation entries can carry a simulated pack. Reload its price before checkout.
export default function PackDetails({
  navigation,
  route,
}: IPageScreenProps<
  IDiscoveryModalParamList,
  EDiscoveryModalRoutes.GachaPack
>) {
  useEffect(() => {
    navigation.replace(EDiscoveryModalRoutes.GachaDemo, {
      selectedSlug: route.params.pack.slug,
      quantity: route.params.quantity,
    });
  }, [navigation, route.params.pack.slug, route.params.quantity]);
  return (
    <Page>
      <Page.Body>
        <Spinner />
      </Page.Body>
    </Page>
  );
}
