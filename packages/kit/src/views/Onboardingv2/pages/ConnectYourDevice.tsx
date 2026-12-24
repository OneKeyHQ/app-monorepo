import { lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { EDeviceType, HardwareErrorCode } from '@onekeyfe/hd-shared';
import { useIsFocused } from '@react-navigation/core';
import { useNavigation } from '@react-navigation/native';
import { get } from 'lodash';
import natsort from 'natsort';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Button,
  Dialog,
  EVideoResizeMode,
  Empty,
  type IPageScreenProps,
  type IVideoSource,
  IconButton,
  LottieView,
  Popover,
  SegmentControl,
  SizableText,
  Video,
  XStack,
  YStack,
  useMedia,
  usePopoverContext,
} from '@onekeyhq/components';
import { useOnboardingDeviceScanErrorHandler } from '@onekeyhq/kit/src/hooks/useOnboardingDeviceScanErrorHandler';
import { usePromptWebDeviceAccess } from '@onekeyhq/kit/src/hooks/usePromptWebDeviceAccess';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { HARDWARE_TROUBLESHOOTING_URL } from '@onekeyhq/shared/src/config/appConfig';
import { isOneKeyHardwareError } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import bleManagerInstance from '@onekeyhq/shared/src/hardware/bleManager';
import { checkBLEPermissions } from '@onekeyhq/shared/src/hardware/blePermissions';
import { BLE_ONBOARDING_ENSURE_CONNECTED_TIMEOUT_MS } from '@onekeyhq/shared/src/hardware/config/connectionTimeouts';
import { isLegacyHardwareUiActive } from '@onekeyhq/shared/src/hardware/deviceStageOwnership';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IOnboardingParamListV2 } from '@onekeyhq/shared/src/routes/onboardingv2';
import { EOnboardingPagesV2 } from '@onekeyhq/shared/src/routes/onboardingv2';
import {
  HwWalletAvatarImages,
  getSearchDeviceAvatarImage,
} from '@onekeyhq/shared/src/utils/avatarUtils';
import deviceUtils from '@onekeyhq/shared/src/utils/deviceUtils';
import { supportsHardwareQrWallet } from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  EAccountSelectorSceneName,
  EHardwareTransportType,
} from '@onekeyhq/shared/types';
import { EConnectDeviceChannel } from '@onekeyhq/shared/types/connectDevice';
import type { IConnectYourDeviceItem } from '@onekeyhq/shared/types/device';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector/AccountSelectorProvider';
import {
  OpenBleSettingsDialog,
  RequireBlePermissionDialog,
} from '../../../components/Hardware/HardwareDialog';
import {
  isAndroidUsbPermissionDeniedError,
  useAndroidUsbAutoEnabled,
} from '../../../hooks/useAndroidUsbOnboarding';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useDeviceStageBurst } from '../../../hooks/useDeviceStageBurst';
import { hardwareUiStateDialogLifecycle } from '../../../provider/Container/HardwareUiStateContainer/hardwareUiStateDialogLifecycle';
import { FoundDevicesFooter } from '../components/FoundDevicesFooter';
import { OnboardingPage } from '../components/Layout';
import { getDeviceLabel } from '../deviceLabel';
import {
  EBluetoothStatus,
  useDesktopBluetoothStatusPolling,
} from '../hooks/useDeviceConnect';
import { OnboardingTestIDs } from '../testIDs';
import {
  getForceTransportType,
  getThirdPartySearchTarget,
  sortDevicesData,
} from '../utils';

import { ConnectionIndicator } from './ConnectionIndicator';

import type { IConnectionIndicatorVariant } from './ConnectionIndicator';
import type { SearchDevice } from '@onekeyfe/hd-core';
import type { HardwareConnectProtocol } from '@onekeyfe/hd-shared';

const LedgerConnectionFlow = lazy(() => import('./ConnectionFlowLedger'));
const TrezorConnectionFlow = lazy(() => import('./ConnectionFlowTrezor'));

enum EConnectionStatus {
  init = 'init',
  searching = 'searching',
  listing = 'listing',
}

const CONNECT_DEVICE_FIRST_CHANNEL = EConnectDeviceChannel.usbOrBle;

type IWebConnectedDeviceData = Pick<IConnectYourDeviceItem, 'device'>;

interface IDeviceConnectionProps {
  tabValue: EConnectDeviceChannel;
  deviceTypeItems: EDeviceType[];
  vendor?: EHardwareVendor;
  connectDevice: (
    item: IConnectYourDeviceItem,
    innerTabValue: EConnectDeviceChannel,
  ) => Promise<void> | void;
  // The device the browser's USB chooser granted (web and extension).
  onWebDeviceConnected: (
    deviceData: IWebConnectedDeviceData,
    innerTabValue: EConnectDeviceChannel,
  ) => Promise<void> | void;
  variant?: IConnectionIndicatorVariant;
}

