import { rootNavigationRef } from '@onekeyhq/components';
import {
  EFullScreenPushRoutes,
  EGalleryRoutes,
  ERootRoutes,
  type IKeylessMigrationGalleryStep,
} from '@onekeyhq/shared/src/routes';

export function openKeylessMigrationGallery(
  initialStep: IKeylessMigrationGalleryStep = 'step6b',
) {
  rootNavigationRef.current?.navigate(ERootRoutes.FullScreenPush, {
    screen: EFullScreenPushRoutes.KeylessMigrationGallery,
    params: {
      screen: EGalleryRoutes.ComponentKeylessMigration,
      params: { initialStep },
    },
  });
}
