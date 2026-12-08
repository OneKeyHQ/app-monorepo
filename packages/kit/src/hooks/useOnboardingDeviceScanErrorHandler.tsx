import { useCallback, useRef } from 'react';

import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { EHardwareUiStateAction } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  BleLocationServiceError,
  BridgeTimeoutError,
  BridgeTimeoutErrorForDesktop,
  ConnectTimeoutError,
  DeviceMethodCallTimeout,
  InitIframeLoadFail,
  InitIframeTimeout,
  NeedBluetoothPermissions,
  NeedBluetoothTurnedOn,
} from '@onekeyhq/shared/src/errors';
import { ONEKEY_WEBUSB_DEVICE_ACCESS_ERROR_CODE } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { isHardwareErrorByCode } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { shouldContinueOnboardingDeviceScan } from './onboardingDeviceScanErrorUtils';

import type { IntlShape } from 'react-intl';

function isBluetoothSetupError(error: Error) {
  return (
    error instanceof NeedBluetoothTurnedOn ||
    error instanceof NeedBluetoothPermissions ||
    error instanceof BleLocationServiceError
  );
}

function isConnectionTimeoutError(error: Error) {
  return (
    error instanceof BridgeTimeoutError ||
    error instanceof BridgeTimeoutErrorForDesktop ||
    error instanceof ConnectTimeoutError ||
    error instanceof DeviceMethodCallTimeout
  );
}

function showStoppedScanError(error: Error, intl: IntlShape) {
  if (isHardwareErrorByCode({ error, code: HardwareErrorCode.BlePoweredOff })) {
    appEventBus.emit(EAppEventBusNames.RequestHardwareUIDialog, {
      uiRequestType: EHardwareUiStateAction.BLUETOOTH_PERMISSION,
    });
    return;
  }
  if (
    isHardwareErrorByCode({ error, code: HardwareErrorCode.BleUnsupported })
  ) {
    Toast.error({
      title: intl.formatMessage({
        id: ETranslations.hardware_third_party_transport_not_available,
      }),
    });
    return;
  }
  if (
    isHardwareErrorByCode({
      error,
      code: HardwareErrorCode.BridgeNeedsPermission,
    })
  ) {
    // Linux recovery owns the guide, including cancellation and session deduplication.
    if (!platformEnv.isDesktopLinux) {
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.device_grant_usb_access,
        }),
      });
    }
    return;
  }
  if (
    isHardwareErrorByCode({
      error,
      code: ONEKEY_WEBUSB_DEVICE_ACCESS_ERROR_CODE,
    })
  ) {
    Toast.error({
      title: intl.formatMessage({
        id: ETranslations.global_connection_failed_usb_help_text,
      }),
    });
    return;
  }
  if (isBluetoothSetupError(error)) {
    return;
  }
  if (
    error instanceof InitIframeLoadFail ||
    error instanceof InitIframeTimeout
  ) {
    Toast.error({
      title: intl.formatMessage({ id: ETranslations.global_network_error }),
    });
    return;
  }
  if (isConnectionTimeoutError(error)) {
    Toast.error({
      title: intl.formatMessage({ id: ETranslations.global_connection_failed }),
    });
    return;
  }
  Toast.error({
    title: intl.formatMessage({
      id: ETranslations.device_communication_failed,
    }),
  });
}

export function useOnboardingDeviceScanErrorHandler({
  stopScan,
}: {
  stopScan: () => void;
}) {
  const intl = useIntl();
  const hasShownBluetoothUnavailableToastRef = useRef(false);

  const resetScanError = useCallback(() => {
    hasShownBluetoothUnavailableToastRef.current = false;
  }, []);

  const handleScanError = useCallback(
    (error: Error) => {
      if (shouldContinueOnboardingDeviceScan(error)) {
        if (!hasShownBluetoothUnavailableToastRef.current) {
          hasShownBluetoothUnavailableToastRef.current = true;
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.troubleshooting_desktop_bluetooth_usb_priority,
            }),
          });
        }
        return;
      }

      resetScanError();
      stopScan();
      showStoppedScanError(error, intl);
    },
    [intl, resetScanError, stopScan],
  );

  return { handleScanError, resetScanError };
}
