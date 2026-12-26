import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { WINDOWS_OVERLAY_BUTTONS_WIDTH } from '../utils/sidebar';

// Windows and Linux draw their window buttons over the top row's right end.
export const WINDOW_BUTTONS =
  platformEnv.isDesktopWin || platformEnv.isDesktopLinux
    ? { paddingRight: WINDOWS_OVERLAY_BUTTONS_WIDTH }
    : undefined;
