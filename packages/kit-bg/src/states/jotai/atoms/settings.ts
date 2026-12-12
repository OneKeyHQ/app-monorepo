import type { ILocaleSymbol } from '@onekeyhq/shared/src/locale';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { EHardwareTransportType, EOnekeyDomain } from '@onekeyhq/shared/types';
import { EAlignPrimaryAccountMode } from '@onekeyhq/shared/types/dappConnection';
import type { ITermsConsentState } from '@onekeyhq/shared/types/setting';
import { swapSlippageAutoValue } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import { ESwapSlippageSegmentKey } from '@onekeyhq/shared/types/swap/types';

import { EAtomNames } from '../atomNames';
import { globalAtom, globalAtomComputedR } from '../utils';

export type IEndpointType = 'prod' | 'test';

export type INewBrowserTabPosition = 'top' | 'bottom';

// don't use deviceUtils.getDefaultHardwareTransportType(), it will cause resource export order conflict
function getDefaultHardwareTransportType(): EHardwareTransportType {
  if (platformEnv.isNative) {
    return EHardwareTransportType.BLE;
  }
  if (platformEnv.isSupportWebUSB) {
    return EHardwareTransportType.WEBUSB;
  }
  return EHardwareTransportType.Bridge;
}

export type ISettingsPersistAtom = {
  theme: 'light' | 'dark' | 'system';
  selectedBrowserTab: ETranslations;
  lastLocale: ILocaleSymbol;
  locale: ILocaleSymbol;
  version: string;
  buildNumber?: string;
  reviewControl?: boolean;
  instanceId: string;
  instanceIdBackup?: {
    v4MigratedInstanceId: string | undefined;
    v5InitializedInstanceId: string | undefined;
  };
  sensitiveEncodeKey: string;
  isBiologyAuthSwitchOn: boolean;
  isBiologyAuthConfigured?: boolean;
  protectCreateTransaction: boolean;
  isProtectCreateTransactionConfigured?: boolean;
  protectCreateOrRemoveWallet: boolean;
  isProtectCreateOrRemoveWalletConfigured?: boolean;
  tokenRiskReminder: boolean;
  transferAllowList: boolean;
  spendDustUTXO: boolean;
  inscriptionProtection: boolean;
  isFirstTimeSwap: boolean;
  isPrivateSendGuideClicked?: boolean;
  swapBatchApproveAndSwap: boolean;

  hardwareConnectSrc: EOnekeyDomain;
  currencyInfo: {
    symbol: string;
    id: string;
  };
  alignPrimaryAccountMode?: EAlignPrimaryAccountMode;
  isCustomNonceEnabled: boolean;
  isCustomTxMessageEnabled: boolean;
  isFloatingIconAlwaysDisplay: boolean;
  isFilterScamHistoryEnabled: boolean;
  isFilterLowValueHistoryEnabled: boolean;
  hardwareTransportType?: EHardwareTransportType;

  hiddenWalletImmediately: boolean;
  showAddHiddenInWalletSidebar?: boolean;
  enableDesktopBluetooth?: boolean;
  enableBTCFreshAddress?: boolean;
  enableMenuBarTray?: boolean;
  enableAutoDownloadAppUpdate?: boolean;
  hapticFeedbackEnabled?: boolean;
  // Split-view layout for tablets / Android foldable devices. Undefined === enabled
  // (default-on for back-compat). Toggling triggers app restart.
  enableSplitView?: boolean;
  newBrowserTabPosition?: INewBrowserTabPosition;
  // Desktop browser tab column expands on hover; undefined means it does.
  browserTabsExpandOnHover?: boolean;
  // Desktop sidebar text under each icon; undefined means shown.
  sidebarShowLabels?: boolean;
  // Pay eligible network fees from Gas Account (sponsored gas) when available;
  // turning this off makes ServiceGas.estimateFee force gasAccountEnabled=false
  // for every caller (Send / Swap / Perps / Earn / dApp ...).
  useGasAccountByDefault?: boolean;
  // KYT receive risk monitoring enabled state, keyed by the Prime user's OneKey ID
  // (onekeyUserId). Synced from the server `kytEnabled` field on prime user info fetch
  // and after the enable API succeeds; a never-seen account defaults to off.
  receiveRiskMonitoringMap?: Record<string, boolean>;
};

