import { Toast } from '@onekeyhq/components';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

// Centralized messages for "deactivated bot wallet" & "sunset keyless wallet"
// UI feedback. Disabled buttons should still respond to taps with a toast so
// users get feedback instead of a silent dead-click.
// TODO(i18n): replace hardcoded copy once locale entries are added.

export type IBotWalletDisabledScene =
  | 'copyAddress'
  | 'receive'
  | 'export'
  | 'beReceiver'
  | 'addMoney'
  | 'bulkCopy'
  | 'referral';

const SCENE_TITLES: Record<IBotWalletDisabledScene, string> = {
  copyAddress: '该钱包已停用，无法复制地址',
  receive: '该钱包已停用，无法接收资产',
  export: '该钱包已停用，无法导出密钥',
  beReceiver: '该地址属于已停用的 Bot 钱包，无法作为接收地址',
  addMoney: '该钱包已停用，无法充值',
  bulkCopy: '该钱包已停用，无法批量复制地址',
  referral: '该钱包已停用，无法绑定邀请码',
};

const KEYLESS_SUNSET_SCENE_TITLES_ZH: Record<IBotWalletDisabledScene, string> =
  {
    copyAddress: 'Keyless 钱包即将下线，暂不支持复制地址，请尽快转移资产',
    receive: 'Keyless 钱包即将下线，暂不支持接收资产，请尽快转移资产',
    export: 'Keyless 钱包即将下线，不支持导出密钥，请通过转移资产迁出',
    beReceiver: 'Keyless 钱包即将下线，无法作为接收地址',
    addMoney: 'Keyless 钱包即将下线，暂不支持充值买币',
    bulkCopy: 'Keyless 钱包即将下线，暂不支持批量复制地址',
    referral: 'Keyless 钱包即将下线，暂不支持绑定邀请码',
  };

const KEYLESS_SUNSET_SCENE_TITLES_EN: Record<IBotWalletDisabledScene, string> =
  {
    copyAddress:
      'Keyless wallet is being sunset. Copying addresses is disabled.',
    receive: 'Keyless wallet is being sunset and can no longer receive assets.',
    export:
      'Keyless wallet is being sunset. Exporting keys is disabled; please transfer your assets out.',
    beReceiver:
      'Keyless wallet is being sunset and cannot be used as a recipient.',
    addMoney: 'Keyless wallet is being sunset. Adding funds is disabled.',
    bulkCopy:
      'Keyless wallet is being sunset. Bulk copying addresses is disabled.',
    referral:
      'Keyless wallet is being sunset. Binding referral codes is disabled.',
  };

export function getKeylessSunsetDisabledMessage(
  scene: IBotWalletDisabledScene,
) {
  const isChinese = (appLocale.getLocale() || '')
    .toLowerCase()
    .startsWith('zh');
  return isChinese
    ? KEYLESS_SUNSET_SCENE_TITLES_ZH[scene]
    : KEYLESS_SUNSET_SCENE_TITLES_EN[scene];
}

export function showKeylessSunsetDisabledToast(scene: IBotWalletDisabledScene) {
  Toast.error({
    title: getKeylessSunsetDisabledMessage(scene),
  });
}

export function getBotWalletDisabledMessage(
  scene: IBotWalletDisabledScene,
  options?: { isKeylessSunset?: boolean },
) {
  if (options?.isKeylessSunset) {
    return getKeylessSunsetDisabledMessage(scene);
  }
  return SCENE_TITLES[scene];
}

export function showBotWalletDisabledToast(
  scene: IBotWalletDisabledScene,
  options?: { isKeylessSunset?: boolean },
) {
  Toast.error({
    title: getBotWalletDisabledMessage(scene, options),
  });
}
