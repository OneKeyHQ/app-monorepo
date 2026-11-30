import { useCallback, useEffect, useState } from 'react';
import type { PropsWithChildren, ReactNode } from 'react';

import {
  Button,
  Dialog,
  Divider,
  ESwitchSize,
  Icon,
  Input,
  Page,
  SegmentControl,
  SizableText,
  Switch,
  XStack,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { inspectPro2BleFirmwareBase64 } from '@onekeyhq/kit-bg/src/services/ServiceHardware/pro2BundledBleFirmware';
import type {
  IFindMyDevDeviceAction,
  IFindMyDevDeviceInfo,
  IFindMyDevDeviceSettings,
} from '@onekeyhq/kit-bg/src/services/ServiceHardware/pro2BundledBleFirmware';

import {
  loadPro2BleFirmwareBase64,
  pickPro2BleFirmwareFile,
} from './pro2BleFirmwareAssets';
import {
  PRO2_BLE_FIRMWARE_VARIANTS,
  PRO2_BLE_FIRMWARE_VERSIONS,
} from './pro2BleFirmwareCatalog';

import type { IPro2BleFirmwareVariant } from './pro2BleFirmwareCatalog';

type IFirmwareInstallTarget = {
  key: string;
  title: string;
  description: string;
  loadFirmwareBase64: () => Promise<string>;
};

const MANUAL_FIRMWARE_KEY = 'manual';

const BRIGHTNESS_OPTIONS = [10, 25, 50, 75, 100] as const;

const DEVICE_TOGGLE_SETTINGS: readonly {
  key:
    | 'hapticFeedback'
    | 'animationEnabled'
    | 'tapToWake'
    | 'deviceNameDisplayEnabled'
    | 'randomKeypad'
    | 'usbLockEnabled'
    | 'fidoEnabled'
    | 'airgapMode';
  title: string;
  subtitle?: string;
}[] = [
  { key: 'hapticFeedback', title: 'Haptic feedback' },
  { key: 'animationEnabled', title: 'Animations' },
  { key: 'tapToWake', title: 'Tap to wake' },
  { key: 'deviceNameDisplayEnabled', title: 'Show device name' },
  { key: 'randomKeypad', title: 'Random PIN keypad' },
  { key: 'usbLockEnabled', title: 'USB lock' },
  { key: 'fidoEnabled', title: 'FIDO' },
  {
    key: 'airgapMode',
    title: 'Air-gap mode',
    subtitle: 'Confirm on the device.',
  },
];

const DEVICE_ACTIONS: readonly {
  action: IFindMyDevDeviceAction;
  title: string;
}[] = [
  { action: 'ping', title: 'Ping' },
  { action: 'lock', title: 'Lock screen' },
  { action: 'reboot', title: 'Reboot' },
];

const DEVICE_DURATION_SETTINGS: readonly {
  key: 'autoLockDelayMs' | 'autoShutdownDelayMs';
  title: string;
  options: readonly { label: string; valueMs: number }[];
}[] = [
  {
    key: 'autoLockDelayMs',
    title: 'Auto-lock',
    options: [
      { label: '30s', valueMs: 30_000 },
      { label: '1m', valueMs: 60_000 },
      { label: '2m', valueMs: 120_000 },
      { label: '5m', valueMs: 300_000 },
      { label: '10m', valueMs: 600_000 },
    ],
  },
  {
    key: 'autoShutdownDelayMs',
    title: 'Auto shutdown',
    options: [
      { label: '5m', valueMs: 300_000 },
      { label: '10m', valueMs: 600_000 },
      { label: '30m', valueMs: 1_800_000 },
      { label: '1h', valueMs: 3_600_000 },
    ],
  },
];

type IPro2BleDevice = {
  connectId?: string;
  name?: string;
  localName?: string;
  deviceType?: string;
};

type ISearchDevicesResponse = {
  success?: boolean;
  payload?: IPro2BleDevice[] | { error?: string; message?: string };
};

function isPro2Device(device: IPro2BleDevice) {
  if (device.deviceType === 'pro2') {
    return Boolean(device.connectId);
  }
  const name = `${device.name || ''} ${device.localName || ''}`.toLowerCase();
  return (
    Boolean(device.connectId) &&
    (name.includes('pro 2') || name.includes('pro2'))
  );
}

function deviceTitle(device: IPro2BleDevice) {
  return device.name || device.localName || 'Pro 2';
}

function formatKilobytes(byteLength: number) {
  return `${(byteLength / 1024).toFixed(1)} KB`;
}

function Section({
  title,
  description,
  action,
  children,
}: PropsWithChildren<{
  title: string;
  description?: string;
  action?: ReactNode;
}>) {
  return (
    <YStack gap="$3">
      <XStack alignItems="center" justifyContent="space-between" gap="$3">
        <YStack flex={1} gap="$0.5">
          <SizableText size="$headingMd">{title}</SizableText>
          {description ? (
            <SizableText size="$bodyMd" color="$textSubdued">
              {description}
            </SizableText>
          ) : null}
        </YStack>
        {action}
      </XStack>
      <YStack
        bg="$bgSubdued"
        borderRadius="$4"
        borderCurve="continuous"
        borderWidth={1}
        borderColor="$borderSubdued"
        overflow="hidden"
      >
        {children}
      </YStack>
    </YStack>
  );
}

function Row({
  title,
  subtitle,
  children,
}: PropsWithChildren<{ title: string; subtitle?: string }>) {
  return (
    <XStack px="$4" py="$3" gap="$3" alignItems="center" minHeight={56}>
      <YStack flex={1} gap="$0.5">
        <SizableText size="$bodyLgMedium">{title}</SizableText>
        {subtitle ? (
          <SizableText size="$bodySm" color="$textSubdued">
            {subtitle}
          </SizableText>
        ) : null}
      </YStack>
      {children}
    </XStack>
  );
}

function OptionChips<T extends number>({
  options,
  value,
  disabled,
  onSelect,
  testIDPrefix,
}: {
  options: readonly { label: string; value: T }[];
  value: T | undefined;
  disabled: boolean;
  onSelect: (value: T) => void;
  testIDPrefix: string;
}) {
  return (
    <XStack px="$4" pb="$3" gap="$2" flexWrap="wrap">
      {options.map((option) => (
        <Button
          key={option.value}
          size="small"
          variant={value === option.value ? 'primary' : 'secondary'}
          disabled={disabled}
          onPress={() => onSelect(option.value)}
          testID={`${testIDPrefix}-${option.value}`}
        >
          {option.label}
        </Button>
      ))}
    </XStack>
  );
}

export default function PagePro2BleFirmwareSwitch() {
  const [devices, setDevices] = useState<IPro2BleDevice[]>([]);
  const [selectedConnectId, setSelectedConnectId] = useState('');
  const [status, setStatus] = useState(
    'Tap Scan, then choose your Pro 2. Nothing connects until you pick one.',
  );
  const [busyKey, setBusyKey] = useState<string | undefined>();
  const [deviceSettings, setDeviceSettings] = useState<
    IFindMyDevDeviceSettings | undefined
  >();
  const [deviceInfo, setDeviceInfo] = useState<
    IFindMyDevDeviceInfo | undefined
  >();
  const [labelDraft, setLabelDraft] = useState('');
  const [firmwareVariant, setFirmwareVariant] =
    useState<IPro2BleFirmwareVariant>('debug');
  const { top } = useSafeAreaInsets();

  const scanDevices = useCallback(async () => {
    setBusyKey('scan');
    setStatus('Scanning for Pro 2...');
    try {
      const response =
        (await backgroundApiProxy.serviceHardware.searchDevices()) as ISearchDevicesResponse;
      const payload = Array.isArray(response.payload) ? response.payload : [];
      const pro2Devices = payload.filter(isPro2Device);
      setDevices(pro2Devices);
      // Never pick a device on the user's behalf: selecting one is what makes
      // later calls connect (and pair) over Bluetooth.
      setSelectedConnectId((current) =>
        pro2Devices.some((device) => device.connectId === current)
          ? current
          : '',
      );
      setStatus(
        pro2Devices.length > 0
          ? `Found ${pro2Devices.length} Pro 2 device${
              pro2Devices.length > 1 ? 's' : ''
            }.`
          : 'No Pro 2 found. Turn on Bluetooth and wake the device.',
      );
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : 'Scan failed. Try again.',
      );
    } finally {
      setBusyKey(undefined);
    }
  }, []);

  const installFirmware = useCallback(
    async (target: IFirmwareInstallTarget) => {
      if (!selectedConnectId) {
        setStatus('Select a Pro 2 before installing.');
        return;
      }
      setBusyKey(target.key);
      setStatus(`Loading ${target.title}...`);
      try {
        const firmwareBase64 = await target.loadFirmwareBase64();
        setStatus(
          `Installing ${target.title}. Confirm the update on the device.`,
        );
        await backgroundApiProxy.serviceHardware.installBundledPro2BleFirmware({
          connectId: selectedConnectId,
          firmwareBase64,
        });
        // The device restarts with the new Bluetooth firmware; the info read
        // before the install is stale now.
        setDeviceInfo(undefined);
        setStatus(
          `${target.title} installed. The device restarts; tap Read again after it reconnects.`,
        );
      } catch (error) {
        setStatus(
          error instanceof Error
            ? error.message
            : `${target.title} installation failed.`,
        );
      } finally {
        setBusyKey(undefined);
      }
    },
    [selectedConnectId],
  );

  const confirmInstall = useCallback(
    (target: IFirmwareInstallTarget) => {
      if (busyKey || !selectedConnectId) {
        return;
      }
      Dialog.show({
        icon: 'BluetoothOutline',
        title: `Install ${target.title}?`,
        description: `${target.description}\n\nThis replaces the Pro 2 Bluetooth firmware. Confirm the update on the device and keep it nearby until the installation finishes.`,
        onConfirmText: 'Install',
        onConfirm: () => {
          void installFirmware(target);
        },
      });
    },
    [busyKey, installFirmware, selectedConnectId],
  );

  const pickAndInstallFirmware = useCallback(async () => {
    if (busyKey || !selectedConnectId) {
      return;
    }
    setBusyKey(MANUAL_FIRMWARE_KEY);
    try {
      const picked = await pickPro2BleFirmwareFile();
      if (!picked) {
        setStatus('No file selected.');
        return;
      }
      // Validate before asking for confirmation so a wrong file never reaches
      // the install dialog.
      const info = inspectPro2BleFirmwareBase64(picked.firmwareBase64);
      setStatus(`Selected ${picked.name} (package ${info.version}).`);
      confirmInstall({
        key: MANUAL_FIRMWARE_KEY,
        title: picked.name,
        description: `Package version ${info.version} · ${info.byteLength} bytes`,
        loadFirmwareBase64: () => Promise.resolve(picked.firmwareBase64),
      });
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : 'Cannot read the file.',
      );
    } finally {
      setBusyKey(undefined);
    }
  }, [busyKey, confirmInstall, selectedConnectId]);

  const loadDeviceSettings = useCallback(async (connectId: string) => {
    setBusyKey('read-settings');
    try {
      const { settings, info } =
        await backgroundApiProxy.serviceHardware.getFindMyDevDeviceState({
          connectId,
        });
      setDeviceSettings(settings);
      setDeviceInfo(info);
      setLabelDraft(settings.label ?? '');
      setStatus('Device settings loaded.');
    } catch (error) {
      setDeviceSettings(undefined);
      setDeviceInfo(undefined);
      setStatus(
        error instanceof Error
          ? error.message
          : 'Cannot read the device settings.',
      );
    } finally {
      setBusyKey(undefined);
    }
  }, []);

  useEffect(() => {
    setDeviceSettings(undefined);
    setDeviceInfo(undefined);
  }, [selectedConnectId]);

  const runDeviceAction = useCallback(
    async (action: IFindMyDevDeviceAction, title: string) => {
      if (busyKey || !selectedConnectId) {
        return;
      }
      if (action === 'reboot') {
        const confirmed = await new Promise<boolean>((resolve) => {
          Dialog.show({
            icon: 'RotateClockwiseOutline',
            title: 'Reboot the device?',
            description: 'The Bluetooth connection drops until it restarts.',
            onConfirmText: 'Reboot',
            onConfirm: () => resolve(true),
            onCancel: () => resolve(false),
            onClose: () => resolve(false),
          });
        });
        if (!confirmed) {
          return;
        }
      }
      setBusyKey(`action-${action}`);
      setStatus(`${title}...`);
      try {
        await backgroundApiProxy.serviceHardware.runFindMyDevDeviceAction({
          connectId: selectedConnectId,
          action,
        });
        setStatus(`${title} done.`);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : `${title} failed.`);
      } finally {
        setBusyKey(undefined);
      }
    },
    [busyKey, selectedConnectId],
  );

  const applyDeviceSetting = useCallback(
    async (settings: IFindMyDevDeviceSettings) => {
      if (busyKey || !selectedConnectId) {
        return;
      }
      setBusyKey(`setting-${Object.keys(settings).join('-')}`);
      setStatus('Applying device setting...');
      try {
        await backgroundApiProxy.serviceHardware.applyFindMyDevDeviceSettings({
          connectId: selectedConnectId,
          settings,
        });
        setDeviceSettings((prev) => ({ ...prev, ...settings }));
        setStatus('Device setting applied.');
      } catch (error) {
        setStatus(
          error instanceof Error
            ? error.message
            : 'Cannot apply the device setting.',
        );
      } finally {
        setBusyKey(undefined);
      }
    },
    [busyKey, selectedConnectId],
  );

  const selectedDevice = devices.find(
    (device) => device.connectId === selectedConnectId,
  );
  const noDevice = !selectedConnectId;
  const isBusy = Boolean(busyKey);
  const settingsDisabled = isBusy || noDevice;
  const variantFirmwares = PRO2_BLE_FIRMWARE_VERSIONS.filter(
    (firmware) => firmware.variant === firmwareVariant,
  );
  const variantDetail = PRO2_BLE_FIRMWARE_VARIANTS.find(
    (group) => group.variant === firmwareVariant,
  )?.detail;
  const deviceInfoRows = deviceInfo
    ? [
        { label: 'Serial', value: deviceInfo.serialNo },
        { label: 'Firmware', value: deviceInfo.firmware },
        { label: 'Bluetooth', value: deviceInfo.ble },
        { label: 'Bootloader', value: deviceInfo.bootloader },
      ].filter((item) => item.value)
    : [];
  const deviceHashes = deviceInfo?.hashes ?? [];

  return (
    <Page scrollEnabled>
      <YStack px="$5" pt={top + 16} pb="$10" gap="$6">
        <YStack gap="$3">
          <YStack gap="$1">
            <SizableText size="$heading3xl">Find My test</SizableText>
            <SizableText size="$bodyMd" color="$textSubdued">
              Pro 2 Bluetooth firmware and device settings. No wallet needed.
            </SizableText>
          </YStack>
          <XStack
            gap="$2"
            alignItems="center"
            px="$3"
            py="$2.5"
            borderRadius="$3"
            borderCurve="continuous"
            bg="$bgStrong"
          >
            <Icon
              name={isBusy ? 'LoaderOutline' : 'InfoCircleOutline'}
              size="$4"
              color="$iconSubdued"
            />
            <SizableText flex={1} size="$bodyMd">
              {status}
            </SizableText>
          </XStack>
        </YStack>

        <Section
          title="Device"
          description={
            selectedDevice
              ? `Selected: ${deviceTitle(selectedDevice)}`
              : 'Scan, then tap a device. Nothing connects until you pick one.'
          }
          action={
            <Button
              size="small"
              variant="secondary"
              icon="SearchOutline"
              loading={busyKey === 'scan'}
              disabled={isBusy && busyKey !== 'scan'}
              onPress={() => {
                void scanDevices();
              }}
              testID="pro2-ble-firmware-scan"
            >
              Scan
            </Button>
          }
        >
          {devices.length === 0 ? (
            <YStack px="$4" py="$6" gap="$2" alignItems="center">
              <Icon name="BluetoothOutline" size="$7" color="$iconSubdued" />
              <SizableText size="$bodyMd" color="$textSubdued">
                Wake the Pro 2 and tap Scan
              </SizableText>
            </YStack>
          ) : (
            devices.map((device, index) => {
              const connectId = device.connectId || '';
              const selected = connectId === selectedConnectId;
              return (
                <YStack key={connectId}>
                  {index > 0 ? <Divider /> : null}
                  <XStack
                    px="$4"
                    py="$3"
                    gap="$3"
                    alignItems="center"
                    minHeight={56}
                    bg={selected ? '$bgActive' : undefined}
                    pressStyle={{ bg: '$bgActive' }}
                    onPress={() => {
                      if (!isBusy) {
                        setSelectedConnectId(connectId);
                      }
                    }}
                    testID={`pro2-ble-firmware-device-${connectId}`}
                  >
                    <Icon name="BluetoothOutline" size="$5" color="$icon" />
                    <SizableText flex={1} size="$bodyLgMedium">
                      {deviceTitle(device)}
                    </SizableText>
                    <Icon
                      name={selected ? 'CheckRadioSolid' : 'CheckRadioOutline'}
                      size="$5"
                      color={selected ? '$iconSuccess' : '$iconDisabled'}
                    />
                  </XStack>
                </YStack>
              );
            })
          )}
          {selectedDevice ? (
            <>
              <Divider />
              <Row
                title="Device info"
                subtitle={
                  deviceInfoRows.length > 0
                    ? undefined
                    : 'Read the versions and current settings'
                }
              >
                <Button
                  size="small"
                  variant="secondary"
                  icon="RefreshCcwOutline"
                  loading={busyKey === 'read-settings'}
                  disabled={settingsDisabled}
                  onPress={() => {
                    void loadDeviceSettings(selectedConnectId);
                  }}
                  testID="find-my-load-settings"
                >
                  Read
                </Button>
              </Row>
              {deviceInfoRows.length > 0 ? (
                <YStack px="$4" pb="$3" gap="$1.5">
                  {deviceInfoRows.map((item) => (
                    <XStack key={item.label} justifyContent="space-between">
                      <SizableText size="$bodyMd" color="$textSubdued">
                        {item.label}
                      </SizableText>
                      <SizableText size="$bodyMdMedium">
                        {item.value}
                      </SizableText>
                    </XStack>
                  ))}
                </YStack>
              ) : null}
              {deviceHashes.length > 0 ? (
                <>
                  <Divider />
                  <YStack px="$4" py="$3" gap="$3">
                    <SizableText size="$headingSm">Hashes</SizableText>
                    {deviceHashes.map((item) => (
                      <YStack
                        key={item.key}
                        gap="$1"
                        testID={`find-my-hash-${item.key}`}
                      >
                        <XStack justifyContent="space-between" gap="$2">
                          <SizableText size="$bodyMdMedium">
                            {item.label}
                          </SizableText>
                          {item.version ? (
                            <SizableText size="$bodyMd" color="$textSubdued">
                              {item.version}
                            </SizableText>
                          ) : null}
                        </XStack>
                        {item.hash ? (
                          <SizableText
                            size="$bodySm"
                            fontFamily="$monoRegular"
                            selectable
                          >
                            {item.hash}
                          </SizableText>
                        ) : null}
                        {item.buildId ? (
                          <SizableText
                            size="$bodySm"
                            color="$textSubdued"
                            selectable
                          >
                            {`Build ${item.buildId}`}
                          </SizableText>
                        ) : null}
                      </YStack>
                    ))}
                  </YStack>
                </>
              ) : null}
            </>
          ) : null}
        </Section>

        <Section title="Device actions">
          <XStack px="$4" py="$3" gap="$2" flexWrap="wrap">
            {DEVICE_ACTIONS.map((item) => (
              <Button
                key={item.action}
                size="medium"
                variant="secondary"
                loading={busyKey === `action-${item.action}`}
                disabled={settingsDisabled}
                onPress={() => {
                  void runDeviceAction(item.action, item.title);
                }}
                testID={`find-my-action-${item.action}`}
              >
                {item.title}
              </Button>
            ))}
          </XStack>
        </Section>

        <Section
          title="Bluetooth firmware"
          description="Signed Find My coprocessor packages. Confirm on the device."
        >
          <YStack px="$4" pt="$3" pb="$2" gap="$2">
            <SegmentControl
              fullWidth
              value={firmwareVariant}
              options={PRO2_BLE_FIRMWARE_VARIANTS.map((group) => ({
                label: group.title,
                value: group.variant,
                testID: `pro2-ble-firmware-variant-${group.variant}`,
              }))}
              onChange={(value) => {
                setFirmwareVariant(value as IPro2BleFirmwareVariant);
              }}
            />
            {variantDetail ? (
              <SizableText size="$bodySm" color="$textSubdued">
                {variantDetail}
              </SizableText>
            ) : null}
          </YStack>
          {variantFirmwares.map((firmware) => {
            return (
              <YStack key={firmware.id}>
                <Divider />
                <XStack px="$4" py="$3" gap="$3" alignItems="center">
                  <YStack flex={1} gap="$0.5">
                    <SizableText size="$bodyLgMedium">
                      {`v${firmware.version}`}
                    </SizableText>
                    <SizableText
                      size="$bodySm"
                      color="$textSubdued"
                      numberOfLines={1}
                    >
                      {`${firmware.fileName} · ${formatKilobytes(
                        firmware.byteLength,
                      )}`}
                    </SizableText>
                  </YStack>
                  <Button
                    size="small"
                    variant="primary"
                    loading={busyKey === firmware.id}
                    disabled={settingsDisabled}
                    onPress={() => {
                      confirmInstall({
                        key: firmware.id,
                        title: firmware.title,
                        description: `${firmware.fileName} · ${formatKilobytes(
                          firmware.byteLength,
                        )}`,
                        loadFirmwareBase64: () =>
                          loadPro2BleFirmwareBase64(
                            firmware.id,
                            firmware.title,
                          ),
                      });
                    }}
                    testID={`pro2-ble-firmware-install-${firmware.id}`}
                  >
                    Install
                  </Button>
                </XStack>
              </YStack>
            );
          })}
          <Divider />
          <Row
            title="From file"
            subtitle="A signed Pro 2 coprocessor package (.bin)"
          >
            <Button
              size="small"
              variant="secondary"
              icon="FolderOutline"
              loading={busyKey === MANUAL_FIRMWARE_KEY}
              disabled={settingsDisabled}
              onPress={() => {
                void pickAndInstallFirmware();
              }}
              testID="pro2-ble-firmware-pick-file"
            >
              Choose
            </Button>
          </Row>
        </Section>

        <Section
          title="Device settings"
          description={
            deviceSettings
              ? 'Changes are sent to the device right away.'
              : 'Changes are sent right away. Tap Read in Device to show current values.'
          }
        >
          <YStack px="$4" pt="$3" pb="$1" gap="$2">
            <SizableText size="$bodyLgMedium">Device name</SizableText>
            <XStack gap="$2" alignItems="center">
              <YStack flex={1}>
                <Input
                  size="medium"
                  value={labelDraft}
                  onChangeText={setLabelDraft}
                  placeholder="OneKey Pro 2"
                  testID="find-my-label-input"
                />
              </YStack>
              <Button
                size="medium"
                variant="secondary"
                loading={busyKey === 'setting-label'}
                disabled={
                  settingsDisabled ||
                  !labelDraft.trim() ||
                  labelDraft.trim() === deviceSettings?.label
                }
                onPress={() => {
                  void applyDeviceSetting({ label: labelDraft.trim() });
                }}
                testID="find-my-label-save"
              >
                Save
              </Button>
            </XStack>
          </YStack>
          <Row
            title="Brightness"
            subtitle={
              typeof deviceSettings?.brightness === 'number'
                ? `Current ${deviceSettings.brightness}%`
                : undefined
            }
          />
          <OptionChips
            options={BRIGHTNESS_OPTIONS.map((value) => ({
              label: `${value}%`,
              value,
            }))}
            value={deviceSettings?.brightness}
            disabled={settingsDisabled}
            onSelect={(value) => {
              void applyDeviceSetting({ brightness: value });
            }}
            testIDPrefix="find-my-brightness"
          />
          {DEVICE_DURATION_SETTINGS.map((item) => (
            <YStack key={item.key}>
              <Divider />
              <Row title={item.title} />
              <OptionChips
                options={item.options.map((option) => ({
                  label: option.label,
                  value: option.valueMs,
                }))}
                value={deviceSettings?.[item.key]}
                disabled={settingsDisabled}
                onSelect={(value) => {
                  void applyDeviceSetting({ [item.key]: value });
                }}
                testIDPrefix={`find-my-${item.key}`}
              />
            </YStack>
          ))}
          {DEVICE_TOGGLE_SETTINGS.map((item) => (
            <YStack key={item.key}>
              <Divider />
              <Row title={item.title} subtitle={item.subtitle}>
                <Switch
                  size={ESwitchSize.small}
                  value={Boolean(deviceSettings?.[item.key])}
                  disabled={settingsDisabled}
                  onChange={(enabled) => {
                    void applyDeviceSetting({ [item.key]: enabled });
                  }}
                  testID={`find-my-setting-${item.key}`}
                />
              </Row>
            </YStack>
          ))}
        </Section>
      </YStack>
    </Page>
  );
}
