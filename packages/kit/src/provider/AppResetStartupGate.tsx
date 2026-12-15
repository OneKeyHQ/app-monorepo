import type { PropsWithChildren } from 'react';
import { useEffect, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  ConfigProvider,
  SizableText,
  Splash,
  YStack,
} from '@onekeyhq/components';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  type IDesktopIndexedDbFault,
  classifyStorageError,
  clearDesktopIndexedDbStartupFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { ILocaleSymbol } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';
import { HyperlinkText } from '../components/HyperlinkText';

import { useDesktopRecoveryIntl } from './desktopRecoveryLocale';

const DESKTOP_RESET_CHECK_TIMEOUT_MS = 5000;

export function AppResetStartupGate({ children }: PropsWithChildren) {
  const recoveryIntl = useDesktopRecoveryIntl();
  const [operationId, setOperationId] = useState<string | null>();
  const [status, setStatus] = useState<'idle' | 'working' | 'failed'>('idle');
  const [check, setCheck] = useState(0);

  useEffect(() => {
    if (!platformEnv.isExtension) return;
    const clearStorage = () => {
      try {
        globalThis.localStorage.clear();
      } catch (error) {
        defaultLogger.app.storage.storageOperationFailed({
          operation: 'clearExtensionLocalStorage',
          category: classifyStorageError(error),
        });
      }
      try {
        globalThis.sessionStorage.clear();
      } catch (error) {
        defaultLogger.app.storage.storageOperationFailed({
          operation: 'clearExtensionSessionStorage',
          category: classifyStorageError(error),
        });
      }
    };
    appEventBus.on(EAppEventBusNames.ClearStorageOnExtension, clearStorage);
    return () => {
      appEventBus.off(EAppEventBusNames.ClearStorageOnExtension, clearStorage);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const readPending = async () => {
      const profile = await travelModeManager.getRuntimeProfile();
      return profile.kind === 'travel-mode'
        ? undefined
        : backgroundApiProxy.serviceApp.getInterruptedAppResetId();
    };
    // The Jotai watchdog mounts after this gate on Desktop. Keep a recovery
    // entry point if the initial read of reset state itself stalls.
    let watchdogFault: IDesktopIndexedDbFault | undefined;
    const timeout = platformEnv.isDesktop
      ? setTimeout(() => {
          watchdogFault = reportDesktopIndexedDbStartupFault(
            'onekey-app-reset-control',
            'open',
            new DOMException('App reset state is unavailable', 'TimeoutError'),
            undefined,
            { terminal: true, provisional: true },
          );
        }, DESKTOP_RESET_CHECK_TIMEOUT_MS)
      : undefined;
    void readPending()
      .then(
        (id) => {
          if (!mounted) return;
          if (watchdogFault) clearDesktopIndexedDbStartupFault(watchdogFault);
          setOperationId(id ?? null);
        },
        (error: unknown) => {
          if (!mounted) return;
          reportDesktopIndexedDbStartupFault(
            'onekey-app-reset-control',
            'open',
            error,
            undefined,
            { terminal: true },
          );
          setStatus('failed');
        },
      )
      .finally(() => clearTimeout(timeout));
    return () => {
      mounted = false;
      clearTimeout(timeout);
    };
  }, [check]);

  if (operationId === null) return children;
  if (!operationId && status !== 'failed') return null;

  const decide = async (continueReset: boolean) => {
    if (!operationId || status === 'working') return;
    setStatus('working');
    try {
      const restarting = continueReset
        ? await backgroundApiProxy.serviceApp.resumeInterruptedAppReset(
            operationId,
          )
        : await backgroundApiProxy.serviceApp.cancelInterruptedAppReset(
            operationId,
          );
      if (!restarting) {
        const pending =
          await backgroundApiProxy.serviceApp.getInterruptedAppResetId();
        setOperationId(pending ?? null);
        setStatus('idle');
      }
    } catch {
      setStatus('failed');
    }
  };
  const prompt = (
    <InterruptedAppResetPrompt
      operationId={operationId}
      status={status}
      decide={decide}
      retry={() => {
        setStatus('idle');
        setCheck((value) => value + 1);
      }}
    />
  );
  if (!platformEnv.isDesktop) return prompt;
  return (
    <ConfigProvider
      theme={
        globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
      }
      locale={recoveryIntl.locale as ILocaleSymbol}
      intl={recoveryIntl}
      HyperlinkText={HyperlinkText}
    >
      {prompt}
    </ConfigProvider>
  );
}

function InterruptedAppResetPrompt({
  operationId,
  status,
  decide,
  retry,
}: {
  operationId: string | undefined;
  status: 'idle' | 'working' | 'failed';
  decide: (continueReset: boolean) => Promise<void>;
  retry: () => void;
}) {
  const intl = useIntl();
  return (
    <Splash canDismissSplash>
      <YStack
        flex={1}
        justifyContent="center"
        alignItems="center"
        p="$6"
        gap="$4"
      >
        <SizableText size="$headingLg">
          {intl.formatMessage({
            id: ETranslations.settings_reset_app,
            defaultMessage: 'Reset App',
          })}
        </SizableText>
        {status === 'failed' ? (
          <SizableText textAlign="center">
            {intl.formatMessage({
              id: ETranslations.global_failed,
              defaultMessage: 'Failed',
            })}
          </SizableText>
        ) : null}
        {operationId ? (
          <>
            <SizableText textAlign="center">
              {intl.locale === 'zh-CN'
                ? '上次重置未完成。继续清理，或取消本次重置。已删除的数据无法恢复。'
                : 'The previous reset is incomplete. Continue or cancel it. Deleted data cannot be restored.'}
            </SizableText>
            <Button
              testID="interrupted-reset-continue"
              variant="destructive"
              disabled={status === 'working'}
              onPress={() => decide(true)}
            >
              {intl.formatMessage({
                id: ETranslations.global_continue,
                defaultMessage: 'Continue',
              })}
            </Button>
            <Button
              testID="interrupted-reset-cancel"
              disabled={status === 'working'}
              onPress={() => decide(false)}
            >
              {intl.formatMessage({
                id: ETranslations.global_cancel,
                defaultMessage: 'Cancel',
              })}
            </Button>
          </>
        ) : (
          <Button testID="interrupted-reset-retry" onPress={retry}>
            {intl.formatMessage({
              id: ETranslations.global_retry,
              defaultMessage: 'Retry',
            })}
          </Button>
        )}
      </YStack>
    </Splash>
  );
}