// Common device list and connection logic
function useDeviceConnection({
  tabValue,
  onDeviceSelect,
  vendor,
  autoStart = false,
  isAndroidUsbMode = false,
  onScanError,
}: {
  tabValue: EConnectDeviceChannel;
  onDeviceSelect?: (item: IConnectYourDeviceItem) => Promise<void> | void;
  vendor?: EHardwareVendor;
  autoStart?: boolean;
  isAndroidUsbMode?: boolean;
  onScanError?: (error: Error) => boolean;
}) {
  const [connectStatus, setConnectStatus] = useState(
    autoStart ? EConnectionStatus.searching : EConnectionStatus.init,
  );
  const [searchedDevices, setSearchedDevices] = useState<SearchDevice[]>([]);
  const [isCheckingDeviceLoading, setIsChecking] = useState(false);

  const searchStateRef = useRef<'start' | 'stop'>('stop');
  const isSearchingRef = useRef(false);
  const currentTabValueRef = useRef(tabValue);

  const deviceScanner = useMemo(
    () =>
      deviceUtils.getDeviceScanner({
        backgroundApi: backgroundApiProxy,
      }),
    [],
  );

  // Handle tabValue changes - clear search results and stop scanning
  useEffect(() => {
    const previousTabValue = currentTabValueRef.current;

    if (previousTabValue !== tabValue) {
      console.log(
        '🔍 Tab changed from',
        previousTabValue,
        'to',
        tabValue,
        '- clearing search state',
      );

      // Stop current scanning
      if (isSearchingRef.current) {
        isSearchingRef.current = false;
        deviceScanner.stopScan();
      }

      // Clear search results and reset state
      setSearchedDevices([]);
      setConnectStatus(EConnectionStatus.init);

      // Wait for any ongoing search to complete (don't block render)
      deviceScanner
        .waitForCurrentSearchToComplete()
        .then(() => {
          console.log('🔍 Previous search completed, results ignored');
        })
        .catch(() => {
          // Ignore errors
        });
    }

    currentTabValueRef.current = tabValue;
  }, [tabValue, deviceScanner]);

  const stopScan = useCallback(() => {
    isSearchingRef.current = false;
    deviceScanner.stopScan();
  }, [deviceScanner]);

  const stopScanAfterError = useCallback(() => {
    setConnectStatus(EConnectionStatus.init);
    stopScan();
  }, [stopScan]);

  const { handleScanError, resetScanError } =
    useOnboardingDeviceScanErrorHandler({ stopScan: stopScanAfterError });

  const handleDeviceScanError = useCallback(
    (error: Error) => {
      if (onScanError?.(error)) {
        stopScanAfterError();
        return;
      }
      handleScanError(error);
    },
    [handleScanError, onScanError, stopScanAfterError],
  );

  const scanDevice = useCallback(async () => {
    if (isSearchingRef.current) {
      return;
    }

    // Set global transport type based on tab value before scanning
    const forceTransportType = await getForceTransportType(tabValue);
    if (forceTransportType) {
      await backgroundApiProxy.serviceHardware.setForceTransportType({
        forceTransportType,
      });
    }
    const transportType =
      forceTransportType === EHardwareTransportType.BLE ||
      forceTransportType === EHardwareTransportType.DesktopWebBle
        ? 'ble'
        : 'usb';

    isSearchingRef.current = true;
    deviceScanner.startDeviceScan(
      (response) => {
        if (!response.success) {
          return;
        }
        resetScanError();

        const sortedDevices = response.payload.toSorted((a, b) =>
          natsort({ insensitive: true })(
            a.name || a.connectId || a.deviceId || a.uuid,
            b.name || b.connectId || b.deviceId || b.uuid,
          ),
        );

        // Only set search results if tabValue hasn't changed
        if (currentTabValueRef.current === tabValue) {
          let filteredDevices = sortedDevices;
          if (tabValue === EConnectDeviceChannel.bluetooth) {
            filteredDevices = sortedDevices.filter(
              deviceUtils.isBluetoothSearchDevice,
            );
          } else if (isAndroidUsbMode) {
            filteredDevices = sortedDevices.filter(
              (device) => !deviceUtils.isBluetoothSearchDevice(device),
            );
          }
          setSearchedDevices(filteredDevices);
        } else {
          console.log('🔍 Ignoring search results - tab changed during search');
        }
      },
      (state) => {
        searchStateRef.current = state;
      },
      undefined, // pollIntervalRate
      undefined, // pollInterval
      undefined, // maxTryCount
      vendor,
      { transportType, onError: handleDeviceScanError },
    );
  }, [
    deviceScanner,
    handleDeviceScanError,
    isAndroidUsbMode,
    resetScanError,
    tabValue,
    vendor,
  ]);

  const ensureStopScan = useCallback(async () => {
    // Force stop scanning and wait for any ongoing search to complete
    console.log(
      'ensureStopScan: Stopping device scan and waiting for completion',
    );
    isSearchingRef.current = false;

    try {
      // Use the new stopScanAndWait method that properly waits for ongoing searches
      await deviceScanner.stopScanAndWait();
      console.log(
        'ensureStopScan: Device scan stopped and all ongoing searches completed',
      );
      return true;
    } catch (error) {
      console.error('ensureStopScan: Error while stopping scan:', error);
      // 仅停止 UI 轮询不足以证明 Noble 已停止；本次不继续连接。
      deviceScanner.stopScan();
      return false;
    }
  }, [deviceScanner]);

  const devicesData = useMemo<IConnectYourDeviceItem[]>(
    () =>
      searchedDevices.map((item: SearchDevice) => {
        const searchTarget = vendor
          ? getThirdPartySearchTarget(item)
          : undefined;
        const avatarImg = getSearchDeviceAvatarImage(item);
        return {
          title: item.name,
          src: HwWalletAvatarImages[avatarImg],
          device: item,
          ...(vendor ? { vendor } : { avatarImg }),
          ...(searchTarget ? { searchTarget } : {}),
        };
      }),
    [searchedDevices, vendor],
  );

  const handleDeviceSelect = useCallback(
    async (item: IConnectYourDeviceItem) => {
      if (!item.device) {
        return;
      }
      // Noble 不能同时稳定地执行设备枚举和定向连接。必须等当前扫描及其
      // stopScanning 回调完成，再把已发现的 peripheral 交给连接流程。
      const scanStopped = await ensureStopScan();
      if (!scanStopped) {
        if (autoStart) setConnectStatus(EConnectionStatus.init);
        return;
      }
      if (onDeviceSelect) {
        try {
          await onDeviceSelect(item);
        } catch (error) {
          if (autoStart) setConnectStatus(EConnectionStatus.init);
          throw error;
        }
      }
    },
    [autoStart, ensureStopScan, onDeviceSelect],
  );

  return useMemo(
    () => ({
      connectStatus,
      setConnectStatus,
      searchedDevices,
      devicesData,
      isCheckingDeviceLoading,
      setIsChecking,
      scanDevice,
      stopScan,
      ensureStopScan,
      handleDeviceSelect,
    }),
    [
      connectStatus,
      setConnectStatus,
      searchedDevices,
      devicesData,
      isCheckingDeviceLoading,
      setIsChecking,
      scanDevice,
      stopScan,
      ensureStopScan,
      handleDeviceSelect,
    ],
  );
}

