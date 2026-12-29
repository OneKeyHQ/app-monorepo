import platformEnv from '@onekeyhq/shared/src/platformEnv';

const DESKTOP_DIRECT_CHANNELS = new Set(['win', 'macosARM', 'macosX86']);

function isDesktopDirectRuntime(): boolean {
  return Boolean(
    platformEnv.isDesktop &&
    !platformEnv.isE2E &&
    platformEnv.appChannel &&
    DESKTOP_DIRECT_CHANNELS.has(platformEnv.appChannel),
  );
}

async function getDesktopDirectContext() {
  if (!isDesktopDirectRuntime()) {
    return undefined;
  }
  const directInstall =
    await import('@onekeyhq/shared/src/modules/InstallAttribution/directInstall');
  const channel = directInstall.getDirectInstallChannel();
  if (!channel || channel === 'apk') {
    return undefined;
  }
  return {
    directInstall,
    source: {
      channel,
      evaluateFreshInstall: async () => {
        const firstLaunch =
          await globalThis.desktopApiProxy?.system?.isFirstLaunch?.();
        return firstLaunch === true
          ? { eligible: true as const, installedAt: Date.now() }
          : { eligible: false as const };
      },
    },
  };
}

export async function reportInstallAttribution(
  _utilityEndpoint?: string,
  _installationId?: string,
): Promise<void> {
  const ctx = await getDesktopDirectContext();
  if (ctx) {
    await ctx.directInstall.reportDirectInstallAttribution(ctx.source);
  }
}

export async function retryPendingInstallAttribution(): Promise<void> {
  const ctx = await getDesktopDirectContext();
  if (ctx) {
    await ctx.directInstall.retryPendingDirectInstallAttribution(ctx.source);
  }
}

export function prefetchInstallInviteCode(): Promise<void> {
  return Promise.resolve();
}

export function retryAppleAdsInstallAttribution(
  _utilityEndpoint: string,
  _installationId: string,
): Promise<void> {
  return Promise.resolve();
}
