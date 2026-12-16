import type { PropsWithChildren } from 'react';
import { useEffect, useState } from 'react';

import { useIntl } from 'react-intl';

import { Button, SizableText, Splash, YStack } from '@onekeyhq/components';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';

export function AppResetStartupGate({ children }: PropsWithChildren) {
  const intl = useIntl();
  const [operationId, setOperationId] = useState<string | null>();
  const [status, setStatus] = useState<
    'idle' | 'working' | 'failed' | 'retrying'
  >('idle');
  const [check, setCheck] = useState(0);

  useEffect(() => {
    if (!platformEnv.isExtension) return;
    const clearStorage = () => {
      try {
        globalThis.localStorage.clear();
      } catch {
        defaultLogger.app.error.log('Extension localStorage.clear() failed');
      }
      try {
        globalThis.sessionStorage.clear();
      } catch {
        defaultLogger.app.error.log('Extension sessionStorage.clear() failed');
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
    void readPending().then(
      (id) => {
        if (mounted) {
          setOperationId(id ?? null);
          setStatus('idle');
        }
      },
      () => {
        if (mounted) setStatus('failed');
      },
    );
    return () => {
      mounted = false;
    };
  }, [check]);

  const resetBlocksStartup =
    operationId !== null &&
    (Boolean(operationId) || status === 'failed' || status === 'retrying');
  useEffect(() => {
    if (!platformEnv.isDesktop || !resetBlocksStartup) return;
    globalThis.desktopApi?.setBootResetPromptWaiting?.(true);
    return () => globalThis.desktopApi?.setBootResetPromptWaiting?.(false);
  }, [resetBlocksStartup]);

  if (operationId === null) return children;
  if (!resetBlocksStartup) return null;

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
          {intl.formatMessage({ id: ETranslations.settings_reset_app })}
        </SizableText>
        {status === 'failed' ? (
          <SizableText textAlign="center">
            {intl.formatMessage({ id: ETranslations.global_failed })}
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
              {intl.formatMessage({ id: ETranslations.global_continue })}
            </Button>
            <Button
              testID="interrupted-reset-cancel"
              disabled={status === 'working'}
              onPress={() => decide(false)}
            >
              {intl.formatMessage({ id: ETranslations.global_cancel })}
            </Button>
          </>
        ) : (
          <Button
            testID="interrupted-reset-retry"
            disabled={status === 'retrying'}
            onPress={() => {
              setStatus('retrying');
              setCheck((value) => value + 1);
              if (platformEnv.isDesktop) {
                globalThis.desktopApi?.retryAppResetDeepLinkStartup?.();
              }
            }}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        )}
      </YStack>
    </Splash>
  );
}
