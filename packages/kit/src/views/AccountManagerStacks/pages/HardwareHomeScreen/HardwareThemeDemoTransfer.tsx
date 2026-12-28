// cspell:words readback
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import { useIntl } from 'react-intl';

import { SizableText, YStack, usePreventRemove } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { IDBDevice } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { useDeviceStageAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { UserCancelFromOutside } from '@onekeyhq/shared/src/errors';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { isHardwareErrorByCode } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import {
  clearPendingDeviceTheme,
  confirmDeviceThemeReadback,
  readBackDemoTheme,
  stageDemoResources,
  stagePendingDeviceTheme,
  themeOptions,
} from './hardwareThemeDemo';
import {
  buildThemeUploadParamsForPreset,
  themeGuidById,
} from './hardwareThemeDemoPresets';

import type { IThemeDemoId } from './hardwareThemeDemo';

export type IThemeDemoStage =
  | 'idle'
  | 'confirming'
  | 'sending'
  | 'saving'
  | 'restarting'
  | 'reconnecting'
  | 'success'
  | 'error';

type IAttempt = {
  themeId: IThemeDemoId;
  stage: Exclude<IThemeDemoStage, 'idle'>;
  controller: AbortController;
  errorKind?: 'apply' | 'readback';
  sawProgress?: boolean;
  interrupted?: boolean;
  mutation?: 'sent' | 'failed';
};

const USER_CANCEL_HARDWARE_CODES = [
  HardwareErrorCode.ActionCancelled,
  HardwareErrorCode.PinCancelled,
  HardwareErrorCode.DeviceInterruptedFromUser,
];

function isThemeUserCancellation(error: unknown): boolean {
  return (
    error instanceof UserCancelFromOutside ||
    errorToastUtils.isUserCancelStyleError(error) ||
    Boolean(
      isHardwareErrorByCode({
        error: error as IOneKeyError | undefined,
        code: USER_CANCEL_HARDWARE_CODES,
      }),
    )
  );
}

export function useThemeDemoTransfer({
  device,
  iconSize,
  onConfirmed,
  onCancelled,
}: {
  device?: IDBDevice;
  iconSize?: { width: number; height: number; radius?: number };
  onConfirmed?: () => void;
  onCancelled?: () => void;
} = {}) {
  const navigation = useAppNavigation();
  const [globalStage] = useDeviceStageAtom();
  const active = useRef<IAttempt | null>(null);
  const [state, setState] = useState<{
    stage: IThemeDemoStage;
    progress: number;
  }>({
    stage: 'idle',
    progress: 0,
  });
  const busy = ['saving', 'restarting', 'reconnecting', 'success'].includes(
    state.stage,
  );

  const stop = useCallback(() => {
    active.current?.controller.abort();
    active.current = null;
  }, []);

  useLayoutEffect(() => {
    setState({ stage: 'idle', progress: 0 });
    return stop;
  }, [stop]);

  useEffect(() => {
    if (!device || active.current?.mutation !== 'sent') {
      return;
    }
    const attempt = active.current;
    if (
      attempt.stage === 'success' ||
      attempt.stage === 'error' ||
      attempt.stage === 'reconnecting'
    ) {
      return;
    }
    const deviceProgress = globalStage?.payload?.deviceProgress;
    if (globalStage?.step === 'confirm') {
      attempt.stage = 'confirming';
      setState((prev) => ({ ...prev, stage: 'confirming' }));
      return;
    }
    if (
      deviceProgress &&
      typeof deviceProgress.totalBytes === 'number' &&
      deviceProgress.totalBytes > 0 &&
      typeof deviceProgress.progress === 'number'
    ) {
      const nextProgress = Math.max(
        0,
        Math.min(100, Math.round(deviceProgress.progress)),
      );
      attempt.sawProgress = true;
      attempt.stage = 'sending';
      setState({ stage: 'sending', progress: nextProgress });
      return;
    }
    if (globalStage?.step === 'processing') {
      const nextStage: Exclude<IThemeDemoStage, 'idle'> = attempt.sawProgress
        ? 'saving'
        : 'confirming';
      attempt.stage = nextStage;
      setState((prev) => ({ ...prev, stage: nextStage }));
    }
  }, [device, globalStage]);

  const cancel = useCallback(() => {
    if (
      !active.current ||
      !['error', 'confirming', 'sending'].includes(active.current.stage)
    )
      return;
    if (
      device?.connectId &&
      active.current.mutation === 'sent' &&
      active.current.stage !== 'error'
    ) {
      void backgroundApiProxy.serviceHardwareUI
        .deviceStageUserClose({ connectId: device.connectId })
        .catch(() => undefined);
    }
    if (device && active.current.mutation) {
      clearPendingDeviceTheme(device);
    }
    stop();
    setState({ stage: 'idle', progress: 0 });
  }, [device, stop]);

  usePreventRemove(state.stage !== 'idle', ({ data }) => {
    if (
      active.current &&
      ['saving', 'restarting', 'reconnecting'].includes(active.current.stage)
    )
      return;
    cancel();
    navigation.dispatch(data.action);
  });

  const reconnectRealDevice = useCallback(
    async (attempt: IAttempt) => {
      if (!device?.id) {
        return;
      }
      attempt.stage = 'reconnecting';
      setState({ stage: 'reconnecting', progress: 100 });
      try {
        const res =
          await backgroundApiProxy.serviceHardware.readBackDeviceTheme({
            dbDeviceId: device.id,
            unlockOnLocked: true,
          });
        if (attempt.controller.signal.aborted || active.current !== attempt) {
          return;
        }
        if (
          !res.verified ||
          (res.activeThemeGuid ?? '') !== themeGuidById[attempt.themeId]
        ) {
          if (res.verified && attempt.mutation === 'failed') {
            clearPendingDeviceTheme(device);
            confirmDeviceThemeReadback({
              device,
              activeThemeGuid: res.activeThemeGuid,
            });
            attempt.errorKind = 'apply';
          } else {
            attempt.errorKind = 'readback';
          }
          attempt.stage = 'error';
          setState({ stage: 'error', progress: 100 });
          return;
        }
        const { verified } = confirmDeviceThemeReadback({
          device,
          activeThemeGuid: res.activeThemeGuid,
        });
        if (!verified) {
          attempt.errorKind = 'readback';
          attempt.stage = 'error';
          setState({ stage: 'error', progress: 100 });
          return;
        }
        attempt.stage = 'success';
        setState({ stage: 'success', progress: 100 });
        onConfirmed?.();
      } catch {
        if (attempt.controller.signal.aborted || active.current !== attempt) {
          return;
        }
        attempt.errorKind = 'readback';
        attempt.stage = 'error';
        setState({ stage: 'error', progress: 100 });
      }
    },
    [device, onConfirmed],
  );

  const runRealDeviceTransfer = useCallback(
    async (attempt: IAttempt) => {
      if (!device?.id) {
        return;
      }
      const { signal } = attempt.controller;
      try {
        const themeParams =
          attempt.themeId === 'default'
            ? undefined
            : await buildThemeUploadParamsForPreset(attempt.themeId, iconSize);
        if (signal.aborted || active.current !== attempt) {
          return;
        }
        stagePendingDeviceTheme(device, attempt.themeId);
        attempt.mutation = 'sent';
        const result = themeParams
          ? await backgroundApiProxy.serviceHardware.setDeviceTheme({
              dbDeviceId: device.id,
              themeParams,
            })
          : await backgroundApiProxy.serviceHardware.resetDeviceTheme({
              dbDeviceId: device.id,
            });
        if (signal.aborted || active.current !== attempt) {
          return;
        }
        if (
          !result.readbackConfirmed ||
          (result.activeThemeGuid ?? '') !== themeGuidById[attempt.themeId]
        ) {
          attempt.errorKind = 'readback';
          attempt.stage = 'error';
          setState({ stage: 'error', progress: 100 });
          return;
        }
        confirmDeviceThemeReadback({
          device,
          activeThemeGuid: result.activeThemeGuid,
        });
        attempt.stage = 'success';
        setState({ stage: 'success', progress: 100 });
        onConfirmed?.();
      } catch (error) {
        if (signal.aborted || active.current !== attempt) {
          return;
        }
        // The App also wraps SDK interruptions as user cancellations.
        const sdkCode = Number(
          (error as IOneKeyError | undefined)?.payload?.code,
        );
        attempt.interrupted =
          sdkCode === HardwareErrorCode.DeviceInterruptedFromOutside ||
          sdkCode === HardwareErrorCode.CallQueueActionCancelled;
        if (!attempt.interrupted && isThemeUserCancellation(error)) {
          clearPendingDeviceTheme(device);
          stop();
          setState({ stage: 'idle', progress: 0 });
          onCancelled?.();
          return;
        }
        if (attempt.mutation === 'sent') {
          attempt.mutation = 'failed';
          attempt.errorKind = 'readback';
        } else {
          attempt.errorKind = 'apply';
        }
        attempt.stage = 'error';
        setState({ stage: 'error', progress: 0 });
      }
    },
    [device, iconSize, onCancelled, onConfirmed, stop],
  );

  const start = useCallback(
    (themeId: IThemeDemoId) => {
      if (active.current) return;
      const attempt: IAttempt = {
        themeId,
        stage: 'confirming',
        controller: new AbortController(),
      };
      active.current = attempt;
      setState({ stage: 'confirming', progress: 0 });
      if (device) {
        void runRealDeviceTransfer(attempt);
      }
    },
    [device, runRealDeviceTransfer],
  );

  const reject = useCallback(() => {
    if (device || active.current?.stage !== 'confirming') return;
    cancel();
  }, [cancel, device]);

  const reconnect = useCallback(
    async (attempt: IAttempt) => {
      attempt.stage = 'reconnecting';
      setState({ stage: attempt.stage, progress: 100 });
      await timerUtils.wait(1500);
      if (attempt.controller.signal.aborted) return;
      let verified = false;
      try {
        verified = readBackDemoTheme(attempt.themeId);
      } catch {
        verified = false;
      }
      if (!verified) {
        attempt.errorKind = 'readback';
        attempt.stage = 'error';
        setState({ stage: attempt.stage, progress: 100 });
        return;
      }
      attempt.stage = 'success';
      setState({ stage: attempt.stage, progress: 100 });
      onConfirmed?.();
    },
    [onConfirmed],
  );

  const commit = useCallback(
    async (attempt: IAttempt) => {
      if (active.current !== attempt || attempt.stage !== 'sending') return;
      attempt.stage = 'saving';
      setState({ stage: 'saving', progress: 100 });
      const { signal } = attempt.controller;
      await timerUtils.wait(1100);
      if (signal.aborted) return;
      const rebootMs = 2300;
      try {
        stageDemoResources(attempt.themeId, Date.now() + rebootMs);
      } catch {
        attempt.errorKind = 'apply';
        attempt.stage = 'error';
        setState({ stage: 'error', progress: 100 });
        return;
      }
      attempt.stage = 'restarting';
      setState({ stage: attempt.stage, progress: 100 });
      await timerUtils.wait(rebootMs);
      if (!signal.aborted) await reconnect(attempt);
    },
    [reconnect],
  );

  const confirm = useCallback(() => {
    if (device) {
      return;
    }
    const attempt = active.current;
    if (!attempt || attempt.stage !== 'confirming') return;
    attempt.stage = 'sending';
    const { main, soft } = themeOptions[attempt.themeId];
    const payload = new TextEncoder().encode(
      JSON.stringify({ id: attempt.themeId, main, soft }),
    );
    const received = new Uint8Array(payload.byteLength);
    const chunkSize = Math.ceil(payload.byteLength / 16);
    const chunkCount = Math.ceil(payload.byteLength / chunkSize);
    let offset = 0;
    setState({ stage: 'sending', progress: 0 });
    const timer = setInterval(() => {
      if (attempt.controller.signal.aborted) return;
      const chunk = payload.subarray(offset, offset + chunkSize);
      received.set(chunk, offset);
      offset += chunk.byteLength;
      if (offset === received.byteLength) {
        clearInterval(timer);
        void commit(attempt);
      } else {
        setState({
          stage: 'sending',
          progress: Math.floor((offset / received.byteLength) * 100),
        });
      }
    }, 3600 / chunkCount);
    attempt.controller.signal.addEventListener(
      'abort',
      () => clearInterval(timer),
      { once: true },
    );
  }, [commit, device]);

  const retry = useCallback(() => {
    const attempt = active.current;
    if (attempt?.stage !== 'error') return;
    if (attempt.errorKind === 'readback') {
      if (device) {
        void reconnectRealDevice(attempt);
        return;
      }
      void reconnect(attempt);
      return;
    }
    stop();
    start(attempt.themeId);
  }, [device, reconnect, reconnectRealDevice, start, stop]);

  return {
    ...state,
    busy,
    interrupted:
      state.stage === 'error' && Boolean(active.current?.interrupted),
    errorKind:
      state.stage === 'error' ? (active.current?.errorKind ?? null) : null,
    start,
    cancel,
    reject,
    confirm,
    retry,
  };
}

export default function HardwareThemeDemoError({
  errorKind,
  isRealDevice,
  interrupted,
}: {
  errorKind?: 'apply' | 'readback' | null;
  isRealDevice?: boolean;
  interrupted?: boolean;
}) {
  const intl = useIntl();
  const zh = intl.locale.startsWith('zh');
  let title = zh ? '主题应用失败' : 'Could not apply theme';
  let message = zh
    ? '已保留原主题。点击「重试」后，请在设备上重新授权。'
    : 'Your previous theme is unchanged. Select Retry and approve again on your device.';
  if (errorKind === 'readback') {
    title = zh ? '主题状态待确认' : 'Theme status unknown';
    if (isRealDevice) {
      if (interrupted) {
        title = intl.formatMessage({
          id: ETranslations.firmware_update_error_transfer_interrupted,
        });
      }
      message = zh
        ? '点击「重试」从设备重新读取当前主题状态，无需重新上传。'
        : 'Select Retry to read the active theme from your device without uploading again.';
    } else {
      message = zh
        ? '请重新连接设备，以确认当前使用的主题。'
        : 'Reconnect your device to check which theme is active.';
    }
  }
  return (
    <YStack gap="$1.5" testID="hardware-theme-transfer-error">
      <SizableText size="$bodyMdMedium" color="$textCritical">
        {title}
      </SizableText>
      <SizableText size="$bodyMd" color="$textSubdued">
        {message}
      </SizableText>
    </YStack>
  );
}
