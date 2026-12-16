import { analytics } from '@onekeyhq/shared/src/analytics';
import { buildServiceEndpoint } from '@onekeyhq/shared/src/config/appConfig';
import { getEndpointsMap } from '@onekeyhq/shared/src/config/endpointsMap';
import errorUtils from '@onekeyhq/shared/src/errors/utils/errorUtils';
import requestHelper from '@onekeyhq/shared/src/request/requestHelper';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type { IWebEmbedOnekeyAppSettings } from '@onekeyhq/web-embed/utils/webEmbedAppSettings';

async function checkIsOneKeyDomain(url: string) {
  try {
    const endpoints = await getEndpointsMap();
    const host = new URL(url).host;
    return Object.values(endpoints).some((endpoint) => {
      if (!endpoint) return false;
      try {
        return new URL(endpoint).host === host;
      } catch (error) {
        errorUtils.autoPrintErrorIgnore(error);
        return false;
      }
    });
  } catch (error) {
    errorUtils.autoPrintErrorIgnore(error);
    return false;
  }
}

const getValueFromWebEmbedOneKeyAppSettings = <
  T extends keyof IWebEmbedOnekeyAppSettings,
>(
  key: T,
): IWebEmbedOnekeyAppSettings[keyof IWebEmbedOnekeyAppSettings] | string => {
  const value = globalThis?.WEB_EMBED_ONEKEY_APP_SETTINGS?.[key];
  return value ?? '';
};

const initRequestHelper = () => {
  requestHelper.overrideMethods({
    checkIsOneKeyDomain,
    getDevSettingsPersistAtom: async () => {
      return (
        globalThis?.WEB_EMBED_ONEKEY_APP_SETTINGS?.$devSettings ?? {
          enabled: false,
        }
      );
    },
    getSettingsPersistAtom: async () =>
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      Promise.resolve({
        currencyInfo: {
          id: 'usd',
          symbol: '$',
        },
        instanceId: getValueFromWebEmbedOneKeyAppSettings('instanceId'),
        theme: getValueFromWebEmbedOneKeyAppSettings('themeVariant') as
          | 'light'
          | 'dark',
        lastLocale: getValueFromWebEmbedOneKeyAppSettings('localeVariant'),
        locale: getValueFromWebEmbedOneKeyAppSettings('localeVariant'),
        version: getValueFromWebEmbedOneKeyAppSettings('appVersion'),
        buildNumber: getValueFromWebEmbedOneKeyAppSettings('appBuildNumber'),
      } as any),
    getSettingsValuePersistAtom: async () =>
      Promise.resolve({
        hideValue: false,
      }),
    getIpTableConfig: async () => {
      return null;
    },
  });
};

export const initAnalytics = () => {
  const instanceId = getValueFromWebEmbedOneKeyAppSettings(
    'instanceId',
  ) as string;
  analytics.init({
    instanceId,
    baseURL: buildServiceEndpoint({
      serviceName: EServiceEndpointEnum.Utility,
      env:
        (globalThis?.WEB_EMBED_ONEKEY_APP_SETTINGS?.enableTestEndpoint ?? false)
          ? 'test'
          : 'prod',
    }),
  });
};

const LEGACY_PRIVACY_OPFS_CLEANED_KEY = 'onekey:legacy-privacy-opfs-cleaned';
const LEGACY_PRIVACY_OPFS_DIRS = ['.onekey-zcash-opfs', '.onekey-xmr-opfs'];

// One-time best-effort reclamation of old WASM OPFS scan databases on Mobile
// WebView after Zcash and Monero moved to the native Nitro runtime.
const cleanupLegacyPrivacyChainOpfs = () => {
  try {
    if (
      typeof globalThis.localStorage !== 'undefined' &&
      globalThis.localStorage.getItem(LEGACY_PRIVACY_OPFS_CLEANED_KEY) === '1'
    ) {
      return;
    }
  } catch {
    // Ignore storage access errors in restricted WebView contexts.
  }

  const storage = globalThis.navigator?.storage;
  if (!storage || typeof storage.getDirectory !== 'function') {
    return;
  }

  void (async () => {
    try {
      const root = (await storage.getDirectory()) as {
        removeEntry?: (
          name: string,
          options?: { recursive?: boolean },
        ) => Promise<void>;
      };
      if (typeof root?.removeEntry === 'function') {
        for (const dirName of LEGACY_PRIVACY_OPFS_DIRS) {
          // eslint-disable-next-line no-await-in-loop
          await root
            .removeEntry(dirName, { recursive: true })
            .catch(() => undefined);
        }
      }
      globalThis.localStorage?.setItem(LEGACY_PRIVACY_OPFS_CLEANED_KEY, '1');
    } catch {
      // Best-effort cleanup; safe to retry on a future WebView mount.
    }
  })();
};

export const init = () => {
  initRequestHelper();
  initAnalytics();
  cleanupLegacyPrivacyChainOpfs();
};
