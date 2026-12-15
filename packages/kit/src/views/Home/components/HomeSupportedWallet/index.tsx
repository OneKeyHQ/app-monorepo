import { EDeviceType } from '@onekeyfe/hd-shared';
import { useIntl } from 'react-intl';

import {
  Empty,
  Stack,
  YStack,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { NEO_DEVICE_TYPE } from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';
import type { IOneKeyDeviceType } from '@onekeyhq/shared/types/device';

type IWalletType = IOneKeyDeviceType | 'watching';

export function HomeSupportedWallet({
  supportedDeviceTypes,
  watchingAccountEnabled,
}: {
  supportedDeviceTypes?: IOneKeyDeviceType[];
  watchingAccountEnabled?: boolean;
}) {
  const intl = useIntl();
  // Center above the native tab bar where it overlays the scene.
  const tabBarHeight = useScrollContentTabBarOffset();
  const wallets: IWalletType[] = [];
  if (supportedDeviceTypes) {
    wallets.push(...supportedDeviceTypes);
  }
  if (watchingAccountEnabled) {
    wallets.push('watching');
  }
  const labels: Record<IWalletType, string> = {
    [EDeviceType.Classic]: 'Classic',
    [EDeviceType.Classic1s]: 'Classic 1S',
    [EDeviceType.ClassicPure]: 'Classic Pure',
    [EDeviceType.Mini]: 'Mini',
    [EDeviceType.Touch]: 'Touch',
    [EDeviceType.Pro]: 'Pro',
    [EDeviceType.Pro2]: 'Pro 2',
    [NEO_DEVICE_TYPE]: 'Neo',
    [EDeviceType.Unknown]: '',
    watching: intl.formatMessage({
      id: ETranslations.faq_watched_account,
    }),
  };
  const items = (wallets || []).map((d) => labels[d]).filter((d) => d);
  return (
    <YStack height="100%">
      <Stack flex={1} justifyContent="center" pb={tabBarHeight}>
        <Empty
          icon="GlobusOutline"
          title={intl.formatMessage(
            { id: ETranslations.selected_network_only_supports_device },
            {
              deviceType: items.join(', '),
            },
          )}
        />
      </Stack>
    </YStack>
  );
}