function TroubleShootingButton({
  type: _type,
  variant,
  hasDevices = false,
}: {
  type: 'usb' | 'bluetooth';
  variant?: IConnectionIndicatorVariant;
  hasDevices?: boolean;
}) {
  const [showHelper, setShowHelper] = useState(false);
  const intl = useIntl();
  const { gtMd } = useMedia();
  // In the mobile dialog these sit with its large Connect and footer buttons.
  const buttonSize = variant === 'dialog' && !gtMd ? 'large' : undefined;

  useEffect(() => {
    const timer = setTimeout(() => {
      setShowHelper(true);
    }, 10_000);

    return () => clearTimeout(timer);
  }, [showHelper]);

  // In the dialog the helper is for a scan that finds nothing; once a device
  // is listed it would only push the Connect button down.
  if (!showHelper || (variant === 'dialog' && hasDevices)) {
    return null;
  }
  const troubleshootingContent = (
    <>
      <SizableText size="$bodyMd" color="$textSubdued" textAlign="left">
        {intl.formatMessage({
          id: ETranslations.troubleshooting_show_helper_cta_label,
        })}
      </SizableText>
      <YStack gap="$2">
        <Button
          testID={OnboardingTestIDs.connectYourDeviceTroubleshootingBtn}
          icon="OpenOutline"
          size={buttonSize}
          onPress={() => {
            openUrlExternal(HARDWARE_TROUBLESHOOTING_URL);
          }}
        >
          {intl.formatMessage({ id: ETranslations.self_troubleshooting })}
        </Button>
        <Button
          testID={OnboardingTestIDs.connectYourDeviceContactUsBtn}
          icon="HelpSupportOutline"
          size={buttonSize}
          onPress={() => {
            void showIntercom();
          }}
        >
          {intl.formatMessage({ id: ETranslations.settings_contact_us })}
        </Button>
      </YStack>
    </>
  );
  if (variant === 'dialog') {
    // Spaced off the scan status line above it.
    return (
      <YStack gap="$4" pt="$3">
        {troubleshootingContent}
      </YStack>
    );
  }
  return (
    <YStack
      bg="$bgSubdued"
      $platform-web={{
        boxShadow:
          '0 1px 1px 0 rgba(0, 0, 0, 0.05), 0 0 0 1px rgba(0, 0, 0, 0.05), 0 4px 6px 0 rgba(0, 0, 0, 0.04), 0 24px 68px 0 rgba(0, 0, 0, 0.05), 0 2px 3px 0 rgba(0, 0, 0, 0.04)',
      }}
      $theme-dark={{
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: '$neutral3',
        bg: '$neutral3',
      }}
      $platform-native={{
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: '$neutral3',
      }}
      borderRadius="$2.5"
      borderCurve="continuous"
      overflow="hidden"
      p="$4"
      gap="$4"
    >
      {troubleshootingContent}
    </YStack>
  );
}

function BluetoothCard({
  onConnect,
  connectStatus,
  hasDevices = false,
  variant,
}: {
  onConnect?: () => Promise<void>;
  connectStatus?: EConnectionStatus;
  hasDevices?: boolean;
  variant?: IConnectionIndicatorVariant;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  // The dialog shows this card only to start a scan; the search state and the
  // device list carry the rest.
  if (
    variant === 'dialog' &&
    (hasDevices || connectStatus !== EConnectionStatus.init)
  ) {
    return null;
  }
  return (
    <ConnectionIndicator.Card>
      <ConnectionIndicator.Animation>
        <YStack w="100%" h="100%" alignItems="center" justifyContent="center">
          <YStack
            position="absolute"
            w={420}
            h={420}
            left="50%"
            top="50%"
            transform={[{ translateX: '-50%' }, { translateY: '-50%' }]}
            p={60}
            flex={1}
            borderWidth={3}
            borderColor="$neutral1"
            borderRadius="$full"
          >
            <YStack
              p={50}
              flex={1}
              borderWidth={2}
              borderColor="$neutral2"
              borderRadius="$full"
            >
              <YStack
                flex={1}
                borderWidth={1}
                borderColor="$neutral3"
                borderRadius="$full"
              />
            </YStack>
          </YStack>
          <LottieView
            source={require('@onekeyhq/kit/assets/animations/bluetooth_signal_spreading.json')}
            width={320}
            height={320}
          />
        </YStack>
      </ConnectionIndicator.Animation>
      <ConnectionIndicator.Content>
        <ConnectionIndicator.Title>
          {platformEnv.isNative
            ? intl.formatMessage({
                id: ETranslations.onboarding_bluetooth_prepare_to_connect,
              })
            : intl.formatMessage({
                id: ETranslations.bluetooth_keep_near,
              })}
        </ConnectionIndicator.Title>
        {connectStatus === EConnectionStatus.init ? (
          <>
            {variant !== 'dialog' ? (
              <SizableText color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.device_select_device_popup,
                })}
              </SizableText>
            ) : null}
            <Button
              testID={OnboardingTestIDs.connectYourDeviceBluetoothConnectBtn}
              variant="primary"
              size={variant === 'dialog' && !gtMd ? 'large' : undefined}
              mt="$2"
              onPress={onConnect}
            >
              {intl.formatMessage({
                id: ETranslations.global_start_connection,
              })}
            </Button>
          </>
        ) : null}
      </ConnectionIndicator.Content>
    </ConnectionIndicator.Card>
  );
}

const USB_NOT_DETECTED_HINT_DELAY_MS = 6000;

