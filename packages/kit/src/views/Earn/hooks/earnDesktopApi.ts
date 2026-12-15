import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Web and the extension share the desktop layout, but keep their existing
// readers. Resizing Electron below the desktop breakpoint also opts out.
export function isEarnDesktopApiEnabled(isDesktopLayout: boolean): boolean {
  return platformEnv.isDesktop === true && isDesktopLayout;
}
