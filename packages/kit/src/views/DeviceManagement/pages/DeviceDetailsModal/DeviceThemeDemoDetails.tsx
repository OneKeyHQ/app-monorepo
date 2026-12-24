import { useEffect } from 'react';

import { EDeviceType } from '@onekeyfe/hd-shared';
import { useIntl } from 'react-intl';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  emptyMetaState,
  emptyMetaStatic,
  useDeviceMetaStateAtom,
  useDeviceMetaStaticAtom,
  useWalletWithDeviceStateAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/deviceDetails';
import { useCurrentDemoTheme } from '@onekeyhq/kit/src/views/AccountManagerStacks/pages/HardwareHomeScreen/hardwareThemeDemo';
import { useThemeDemoBridge } from '@onekeyhq/kit/src/views/AccountManagerStacks/pages/HardwareHomeScreen/themeDemoBridge';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';

import DeviceBasicInfo from './DeviceBasicInfo';
import { DeviceDetailsPageFrame } from './DeviceDetailsFrame';
import DeviceSectionGeneral from './DeviceSectionGeneral';

const deviceId = 'pro2-theme-demo';

export function DeviceThemeDemoDetails() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { id, label } = useCurrentDemoTheme();
  const [, setWallet] = useWalletWithDeviceStateAtom();
  const [, setStatic] = useDeviceMetaStaticAtom();
  const [, setState] = useDeviceMetaStateAtom();
  const chinese = intl.locale.startsWith('zh');
  useThemeDemoBridge('details', {
    stage: 'idle',
    progress: 0,
    current: id,
    selected: id,
    lang: chinese ? 'zh' : 'en',
    requestId: null,
  });

  useEffect(() => {
    setWallet({
      wallet: {
        id: deviceId,
        name: 'OneKey Pro 2',
        type: 'hw',
        isMocked: true,
        accounts: [],
        nextIds: {},
        walletNo: 1,
        backuped: true,
      },
      device: undefined,
    });
    setStatic({
      ...emptyMetaStatic,
      deviceType: EDeviceType.Pro2,
      bleName: chinese ? '演示设备 · 本地预览' : 'Demo device · Local preview',
    });
    setState({
      ...emptyMetaState,
      language: chinese ? 'zh-CN' : 'en',
      autoLockDelayMs: 300_000,
      isReady: true,
    });
  }, [chinese, setWallet, setStatic, setState]);

  return (
    <DeviceDetailsPageFrame
      showHelpSidebar={false}
      sidebar={null}
      testID="device-details-content"
    >
      <DeviceBasicInfo
        editable={false}
        showFirmwareUpdate={false}
        showFirmwareVersion={false}
        showDeviceVerification={false}
      />
      <DeviceSectionGeneral
        options={{
          builtFor: deviceId,
          languageOptions: [
            {
              label: chinese ? '简体中文' : 'English',
              value: chinese ? 'zh-CN' : 'en',
            },
          ],
          autoLockOptions: [
            {
              label: intl.formatMessage(
                { id: ETranslations.earn_number_minutes },
                { number: 5 },
              ),
              value: 300_000,
            },
          ],
          autoShutDownOptions: [],
        }}
        themeDemo={{
          title: chinese ? '设备主题' : 'Device theme',
          current: label,
          open: () =>
            navigation.pushModal(EModalRoutes.AccountManagerStacks, {
              screen: EAccountManagerStacksRoutes.HardwareThemeDemoModal,
            }),
        }}
      />
    </DeviceDetailsPageFrame>
  );
}
