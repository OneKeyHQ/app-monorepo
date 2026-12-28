import { useCallback, useEffect, useRef, useState } from 'react';

import { EDeviceType } from '@onekeyfe/hd-shared';
import { useIntl } from 'react-intl';

import type { IPageScreenProps } from '@onekeyhq/components';
import {
  Image,
  Page,
  SizableText,
  XStack,
  YStack,
  useMedia,
  usePageNavigation,
} from '@onekeyhq/components';
import { DeviceStage } from '@onekeyhq/components/src/composite/DeviceStage';
import type { IDeviceStageStep } from '@onekeyhq/components/src/composite/DeviceStage';
import {
  useDeviceStageEscapeOwner,
  useDeviceStageExitPolicy,
} from '@onekeyhq/components/src/composite/DeviceStage/useDeviceStageExitPolicy';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EAccountManagerStacksRoutes,
  IAccountManagerStacksParamList,
} from '@onekeyhq/shared/src/routes';

import HardwareSignedTheme from './HardwareSignedTheme';
import {
  themeOptions,
  useCurrentDemoTheme,
  useCurrentDeviceTheme,
} from './hardwareThemeDemo';
import HardwareThemeDemoPicker from './HardwareThemeDemoPicker';
import {
  themeDemoHomeImages,
  themeDemoPortfolioImages,
} from './hardwareThemeDemoPortfolio';
import HardwareThemeDemoError, {
  useThemeDemoTransfer,
} from './HardwareThemeDemoTransfer';
import { useThemeDemoBridge } from './themeDemoBridge';

import type { IThemeDemoId } from './hardwareThemeDemo';

export default function HardwareThemeDemoModal(
  props: Partial<
    IPageScreenProps<
      IAccountManagerStacksParamList,
      EAccountManagerStacksRoutes.HardwareThemeDemoModal
    >
  >,
) {
  const device = props.route?.params?.device;
  if (device?.id && device.deviceType === EDeviceType.Pro2) {
    return <HardwareSignedTheme key={device.id} device={device} />;
  }
  return <LocalThemeModal {...props} />;
}

