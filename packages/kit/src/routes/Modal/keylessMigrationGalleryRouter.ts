import type { IModalRootNavigatorConfig } from '@onekeyhq/components/src/layouts/Navigation/Navigator';
import { LazyLoadPage } from '@onekeyhq/kit/src/components/LazyLoadPage';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EFullScreenPushRoutes,
  EGalleryRoutes,
} from '@onekeyhq/shared/src/routes';

// Use the full-screen stack without mounting the onboarding wallet flow.
export const keylessMigrationGalleryRouter: IModalRootNavigatorConfig<EFullScreenPushRoutes>[] =
  process.env.NODE_ENV !== 'production' && platformEnv.isDev
    ? [
        {
          name: EFullScreenPushRoutes.KeylessMigrationGallery,
          children: [
            {
              name: EGalleryRoutes.ComponentKeylessMigration,
              options: { headerShown: false },
              component: LazyLoadPage(
                () =>
                  import('@onekeyhq/kit/src/views/Developer/pages/Gallery/Components/stories/KeylessMigrationGallery'),
              ),
            },
          ],
        },
      ]
    : [];
