import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isKnownNonTargetHardwareVendor } from '@onekeyfe/hwk-adapter-core';
import { useIsFocused } from '@react-navigation/core';
import natsort from 'natsort';
import { useIntl } from 'react-intl';

import {
  Button,
  EVideoResizeMode,
  Empty,
  HeightTransition,
  type IVideoSource,
  LottieView,
  SegmentControl,
  SizableText,
  Stack,
  Toast,
  Video,
  XStack,
  YStack,
} from '@onekeyhq/components';
import BluetoothSignalSpreading from '@onekeyhq/kit/assets/animations/bluetooth_signal_spreading.json';
import { usePromptWebDeviceAccess } from '@onekeyhq/kit/src/hooks/usePromptWebDeviceAccess';
import { ThirdPartyDevicePermissionDenied } from '@onekeyhq/shared/src/errors/errors/thirdPartyHardwareErrors';
import { convertDeviceError } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import { isThirdPartyHardwareCancelCode } from '@onekeyhq/shared/src/errors/utils/thirdPartyDeviceErrorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EOnboardingPagesV2 } from '@onekeyhq/shared/src/routes/onboardingv2';
import {
  ThirdPartyWalletAvatarImages,
  getThirdPartyDeviceAvatarImage,
} from '@onekeyhq/shared/src/utils/avatarUtils';
import deviceUtils from '@onekeyhq/shared/src/utils/deviceUtils';
import { EConnectDeviceChannel } from '@onekeyhq/shared/types/connectDevice';
import type { IConnectYourDeviceItem } from '@onekeyhq/shared/types/device';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { ListItem } from '../../../components/ListItem';
import { WalletAvatar } from '../../../components/WalletAvatar';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useThemeVariant } from '../../../hooks/useThemeVariant';
import {
  EBluetoothStatus,
  useDesktopBluetoothStatusPolling,
  useDesktopBluetoothUnavailableState,
} from '../hooks/useDesktopBluetoothStatusPolling';
import {
  getForceTransportType,
  getThirdPartySearchTarget,
  sortDevicesData,
} from '../utils';

import {
  TREZOR_SCAN_MAX_TRY_COUNT,
  TREZOR_SCAN_POLL_INTERVAL_MS,
  getTrezorTabSearchTransportType,
  shouldRequestTrezorWebUsbPermissionBeforeListing,
  shouldShowTrezorScanTimeout,
} from './ConnectionFlowTrezorUtils';
import { ConnectionIndicator } from './ConnectionIndicator';

import type { SearchDevice } from '@onekeyfe/hd-core';

enum EConnectionStatus {
  init = 'init',
  searching = 'searching',
  listing = 'listing',
}

function DevicePlaceholder({ isBle }: { isBle: boolean }) {
  const themeVariant = useThemeVariant();
  const videoSource = useMemo<IVideoSource>(
    () =>
      themeVariant === 'dark'
        ? (require('@onekeyhq/kit/assets/onboarding/Connect-Trezor-D.mp4') as IVideoSource)
        : (require('@onekeyhq/kit/assets/onboarding/Connect-Trezor-L.mp4') as IVideoSource),
    [themeVariant],
  );
  return (
    <Stack
      w="100%"
      h="100%"
      alignItems="center"
      justifyContent="center"
      bg="$bgSubdued"
    >
      {isBle ? (
        <LottieView
          source={BluetoothSignalSpreading}
          width={320}
          height={320}
          autoPlay
          loop
        />
      ) : (
        <Video
          muted
          autoPlay
          w="100%"
          h="100%"
          controls={false}
          playInBackground={false}
          resizeMode={EVideoResizeMode.COVER}
          source={videoSource}
        />
      )}
    </Stack>
  );
}

function getTrezorDeviceTransportLabel(
  device: IConnectYourDeviceItem['device'],
) {
  const raw = (device as { raw?: Record<string, unknown> } | undefined)?.raw;
  const connectionType =
    raw?.connectionType ??
    (device as { connectionType?: unknown } | undefined)?.connectionType;
  if (connectionType === 'usb') return 'USB';
  if (connectionType === 'ble') return 'BLE';
  return undefined;
}

