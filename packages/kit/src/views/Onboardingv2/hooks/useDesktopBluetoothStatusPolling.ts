import { useCallback, useEffect, useMemo } from 'react';

import { useIsFocused } from '@react-navigation/core';

import { EThirdPartyDevicePermissionDeniedReason } from '@onekeyhq/shared/src/errors/errors/thirdPartyHardwareErrors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EConnectDeviceChannel } from '@onekeyhq/shared/types/connectDevice';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

export enum EBluetoothStatus {
  checking = 'checking',
  enabled = 'enabled',
  disabledInSystem = 'disabledInSystem',
  disabledInApp = 'disabledInApp',
  noSystemPermission = 'noSystemPermission',
}

export function useDesktopBluetoothStatusPolling(
  tab: EConnectDeviceChannel,
  onChange: (status: EBluetoothStatus) => void,
) {
  const active =
    useIsFocused() &&
    platformEnv.isSupportDesktopBle &&
    tab === EConnectDeviceChannel.bluetooth;
  const onAvailabilityChanged = useCallback(
    (reason: EThirdPartyDevicePermissionDeniedReason | null) => {
      if (reason === null) onChange(EBluetoothStatus.enabled);
      else if (
        reason ===
        EThirdPartyDevicePermissionDeniedReason.bluetoothDisabledInApp
      )
        onChange(EBluetoothStatus.disabledInApp);
      else if (
        reason === EThirdPartyDevicePermissionDeniedReason.permissionDenied
      )
        onChange(EBluetoothStatus.noSystemPermission);
      else onChange(EBluetoothStatus.disabledInSystem);
    },
    [onChange],
  );
  const checkBluetoothStatus = useCallback(async () => {
    if (!active) return;
    const reason =
      await backgroundApiProxy.serviceSetting.getDesktopBluetoothAvailability();
    onAvailabilityChanged(reason);
  }, [active, onAvailabilityChanged]);

  useEffect(() => {
    if (!active) return;
    let subscribed = true;
    let eventSeq = 0;
    const handleAvailabilityEvent = (
      reason: EThirdPartyDevicePermissionDeniedReason | null,
    ) => {
      eventSeq += 1;
      const seq = eventSeq;
      if (reason !== null) {
        onAvailabilityChanged(reason);
        return;
      }
      void (async () => {
        try {
          await backgroundApiProxy.serviceSetting.setDesktopBluetoothAtom({
            isRequestedPermission: true,
          });
        } catch {
          // Do not block Bluetooth discovery recovery if atom persistence fails.
        }
        if (subscribed && seq === eventSeq) {
          onAvailabilityChanged(null);
        }
      })();
    };
    appEventBus.on(
      EAppEventBusNames.DesktopBluetoothAvailabilityChanged,
      handleAvailabilityEvent,
    );
    void backgroundApiProxy.serviceSetting
      .getDesktopBluetoothAvailability()
      .then((reason) => {
        if (subscribed && eventSeq === 0) onAvailabilityChanged(reason);
      });
    return () => {
      subscribed = false;
      appEventBus.off(
        EAppEventBusNames.DesktopBluetoothAvailabilityChanged,
        handleAvailabilityEvent,
      );
    };
  }, [active, onAvailabilityChanged]);

  return { checkBluetoothStatus };
}

export type IDesktopBluetoothUnavailableState = {
  title: ETranslations;
  description: ETranslations;
  action: ETranslations;
  onPress: () => unknown;
};

export function useDesktopBluetoothUnavailableState({
  bluetoothStatus,
  checkBluetoothStatus,
  enabled = true,
}: {
  bluetoothStatus: EBluetoothStatus;
  checkBluetoothStatus: () => unknown;
  enabled?: boolean;
}): IDesktopBluetoothUnavailableState | undefined {
  const handleOpenPrivacySettings = useCallback(() => {
    void globalThis.desktopApiProxy.bluetooth.openPrivacySettings();
  }, []);

  const handleAppEnableDesktopBluetooth = useCallback(async () => {
    await backgroundApiProxy.serviceSetting.setEnableDesktopBluetooth(true);
    void checkBluetoothStatus();
  }, [checkBluetoothStatus]);

  const handleOpenBleSettings = useCallback(() => {
    void globalThis.desktopApiProxy.bluetooth.openBluetoothSettings();
  }, []);

  return useMemo(() => {
    if (!enabled) {
      return undefined;
    }
    switch (bluetoothStatus) {
      case EBluetoothStatus.disabledInApp:
        return {
          title: ETranslations.bluetooth_disabled,
          description: ETranslations.bluetooth_enable_in_app_settings,
          action: ETranslations.onboarding_enable_bluetooth,
          onPress: handleAppEnableDesktopBluetooth,
        };
      case EBluetoothStatus.noSystemPermission:
        return {
          title: ETranslations.onboarding_bluetooth_permission_needed,
          description: ETranslations.bluetooth_permission_prompt,
          action: ETranslations.global_go_to_settings,
          onPress: handleOpenPrivacySettings,
        };
      case EBluetoothStatus.disabledInSystem:
        return {
          title: ETranslations.bluetooth_disabled,
          description: ETranslations.bluetooth_enable_in_system_settings,
          action: ETranslations.onboarding_enable_bluetooth,
          onPress: handleOpenBleSettings,
        };
      default:
        return undefined;
    }
  }, [
    bluetoothStatus,
    enabled,
    handleAppEnableDesktopBluetooth,
    handleOpenBleSettings,
    handleOpenPrivacySettings,
  ]);
}
