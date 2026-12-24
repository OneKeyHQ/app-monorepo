import { useCallback, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Select, XStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useStatefulAction } from '@onekeyhq/kit/src/hooks/useStatefulAction';
import {
  resolveDeviceWithCurrentType,
  useDeviceAtom,
  useDeviceAutoLockDelayMsAtom,
  useDeviceAutoShutDownDelayMsAtom,
  useDeviceBrightnessAtom,
  useDeviceDetailsActions,
  useDeviceHapticFeedbackAtom,
  useDeviceLanguageAtom,
  useDeviceMetaStaticAtom,
  useDeviceTypeAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/deviceDetails';
import { useCurrentDeviceTheme } from '@onekeyhq/kit/src/views/AccountManagerStacks/pages/HardwareHomeScreen/hardwareThemeDemo';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import deviceUtils, {
  ESupportSettings,
} from '@onekeyhq/shared/src/utils/deviceUtils';
import { isProtocolV2ProductType } from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';
import thirdPartyDeviceUtils from '@onekeyhq/shared/src/utils/thirdPartyDeviceUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { DeviceManagementTestIDs } from '../../testIDs';
import { ListItemGroup } from '../ListItemGroup';
import {
  LIST_ITEM_GROUP_ITEM_PROPS,
  LIST_ITEM_TITLE_SIZE,
  LIST_ITEM_VALUE_SIZE,
} from '../listItemGroupLayout';

import { DeviceBrightnessSlider } from './DeviceBrightnessSlider';
import { RowSwitch } from './RowSwitch';
import { TREZOR_AUTO_LOCK_OPTIONS } from './utils';

const LOCKED_VALUE = 0;

type IDeviceLanguageOption = {
  label: string;
  code: string;
};

type IDeviceDelayOption = {
  isNever: boolean;
  label: string;
  valueMs: number;
};

function getDurationLabel({
  intl,
  option,
}: {
  intl: ReturnType<typeof useIntl>;
  option: (typeof TREZOR_AUTO_LOCK_OPTIONS)[number];
}) {
  if ('minute' in option) {
    return intl.formatMessage(
      { id: ETranslations.device_details_duration_minutes__title },
      { count: option.minute },
    );
  }
  if ('hour' in option) {
    return intl.formatMessage(
      { id: ETranslations.device_details_duration_hours__title },
      { count: option.hour },
    );
  }
  return intl.formatMessage(
    { id: ETranslations.device_details_duration_days__title },
    { count: option.day },
  );
}

function getDeviceDurationLabel({
  intl,
  isNever,
  valueMs,
}: {
  intl: ReturnType<typeof useIntl>;
  isNever: boolean;
  valueMs: number;
}) {
  if (isNever) {
    return intl.formatMessage({ id: ETranslations.global_never });
  }
  if (valueMs < 60_000) {
    return intl.formatMessage(
      { id: ETranslations.device_details_duration_seconds__title },
      { count: valueMs / 1000 },
    );
  }
  return intl.formatMessage(
    { id: ETranslations.device_details_duration_minutes__title },
    { count: valueMs / 60_000 },
  );
}

function isNumberFeature(features: Record<string, unknown>, field: string) {
  return typeof features[field] === 'number';
}

function isBooleanFeature(features: Record<string, unknown>, field: string) {
  return typeof features[field] === 'boolean';
}

export function LanguageListItem({
  languageOptions,
  disabled,
}: {
  languageOptions: Array<{ label: string; value: string }>;
  disabled?: boolean;
}) {
  const intl = useIntl();
  const actions = useDeviceDetailsActions();

  const [language] = useDeviceLanguageAtom();
  const languageCode = useMemo(
    () =>
      deviceUtils.resolveDeviceLanguageCode({
        language,
        supportedCodes: languageOptions.map((option) => option.value),
      }),
    [language, languageOptions],
  );

  const stateful = useStatefulAction<string>({
    value: languageCode || language || 'en',
    onAction: actions.updateLanguage,
  });

  const { displayLabel } = useMemo(() => {
    const label =
      languageOptions?.find((o) => o.value === stateful.value)?.label ||
      intl.formatMessage({ id: ETranslations.global_unknown });
    return { displayLabel: label };
  }, [stateful.value, languageOptions, intl]);

  return (
    <Select
      offset={{ mainAxis: -4, crossAxis: -10 }}
      items={languageOptions}
      value={stateful.value}
      onChange={stateful.onChange}
      placement="bottom-end"
      title={intl.formatMessage({
        id: ETranslations.global_language,
      })}
      disabled={disabled || stateful.loading}
      testID={DeviceManagementTestIDs.languageSelect}
      sheetProps={{ disableDrag: true }}
      renderTrigger={() => (
        <ListItem
          {...LIST_ITEM_GROUP_ITEM_PROPS}
          title={intl.formatMessage({
            id: ETranslations.global_language,
          })}
          titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
          disabled={disabled || stateful.loading}
        >
          <XStack alignItems="center">
            <ListItem.Text
              primary={displayLabel}
              align="right"
              primaryTextProps={{
                size: LIST_ITEM_VALUE_SIZE,
                color: '$textSubdued',
                userSelect: 'none',
              }}
            />
            <ListItem.DrillIn ml="$0" name="ChevronDownSmallOutline" />
          </XStack>
        </ListItem>
      )}
    />
  );
}

export function AutoLockListItem({
  autoLockOptions,
  disabled,
}: {
  autoLockOptions: Array<{
    isNever?: boolean;
    label: string;
    value: number;
  }>;
  disabled?: boolean;
}) {
  const intl = useIntl();
  const actions = useDeviceDetailsActions();
  const [isOpen, setIsOpen] = useState(false);

  const [autoLockDelayMs] = useDeviceAutoLockDelayMsAtom();
  const stateful = useStatefulAction<number>({
    value: autoLockDelayMs || 0,
    onAction: actions.updateAutoLockDelayMs,
  });

  const { displayLabel } = useMemo(() => {
    const selectedOption = autoLockOptions.find(
      (option) => option.value === stateful.value,
    );
    const never = Boolean(selectedOption?.isNever);
    const locked = stateful.value === LOCKED_VALUE && !never;

    let label = '';
    if (locked) {
      label = intl.formatMessage({ id: ETranslations.global_settings });
    } else if (never) {
      label = intl.formatMessage({ id: ETranslations.global_never });
    } else {
      const option = autoLockOptions?.find((o) => o.value === stateful.value);
      const seconds = new BigNumber(stateful.value).dividedBy(1000).toFixed();
      label = option?.label || `${seconds}s`;
    }

    return { displayLabel: label, isLocked: locked };
  }, [stateful.value, autoLockOptions, intl]);

  const isDisabled = disabled || stateful.loading;
  const handleOpen = useCallback(() => {
    if (!isDisabled && !isOpen) {
      setIsOpen(true);
    }
  }, [isDisabled, isOpen]);

  return (
    <ListItem
      testID={DeviceManagementTestIDs.autoLockSelect}
      {...LIST_ITEM_GROUP_ITEM_PROPS}
      title={intl.formatMessage({
        id: ETranslations.global_auto_lock,
      })}
      titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
      disabled={isDisabled}
      onPress={handleOpen}
    >
      <Select
        testID={`${DeviceManagementTestIDs.autoLockSelect}-control`}
        offset={{ mainAxis: -4, crossAxis: -10 }}
        items={autoLockOptions}
        value={stateful.value}
        open={isOpen}
        onOpenChange={setIsOpen}
        onChange={stateful.onChange}
        placement="bottom-end"
        title={intl.formatMessage({
          id: ETranslations.global_auto_lock,
        })}
        disabled={isDisabled}
        renderTrigger={() => (
          <XStack alignItems="center">
            <ListItem.Text
              primary={displayLabel}
              align="right"
              primaryTextProps={{
                size: LIST_ITEM_VALUE_SIZE,
                color: '$textSubdued',
                userSelect: 'none',
              }}
            />
            <ListItem.DrillIn ml="$0" name="ChevronDownSmallOutline" />
          </XStack>
        )}
      />
    </ListItem>
  );
}

export function AutoShutDownListItem({
  autoShutDownOptions,
  disabled,
}: {
  autoShutDownOptions: Array<{
    isNever?: boolean;
    label: string;
    value: number;
  }>;
  disabled?: boolean;
}) {
  const intl = useIntl();
  const actions = useDeviceDetailsActions();
  const [isOpen, setIsOpen] = useState(false);

  const [autoShutDownDelayMs] = useDeviceAutoShutDownDelayMsAtom();
  const stateful = useStatefulAction<number>({
    value: autoShutDownDelayMs || 0,
    onAction: actions.updateAutoShutDownDelayMs,
  });

  const { displayLabel } = useMemo(() => {
    const selectedOption = autoShutDownOptions.find(
      (option) => option.value === stateful.value,
    );
    const never = Boolean(selectedOption?.isNever);
    const locked = stateful.value === LOCKED_VALUE && !never;

    let label = '';
    if (locked) {
      label = intl.formatMessage({ id: ETranslations.global_settings });
    } else if (never) {
      label = intl.formatMessage({ id: ETranslations.global_never });
    } else {
      const option = autoShutDownOptions?.find(
        (o) => o.value === stateful.value,
      );
      const seconds = new BigNumber(stateful.value).dividedBy(1000).toFixed();
      label = option?.label || `${seconds}s`;
    }

    return { displayLabel: label, isLocked: locked };
  }, [stateful.value, autoShutDownOptions, intl]);

  const isDisabled = disabled || stateful.loading;
  const handleOpen = useCallback(() => {
    if (!isDisabled && !isOpen) {
      setIsOpen(true);
    }
  }, [isDisabled, isOpen]);

  return (
    <ListItem
      testID={DeviceManagementTestIDs.autoShutDownSelect}
      {...LIST_ITEM_GROUP_ITEM_PROPS}
      title={intl.formatMessage({
        id: ETranslations.global_auto_shutdown,
      })}
      titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
      disabled={isDisabled}
      onPress={handleOpen}
    >
      <Select
        testID={`${DeviceManagementTestIDs.autoShutDownSelect}-control`}
        offset={{ mainAxis: -4, crossAxis: -10 }}
        items={autoShutDownOptions}
        value={stateful.value}
        open={isOpen}
        onOpenChange={setIsOpen}
        onChange={stateful.onChange}
        placement="bottom-end"
        title={intl.formatMessage({
          id: ETranslations.global_auto_shutdown,
        })}
        disabled={isDisabled}
        renderTrigger={() => (
          <XStack alignItems="center">
            <ListItem.Text
              primary={displayLabel}
              align="right"
              primaryTextProps={{
                size: LIST_ITEM_VALUE_SIZE,
                color: '$textSubdued',
                userSelect: 'none',
              }}
            />
            <ListItem.DrillIn ml="$0" name="ChevronDownSmallOutline" />
          </XStack>
        )}
      />
    </ListItem>
  );
}

export function HapticFeedbackListItem() {
  const intl = useIntl();
  const actions = useDeviceDetailsActions();
  const [hapticFeedback] = useDeviceHapticFeedbackAtom();
  const onUpdateHapticFeedback = useCallback(
    async (value: boolean) => {
      await actions.updateHapticFeedback(value);
    },
    [actions],
  );

  return (
    <ListItem.StatefulItem
      {...LIST_ITEM_GROUP_ITEM_PROPS}
      title={intl.formatMessage({
        id: ETranslations.global_vibration_haptic,
      })}
      titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
      value={hapticFeedback ?? false}
      onAction={onUpdateHapticFeedback}
    >
      {({ value, disabled, onChange }) => (
        <RowSwitch
          value={value}
          onChange={onChange}
          disabled={disabled}
          testID={DeviceManagementTestIDs.hapticFeedbackSwitch}
        />
      )}
    </ListItem.StatefulItem>
  );
}

function Pro2BrightnessListItem() {
  const actions = useDeviceDetailsActions();
  const [brightness] = useDeviceBrightnessAtom();

  return (
    <DeviceBrightnessSlider
      value={brightness ?? 50}
      onCommit={actions.updateBrightness}
    />
  );
}

type IDeviceDelaySelectOption = {
  isNever?: boolean;
  label: string;
  value: number;
};

type IDeviceGeneralOptions = {
  // The device the lists were built for; see useDeviceGeneralOptions.
  builtFor: string;
  languageOptions: Array<{ label: string; value: string }>;
  autoLockOptions: IDeviceDelaySelectOption[];
  autoShutDownOptions: IDeviceDelaySelectOption[];
  supportsTheme?: boolean;
};

// A list that fails to load hides its row instead of holding the page.
async function settleList<T>(load: () => Promise<T[]>): Promise<T[]> {
  try {
    return await load();
  } catch {
    return [];
  }
}

// The option lists behind the Language, Auto lock and Auto shutdown rows
// come from the hardware SDK, which loads asynchronously. They resolve
// together and carry the device they were built for, so the page can hold
// its sections until the rows are known: General arrives complete instead
// of growing under the reader a frame later.
export function useDeviceGeneralOptions() {
  const intl = useIntl();
  const [deviceType] = useDeviceTypeAtom();
  const [device] = useDeviceAtom();
  const isTrezor = device?.vendor === EHardwareVendor.trezor;
  const settingsProtocol = useMemo(() => {
    const stateProtocol = device?.deviceStateInfo?.protocol;
    if (stateProtocol === 'V1' || stateProtocol === 'V2') {
      return stateProtocol;
    }
    const connectProtocol = device?.connectProtocol;
    if (connectProtocol === 'V1' || connectProtocol === 'V2') {
      return connectProtocol;
    }
    return undefined;
  }, [device?.connectProtocol, device?.deviceStateInfo?.protocol]);
  const builtFor = `${deviceType ?? ''}|${settingsProtocol ?? ''}|${
    isTrezor ? 'trezor' : ''
  }|${device?.id ?? ''}`;

  const { result: options } =
    usePromiseResult<IDeviceGeneralOptions>(async () => {
      const toDelaySelectOption = (
        option: IDeviceDelayOption,
      ): IDeviceDelaySelectOption => ({
        isNever: option.isNever,
        label: getDeviceDurationLabel({
          intl,
          isNever: option.isNever,
          valueMs: option.valueMs,
        }),
        value: option.valueMs,
      });
      const [
        languageOptions,
        autoLockOptions,
        autoShutDownOptions,
        themeConfig,
      ] = await Promise.all([
        settleList(async () => {
          if (isTrezor || !deviceType) return [];
          const list = (await deviceUtils.getLanguageConfig({
            deviceType,
          })) as IDeviceLanguageOption[];
          return list.map((option) => ({
            label: option.label,
            value: option.code,
          }));
        }),
        settleList(async () => {
          if (isTrezor) {
            return TREZOR_AUTO_LOCK_OPTIONS.map((option) => ({
              label: getDurationLabel({ intl, option }),
              value: timerUtils.getTimeDurationMs(option),
            }));
          }
          if (!deviceType || !settingsProtocol) return [];
          const list = (await deviceUtils.getAutoLockOptions({
            deviceType,
            protocol: settingsProtocol,
          })) as IDeviceDelayOption[];
          return list.map(toDelaySelectOption);
        }),
        settleList(async () => {
          if (isTrezor || !deviceType || !settingsProtocol) return [];
          const list = (await deviceUtils.getAutoShutDownOptions({
            deviceType,
            protocol: settingsProtocol,
          })) as IDeviceDelayOption[];
          return list.map(toDelaySelectOption);
        }),
        (async () => {
          if (
            isTrezor ||
            !device?.id ||
            !deviceType ||
            settingsProtocol !== 'V2' ||
            !isProtocolV2ProductType(deviceType)
          ) {
            return undefined;
          }
          try {
            return await backgroundApiProxy.serviceHardware.getDeviceThemeConfig(
              { dbDeviceId: device.id },
            );
          } catch {
            return undefined;
          }
        })(),
      ]);
      return {
        builtFor,
        languageOptions,
        autoLockOptions,
        autoShutDownOptions,
        supportsTheme: Boolean(themeConfig?.supported),
      };
    }, [builtFor, device?.id, deviceType, intl, isTrezor, settingsProtocol]);
  return { options, isCurrent: options?.builtFor === builtFor };
}

function DeviceSectionGeneral({
  options,
  themeDemo,
}: {
  options: IDeviceGeneralOptions;
  themeDemo?: { current: string; title: string; open: () => void };
}) {
  const intl = useIntl();
  const actions = useDeviceDetailsActions();
  const navigation = useAppNavigation();

  const [deviceMeta] = useDeviceMetaStaticAtom();
  const [deviceType] = useDeviceTypeAtom();
  const [device] = useDeviceAtom();
  const realDeviceTheme = useCurrentDeviceTheme(themeDemo ? undefined : device);
  const isTrezor = device?.vendor === EHardwareVendor.trezor;
  const trezorFeatures = useMemo(
    () => (device?.featuresInfo ?? {}) as Record<string, unknown>,
    [device?.featuresInfo],
  );
  const {
    languageOptions,
    autoLockOptions,
    autoShutDownOptions,
    supportsTheme,
  } = options;

  const {
    showLanguage,
    showAutoLock,
    showAutoShutDown,
    showHapticFeedback,
    showBrightness,
    showWallpaper,
    showTheme,
  } = useMemo(() => {
    if (isTrezor) {
      return {
        showLanguage: false,
        showAutoLock:
          isNumberFeature(trezorFeatures, 'auto_lock_delay_ms') &&
          autoLockOptions.length > 0,
        showAutoShutDown: false,
        showHapticFeedback: isBooleanFeature(trezorFeatures, 'haptic_feedback'),
        showBrightness:
          thirdPartyDeviceUtils.isTrezorBrightnessSupportedDevice(device),
        showWallpaper: false,
        showTheme: false,
      };
    }

    if (!deviceType)
      return {
        showLanguage: false,
        showAutoLock: false,
        showAutoShutDown: false,
        showHapticFeedback: false,
        showBrightness: false,
        showWallpaper: false,
        showTheme: false,
      };

    const supportLanguage = deviceUtils.supportSettings({
      deviceType,
      firmwareVersion: deviceMeta.firmwareVersion,
      setting: ESupportSettings.Language,
    });
    const supportAutoLock = deviceUtils.supportSettings({
      deviceType,
      firmwareVersion: deviceMeta.firmwareVersion,
      setting: ESupportSettings.AutoLock,
    });
    const supportAutoShutDown = deviceUtils.supportSettings({
      deviceType,
      firmwareVersion: deviceMeta.firmwareVersion,
      setting: ESupportSettings.AutoShutDown,
    });
    const supportHapticFeedback = deviceUtils.supportSettings({
      deviceType,
      firmwareVersion: deviceMeta.firmwareVersion,
      setting: ESupportSettings.HapticFeedback,
    });
    const supportBrightness = deviceUtils.supportSettings({
      deviceType,
      firmwareVersion: deviceMeta.firmwareVersion,
      setting: ESupportSettings.Brightness,
    });

    return {
      showLanguage:
        supportLanguage && languageOptions && languageOptions.length > 0,
      showAutoLock:
        supportAutoLock && autoLockOptions && autoLockOptions.length > 0,
      showAutoShutDown:
        supportAutoShutDown &&
        autoShutDownOptions &&
        autoShutDownOptions.length > 0,
      showHapticFeedback: supportHapticFeedback,
      showBrightness: supportBrightness,
      showWallpaper: true,
      showTheme:
        !themeDemo &&
        isProtocolV2ProductType(deviceType) &&
        Boolean(supportsTheme),
    };
  }, [
    deviceMeta.firmwareVersion,
    deviceType,
    languageOptions,
    autoLockOptions,
    autoShutDownOptions,
    device,
    isTrezor,
    supportsTheme,
    themeDemo,
    trezorFeatures,
  ]);

  const onPressHomescreen = useCallback(async () => {
    const deviceData = await actions.getWalletWithDevice();
    if (!deviceData?.device) return;
    navigation.pushModal(EModalRoutes.AccountManagerStacks, {
      screen: EAccountManagerStacksRoutes.HardwareHomeScreenModal,
      params: {
        device: resolveDeviceWithCurrentType(deviceData.device, deviceType),
      },
    });
  }, [navigation, actions, deviceType]);

  const onPressTheme = useCallback(async () => {
    const deviceData = await actions.getWalletWithDevice();
    if (!deviceData?.device) return;
    navigation.pushModal(EModalRoutes.AccountManagerStacks, {
      screen: EAccountManagerStacksRoutes.HardwareThemeDemoModal,
      params: {
        device: resolveDeviceWithCurrentType(deviceData.device, deviceType),
      },
    });
  }, [navigation, actions, deviceType]);

  const onPressBrightness = useCallback(async () => {
    await actions.updateBrightness();
  }, [actions]);

  // No items → hide the whole section (incl. the "General" title). e.g. an
  // older Trezor without auto-lock/haptics/brightness features.
  const hasVisibleItem =
    showLanguage ||
    showWallpaper ||
    showTheme ||
    Boolean(themeDemo) ||
    showBrightness ||
    showAutoLock ||
    showAutoShutDown ||
    showHapticFeedback;

  if (!hasVisibleItem) {
    return null;
  }

  const brightnessItem = isProtocolV2ProductType(deviceType) ? (
    <Pro2BrightnessListItem />
  ) : (
    <ListItem
      key="changeBrightness"
      title={intl.formatMessage({
        id: ETranslations.global_brightness,
      })}
      titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
      drillIn
      onPress={onPressBrightness}
      testID={DeviceManagementTestIDs.brightnessItem}
    />
  );

  return (
    <ListItemGroup
      withSeparator
      title={intl.formatMessage({
        id: ETranslations.global_general,
      })}
    >
      {showLanguage ? (
        <LanguageListItem
          languageOptions={languageOptions}
          disabled={Boolean(themeDemo)}
        />
      ) : null}
      {showWallpaper ? (
        <ListItem
          key="addWallpaper"
          title={intl.formatMessage({
            id: deviceMeta.addWallpaperTitleId,
          })}
          titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
          drillIn
          disabled={Boolean(themeDemo)}
          onPress={onPressHomescreen}
          testID={DeviceManagementTestIDs.wallpaperItem}
        />
      ) : null}
      {themeDemo ? (
        <ListItem
          title={themeDemo.title}
          titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
          onPress={themeDemo.open}
          testID="device-theme-demo-entry"
          drillIn
        >
          <ListItem.Text
            primary={themeDemo.current}
            align="right"
            primaryTextProps={{
              size: LIST_ITEM_VALUE_SIZE,
              color: '$textSubdued',
            }}
          />
        </ListItem>
      ) : null}
      {showTheme ? (
        <ListItem
          key="deviceTheme"
          title={intl.locale.startsWith('zh') ? '设备主题' : 'Device theme'}
          titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
          onPress={onPressTheme}
          testID={DeviceManagementTestIDs.themeItem}
          drillIn
        >
          <ListItem.Text
            primary={realDeviceTheme.label}
            align="right"
            primaryTextProps={{
              size: LIST_ITEM_VALUE_SIZE,
              color: '$textSubdued',
            }}
          />
        </ListItem>
      ) : null}
      {showBrightness && !themeDemo ? brightnessItem : null}
      {showAutoLock ? (
        <AutoLockListItem
          autoLockOptions={autoLockOptions}
          disabled={Boolean(themeDemo)}
        />
      ) : null}
      {showAutoShutDown ? (
        <AutoShutDownListItem
          autoShutDownOptions={autoShutDownOptions}
          disabled={Boolean(themeDemo)}
        />
      ) : null}
      {showHapticFeedback && !themeDemo ? <HapticFeedbackListItem /> : null}
    </ListItemGroup>
  );
}

export default DeviceSectionGeneral;