function USBCard({
  onRetry,
  onSwitchToBluetooth,
  connectStatus,
  hasDevices = false,
  usbErrorState,
  showNoDeviceHint = false,
  variant,
}: {
  onRetry: () => Promise<void>;
  onSwitchToBluetooth?: () => void;
  connectStatus?: EConnectionStatus;
  hasDevices?: boolean;
  usbErrorState?: 'permission_denied';
  showNoDeviceHint?: boolean;
  variant?: IConnectionIndicatorVariant;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const isPermissionDenied = usbErrorState === 'permission_denied';

  // Keep the dialog compact once USB devices are listed unless permission failed.
  if (variant === 'dialog' && hasDevices && !isPermissionDenied) {
    return null;
  }

  let titleId = ETranslations.onboarding_usb_prepare_to_connect;
  let bodyId = ETranslations.onboarding_usb_prepare_to_connect_help_text;
  if (isPermissionDenied) {
    titleId = ETranslations.onboarding_usb_permission_denied;
    bodyId = ETranslations.onboarding_usb_permission_denied_help_text;
  } else if (!hasDevices && showNoDeviceHint) {
    bodyId = ETranslations.onboarding_usb_not_detected;
  }

  const showRetryButton =
    isPermissionDenied ||
    (!hasDevices &&
      (showNoDeviceHint || connectStatus === EConnectionStatus.init));

  return (
    <ConnectionIndicator.Card>
      <ConnectionIndicator.Animation>
        <LottieView
          source={require('@onekeyhq/kit/assets/animations/connect_by_usb.json')}
          width={320}
          height={320}
        />
      </ConnectionIndicator.Animation>
      <ConnectionIndicator.Content gap="$2">
        <ConnectionIndicator.Title>
          {intl.formatMessage({ id: titleId })}
        </ConnectionIndicator.Title>
        <SizableText color="$textSubdued" textAlign="center">
          {intl.formatMessage({ id: bodyId })}
        </SizableText>
        {showRetryButton || onSwitchToBluetooth ? (
          <XStack gap="$2" mt="$2" flexWrap="wrap" justifyContent="center">
            {showRetryButton ? (
              <Button
                testID={OnboardingTestIDs.connectYourDeviceUSBRetryBtn}
                variant="primary"
                size={variant === 'dialog' && !gtMd ? 'large' : undefined}
                onPress={onRetry}
              >
                {intl.formatMessage({ id: ETranslations.global_retry })}
              </Button>
            ) : null}
            {onSwitchToBluetooth ? (
              <Button
                testID={OnboardingTestIDs.connectYourDeviceTryBluetoothBtn}
                variant="secondary"
                size={variant === 'dialog' && !gtMd ? 'large' : undefined}
                onPress={onSwitchToBluetooth}
              >
                {intl.formatMessage({
                  id: ETranslations.onboarding_usb_try_bluetooth,
                })}
              </Button>
            ) : null}
          </XStack>
        ) : null}
      </ConnectionIndicator.Content>
    </ConnectionIndicator.Card>
  );
}

function DeviceVideo({ deviceTypeItems }: { deviceTypeItems: EDeviceType[] }) {
  const isPro2 = useMemo(
    () => deviceTypeItems.includes(EDeviceType.Pro2),
    [deviceTypeItems],
  );

  const isNeo = useMemo(
    () => deviceTypeItems.includes(EDeviceType.Neo),
    [deviceTypeItems],
  );

  const isTouch = useMemo(() => {
    return deviceTypeItems.find(
      (deviceType) => deviceType === EDeviceType.Touch,
    );
  }, [deviceTypeItems]);

  const isClassic = useMemo(() => {
    return deviceTypeItems.find(
      (deviceType) =>
        deviceType === EDeviceType.Classic ||
        deviceType === EDeviceType.Classic1s ||
        deviceType === EDeviceType.ClassicPure,
    );
  }, [deviceTypeItems]);

  const isMini = useMemo(() => {
    return deviceTypeItems.find(
      (deviceType) => deviceType === EDeviceType.Mini,
    );
  }, [deviceTypeItems]);

  // The onboarding flow is force-dark, so every device uses its dark (-D) asset
  // and no theme branching is needed.
  const videoSource = useMemo<IVideoSource>(() => {
    if (isPro2) {
      return require('@onekeyhq/kit/assets/onboarding/Pro2-D.mp4') as IVideoSource;
    }
    if (isNeo) {
      return require('@onekeyhq/kit/assets/onboarding/Neo-D.mp4') as IVideoSource;
    }
    if (isMini) {
      return require('@onekeyhq/kit/assets/onboarding/Mini-D.mp4') as IVideoSource;
    }
    if (isClassic) {
      return require('@onekeyhq/kit/assets/onboarding/Classic1S-D.mp4') as IVideoSource;
    }
    if (isTouch) {
      return require('@onekeyhq/kit/assets/onboarding/Touch-D.mp4') as IVideoSource;
    }
    return require('@onekeyhq/kit/assets/onboarding/ProW-D.mp4') as IVideoSource;
  }, [isClassic, isMini, isNeo, isPro2, isTouch]);

  return (
    <Video
      muted
      autoPlay
      w="100%"
      h="100%" // required for native
      controls={false}
      playInBackground={false}
      resizeMode={EVideoResizeMode.COVER}
      source={videoSource}
    />
  );
}

function USBOrBLEConnectionIndicator({
  tabValue,
  deviceTypeItems,
  connectDevice,
  onWebDeviceConnected,
  vendor,
  variant,
  onSwitchToBluetooth,
}: IDeviceConnectionProps & { onSwitchToBluetooth?: () => void }) {
  const intl = useIntl();
  const isFocused = useIsFocused();
  const [{ hardwareTransportType }] = useSettingsPersistAtom();
  const isAndroidUsb = useAndroidUsbAutoEnabled(isFocused);
  const isAndroidUsbMode =
    isAndroidUsb && tabValue === EConnectDeviceChannel.usbOrBle;
  const isNativeBleMode = platformEnv.isNative && !isAndroidUsbMode;

  const [usbErrorState, setUsbErrorState] = useState<
    'permission_denied' | undefined
  >(undefined);
  const [usbNotDetected, setUsbNotDetected] = useState(false);
  const prevFocusedRef = useRef(isFocused);

  // Web WebUSB needs a user gesture to pick a device; Android USB and
  // desktop/native BLE start listing automatically.
  const canAutoStartListing =
    isAndroidUsbMode ||
    hardwareTransportType !== EHardwareTransportType.WEBUSB ||
    platformEnv.isDesktop;

  const handleUsbScanError = useCallback(
    (error: unknown) => {
      if (isAndroidUsbMode && isAndroidUsbPermissionDeniedError(error)) {
        setUsbErrorState('permission_denied');
        setUsbNotDetected(false);
        return true;
      }
      return false;
    },
    [isAndroidUsbMode],
  );

  // Use the shared device connection logic
  const deviceConnection = useDeviceConnection({
    tabValue,
    onDeviceSelect: async (item) => connectDevice(item, tabValue),
    vendor,
    autoStart: variant === 'dialog' && canAutoStartListing,
    isAndroidUsbMode,
    onScanError: handleUsbScanError,
  });

  const {
    connectStatus,
    setConnectStatus,
    devicesData,
    setIsChecking,
    scanDevice,
    stopScan,
    handleDeviceSelect,
  } = deviceConnection;

  // USB/BLE specific logic only
  const checkBLEState = useCallback(async () => {
    const checkState = await bleManagerInstance.checkState();
    return checkState === 'on';
  }, []);

  const listingDevice = useCallback(async () => {
    setConnectStatus(EConnectionStatus.listing);
    await scanDevice();
  }, [scanDevice, setConnectStatus]);

  const handleRetryUsbSearch = useCallback(async () => {
    setUsbErrorState(undefined);
    setUsbNotDetected(false);
    stopScan();
    await listingDevice();
  }, [listingDevice, stopScan]);

  useEffect(() => {
    const wasFocused = prevFocusedRef.current;
    prevFocusedRef.current = isFocused;
    if (isFocused) {
      if (connectStatus === EConnectionStatus.listing) {
        void listingDevice();
      } else if (!wasFocused && isAndroidUsbMode) {
        // Re-scan when returning to focus (e.g. after Android USB system prompt).
        void handleRetryUsbSearch();
      }
    } else if (!isFocused) {
      stopScan();
    }
  }, [
    connectStatus,
    handleRetryUsbSearch,
    isAndroidUsbMode,
    isFocused,
    listingDevice,
    stopScan,
  ]);

  useEffect(() => {
    if (devicesData.length > 0) {
      setUsbErrorState(undefined);
      setUsbNotDetected(false);
    }
  }, [devicesData.length]);

  useEffect(() => {
    if (
      !isAndroidUsbMode ||
      connectStatus !== EConnectionStatus.listing ||
      devicesData.length > 0
    ) {
      return;
    }
    const timeoutId = setTimeout(() => {
      setUsbNotDetected(true);
      stopScan();
      setConnectStatus(EConnectionStatus.init);
    }, USB_NOT_DETECTED_HINT_DELAY_MS);
    return () => clearTimeout(timeoutId);
  }, [
    connectStatus,
    devicesData.length,
    isAndroidUsbMode,
    setConnectStatus,
    stopScan,
  ]);

  useEffect(() => {
    if (
      !isAndroidUsbMode ||
      !isFocused ||
      typeof appEventBus?.on !== 'function'
    ) {
      return;
    }
    const handleConnectionStateUpdate = () => {
      setUsbErrorState(undefined);
      setUsbNotDetected(false);
      stopScan();
      void listingDevice();
    };
    appEventBus.on(
      EAppEventBusNames.HardwareConnectionStateUpdate,
      handleConnectionStateUpdate,
    );
    return () => {
      appEventBus?.off?.(
        EAppEventBusNames.HardwareConnectionStateUpdate,
        handleConnectionStateUpdate,
      );
    };
  }, [isAndroidUsbMode, isFocused, listingDevice, stopScan]);

  const RequireBlePermissionDialogRender = useCallback(
    ({ ref }: { ref: any }) => <RequireBlePermissionDialog ref={ref} />,
    [],
  );
  const OpenBleSettingsDialogRender = useCallback(
    ({ ref }: { ref: any }) => <OpenBleSettingsDialog ref={ref} />,
    [],
  );

  const startBLEConnection = useCallback(async () => {
    if (variant === 'dialog') setConnectStatus(EConnectionStatus.searching);
    setIsChecking(true);
    // Android USB mode: no Bluetooth permission/state needed.
    if (
      (await getForceTransportType(tabValue)) ===
      EHardwareTransportType.NativeUsb
    ) {
      setIsChecking(false);
      void listingDevice();
      return;
    }
    // Back to the start button once a permission or settings prompt closes.
    const onPromptClose = () => {
      setIsChecking(false);
      if (variant === 'dialog') setConnectStatus(EConnectionStatus.init);
    };
    const isGranted = await checkBLEPermissions();
    if (!isGranted) {
      Dialog.show({
        dialogContainer: RequireBlePermissionDialogRender,
        onClose: onPromptClose,
      });
      return;
    }

    const checkState = await checkBLEState();
    if (!checkState) {
      Dialog.show({
        dialogContainer: OpenBleSettingsDialogRender,
        onClose: onPromptClose,
      });
      return;
    }

    setIsChecking(false);
    void listingDevice();
  }, [
    OpenBleSettingsDialogRender,
    RequireBlePermissionDialogRender,
    checkBLEState,
    listingDevice,
    setIsChecking,
    setConnectStatus,
    variant,
    tabValue,
  ]);

  // web-usb connect
  const { promptWebUsbDeviceAccess } = usePromptWebDeviceAccess();
  const onConnectWebDevice = useCallback(async () => {
    setIsChecking(true);
    try {
      // Set global transport type before device access
      const targetTransportType = await getForceTransportType(tabValue);
      if (targetTransportType) {
        await backgroundApiProxy.serviceHardware.setForceTransportType({
          forceTransportType: targetTransportType,
        });
      }

      const device = await promptWebUsbDeviceAccess();
      if (device?.serialNumber) {
        const connectedDevice =
          await backgroundApiProxy.serviceHardware.promptWebDeviceAccess({
            deviceSerialNumberFromUI: device.serialNumber,
          });
        if (connectedDevice.device) {
          await onWebDeviceConnected(
            {
              ...connectedDevice,
              device: {
                ...connectedDevice.device,
                connectProtocol: undefined,
              },
            },
            tabValue,
          );
        }
      }
    } catch (error) {
      console.error('onConnectWebDevice error:', error);
      setIsChecking(false);
    }
  }, [onWebDeviceConnected, promptWebUsbDeviceAccess, setIsChecking, tabValue]);

  useEffect(() => {
    if (!canAutoStartListing) {
      return;
    }

    // OneKey: auto-start listing
    const timeoutId = setTimeout(
      () => {
        void (isNativeBleMode ? startBLEConnection() : listingDevice());
      },
      platformEnv.isNative ? 120 : 0,
    );
    return () => clearTimeout(timeoutId);
  }, [
    canAutoStartListing,
    isNativeBleMode,
    listingDevice,
    tabValue,
    startBLEConnection,
    vendor,
  ]);

  useEffect(
    () => () => {
      stopScan();
    },
    [stopScan],
  );

  // Callers that accept any model pass no device types.
  const deviceLabel = useMemo(() => {
    return getDeviceLabel(deviceTypeItems) || 'OneKey';
  }, [deviceTypeItems]);

  const sortedDevicesData = useMemo(() => {
    return sortDevicesData(devicesData, deviceTypeItems);
  }, [deviceTypeItems, devicesData]);

  let searchDescriptionId = ETranslations.connect_device_to_computer_via_usb;
  if (isAndroidUsbMode) {
    searchDescriptionId = ETranslations.onboarding_usb_connect_help_text;
  } else if (isNativeBleMode) {
    searchDescriptionId = ETranslations.onboarding_bluetooth_prepare_to_connect;
  }

  let connectionCard = (
    <ConnectionIndicator.Card>
      <ConnectionIndicator.Animation>
        <DeviceVideo deviceTypeItems={deviceTypeItems} />
      </ConnectionIndicator.Animation>
      {variant !== 'dialog' || connectStatus === EConnectionStatus.init ? (
        <ConnectionIndicator.Content gap="$2">
          <ConnectionIndicator.Title>
            {intl.formatMessage(
              {
                id: ETranslations.connect_device_to_computer_via_usb,
              },
              { deviceLabel },
            )}
          </ConnectionIndicator.Title>
          {connectStatus === EConnectionStatus.init ? (
            <>
              <SizableText color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.device_select_device_popup,
                })}
              </SizableText>
              <Button
                testID={OnboardingTestIDs.connectYourDeviceUSBConnectBtn}
                variant="primary"
                mt="$2"
                onPress={onConnectWebDevice}
              >
                {intl.formatMessage({
                  id: ETranslations.global_start_connection,
                })}
              </Button>
            </>
          ) : null}
        </ConnectionIndicator.Content>
      ) : null}
    </ConnectionIndicator.Card>
  );
  if (isAndroidUsbMode) {
    connectionCard = (
      <USBCard
        onRetry={handleRetryUsbSearch}
        onSwitchToBluetooth={onSwitchToBluetooth}
        connectStatus={connectStatus}
        hasDevices={sortedDevicesData.length > 0}
        usbErrorState={usbErrorState}
        showNoDeviceHint={usbNotDetected}
        variant={variant}
      />
    );
  } else if (isNativeBleMode) {
    connectionCard = (
      <BluetoothCard
        onConnect={startBLEConnection}
        connectStatus={connectStatus}
        hasDevices={sortedDevicesData.length > 0}
        variant={variant}
      />
    );
  }

  return (
    <>
      <ConnectionIndicator variant={variant}>
        {connectionCard}

        <ConnectionIndicator.Footer>
          <FoundDevicesFooter
            devices={sortedDevicesData}
            isScanning={connectStatus === EConnectionStatus.listing}
            isPreparing={connectStatus === EConnectionStatus.searching}
            variant={variant}
            searchDescription={intl.formatMessage(
              {
                id: searchDescriptionId,
              },
              { deviceLabel },
            )}
            onConnect={handleDeviceSelect}
          />
        </ConnectionIndicator.Footer>
      </ConnectionIndicator>
      <TroubleShootingButton
        type="usb"
        variant={variant}
        hasDevices={sortedDevicesData.length > 0}
      />
    </>
  );
}

