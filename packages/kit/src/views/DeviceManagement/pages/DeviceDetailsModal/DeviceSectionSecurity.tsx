import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import {
  useDeviceAtom,
  useDeviceDetailsActions,
  useDeviceMetaStaticAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/deviceDetails';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { getHardwareDeviceColor } from '@onekeyhq/shared/src/utils/hardwareDeviceColors';
import { isProtocolV2ProductType } from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { useDeviceManagerNavigation } from '../../hooks/useDeviceManagerNavigation';
import { DeviceManagementTestIDs } from '../../testIDs';
import { ListItemGroup } from '../ListItemGroup';
import { LIST_ITEM_TITLE_SIZE } from '../listItemGroupLayout';

function DeviceSectionSecurity() {
  const intl = useIntl();
  const [device] = useDeviceAtom();
  const [deviceMetaStatic] = useDeviceMetaStaticAtom();
  const actions = useDeviceDetailsActions();
  const { pushToAuthenticator } = useDeviceManagerNavigation();

  const showAuthenticator = isProtocolV2ProductType(device?.deviceType);
  const isZh = (intl.locale || '').toLowerCase().startsWith('zh');

  const onPressChangePin = useCallback(async () => {
    const walletWithDevice = await actions.getWalletWithDevice();
    if (!walletWithDevice?.wallet) return;
    if (
      !walletWithDevice.device?.connectId &&
      walletWithDevice.device?.vendor !== EHardwareVendor.trezor
    )
      return;
    await backgroundApiProxy.serviceHardware.changePin({
      walletId: walletWithDevice.wallet.id,
      connectId: walletWithDevice.device?.connectId,
      remove: false,
    });
  }, [actions]);

  const onPressAuthenticator = useCallback(async () => {
    const walletWithDevice = await actions.getWalletWithDevice();
    if (!walletWithDevice?.wallet || !walletWithDevice.device?.connectId) {
      return;
    }
    const resolvedType =
      walletWithDevice.device.deviceType || device?.deviceType || 'pro2';
    const resolvedColor = getHardwareDeviceColor({
      deviceType: resolvedType,
      serialNo:
        deviceMetaStatic.serialNo ||
        walletWithDevice.device.uuid ||
        walletWithDevice.device.connectId,
    });
    pushToAuthenticator({
      walletId: walletWithDevice.wallet.id,
      connectId: walletWithDevice.device.connectId,
      deviceName:
        walletWithDevice.wallet.name ||
        walletWithDevice.device.name ||
        'OneKey Pro 2',
      deviceType: resolvedType,
      deviceColor: resolvedColor,
    });
  }, [
    actions,
    device?.deviceType,
    deviceMetaStatic.serialNo,
    pushToAuthenticator,
  ]);

  return (
    <ListItemGroup
      withSeparator
      title={intl.formatMessage({
        id: ETranslations.global_security,
      })}
    >
      <ListItem
        title={intl.formatMessage({
          id: ETranslations.global_change_pin,
        })}
        titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
        drillIn
        onPress={onPressChangePin}
        testID={DeviceManagementTestIDs.changePinItem}
      />
      {showAuthenticator ? (
        <ListItem
          title={isZh ? '身份验证器' : 'Authenticator'}
          titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
          drillIn
          onPress={onPressAuthenticator}
          testID={DeviceManagementTestIDs.authenticatorItem}
        />
      ) : null}
    </ListItemGroup>
  );
}

export default DeviceSectionSecurity;
