// oxlint-disable import-js/order
/* eslint-disable @typescript-eslint/no-unused-vars, import/first */
import '@onekeyhq/components/src/hocs/Provider/web-fonts.css';
import '@onekeyhq/shared/src/web/index.css';
import { Suspense, lazy, useEffect, useState } from 'react';

import type { KitProvider as IKitProvider } from '@onekeyhq/kit';

import {
  flushDesktopWatchdogBreadcrumbs,
  installDesktopWatchdog,
} from './perf/installDesktopWatchdog';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { debugLandingLog } from '@onekeyhq/shared/src/performance/init';
import { ErrorBoundarySimple } from '@onekeyhq/kit/src/components/ErrorBoundary';
import { TrayPanel } from '@onekeyhq/kit/src/views/Tray/TrayPanel';
import { TRAY_IPC } from '@onekeyhq/shared/src/types/desktop/tray';
import type { ITrayData } from '@onekeyhq/shared/src/types/desktop/tray';
import { TamaguiProvider } from '@onekeyhq/components/src/hocs/Provider/TamaguiProvider';
import { AppIntlProvider } from '@onekeyhq/shared/src/locale/AppIntlProvider';
import type { ILocaleSymbol } from '@onekeyhq/shared/src/locale';
import tamaguiConfig from '@onekeyhq/components/tamagui.config';
import type { ComponentProps } from 'react';

import {
  ReanimatedLogLevel,
  configureReanimatedLogger,
} from 'react-native-reanimated';

installDesktopWatchdog();

const DEFERRED_SENTRY_INIT_DELAY_MS = 6000;
const MAX_EARLY_SENTRY_ERRORS = 20;
let hasScheduledSentryInit = false;
const earlySentryErrors: unknown[] = [];

function installEarlySentryErrorBuffer(): (() => void) | undefined {
  if (typeof globalThis.window === 'undefined') return undefined;

  const queueError = (error: unknown) => {
    earlySentryErrors.push(error);
    if (earlySentryErrors.length > MAX_EARLY_SENTRY_ERRORS) {
      earlySentryErrors.shift();
    }
  };
  const handleError = (event: ErrorEvent) => {
    queueError(event.error || new Error(event.message));
  };
  const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
    queueError(event.reason || new Error('Unhandled promise rejection'));
  };

  globalThis.window.addEventListener('error', handleError);
  globalThis.window.addEventListener(
    'unhandledrejection',
    handleUnhandledRejection,
  );

  return () => {
    globalThis.window.removeEventListener('error', handleError);
    globalThis.window.removeEventListener(
      'unhandledrejection',
      handleUnhandledRejection,
    );
  };
}

const removeEarlySentryErrorBuffer =
  process.env.NODE_ENV === 'production'
    ? installEarlySentryErrorBuffer()
    : undefined;

function loadSentry() {
  void import('@onekeyhq/shared/src/modules3rdParty/sentry')
    .then(async ({ addBreadcrumb, captureException, initSentry }) => {
      initSentry();
      removeEarlySentryErrorBuffer?.();
      for (const error of earlySentryErrors.splice(0)) {
        captureException(error);
      }
      flushDesktopWatchdogBreadcrumbs(addBreadcrumb);
      const { setDesktopIndexedDbFaultReporter } =
        await import('@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults');
      setDesktopIndexedDbFaultReporter((fault) => {
        captureException(new Error('Desktop IndexedDB storage failure'), {
          fingerprint: [
            'desktop-indexeddb',
            fault.database,
            fault.store,
            fault.phase,
            fault.category,
          ],
          tags: {
            indexeddb_database: fault.database,
            indexeddb_store: fault.store,
            indexeddb_phase: fault.phase,
            indexeddb_category: fault.category,
            install_channel: fault.channel,
          },
        });
      });
    })
    .catch((error: unknown) => {
      defaultLogger.app.error.log(
        `Failed to initialize desktop renderer Sentry: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    });
}

function initSentryAfterStartup() {
  if (hasScheduledSentryInit) return;
  hasScheduledSentryInit = true;

  const start = () => {
    setTimeout(loadSentry, DEFERRED_SENTRY_INIT_DELAY_MS);
  };

  if (typeof globalThis.document === 'undefined') {
    start();
    return;
  }

  if (globalThis.document.readyState === 'complete') {
    start();
  } else {
    globalThis.window.addEventListener('load', start, { once: true });
  }
}

if (process.env.NODE_ENV === 'production') {
  initSentryAfterStartup();
} else {
  loadSentry();
}

if (process.env.NODE_ENV !== 'production') {
  configureReanimatedLogger({
    level: ReanimatedLogLevel.error,
    strict: true, // Reanimated runs in strict mode by default
  });
}

// cspell:ignore Agentation
const AgentationDev =
  process.env.NODE_ENV !== 'production'
    ? lazy(() => import('agentation').then((m) => ({ default: m.Agentation })))
    : () => null;

// Runs at module load so splash is gone before React mounts.
if (
  typeof globalThis !== 'undefined' &&
  typeof globalThis.location !== 'undefined' &&
  new URLSearchParams(globalThis.location.search).get('render') === 'tray'
) {
  const splash = document.querySelector('.onekey-index-html-preload-image');
  if (splash) splash.remove();
}

function TrayPanelApp() {
  const [theme, setTheme] = useState(() =>
    globalThis.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light',
  );
  // Authoritative locale arrives via TRAY_UPDATE; start with 'en-US' so the
  // loading state can render before the first payload.
  const [locale, setLocale] = useState<ILocaleSymbol>('en-US');

  useEffect(() => {
    const mq = globalThis.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) =>
      setTheme(e.matches ? 'dark' : 'light');
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    const handleUpdate = (trayData: ITrayData) => {
      if (trayData?.locale) {
        setLocale((prev) =>
          trayData.locale !== prev ? (trayData.locale as ILocaleSymbol) : prev,
        );
      }
    };
    const unsubscribe = globalThis.desktopApi?.addIpcEventListener(
      TRAY_IPC.UPDATE,
      handleUpdate as (...args: unknown[]) => void,
    );
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  return (
    <AppIntlProvider locale={locale}>
      <TamaguiProvider config={tamaguiConfig} defaultTheme={theme}>
        <TrayPanel />
      </TamaguiProvider>
    </AppIntlProvider>
  );
}

export default function App(props: ComponentProps<typeof IKitProvider>) {
  const isTrayPanel =
    typeof globalThis !== 'undefined' &&
    typeof globalThis.location !== 'undefined' &&
    new URLSearchParams(globalThis.location.search).get('render') === 'tray';

  if (isTrayPanel) {
    return <TrayPanelApp />;
  }

  const { KitProvider } = require('@onekeyhq/kit') as {
    KitProvider: typeof IKitProvider;
  };

  if (process.env.NODE_ENV !== 'production') {
    debugLandingLog('App render');
  }
  return (
    <>
      <ErrorBoundarySimple>
        <KitProvider {...props} />
      </ErrorBoundarySimple>
      {process.env.NODE_ENV !== 'production' ? (
        <Suspense>
          <AgentationDev endpoint="http://localhost:4747" />
        </Suspense>
      ) : null}
    </>
  );
}
// export default KitProvider;