function BluetoothConnectionIndicator({
  deviceTypeItems,
  tabValue,
  connectDevice,
  vendor,
  variant,
}: Omit<IDeviceConnectionProps, 'onWebDeviceConnected'>) {
  const intl = useIntl();
  const isFocused = useIsFocused();
  const [bluetoothStatus, setBluetoothStatus] = useState<EBluetoothStatus>(
    EBluetoothStatus.checking,
  );

  // Use shared device connection logic for Bluetooth
  const deviceConnection = useDeviceConnection({
    tabValue,
    onDeviceSelect: async (item) => connectDevice(item, tabValue),
    vendor,
    autoStart: variant === 'dialog',
  });

  const {
    connectStatus,
    setConnectStatus,
    devicesData,
    scanDevice,
    stopScan,
    handleDeviceSelect,
  } = deviceConnection;

  const listingDevice = useCallback(async () => {
    setConnectStatus(EConnectionStatus.listing);
    await scanDevice();
  }, [scanDevice, setConnectStatus]);

  const handleOpenPrivacySettings = useCallback(() => {
    void globalThis.desktopApiProxy.bluetooth.openPrivacySettings();
  }, []);

  const { checkBluetoothStatus, setIsConnecting: setBluetoothConnecting } =
    useDesktopBluetoothStatusPolling(tabValue, setBluetoothStatus);
  const handleAppEnableDesktopBluetooth = useCallback(async () => {
    try {
      await backgroundApiProxy.serviceSetting.setEnableDesktopBluetooth(true);
      // Re-check bluetooth status after enabling
      void checkBluetoothStatus();
    } catch (error) {
      console.error('Failed to enable desktop bluetooth:', error);
    }
  }, [checkBluetoothStatus]);

  const handleOpenBleSettings = useCallback(() => {
    void globalThis.desktopApiProxy.bluetooth.openBluetoothSettings();
  }, []);

  // Start scanning when bluetooth is enabled and focused
  useEffect(() => {
    if (isFocused && bluetoothStatus === EBluetoothStatus.enabled) {
      void listingDevice();
    } else if (!isFocused) {
      stopScan();
    }
  }, [bluetoothStatus, isFocused, listingDevice, stopScan]);

  // Cleanup on unmount
  useEffect(
    () => () => {
      stopScan();
    },
    [stopScan],
  );

  const sortedDevicesData = useMemo(() => {
    return sortDevicesData(devicesData, deviceTypeItems);
  }, [deviceTypeItems, devicesData]);

  // Pause bluetooth status polling while a connection attempt is in flight.
  const handleConnectFoundDevice = useCallback(
    async (device: IConnectYourDeviceItem) => {
      if (!device.device) {
        return;
      }
      setBluetoothConnecting(true);
      try {
        await handleDeviceSelect(device);
      } finally {
        setBluetoothConnecting(false);
      }
    },
    [handleDeviceSelect, setBluetoothConnecting],
  );

  const unavailableStates: Partial<
    Record<
      EBluetoothStatus,
      {
        title: ETranslations;
        description: ETranslations;
        action: ETranslations;
        onPress: () => unknown;
      }
    >
  > = {
    [EBluetoothStatus.disabledInApp]: {
      title: ETranslations.bluetooth_disabled,
      description: ETranslations.bluetooth_enable_in_app_settings,
      action: ETranslations.onboarding_enable_bluetooth,
      onPress: handleAppEnableDesktopBluetooth,
    },
    [EBluetoothStatus.noSystemPermission]: {
      title: ETranslations.onboarding_bluetooth_permission_needed,
      description: ETranslations.bluetooth_permission_prompt,
      action: ETranslations.global_go_to_settings,
      onPress: handleOpenPrivacySettings,
    },
    [EBluetoothStatus.disabledInSystem]: {
      title: ETranslations.bluetooth_disabled,
      description: ETranslations.bluetooth_enable_in_system_settings,
      action: ETranslations.onboarding_enable_bluetooth,
      onPress: handleOpenBleSettings,
    },
  };
  const unavailableState = unavailableStates[bluetoothStatus];

  if (unavailableState) {
    return (
      <>
        {/* The dialog's Connect footer belongs to the device list. */}
        {variant === 'dialog' ? <Dialog.Footer showFooter={false} /> : null}
        <Empty
          title={intl.formatMessage({ id: unavailableState.title })}
          description={intl.formatMessage({
            id: unavailableState.description,
          })}
          buttonProps={{
            variant: 'primary',
            children: intl.formatMessage({ id: unavailableState.action }),
            onPress: unavailableState.onPress,
          }}
        />
      </>
    );
  }

  return (
    <>
      <ConnectionIndicator variant={variant}>
        <BluetoothCard
          onConnect={listingDevice}
          connectStatus={connectStatus}
          hasDevices={sortedDevicesData.length > 0}
          variant={variant}
        />
        <ConnectionIndicator.Footer>
          <FoundDevicesFooter
            devices={sortedDevicesData}
            isScanning={connectStatus === EConnectionStatus.listing}
            isPreparing={connectStatus === EConnectionStatus.searching}
            variant={variant}
            searchDescription={intl.formatMessage({
              id: ETranslations.bluetooth_keep_near,
            })}
            onConnect={handleConnectFoundDevice}
          />
        </ConnectionIndicator.Footer>
      </ConnectionIndicator>
      <TroubleShootingButton
        type="bluetooth"
        variant={variant}
        hasDevices={sortedDevicesData.length > 0}
      />
    </>
  );
}

