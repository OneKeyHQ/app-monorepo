import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import {
  useDeviceAtom,
  useDeviceDetailsActions,
} from '@onekeyhq/kit/src/states/jotai/contexts/deviceDetails';
import { isProtocolV2ProductType } from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';

import { useDeviceManagerNavigation } from '../../hooks/useDeviceManagerNavigation';
import { DeviceManagementTestIDs } from '../../testIDs';
import { ListItemGroup } from '../ListItemGroup';
import { LIST_ITEM_TITLE_SIZE } from '../listItemGroupLayout';

export function DeviceSectionAuthenticator() {
  const intl = useIntl();
  const [device] = useDeviceAtom();
  const actions = useDeviceDetailsActions();
  const { pushToAuthenticator } = useDeviceManagerNavigation();

  const supported = isProtocolV2ProductType(device?.deviceType);

  const onPressAuthenticator = useCallback(async () => {
    const walletWithDevice = await actions.getWalletWithDevice();
    if (!walletWithDevice?.wallet || !walletWithDevice.device?.connectId) {
      return;
    }
    pushToAuthenticator({
      walletId: walletWithDevice.wallet.id,
      connectId: walletWithDevice.device.connectId,
      deviceName: walletWithDevice.device.name || 'OneKey Pro 2',
    });
  }, [actions, pushToAuthenticator]);

  if (!supported) {
    return null;
  }

  const isZh = intl.locale.toLowerCase().startsWith('zh');

  return (
    <ListItemGroup withSeparator>
      <ListItem
        title={isZh ? '身份验证器' : 'Authenticator'}
        titleProps={{ size: LIST_ITEM_TITLE_SIZE, color: '$text' }}
        drillIn
        onPress={onPressAuthenticator}
        testID={DeviceManagementTestIDs.authenticatorItem}
      />
    </ListItemGroup>
  );
}
