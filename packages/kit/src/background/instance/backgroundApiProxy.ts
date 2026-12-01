import BackgroundApiProxy from '@onekeyhq/kit-bg/src/apis/BackgroundApiProxy';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isPerpsChartWindowRenderer } from '@onekeyhq/shared/src/types/desktop/perpsChartWindow';

import backgroundApiInit from './backgroundApiInit';

let backgroundApi = null;

const isDesktopTrayRenderer =
  platformEnv.isDesktop &&
  typeof globalThis.location !== 'undefined' &&
  new URLSearchParams(globalThis.location.search ?? '').get('render') ===
    'tray';

// The floating chart window runs beside the main renderer, whose background
// services own the app's storage. A second set here would write to the same
// stores, so this renderer never gets one.
const isDesktopPerpsChartRenderer =
  platformEnv.isDesktop && isPerpsChartWindowRenderer();

const shouldDeferLocalBackgroundApi =
  (platformEnv.isNativeMainThread &&
    platformEnv.enableNativeBackgroundThread) ||
  isDesktopTrayRenderer ||
  isDesktopPerpsChartRenderer;

if (!platformEnv.isExtensionUi && !shouldDeferLocalBackgroundApi) {
  // Ext use mock backgroundApi in UI
  backgroundApi = backgroundApiInit();
}

const backgroundApiProxy = new BackgroundApiProxy({
  backgroundApi,
  getBackgroundApi: isDesktopPerpsChartRenderer
    ? () => {
        throw new OneKeyLocalError(
          'Background API is not available in the floating chart window',
        );
      }
    : backgroundApiInit,
});

appGlobals.$backgroundApiProxy = backgroundApiProxy;

export default backgroundApiProxy;