// The USB/Bluetooth tabs and their scan, shared by onboarding and Cloud sync.
// The caller decides what a connected device leads to.
export function ConnectDeviceChannels({
  deviceTypeItems,
  vendor,
  connectDevice,
  onWebDeviceConnected,
  variant,
  accessory,
}: Omit<IDeviceConnectionProps, 'tabValue'> & { accessory?: ReactNode }) {
  const intl = useIntl();
  const isFocused = useIsFocused();
  const isAndroidUsb = useAndroidUsbAutoEnabled(isFocused);
  const supportsBluetoothTab =
    !deviceTypeItems.includes(EDeviceType.Mini) &&
    (platformEnv.isSupportDesktopBle || isAndroidUsb);
  const firstChannelLabel =
    isAndroidUsb || !platformEnv.isNative
      ? 'USB'
      : intl.formatMessage({ id: ETranslations.global_bluetooth });
  const tabOptions = useMemo(() => {
    return [
      {
        label: firstChannelLabel,
        value: CONNECT_DEVICE_FIRST_CHANNEL,
      },
      supportsBluetoothTab
        ? {
            label: intl.formatMessage({ id: ETranslations.global_bluetooth }),
            value: EConnectDeviceChannel.bluetooth,
          }
        : undefined,
    ].filter(Boolean);
  }, [firstChannelLabel, intl, supportsBluetoothTab]);
  const [tabValue, setTabValue] = useState(tabOptions[0]?.value);
  const effectiveTabValue = tabOptions.some((opt) => opt?.value === tabValue)
    ? tabValue
    : tabOptions[0]?.value;
  // An empty row still takes a gap; onboarding's layout keeps it.
  const showChannelRow =
    variant !== 'dialog' || tabOptions.length > 1 || !!accessory;

  let channelContent: ReactNode = null;
  if (effectiveTabValue === EConnectDeviceChannel.usbOrBle) {
    channelContent = (
      <USBOrBLEConnectionIndicator
        key={effectiveTabValue}
        tabValue={effectiveTabValue}
        deviceTypeItems={deviceTypeItems}
        connectDevice={connectDevice}
        onWebDeviceConnected={onWebDeviceConnected}
        vendor={vendor}
        variant={variant}
        onSwitchToBluetooth={
          supportsBluetoothTab && isAndroidUsb
            ? () => setTabValue(EConnectDeviceChannel.bluetooth)
            : undefined
        }
      />
    );
  } else if (effectiveTabValue === EConnectDeviceChannel.bluetooth) {
    channelContent = platformEnv.isNative ? (
      <USBOrBLEConnectionIndicator
        key={effectiveTabValue}
        tabValue={effectiveTabValue}
        deviceTypeItems={deviceTypeItems}
        connectDevice={connectDevice}
        onWebDeviceConnected={onWebDeviceConnected}
        vendor={vendor}
        variant={variant}
      />
    ) : (
      <BluetoothConnectionIndicator
        tabValue={effectiveTabValue}
        deviceTypeItems={deviceTypeItems}
        connectDevice={connectDevice}
        vendor={vendor}
        variant={variant}
      />
    );
  }

  return (
    <>
      {showChannelRow ? (
        <XStack alignItems="center" gap="$4">
          {tabOptions.length > 1 ? (
            <SegmentControl
              fullWidth
              value={effectiveTabValue}
              onChange={(v) => setTabValue(v as EConnectDeviceChannel)}
              options={tabOptions}
            />
          ) : null}
          {accessory}
        </XStack>
      ) : null}
      {channelContent}
    </>
  );
}