export const settingsAtomInitialValue: ISettingsPersistAtom = {
  theme: 'system',
  lastLocale: 'system',
  selectedBrowserTab: ETranslations.global_browser,
  locale: 'system',
  version: process.env.VERSION ?? '1.0.0',
  buildNumber: process.env.BUILD_NUMBER ?? '2022010100',
  instanceId: generateUUID(),
  sensitiveEncodeKey: generateUUID(),
  isBiologyAuthSwitchOn: true,
  protectCreateTransaction: false,
  protectCreateOrRemoveWallet: false,
  tokenRiskReminder: true,
  transferAllowList: false,
  spendDustUTXO: false,
  inscriptionProtection: true,
  isFirstTimeSwap: true,
  isPrivateSendGuideClicked: false,
  swapBatchApproveAndSwap: true,
  hardwareConnectSrc: EOnekeyDomain.ONEKEY_SO,
  currencyInfo: {
    id: 'usd',
    symbol: '$',
  },
  alignPrimaryAccountMode: EAlignPrimaryAccountMode.AlignDappToWallet,
  isCustomNonceEnabled: false,
  isCustomTxMessageEnabled: false,
  isFloatingIconAlwaysDisplay: false,
  isFilterScamHistoryEnabled: true,
  isFilterLowValueHistoryEnabled: true,
  hardwareTransportType: getDefaultHardwareTransportType(),
  hiddenWalletImmediately: true,
  showAddHiddenInWalletSidebar: true,
  enableDesktopBluetooth: true,
  enableBTCFreshAddress: true,
  enableMenuBarTray: true,
  enableAutoDownloadAppUpdate: true,
  hapticFeedbackEnabled: true,
  newBrowserTabPosition: 'bottom',
  useGasAccountByDefault: true,
};
export const { target: settingsPersistAtom, use: useSettingsPersistAtom } =
  globalAtom<ISettingsPersistAtom>({
    persist: true,
    name: EAtomNames.settingsPersistAtom,
    initialValue: settingsAtomInitialValue,
  });

// Theme consumers should ignore updates to unrelated settings.
export const { use: useSettingsThemeAtom } = globalAtomComputedR<
  ISettingsPersistAtom['theme']
>({
  read: (get) => get(settingsPersistAtom.atom()).theme,
});

export type IInscriptionProtectionControlPersistAtom = {
  enabled: boolean;
};

export const { target: inscriptionProtectionControlPersistAtom } =
  globalAtom<IInscriptionProtectionControlPersistAtom>({
    persist: true,
    name: EAtomNames.inscriptionProtectionControlPersistAtom,
    initialValue: {
      enabled: true,
    },
  });

// Kept out of settingsPersistAtom: UI-side setting writes send the whole
// settings object back to the background and could overwrite a consent record
// the background wrote a moment earlier.
export const {
  target: termsConsentPersistAtom,
  use: useTermsConsentPersistAtom,
} = globalAtom<ITermsConsentState>({
  persist: true,
  name: EAtomNames.termsConsentPersistAtom,
  initialValue: {},
});

export type IInscriptionProtectionStateAtom = {
  localEnabled: boolean;
  serverEnabled: boolean;
};

export const { use: useInscriptionProtectionStateAtom } =
  globalAtomComputedR<IInscriptionProtectionStateAtom>({
    read: (get) => ({
      localEnabled: get(settingsPersistAtom.atom()).inscriptionProtection,
      serverEnabled: get(inscriptionProtectionControlPersistAtom.atom())
        .enabled,
    }),
  });

type ISettingsLastActivityPersistAtom = {
  time: number;
};

export const {
  target: settingsLastActivityAtom,
  use: useSettingsLastActivityAtom,
} = globalAtom<ISettingsLastActivityPersistAtom>({
  name: EAtomNames.settingsLastActivityAtom,
  initialValue: {
    time: Date.now(),
  },
});

export type ISettingsAtom = {
  swapToAnotherAccountSwitchOn: boolean;
  swapSlippagePercentageMode: ESwapSlippageSegmentKey;
  swapSlippagePercentageCustomValue: number;
  swapEnableRecipientAddress: boolean;
  // Swap page UI state should reset with the page/session instead of persisting silently.
  swapIncognitoMode: boolean;
};

export const { target: settingsAtom, use: useSettingsAtom } =
  globalAtom<ISettingsAtom>({
    name: EAtomNames.settingsAtom,
    initialValue: {
      swapToAnotherAccountSwitchOn: false,
      swapSlippagePercentageMode: ESwapSlippageSegmentKey.AUTO,
      swapSlippagePercentageCustomValue: swapSlippageAutoValue,
      swapEnableRecipientAddress: false,
      swapIncognitoMode: false,
    },
  });

export type ISettingsValuePersistAtom = {
  hideValue: boolean;
};

export const {
  target: settingsValuePersistAtom,
  use: useSettingsValuePersistAtom,
} = globalAtom<ISettingsValuePersistAtom>({
  persist: true,
  name: EAtomNames.settingsValuePersistAtom,
  initialValue: {
    hideValue: false,
  },
});

export type ISettingsTronRentalPersistAtom = {
  preventDisableTronRental: boolean;
};

export const {
  target: settingsTronRentalPersistAtom,
  use: useSettingsTronRentalPersistAtom,
} = globalAtom<ISettingsTronRentalPersistAtom>({
  persist: true,
  name: EAtomNames.settingsTronRentalPersistAtom,
  initialValue: {
    preventDisableTronRental: false,
  },
});

export type ISettingsFiatPaySiteWhitelistPersistAtom = {
  fiatPaySiteWhitelist: string[];
};

export const {
  target: settingsFiatPaySiteWhitelistPersistAtom,
  use: useSettingsFiatPaySiteWhitelistPersistAtom,
} = globalAtom<ISettingsFiatPaySiteWhitelistPersistAtom>({
  persist: true,
  name: EAtomNames.settingsFiatPaySiteWhitelistPersistAtom,
  initialValue: {
    fiatPaySiteWhitelist: [],
  },
});

// extract high frequency refresh data to another atom
