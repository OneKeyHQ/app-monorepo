import { useEffect, useState, useSyncExternalStore } from 'react';

import { createIntl } from 'react-intl';

import {
  appLocale,
  fallbackAppLocaleIntl,
} from '@onekeyhq/shared/src/locale/appLocale';
import {
  getDefaultLocale,
  getLocaleMessages,
} from '@onekeyhq/shared/src/locale/getDefaultLocale';
import { LOCALES_KEYS } from '@onekeyhq/shared/src/locale/localeOptions';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

const PREFERENCE_TIMEOUT_MS = 500;

function subscribe(listener: () => void) {
  return appLocale.onLocaleChange(listener);
}

function getAppIntl() {
  return appLocale.intl;
}

export async function resolveDesktopRecoveryIntl() {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const preference = await Promise.race([
    import('@onekeyhq/kit-bg/src/states/jotai/jotaiStorage')
      .then(({ getDesktopStartupLocalePreference }) =>
        getDesktopStartupLocalePreference(controller.signal),
      )
      .catch(() => undefined),
    new Promise<undefined>((resolve) => {
      timeout = setTimeout(() => {
        controller.abort();
        resolve(undefined);
      }, PREFERENCE_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timeout));
  const locale =
    LOCALES_KEYS.find((key) => key === preference) ?? getDefaultLocale();
  const messages = await getLocaleMessages(locale);
  return createIntl({ locale, messages });
}

let desktopRecoveryIntl:
  | ReturnType<typeof resolveDesktopRecoveryIntl>
  | undefined;

export function useDesktopRecoveryIntl() {
  const activeIntl = useSyncExternalStore(subscribe, getAppIntl, getAppIntl);
  const [earlyIntl, setEarlyIntl] = useState(fallbackAppLocaleIntl);
  useEffect(() => {
    if (!platformEnv.isDesktop || Object.keys(activeIntl.messages).length)
      return;
    let mounted = true;
    desktopRecoveryIntl ??= resolveDesktopRecoveryIntl().catch(
      () => fallbackAppLocaleIntl,
    );
    void desktopRecoveryIntl.then((intl) => {
      if (mounted) setEarlyIntl(intl);
    });
    return () => {
      mounted = false;
    };
  }, [activeIntl]);
  return Object.keys(activeIntl.messages).length ? activeIntl : earlyIntl;
}