// ---------------------------------------------------------------------------
// Trezor connection flow — mirrors LedgerConnectionFlow with three swaps:
//   1. vendor = EHardwareVendor.trezor (drives serviceHardware scan path)
//   2. promptWebUsbDeviceAccess instead of promptHidDeviceAccess (we use
//      WebUSB; Ledger uses WebHID — both need a click-bound permission
//      gesture before the picker is allowed to open)
//   3. Avatar / image / label = Trezor
// ---------------------------------------------------------------------------

export default function TrezorConnectionFlow() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const isFocused = useIsFocused();
  const { promptWebUsbDeviceAccess } = usePromptWebDeviceAccess();

  const vendor = EHardwareVendor.trezor;
  const deviceLabel = 'Trezor';

  // USB / Bluetooth tabs (desktop gets the second tab), like OneKey.
  const tabOptions = useMemo(
    () =>
      [
        {
          label: platformEnv.isNative
            ? intl.formatMessage({ id: ETranslations.global_bluetooth })
            : 'USB',
          value: EConnectDeviceChannel.usbOrBle,
        },
        platformEnv.isSupportDesktopBle
          ? {
              label: intl.formatMessage({ id: ETranslations.global_bluetooth }),
              value: EConnectDeviceChannel.bluetooth,
            }
          : undefined,
      ].filter(Boolean),
    [intl],
  );
  const [tabValue, setTabValue] = useState(tabOptions[0]?.value);

  const isBle =
    tabValue === EConnectDeviceChannel.bluetooth ||
    (tabValue === EConnectDeviceChannel.usbOrBle && !!platformEnv.isNative);
  const isDesktopBleTab = Boolean(
    platformEnv.isSupportDesktopBle &&
    tabValue === EConnectDeviceChannel.bluetooth,
  );
  const [bluetoothStatus, setBluetoothStatus] = useState<EBluetoothStatus>(
    EBluetoothStatus.checking,
  );
  const { checkBluetoothStatus } = useDesktopBluetoothStatusPolling(
    tabValue,
    setBluetoothStatus,
  );
  const unavailableState = useDesktopBluetoothUnavailableState({
    bluetoothStatus,
    checkBluetoothStatus,
    enabled: isDesktopBleTab,
  });
  const isDesktopBleBlocked =
    isDesktopBleTab && bluetoothStatus !== EBluetoothStatus.enabled;
  const isDesktopBleBlockedRef = useRef(isDesktopBleBlocked);
  isDesktopBleBlockedRef.current = isDesktopBleBlocked;

  const connectionSteps: {
    id: ETranslations;
    values?: Record<string, string>;
  }[] = isBle
    ? [
        { id: ETranslations.trezor_ble_binding_guide_unlock__desc },
        { id: ETranslations.trezor_ble_binding_guide_pair__desc },
      ]
    : [
        // Parameterized key so the step reads "Trezor", not hardcoded "Ledger".
        {
          id: ETranslations.connect_device_to_computer_via_usb,
          values: { deviceLabel },
        },
        { id: ETranslations.trezor_ble_binding_guide_unlock__desc },
      ];

  // --- Device connection state ---
  const [connectStatus, setConnectStatus] = useState(EConnectionStatus.init);
  const [searchedDevices, setSearchedDevices] = useState<SearchDevice[]>([]);
  const [scanTimedOut, setScanTimedOut] = useState(false);
  const [isCheckingDeviceLoading, setIsChecking] = useState(false);
  const searchStateRef = useRef<'start' | 'stop'>('stop');
  const isSearchingRef = useRef(false);
  const scanGenerationRef = useRef(0);
  const didAutoStartRef = useRef(false);
  const prevTabRef = useRef(tabValue);

  const deviceScanner = useMemo(
    () =>
      deviceUtils.getDeviceScanner({
        backgroundApi: backgroundApiProxy,
      }),
    [],
  );

  // --- Scan logic ---
  const scanDevice = useCallback(async () => {
    if (isSearchingRef.current || isDesktopBleBlockedRef.current) {
      return;
    }

    const generation = scanGenerationRef.current;
    const forceTransportType = await getForceTransportType(tabValue);
    // The focus effect can start the same scan while the transport resolves.
    if (
      generation !== scanGenerationRef.current ||
      isSearchingRef.current ||
      isDesktopBleBlockedRef.current
    ) {
      return;
    }

    let pollsCompleted = 0;
    const transportType = getTrezorTabSearchTransportType({
      isSupportDesktopBle: Boolean(platformEnv.isSupportDesktopBle),
      isBle,
      forceTransportType,
    });

    isSearchingRef.current = true;
    setScanTimedOut(false);
    deviceScanner.startDeviceScan(
      (response) => {
        if (generation !== scanGenerationRef.current) {
          return;
        }
        pollsCompleted += 1;
        if (!response.success) {
          const error = convertDeviceError(response.payload, {
            vendor: EHardwareVendor.trezor,
          });
          // A permission failure opens its own dialog; a cancel lands no outcome.
          const isHandledElsewhere =
            error instanceof ThirdPartyDevicePermissionDenied ||
            isThirdPartyHardwareCancelCode(error.code);
          if (!isHandledElsewhere) {
            Toast.error({
              title:
                error.message ||
                intl.formatMessage({
                  id: ETranslations.hardware_third_party_device_scan_error,
                }),
            });
          }
          isSearchingRef.current = false;
          setConnectStatus(EConnectionStatus.init);
          deviceScanner.stopScan();
          return;
        }

        const sortedDevices = response.payload.toSorted((a, b) =>
          natsort({ insensitive: true })(
            a.name || a.connectId || a.deviceId || a.uuid,
            b.name || b.connectId || b.deviceId || b.uuid,
          ),
        );

        setSearchedDevices(sortedDevices);

        if (pollsCompleted >= TREZOR_SCAN_MAX_TRY_COUNT) {
          isSearchingRef.current = false;
          deviceScanner.stopScan();
          setConnectStatus(EConnectionStatus.init);
          setScanTimedOut(
            shouldShowTrezorScanTimeout({
              pollsCompleted,
              deviceCount: sortedDevices.length,
            }),
          );
        }
      },
      (state) => {
        if (generation !== scanGenerationRef.current) {
          return;
        }
        searchStateRef.current = state;
      },
      1,
      TREZOR_SCAN_POLL_INTERVAL_MS,
      TREZOR_SCAN_MAX_TRY_COUNT,
      vendor,
      // waitForAllTransports: don't drop BLE when a USB device is also present.
      {
        resetSession: true,
        transportType,
        waitForAllTransports: true,
        discoveryMethod: 'searchDeviceTargets',
      },
    );
  }, [deviceScanner, vendor, intl, tabValue, isBle]);

  const stopScan = useCallback(() => {
    scanGenerationRef.current += 1;
    isSearchingRef.current = false;
    deviceScanner.stopScan();
  }, [deviceScanner]);

  const ensureStopScan = useCallback(async () => {
    scanGenerationRef.current += 1;
    const generation = scanGenerationRef.current;
    isSearchingRef.current = false;
    try {
      await deviceScanner.stopScanAndWait();
    } catch {
      if (generation === scanGenerationRef.current) deviceScanner.stopScan();
    }
    return generation === scanGenerationRef.current;
  }, [deviceScanner]);

  // --- Device list data ---
  const devicesData = useMemo<IConnectYourDeviceItem[]>(
    () =>
      searchedDevices.map((item: SearchDevice) => {
        const vendorFields = item as SearchDevice & {
          vendorModel?: string;
          vendorModelName?: string;
        };
        const searchTarget = getThirdPartySearchTarget(item);
        return {
          title: item.name,
          src: ThirdPartyWalletAvatarImages.trezor,
          device: item,
          searchTarget,
          avatarImg: getThirdPartyDeviceAvatarImage({
            vendor: EHardwareVendor.trezor,
            vendorModel: vendorFields.vendorModel,
            vendorModelName:
              vendorFields.vendorModelName ||
              (searchTarget?.connectionType === 'usb'
                ? searchTarget.label
                : undefined),
            fallback: 'trezor',
          }),
        };
      }),
    [searchedDevices],
  );

  const sortedDevicesData = useMemo(
    () => sortDevicesData(devicesData, []),
    [devicesData],
  );

  // Each tab shows only its transport; USB keeps unknown-transport rows.
  const visibleDevicesData = useMemo(
    () =>
      sortedDevicesData.filter((data) => {
        const label = getTrezorDeviceTransportLabel(data.device);
        return isBle ? label === 'BLE' : label !== 'BLE';
      }),
    [sortedDevicesData, isBle],
  );

  // --- Device select ---
  const handleDeviceSelect = useCallback(
    async (data: IConnectYourDeviceItem) => {
      if (!data.device || isDesktopBleBlockedRef.current) return;
      await ensureStopScan();
      if (isDesktopBleBlockedRef.current) return;

      navigation.push(EOnboardingPagesV2.FinalizeWalletSetup, {
        deviceData: {
          ...data,
          vendor: EHardwareVendor.trezor,
        },
        isFirmwareVerified: true,
        tabValue,
      });
    },
    [ensureStopScan, navigation, tabValue],
  );

  // --- Listing mode ---
  const listingDevice = useCallback(async () => {
    if (isDesktopBleBlockedRef.current) {
      stopScan();
      setSearchedDevices([]);
      setScanTimedOut(false);
      setConnectStatus(EConnectionStatus.init);
      return;
    }
    setSearchedDevices([]);
    setScanTimedOut(false);
    setConnectStatus(EConnectionStatus.listing);
    await scanDevice();
  }, [scanDevice, stopScan]);

  // --- Start connection ---
  // WebUSB only lists previously authorized devices, so web/extension need
  // a click-bound picker before scan. Desktop keeps scanning after a picker
  // cancel so BLE-only users are not blocked by USB permission.
  const onStartConnection = useCallback(async () => {
    if (isDesktopBleBlockedRef.current) {
      return;
    }
    if (
      shouldRequestTrezorWebUsbPermissionBeforeListing({
        isDesktop: !!platformEnv.isDesktop,
        isExtension: !!platformEnv.isExtension,
        isWeb: !!platformEnv.isWeb,
      })
    ) {
      setIsChecking(true);
      try {
        const selectedDevice = await promptWebUsbDeviceAccess(
          EHardwareVendor.trezor,
        );
        if (
          selectedDevice &&
          isKnownNonTargetHardwareVendor(selectedDevice, 'trezor')
        ) {
          Toast.error({
            title: intl.formatMessage({ id: ETranslations.hardware_not_same }),
          });
          return;
        }
      } catch {
        if (!platformEnv.isDesktop) {
          return;
        }
      } finally {
        setIsChecking(false);
      }
    }
    void listingDevice();
  }, [intl, promptWebUsbDeviceAccess, listingDevice]);

  // --- Focus / unfocus ---
  useEffect(() => {
    if (isDesktopBleTab) {
      return;
    }
    if (isFocused) {
      if (connectStatus === EConnectionStatus.listing) {
        void listingDevice();
      }
    } else {
      stopScan();
    }
  }, [connectStatus, isDesktopBleTab, isFocused, listingDevice, stopScan]);

  // --- Desktop Bluetooth tab gate ---
  // Only scan BLE once both app-level and system-level Bluetooth are enabled.
  useEffect(() => {
    if (!isDesktopBleTab) {
      return;
    }
    if (isFocused && bluetoothStatus === EBluetoothStatus.enabled) {
      void listingDevice();
    } else {
      stopScan();
      setSearchedDevices([]);
      setScanTimedOut(false);
      setConnectStatus(EConnectionStatus.init);
    }
  }, [bluetoothStatus, isDesktopBleTab, isFocused, listingDevice, stopScan]);

  // --- Desktop auto-start ---
  // Desktop auto-scans once on entry (ref-guarded so a timed-out scan reverting
  // to init doesn't auto-restart). Web/ext/native keep click.
  useEffect(() => {
    if (
      !platformEnv.isDesktop ||
      !isFocused ||
      didAutoStartRef.current ||
      isDesktopBleTab
    ) {
      return;
    }
    didAutoStartRef.current = true;
    void listingDevice();
  }, [isDesktopBleTab, isFocused, listingDevice]);

  // --- Tab switch ---
  // Switching tabs restarts discovery for the newly selected transport.
  useEffect(() => {
    if (prevTabRef.current === tabValue) {
      return;
    }
    prevTabRef.current = tabValue;
    void (async () => {
      // A newer tab or the Bluetooth availability effect owns its own list.
      const current = await ensureStopScan();
      if (!current || isDesktopBleTab) return;
      await listingDevice();
    })();
  }, [tabValue, ensureStopScan, isDesktopBleTab, listingDevice]);

  useEffect(
    () => () => {
      stopScan();
    },
    [stopScan],
  );

  return (
    <>
      {tabOptions.length > 1 ? (
        <SegmentControl
          fullWidth
          value={tabValue}
          onChange={(v) => {
            const nextTab = v as EConnectDeviceChannel;
            if (nextTab === tabValue) {
              return;
            }
            if (
              platformEnv.isSupportDesktopBle &&
              nextTab === EConnectDeviceChannel.bluetooth
            ) {
              setBluetoothStatus(EBluetoothStatus.checking);
            }
            setTabValue(nextTab);
          }}
          options={tabOptions}
        />
      ) : null}
      {unavailableState ? (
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
      ) : (
        <ConnectionIndicator>
          <ConnectionIndicator.Card>
            <ConnectionIndicator.Animation>
              <DevicePlaceholder isBle={isBle} />
            </ConnectionIndicator.Animation>
            <ConnectionIndicator.Content gap="$2">
              <ConnectionIndicator.Title>
                {isBle
                  ? intl.formatMessage({
                      id: ETranslations.onboarding_bluetooth_prepare_to_connect,
                    })
                  : intl.formatMessage(
                      {
                        id: ETranslations.connect_device_to_computer_via_usb,
                      },
                      { deviceLabel },
                    )}
              </ConnectionIndicator.Title>
              <YStack gap="$1">
                {connectionSteps.map(({ id, values }, index) => (
                  <SizableText key={id} color="$textSubdued">
                    {`${index + 1}. ${intl.formatMessage({ id }, values)}`}
                  </SizableText>
                ))}
                <SizableText size="$bodySm" color="$textSubdued">
                  {intl.formatMessage({
                    id: isBle
                      ? ETranslations.trezor_ble_binding__desc
                      : ETranslations.trezor_onboarding_unlock_after_power_on__desc,
                  })}
                </SizableText>
              </YStack>
              {connectStatus === EConnectionStatus.init &&
              !isDesktopBleBlocked ? (
                <Button
                  testID="trezor-start-connection"
                  variant="primary"
                  mt="$2"
                  onPress={onStartConnection}
                  loading={isCheckingDeviceLoading}
                  disabled={isCheckingDeviceLoading}
                >
                  {intl.formatMessage({
                    id: ETranslations.global_start_connection,
                  })}
                </Button>
              ) : null}
              {scanTimedOut ? (
                <SizableText size="$bodySm" color="$textSubdued">
                  {intl.formatMessage({
                    id: isBle
                      ? ETranslations.trezor_ble_binding_scan_timeout__msg
                      : ETranslations.trezor_onboarding_scan_timeout__msg,
                  })}
                </SizableText>
              ) : null}
            </ConnectionIndicator.Content>
          </ConnectionIndicator.Card>

          {connectStatus === EConnectionStatus.listing ||
          visibleDevicesData.length > 0 ? (
            <ConnectionIndicator.Footer>
              {connectStatus === EConnectionStatus.listing ? (
                <YStack px="$5">
                  <XStack alignItems="center" justifyContent="space-between">
                    <SizableText color="$textDisabled">
                      {intl.formatMessage({
                        id: isBle
                          ? ETranslations.trezor_ble_binding_searching__desc
                          : ETranslations.onboarding_bluetooth_connect_help_text,
                      })}
                      {isBle ? '' : '...'}
                    </SizableText>
                  </XStack>
                </YStack>
              ) : null}
              <HeightTransition initialHeight={0}>
                {visibleDevicesData.length > 0 ? (
                  <>
                    {visibleDevicesData.map((data) => (
                      <ListItem
                        key={
                          data.searchTarget?.searchTargetId ||
                          data.device?.deviceId ||
                          data.device?.connectId ||
                          'trezor-device'
                        }
                        drillIn
                        onPress={async () => {
                          await handleDeviceSelect(data);
                        }}
                        userSelect="none"
                      >
                        <WalletAvatar
                          wallet={undefined}
                          img={data.avatarImg ?? 'trezor'}
                        />
                        <ListItem.Text primary={data.device?.name} flex={1} />
                      </ListItem>
                    ))}
                  </>
                ) : null}
              </HeightTransition>
            </ConnectionIndicator.Footer>
          ) : null}
        </ConnectionIndicator>
      )}
    </>
  );
}
