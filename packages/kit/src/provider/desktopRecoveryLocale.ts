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
import platformEnv from '@onekeyhq/shared/src/platformEnv';

function subscribe(listener: () => void) {
  return appLocale.onLocaleChange(listener);
}

function getAppIntl() {
  return appLocale.intl;
}

export async function resolveDesktopRecoveryIntl() {
  // A storage error must not open or migrate a database to render its own UI.
  const locale = getDefaultLocale();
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
