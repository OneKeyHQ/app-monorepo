import type { ForwardedRef } from 'react';
import { forwardRef } from 'react';

import { useIntl } from 'react-intl';

import type { IDialogInstance, IDialogShowProps } from '@onekeyhq/components';
import { DialogContainer, SizableText, YStack } from '@onekeyhq/components';
import { HyperlinkText } from '@onekeyhq/kit/src/components/HyperlinkText';
import {
  openBLEPermissionsSettings,
  openBLESettings,
} from '@onekeyhq/shared/src/hardware/blePermissions';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import deviceUtils from '@onekeyhq/shared/src/utils/deviceUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';

import type { IntlShape } from 'react-intl';

async function openBluetoothSettings() {
  if (platformEnv.isDesktop) {
    await globalThis.desktopApiProxy.bluetooth.openBluetoothSettings();
    return;
  }
  await openBLESettings();
}

export const buildBleSettingsDialogProps = (
  intl: IntlShape,
): IDialogShowProps =>
  ({
    icon: 'BluetoothOutline',
    title: intl.formatMessage({
      id: ETranslations.onboarding_enable_bluetooth,
    }),
    description: intl.formatMessage({
      id: ETranslations.onboarding_enable_bluetooth_help_text,
    }),
    onConfirmText: intl.formatMessage({
      id: ETranslations.global_go_to_settings,
    }),
    confirmButtonProps: {
      testID: 'hardware-ui-ble-settings-confirm-btn',
    },
    onConfirm: async ({ close }) => {
      await close?.();
      await openBluetoothSettings();
    },
    showCancelButton: false,
  }) as const;

function OpenBleSettingDialogContainer(
  props: any,
  ref: ForwardedRef<IDialogInstance>,
) {
  const intl = useIntl();

  return (
    <DialogContainer
      ref={ref}
      {...buildBleSettingsDialogProps(intl)}
      {...props} // pass down cloneElement props
    />
  );
}

export const OpenBleSettingsDialog = forwardRef(OpenBleSettingDialogContainer);

export const buildEnableAppBluetoothDialogProps = (
  intl: IntlShape,
): IDialogShowProps =>
  ({
    icon: 'BluetoothOutline',
    title: intl.formatMessage({
      id: ETranslations.bluetooth_disabled,
    }),
    description: intl.formatMessage({
      id: ETranslations.bluetooth_enable_in_app_settings,
    }),
    onConfirmText: intl.formatMessage({
      id: ETranslations.onboarding_enable_bluetooth,
    }),
    confirmButtonProps: {
      testID: 'hardware-ui-enable-app-ble-confirm-btn',
    },
    onConfirm: async ({ close }) => {
      await close?.();
      await backgroundApiProxy.serviceSetting.setEnableDesktopBluetooth(true);
    },
    showCancelButton: false,
  }) as const;

export const buildBleNotifyChangeError = (intl: IntlShape): IDialogShowProps =>
  ({
    icon: 'BluetoothOutline',
    title: intl.formatMessage({
      id: ETranslations.feedback_bluetooth_issue,
    }),
    description: intl.formatMessage({
      id: platformEnv.isNativeIOS
        ? ETranslations.feedback_try_toggling_bluetooth
        : ETranslations.feedback_try_repairing_device_in_settings,
    }),
    onConfirmText: intl.formatMessage({
      id: ETranslations.global_go_to_settings,
    }),
    confirmButtonProps: {
      testID: 'hardware-ui-ble-notify-error-confirm-btn',
    },
    onConfirm: async ({ close }) => {
      await close?.();
      await openBluetoothSettings();
    },
    showCancelButton: false,
  }) as const;

function OpenBleNotifyChangeErrorDialogContainer(
  props: any,
  ref: ForwardedRef<IDialogInstance>,
) {
  const intl = useIntl();

  return (
    <DialogContainer
      ref={ref}
      {...buildBleNotifyChangeError(intl)}
      {...props} // pass down cloneElement props
    />
  );
}

export const OpenBleNotifyChangeErrorDialog = forwardRef(
  OpenBleNotifyChangeErrorDialogContainer,
);

export const buildBlePermissionDialogProps = (
  intl: IntlShape,
): IDialogShowProps =>
  ({
    icon: 'BluetoothOutline',
    title: intl.formatMessage({
      id: ETranslations.onboarding_bluetooth_permission_needed,
    }),
    description: intl.formatMessage({
      id: ETranslations.onboarding_bluetooth_permission_needed_help_text,
    }),
    onConfirmText: intl.formatMessage({
      id: ETranslations.global_go_to_settings,
    }),
    confirmButtonProps: {
      testID: 'hardware-ui-ble-permission-confirm-btn',
    },
    onConfirm: async ({ close }) => {
      await close?.();
      if (platformEnv.isDesktop) {
        await globalThis.desktopApiProxy.bluetooth.openPrivacySettings();
      } else {
        await openBLEPermissionsSettings();
      }
    },
    showCancelButton: false,
  }) as const;

function RequireBlePermissionDialogContainer(
  props: any,
  ref: ForwardedRef<IDialogInstance>,
) {
  const intl = useIntl();

  return (
    <DialogContainer
      ref={ref}
      {...buildBlePermissionDialogProps(intl)}
      {...props} // pass down cloneElement props
    />
  );
}

export const RequireBlePermissionDialog = forwardRef(
  RequireBlePermissionDialogContainer,
);

function WebDeviceAccessDialogContent({
  intl,
  promptWebUsbDeviceAccess,
  connectId,
}: {
  intl: IntlShape;
  promptWebUsbDeviceAccess: () => Promise<void>;
  connectId?: string;
}) {
  const { result: deviceBleName } = usePromiseResult(async () => {
    if (!connectId) {
      return '';
    }
    try {
      const device =
        await backgroundApiProxy.serviceHardware.getDeviceByConnectId({
          connectId,
        });
      return device?.featuresInfo
        ? deviceUtils.buildDeviceBleName({
            features: device.featuresInfo,
          }) || `OneKey ${device?.deviceType || ''}`
        : '';
    } catch (error) {
      console.log('======>: error:  ', error);
      return '';
    }
  }, [connectId]);
  return (
    <YStack gap="$5">
      <YStack gap="$2">
        <SizableText size="$bodyLg" color="$text">
          1.{' '}
          {intl.formatMessage(
            {
              id: ETranslations.device_check_connection,
            },
            {
              bleName: deviceBleName,
            },
          )}
        </SizableText>
        <SizableText size="$bodyLg" color="$text">
          2.{' '}
          {intl.formatMessage({
            id: ETranslations.device_try_reconnecting_usb,
          })}
        </SizableText>
      </YStack>
      <HyperlinkText
        size="$bodyLg"
        translationId={ETranslations.device_reconnect_from_beginning}
        autoExecuteParsedAction={false}
        onAction={() => {
          void promptWebUsbDeviceAccess();
        }}
      />
    </YStack>
  );
}
export const buildWebDeviceAccessDialogProps = ({
  intl,
  promptWebUsbDeviceAccess,
  connectId,
}: {
  intl: IntlShape;
  promptWebUsbDeviceAccess: () => Promise<void>;
  connectId?: string;
}): IDialogShowProps =>
  ({
    icon: 'UsbOutline',
    title: intl.formatMessage({
      id: ETranslations.device_not_connected,
    }),
    renderContent: (
      <WebDeviceAccessDialogContent
        intl={intl}
        promptWebUsbDeviceAccess={promptWebUsbDeviceAccess}
        connectId={connectId}
      />
    ),
    showFooter: false,
  }) as const;