function QRWalletConnect({
  navigateToCreateQRWallet,
}: {
  navigateToCreateQRWallet: () => Promise<void>;
}) {
  const { gtMd } = useMedia();
  const intl = useIntl();
  const { closePopover } = usePopoverContext();
  const handleCreateQRWallet = useCallback(async () => {
    await closePopover?.();
    await navigateToCreateQRWallet();
  }, [closePopover, navigateToCreateQRWallet]);

  return (
    <YStack
      p="$5"
      pt="$0"
      gap="$3"
      $gtMd={{
        p: '$3',
      }}
    >
      {gtMd ? (
        <SizableText size="$headingSm">
          {intl.formatMessage({
            id: ETranslations.global_advanced,
          })}
        </SizableText>
      ) : null}
      <SizableText color="$textSubdued">
        {intl.formatMessage({
          id: ETranslations.qr_connection_feature_lack,
        })}
      </SizableText>
      <SizableText color="$textSubdued">
        {intl.formatMessage({
          id: ETranslations.qr_connection_only_for_small_amount_users,
        })}
      </SizableText>
      <SizableText color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.qr_connection_re_add })}
      </SizableText>
      <Button
        testID={OnboardingTestIDs.connectYourDeviceCreateQRWalletBtn}
        mt="$3"
        size="large"
        onPress={handleCreateQRWallet}
      >
        {intl.formatMessage({ id: ETranslations.qr_connection_cta })}
      </Button>
    </YStack>
  );
}

