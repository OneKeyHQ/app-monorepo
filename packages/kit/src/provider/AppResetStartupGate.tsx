import type { PropsWithChildren } from 'react';
import { useEffect, useState } from 'react';

import { useIntl } from 'react-intl';

import { Button, SizableText, Splash, YStack } from '@onekeyhq/components';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';

import {
  peekAppResetStartupRead,
  takeAppResetStartupRead,
} from './appResetStartupRead';

export function AppResetStartupGate({ children }: PropsWithChildren) {
  const intl = useIntl();
  // `null` renders the app, `undefined` is still checking. Without a marker
  // in the control store there is no reset to resolve, so the app does not
  // wait for the background service to say so. Native has that answer before
  // the first render and puts the app in the first commit.
  const [operationId, setOperationId] = useState<string | null | undefined>(
    () => (peekAppResetStartupRead() === 'clear' ? null : undefined),
  );
  const [status, setStatus] = useState<'idle' | 'working' | 'failed'>('idle');
  const [check, setCheck] = useState(0);

  useEffect(() => {
    if (!platformEnv.isExtension) return;
    const clearStorage = () => {
      try {
        globalThis.localStorage.clear();
      } catch {
        console.error('window.localStorage.clear() error');
      }
      try {
        globalThis.sessionStorage.clear();
      } catch {
        console.error('window.sessionStorage.clear() error');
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
      // Retry follows a failed background check, so only the first check may
      // be settled by the control store alone.
      if (check === 0 && (await takeAppResetStartupRead()) === 'clear') {
        return undefined;
      }
      const profile = await travelModeManager.getRuntimeProfile();
      return profile.kind === 'travel-mode'
        ? undefined
        : backgroundApiProxy.serviceApp.getInterruptedAppResetId();
    };
    void readPending().then(
      (id) => {
        if (mounted) setOperationId(id ?? null);
      },
      () => {
        if (mounted) setStatus('failed');
      },
    );
    return () => {
      mounted = false;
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
            onPress={() => {
              setStatus('idle');
              setCheck((value) => value + 1);
            }}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        )}
      </YStack>
    </Splash>
  );
}
