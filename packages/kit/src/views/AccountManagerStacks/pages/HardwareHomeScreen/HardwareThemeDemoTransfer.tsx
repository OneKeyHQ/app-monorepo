import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, YStack, usePreventRemove } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import {
  readBackDemoTheme,
  stageDemoResources,
  themeOptions,
} from './hardwareThemeDemo';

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
};

export function useThemeDemoTransfer({
  onConfirmed,
}: {
  onConfirmed?: () => void;
} = {}) {
  const navigation = useAppNavigation();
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

  const cancel = useCallback(() => {
    if (
      !active.current ||
      !['error', 'confirming', 'sending'].includes(active.current.stage)
    )
      return;
    stop();
    setState({ stage: 'idle', progress: 0 });
  }, [stop]);

  usePreventRemove(state.stage !== 'idle', ({ data }) => {
    if (
      active.current &&
      ['saving', 'restarting', 'reconnecting'].includes(active.current.stage)
    )
      return;
    cancel();
    navigation.dispatch(data.action);
  });

  const start = useCallback((themeId: IThemeDemoId) => {
    if (active.current) return;
    active.current = {
      themeId,
      stage: 'confirming',
      controller: new AbortController(),
    };
    setState({ stage: 'confirming', progress: 0 });
  }, []);

  const reject = useCallback(() => {
    if (active.current?.stage !== 'confirming') return;
    cancel();
  }, [cancel]);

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
  }, [commit]);

  const retry = useCallback(() => {
    const attempt = active.current;
    if (attempt?.stage !== 'error') return;
    if (attempt.errorKind === 'readback') {
      void reconnect(attempt);
      return;
    }
    stop();
    start(attempt.themeId);
  }, [reconnect, start, stop]);

  return {
    ...state,
    busy,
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
}: {
  errorKind?: 'apply' | 'readback' | null;
}) {
  const { locale } = useIntl();
  const zh = locale.startsWith('zh');
  let title = zh ? '主题应用失败' : 'Could not apply theme';
  let message = zh
    ? '已保留原主题。点击「重试」后，请在设备上重新授权。'
    : 'Your previous theme is unchanged. Select Retry and approve again on your device.';
  if (errorKind === 'readback') {
    title = zh ? '主题状态待确认' : 'Theme status unknown';
    message = zh
      ? '请重新连接设备，以确认当前使用的主题。'
      : 'Reconnect your device to check which theme is active.';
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