function ConnectYourDevicePage({
  route: routeParams,
}: IPageScreenProps<
  IOnboardingParamListV2,
  EOnboardingPagesV2.ConnectYourDevice
>) {
  const { deviceType: deviceTypeItems, vendor } = routeParams?.params || {};
  const navigation = useAppNavigation();
  const reactNavigation = useNavigation();
  const intl = useIntl();
  const isSupportedQRCode = useMemo(() => {
    return deviceTypeItems.some(supportsHardwareQrWallet);
  }, [deviceTypeItems]);
  const navigateToCreateQRWallet = useCallback(async () => {
    await timerUtils.wait(100);
    navigation.push(EOnboardingPagesV2.ConnectQRCode);
  }, [navigation]);

  // Page-entry event: report once per mount, carrying the initial channel, so
  // USB/Bluetooth tab switches do not inflate the funnel denominator.
  const pageReportedRef = useRef(false);
  useEffect(() => {
    if (pageReportedRef.current) {
      return;
    }
    pageReportedRef.current = true;
    const deviceTypeLabel =
      deviceTypeItems.length > 0
        ? deviceTypeItems.join(',')
        : (vendor ?? 'others');
    defaultLogger.onboarding.page.connectYourDevice(
      deviceTypeLabel,
      CONNECT_DEVICE_FIRST_CHANNEL,
    );
  }, [deviceTypeItems, vendor]);

  useEffect(() => {
    const unsubscribe = reactNavigation.addListener('beforeRemove', () => {
      // Clean up forceTransportType when leaving this page
      void backgroundApiProxy.serviceHardware.clearForceTransportType();
    });

    return unsubscribe;
  }, [reactNavigation]);

  const { beginBurst: beginStageBurst, endBurst: endStageBurst } =
    useDeviceStageBurst();

  const connectDevice = useCallback(
    async (
      item: IConnectYourDeviceItem,
      innerTabValue: EConnectDeviceChannel,
    ) => {
      if (!item.device) {
        return;
      }
      defaultLogger.onboarding.page.connectFoundDevice(
        item.device.deviceType ?? '',
        innerTabValue,
      );
      const connectId = item.device.connectId ?? '';
      let detectedConnectProtocol: HardwareConnectProtocol | undefined;
      let connectedDevice = item.device;
      let checkingDialogOpened = false;
      let stageOutcomeError: unknown;
      let checkingDialogClosed = false;
      const closeCheckingDeviceDialog = () =>
        backgroundApiProxy.serviceHardwareUI.closeHardwareUiStateDialog({
          connectId,
          hardClose: false,
          skipDelayClose: true,
          deviceResetToHome: false,
        });
      try {
        // One hold for the whole preflight, every transport: without it
        // the stage's exit is a race between the SDK's trailing progress
        // ticks and its close event (the capsule could outlive this
        // page), and a hardware failure would have no surface to land on.
        await beginStageBurst({
          connectId,
          deviceType: item.device?.deviceType ?? undefined,
          deviceName: item.device?.name ?? undefined,
          deviceColor: deviceUtils.getDeviceColorFromSearchDevice(item.device),
        });
        // For third-party devices, skip CheckAndUpdate and go directly to FinalizeWalletSetup
        if (
          item.vendor === EHardwareVendor.ledger ||
          item.vendor === EHardwareVendor.trezor
        ) {
          navigation.push(EOnboardingPagesV2.FinalizeWalletSetup, {
            deviceData: {
              ...item,
              vendor: item.vendor,
            },
            isFirmwareVerified: true,
            tabValue: innerTabValue,
          });
          return;
        }

        if (deviceUtils.isBluetoothSearchDevice(item.device)) {
          const hardwareTransportType =
            item.device.commType === 'electron-ble'
              ? EHardwareTransportType.DesktopWebBle
              : EHardwareTransportType.BLE;
          const showCheckingDeviceDialog = () =>
            backgroundApiProxy.serviceHardwareUI.showCheckingDeviceDialog({
              connectId,
              deviceType: item.device?.deviceType ?? undefined,
              deviceName: item.device?.name ?? undefined,
              deviceColor: deviceUtils.getDeviceColorFromSearchDevice(
                item.device,
              ),
            });
          checkingDialogOpened = true;
          // The iOS wait is for the legacy Sheet's mount acknowledgement.
          // With the stage owning the surface no Sheet ever mounts, so the
          // wait can only time out and kill the preflight (OK-59934).
          if (platformEnv.isNativeIOS && isLegacyHardwareUiActive()) {
            await hardwareUiStateDialogLifecycle.openAndWait(
              showCheckingDeviceDialog,
            );
          } else {
            void showCheckingDeviceDialog();
          }
          const features =
            await backgroundApiProxy.serviceHardware.getFeaturesWithoutCache({
              connectId,
              params: {
                forceProtocolDetection: true,
                // 首次定向扫描可能恰好落在设备广播间隔中，允许一次受控
                // 重试；不要恢复 SDK 默认的五次重试，以免 onboarding 久等。
                retryCount: 1,
                timeout: BLE_ONBOARDING_ENSURE_CONNECTED_TIMEOUT_MS,
              },
              hardwareTransportType,
            });
          detectedConnectProtocol =
            features.protocol === 'V1' || features.protocol === 'V2'
              ? features.protocol
              : undefined;
          connectedDevice = {
            ...item.device,
            connectProtocol: detectedConnectProtocol,
          };

          if (platformEnv.isNativeIOS) {
            await hardwareUiStateDialogLifecycle.closeAndWait(
              closeCheckingDeviceDialog,
            );
            checkingDialogClosed = true;
          }
        }
        navigation.push(EOnboardingPagesV2.CheckAndUpdate, {
          deviceData: {
            ...item,
            device: connectedDevice,
          },
          tabValue: innerTabValue,
          connectProtocol: detectedConnectProtocol,
        });
      } catch (error) {
        if (isOneKeyHardwareError(error)) {
          const { code } = error;
          if (
            code === HardwareErrorCode.CallMethodNeedUpgradeFirmware ||
            code === HardwareErrorCode.BlePermissionError ||
            code === HardwareErrorCode.BleLocationError
          ) {
            return;
          }
          // The stage lands hardware failures as its own outcome (失败不
          // 外溢); the toast stays only for what the stage is not
          // carrying.
          stageOutcomeError = error;
          return;
        }
        console.error('connectDevice error:', get(error, 'message', ''));
      } finally {
        // The preflight is over either way — the stage leaves with it,
        // and a hardware failure (a wrong unlock PIN above all) leaves AS
        // its outcome notice rather than a toast.
        void endStageBurst({ error: stageOutcomeError });
        if (!checkingDialogClosed) {
          if (platformEnv.isNativeIOS && checkingDialogOpened) {
            try {
              await hardwareUiStateDialogLifecycle.closeAndWait(
                closeCheckingDeviceDialog,
              );
            } catch (error) {
              console.error(
                'Failed to close onboarding hardware dialog:',
                error,
              );
            }
          } else {
            void closeCheckingDeviceDialog();
          }
        }
      }
    },
    [beginStageBurst, endStageBurst, navigation],
  );

  const onWebDeviceConnected = useCallback(
    (
      deviceData: IWebConnectedDeviceData,
      innerTabValue: EConnectDeviceChannel,
    ) => {
      navigation.push(EOnboardingPagesV2.CheckAndUpdate, {
        deviceData,
        tabValue: innerTabValue,
      });
    },
    [navigation],
  );

  let content = (
    <ConnectDeviceChannels
      deviceTypeItems={deviceTypeItems}
      vendor={vendor}
      connectDevice={connectDevice}
      onWebDeviceConnected={onWebDeviceConnected}
      accessory={
        isSupportedQRCode ? (
          <YStack ml="auto">
            <Popover
              title={intl.formatMessage({
                id: ETranslations.global_advanced,
              })}
              renderTrigger={
                <IconButton
                  testID={OnboardingTestIDs.connectYourDeviceAdvancedMenuBtn}
                  variant="tertiary"
                  icon="DotHorOutline"
                />
              }
              renderContent={
                <QRWalletConnect
                  navigateToCreateQRWallet={navigateToCreateQRWallet}
                />
              }
            />
          </YStack>
        ) : null
      }
    />
  );

  if (vendor === EHardwareVendor.ledger) {
    content = <LedgerConnectionFlow />;
  }
  if (vendor === EHardwareVendor.trezor) {
    content = <TrezorConnectionFlow />;
  }

  return (
    <OnboardingPage
      headerTitle={intl.formatMessage({
        id: ETranslations.onboarding_connect_your_device,
      })}
      scrollable
      alignTop
      narrow
      contentContainerProps={{ gap: '$5' }}
    >
      {content}
    </OnboardingPage>
  );
}

export function ConnectYourDevice({
  route,
  navigation,
}: IPageScreenProps<
  IOnboardingParamListV2,
  EOnboardingPagesV2.ConnectYourDevice
>) {
  return (
    <AccountSelectorProviderMirror
      enabledNum={[0]}
      config={{
        sceneName: EAccountSelectorSceneName.home, // TODO read from router
      }}
    >
      <ConnectYourDevicePage route={route} navigation={navigation} />
    </AccountSelectorProviderMirror>
  );
}
export default ConnectYourDevice;