function LocalThemeModal({
  route,
}: Partial<
  IPageScreenProps<
    IAccountManagerStacksParamList,
    EAccountManagerStacksRoutes.HardwareThemeDemoModal
  >
>) {
  const device = route?.params?.device;
  const isRealDevice = Boolean(device?.id);
  const intl = useIntl();
  const zh = intl.locale.startsWith('zh');
  const simCurrent = useCurrentDemoTheme();
  const devCurrent = useCurrentDeviceTheme(device);
  const current = isRealDevice ? devCurrent : simCurrent;

  const [selected, setSelected] = useState<IThemeDemoId>(current.id);
  const userTouchedSelection = useRef(false);
  const [showHome, setShowHome] = useState(false);
  const images = showHome ? themeDemoHomeImages : themeDemoPortfolioImages;
  const previewLabel = zh
    ? `${themeOptions[selected].zh}主题的${showHome ? '首页' : 'Portfolio'}预览`
    : `${themeOptions[selected].en} ${showHome ? 'home' : 'Portfolio'} preview`;
  const { gtMd } = useMedia();
  const previewWidth = gtMd ? 170 : 136;
  const requestId = useRef<string | null>(null);
  const { pop } = usePageNavigation();

  const { result: themeConfig } = usePromiseResult(async () => {
    if (!device?.id) {
      return undefined;
    }
    return backgroundApiProxy.serviceHardware.getDeviceThemeConfig({
      dbDeviceId: device.id,
    });
  }, [device?.id]);

  const handleTransferCancelled = useCallback(() => {
    requestId.current = null;
    userTouchedSelection.current = false;
    setSelected(current.id);
  }, [current.id]);

  const transfer = useThemeDemoTransfer({
    device,
    iconSize: themeConfig?.iconSize,
    onCancelled: handleTransferCancelled,
  });
  const { stage, progress, busy, cancel, reject, confirm, errorKind } =
    transfer;

  useEffect(() => {
    if (stage === 'idle' && !userTouchedSelection.current) {
      setSelected(current.id);
    }
  }, [current.id, stage]);

  const handleSelectTheme = useCallback((id: IThemeDemoId) => {
    userTouchedSelection.current = true;
    setSelected(id);
  }, []);

  const cancelRequest = useCallback(() => {
    if (busy) return;
    requestId.current = null;
    userTouchedSelection.current = false;
    cancel();
    setSelected(current.id);
  }, [busy, cancel, current.id]);

  const decide = useCallback(
    (allow: boolean) => {
      if (isRealDevice || stage !== 'confirming' || requestId.current === null)
        return;
      if (allow) {
        confirm();
      } else {
        requestId.current = null;
        userTouchedSelection.current = false;
        reject();
        setSelected(current.id);
      }
    },
    [confirm, current.id, isRealDevice, reject, stage],
  );

  useThemeDemoBridge(
    'modal',
    {
      stage,
      progress,
      current: current.id,
      selected:
        stage === 'idle' || stage === 'confirming' ? current.id : selected,
      lang: zh ? 'zh' : 'en',
      requestId: requestId.current,
      errorKind,
    },
    decide,
    { enabled: !isRealDevice },
  );

  let step: IDeviceStageStep = 'off';
  if (!isRealDevice) {
    if (stage === 'confirming') step = 'confirm';
    if (
      stage === 'sending' ||
      stage === 'saving' ||
      stage === 'restarting' ||
      stage === 'reconnecting'
    )
      step = 'processing';
  }
  const { closable, exitAllowed, stalled } = useDeviceStageExitPolicy({ step });
  const onEscape = useCallback(() => {
    if (exitAllowed) cancelRequest();
  }, [cancelRequest, exitAllowed]);
  useDeviceStageEscapeOwner({
    stageOn: !isRealDevice && step !== 'off',
    onEscape,
  });

  useEffect(() => {
    if (stage !== 'success') return undefined;
    userTouchedSelection.current = false;
    requestId.current = null;
    const timer = setTimeout(() => pop(), 1000);
    return () => clearTimeout(timer);
  }, [pop, stage]);

  let processingLabel: string | undefined;
  if (stage === 'saving')
    processingLabel = zh ? '正在保存主题' : 'Saving theme';
  if (stage === 'restarting')
    processingLabel = zh ? '等待设备重启' : 'Waiting for device to restart';
  if (stage === 'reconnecting')
    processingLabel = zh ? '正在重新连接设备' : 'Reconnecting to device';

  let applyHint: string;
  if (isRealDevice) {
    applyHint = zh
      ? '确认后主题将在设备上即时生效。'
      : 'The new theme takes effect immediately after confirmation.';
  } else {
    applyHint = zh
      ? '设备将重启以加载新主题。'
      : 'Your device will restart to load the new theme.';
  }

  return (
    <Page scrollEnabled safeAreaEnabled>
      <Page.Header title={zh ? '设备主题' : 'Device theme'} />
      {!isRealDevice ? (
        <DeviceStage
          step={step}
          deviceType="pro2"
          deviceName="OneKey Pro 2"
          connectionType="usb"
          transferProgress={stage === 'sending' ? progress : undefined}
          transferLabel={
            stage === 'sending'
              ? `${intl.formatMessage({ id: ETranslations.hardware_transferring_data })} ${progress}%`
              : undefined
          }
          processingLabel={processingLabel}
          onClose={closable && !busy ? cancelRequest : undefined}
          waitStalled={stalled}
        />
      ) : null}
      <Page.Body px="$4" py="$3" testID="hardware-theme-page">
        <XStack
          flexDirection="column"
          gap="$4"
          $gtMd={{ flexDirection: 'row', alignItems: 'flex-start' }}
        >
          <YStack
            testID="hardware-theme-preview"
            render="button"
            role="button"
            aria-label={
              zh ? '切换首页和资产预览' : 'Switch home and Portfolio previews'
            }
            onPress={() => setShowHome((visible) => !visible)}
            disabled={stage !== 'idle'}
            cursor="pointer"
            borderWidth={0}
            px="$0"
            width={gtMd ? 220 : '100%'}
            alignItems="center"
            justifyContent="center"
            py={gtMd ? '$4' : '$3'}
            bg="$bgSubdued"
            borderRadius="$4"
          >
            <Image
              source={images[selected]}
              width={previewWidth}
              height={Math.round((previewWidth * 813) / 480)}
              borderRadius="$3"
              resizeMode="contain"
              accessibilityLabel={previewLabel}
            />
          </YStack>
          <YStack gap="$4" minWidth={0} $gtMd={{ flex: 1 }}>
            <HardwareThemeDemoPicker
              current={current.id}
              selected={selected}
              onSelect={handleSelectTheme}
              disabled={stage !== 'idle'}
            />
            {stage === 'error' ? (
              <HardwareThemeDemoError
                errorKind={errorKind}
                isRealDevice={isRealDevice}
              />
            ) : (
              <SizableText size="$bodySm" color="$textSubdued">
                {applyHint}
              </SizableText>
            )}
          </YStack>
        </XStack>
      </Page.Body>
      <Page.Footer
        testID="hardware-theme-footer"
        onCancel={(close) => {
          if (stage === 'idle') close();
          else cancelRequest();
        }}
        cancelButtonProps={{
          disabled: busy,
          testID:
            stage === 'idle'
              ? 'page-footer-cancel'
              : 'hardware-theme-transfer-cancel',
        }}
        onConfirm={() => {
          if (
            stage === 'idle' &&
            !requestId.current &&
            selected !== current.id
          ) {
            requestId.current = globalThis.crypto.randomUUID();
            transfer.start(selected);
          } else if (stage === 'error') {
            if (errorKind !== 'readback')
              requestId.current = globalThis.crypto.randomUUID();
            transfer.retry();
          }
        }}
        onConfirmText={
          stage === 'error'
            ? intl.formatMessage({ id: ETranslations.global_retry })
            : undefined
        }
        confirmButtonProps={{
          disabled:
            stage === 'idle' ? selected === current.id : stage !== 'error',
          loading: stage !== 'idle' && stage !== 'error' && stage !== 'success',
          $gtMd: { minWidth: '$20' },
          testID:
            stage === 'error'
              ? 'hardware-theme-transfer-retry'
              : 'hardware-theme-apply',
        }}
      />
    </Page>
  );
}
