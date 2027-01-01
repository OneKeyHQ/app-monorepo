/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, waitFor } from '@testing-library/react';
// oxlint-disable-next-line no-restricted-imports -- Test creates isolated Jotai atoms for store fixtures.
import { atom, getDefaultStore } from 'jotai';

import type {
  ILocalWalletAccountState,
  ILocalWalletAccountSupport,
} from '@onekeyhq/kit-bg/src/vaults/localWallet/types';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import ReceiveToken from './ReceiveToken';

type IMockRouteParams = Record<string, unknown>;
type IMockAccountChangeEvent = {
  networkId: string;
  accountIds: string[];
};
type IMockAppEventHandler = (event?: IMockAccountChangeEvent) => void;

let mockRouteParams: IMockRouteParams = {};
const mockScanAtom = atom<{ pausedNetworkIds: string[] }>({
  pausedNetworkIds: [],
});
const mockStartForegroundBoost = jest.fn<
  Promise<void>,
  [{ networkId: string; accountId: string; trigger: string }]
>();
const mockPush = jest.fn();
const mockPushModal = jest.fn();
const mockVerifyHWAccountAddresses = jest.fn<Promise<string[]>, [unknown]>();
const mockCopyAddress = jest.fn<void, [unknown]>();
const mockGetLocalWalletAccountAddresses = jest.fn<
  Promise<{ privateAddress?: string } | undefined>,
  [unknown]
>();
const mockGetLocalWalletAccountState = jest.fn<
  Promise<ILocalWalletAccountState>,
  [unknown]
>(async () => ({ enabled: true, paused: false }));
type IMockEnableDialog = {
  title?: string;
  renderContent?: ReactNode;
  onClose?: (extra?: { flag?: string }) => void;
  onConfirm?: (params: { preventClose: () => void }) => void | Promise<void>;
};
const mockConfirm = jest.fn<void, [{ onConfirm: () => void }]>();
const mockDialogShow = jest.fn<void, [IMockEnableDialog]>();
const mockGetLocalWalletAccountSupport = jest.fn<
  Promise<ILocalWalletAccountSupport>,
  [unknown]
>(async () => 'supported');
const mockEnableLocalWalletAccount = jest.fn<Promise<void>, [unknown]>(
  async () => undefined,
);
const mockAssertLocalWalletAccountAdmission = jest.fn<Promise<void>, [unknown]>(
  async () => undefined,
);
const mockGetLocalWalletTwinBirthday = jest.fn<
  Promise<{ birthdayHeight: number } | undefined>,
  [unknown]
>(async () => undefined);
let mockReceivePreferences = {
  addressForms: {} as Record<string, 'public' | 'private'>,
};
const mockShowReceived = jest.fn<void, [unknown]>();
const mockReceivePageShown = jest.fn<void, [unknown]>();
const mockReceiveSwitchNetwork = jest.fn<void, [unknown]>();
const mockToastError = jest.fn<void, [unknown]>();
const mockFindAggregateGroup = jest.fn<Promise<unknown>, [unknown]>(
  async () => undefined,
);
const mockGetVaultSettings = jest.fn<
  Promise<{ mergeDeriveAssetsEnabled: boolean }>,
  [unknown]
>(async () => ({ mergeDeriveAssetsEnabled: false }));
const mockAppEventBusOn = jest.fn<void, [string, IMockAppEventHandler]>();
const mockAddressTypeSelectorProps = jest.fn<
  void,
  [
    {
      networkId?: string;
      onSelect?: (value: unknown) => Promise<void>;
      renderSelectorTrigger?: ReactNode;
      whenCollapsed?: string;
      disableSelector?: boolean;
    },
  ]
>();
type IMockCollapseState = {
  isReady: boolean;
  collapsed: boolean;
  isAddressTypeHidden: boolean;
};
const NOT_COLLAPSED_STATE: IMockCollapseState = {
  isReady: true,
  collapsed: false,
  isAddressTypeHidden: false,
};
const mockCanDeriveTypesCollapse = jest.fn<boolean, [unknown]>(() => false);
const mockUseDeriveTypesCollapseState = jest.fn<
  IMockCollapseState,
  [Record<string, unknown>]
>(() => NOT_COLLAPSED_STATE);
// One identity across calls, as the page keeps it in state: the test intl
// object is new on every render, which re-runs the account lookup.
const mockDefaultDeriveResp = {
  deriveType: 'default',
  deriveInfo: { label: 'Default' },
};
const mockGetAccountsByIndexedAccounts = jest.fn<
  Promise<{ accounts: unknown[] }>,
  [unknown]
>(async () => ({ accounts: [] }));
const mockGetNetworkAccountsWithDeriveTypes = jest.fn<
  Promise<{ networkAccounts: unknown[] }>,
  [unknown]
>(async () => ({ networkAccounts: [] }));
const mockFetchWalletBanner = jest.fn<
  Promise<unknown[]>,
  [{ accountId?: string }]
>(async () => []);
const mockHandleBannerOnPress = jest.fn<void, [unknown]>();

const NETWORKS: Record<string, { id: string; name: string; logoURI: string }> =
  {
    'evm--1': { id: 'evm--1', name: 'Ethereum', logoURI: '' },
    'evm--8453': { id: 'evm--8453', name: 'Base', logoURI: '' },
    'tron--0x2b6653dc': { id: 'tron--0x2b6653dc', name: 'Tron', logoURI: '' },
    'btc--0': { id: 'btc--0', name: 'Bitcoin', logoURI: '' },
    'zec--0': { id: 'zec--0', name: 'Zcash', logoURI: '' },
    'xmr--0': { id: 'xmr--0', name: 'Monero', logoURI: '' },
  };

type IMockAccount = {
  id: string;
  address: string;
  impl?: string;
  indexedAccountId?: string;
  addressDetail: { receiveAddressPath: string };
};

const ACCOUNTS: Record<string, IMockAccount> = {
  'hw-1--zec': {
    id: 'hw-1--zec',
    address: 't1Transparent',
    indexedAccountId: 'hw-1--0',
    addressDetail: { receiveAddressPath: "m/44'/133'/0'/0/0" },
  },
  'hd-1--zec': {
    id: 'hd-1--zec',
    address: 't1HdTransparent',
    indexedAccountId: 'hd-1--0',
    addressDetail: { receiveAddressPath: "m/44'/133'/0'/0/0" },
  },
  'hd-1--xmr': {
    id: 'hd-1--xmr',
    address: 'xmrAccountAddress',
    indexedAccountId: 'hd-1--0',
    addressDetail: { receiveAddressPath: "m/44'/128'/0'" },
  },
  'hw-1--evm1': {
    id: 'hw-1--evm1',
    address: '0xaaa',
    indexedAccountId: 'hw-1--0',
    addressDetail: { receiveAddressPath: "m/44'/60'/0'/0/0" },
  },
  'hw-1--base': {
    id: 'hw-1--base',
    address: '0xbbb',
    indexedAccountId: 'hw-1--0',
    addressDetail: { receiveAddressPath: "m/44'/60'/0'/0/0" },
  },
  'hd-1--evm1': {
    id: 'hd-1--evm1',
    address: '0xaaa',
    indexedAccountId: 'hd-1--0',
    addressDetail: { receiveAddressPath: "m/44'/60'/0'/0/0" },
  },
  'hd-1--base': {
    id: 'hd-1--base',
    address: '0xbbb',
    indexedAccountId: 'hd-1--0',
    addressDetail: { receiveAddressPath: "m/44'/60'/0'/0/0" },
  },
  'hd-1--btc-taproot': {
    id: 'hd-1--btc-taproot',
    address: 'bc1ptaproot',
    indexedAccountId: 'hd-1--0',
    addressDetail: { receiveAddressPath: "m/86'/0'/0'/0/0" },
  },
  // An imported private key: one account, usable on every EVM network.
  'imported--60--0xabc': {
    id: 'imported--60--0xabc',
    address: '0xabc',
    impl: 'evm',
    addressDetail: { receiveAddressPath: '' },
  },
};

jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('react-intl', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useIntl: () => ({
      locale: 'en',
      formatMessage: (
        { id }: { id: string },
        values?: Record<string, unknown>,
      ) => (values ? `${id}:${JSON.stringify(values)}` : id),
    }),
    FormattedMessage: ({ id }: { id: string }) =>
      React.createElement('span', null, id),
  };
});

jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));

jest.mock('react-native-image-colors', () => ({
  getColors: jest.fn(async () => ({ platform: 'web', vibrant: '#000000' })),
}));

jest.mock('use-debounce', () => ({
  useDebouncedCallback: (fn: (...args: unknown[]) => unknown) => fn,
  useThrottledCallback: (fn: (...args: unknown[]) => unknown) => fn,
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = ({
    children,
    onPress,
    testID,
    disabled,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
    disabled?: boolean;
  }) =>
    React.createElement(
      'div',
      {
        'data-testid': testID,
        onClick: disabled ? undefined : onPress,
      },
      children,
    );
  const Text = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => React.createElement('span', { 'data-testid': testID }, children);
  const Footer = ({
    children,
    onConfirm,
    onCancel,
    cancelButtonProps,
    confirmButtonProps,
  }: {
    children?: ReactNode;
    onConfirm?: () => void;
    onCancel?: () => void;
    cancelButtonProps?: { testID?: string };
    confirmButtonProps?: { testID?: string; disabled?: boolean };
  }) =>
    React.createElement(
      'div',
      null,
      onCancel
        ? React.createElement('button', {
            'data-testid': cancelButtonProps?.testID,
            onClick: onCancel,
          })
        : null,
      onConfirm
        ? React.createElement('button', {
            'data-testid': confirmButtonProps?.testID,
            disabled: confirmButtonProps?.disabled,
            onClick: onConfirm,
          })
        : null,
      children,
    );
  return {
    Button: Box,
    Dialog: {
      confirm: (params: { onConfirm: () => void }) => mockConfirm(params),
      show: (params: IMockEnableDialog) => mockDialogShow(params),
    },
    Empty: () => React.createElement('span', { 'data-testid': 'empty' }),
    Icon: ({ name }: { name: string }) =>
      React.createElement('span', { 'data-testid': `icon-${name}` }),
    IconButton: ({ testID }: { testID?: string }) =>
      React.createElement('button', { 'data-testid': testID }),
    Image: () => null,
    Page: Object.assign(Box, { Header: () => null, Body: Box, Footer }),
    Select: ({
      testID,
      value,
      items,
      onChange,
      disabled,
      renderTrigger,
    }: {
      testID?: string;
      value: string;
      items: { label: string; value: string; disabled?: boolean }[];
      onChange: (value: string) => void;
      disabled?: boolean;
      renderTrigger: (props: { onPress: () => void }) => ReactNode;
    }) =>
      React.createElement(
        'div',
        null,
        renderTrigger({ onPress: () => undefined }),
        React.createElement(
          'select',
          {
            'data-testid': testID,
            value,
            disabled,
            onChange: (event: { target: { value: string } }) =>
              onChange(event.target.value),
          },
          items.map((item) =>
            React.createElement(
              'option',
              { key: item.value, value: item.value, disabled: item.disabled },
              item.label,
            ),
          ),
        ),
      ),
    SizableText: Text,
    Skeleton: () => React.createElement('span', { 'data-testid': 'skeleton' }),
    Stack: Box,
    Toast: {
      error: (params: unknown) => mockToastError(params),
      success: jest.fn(),
    },
    XStack: Box,
    YStack: Box,
    useSafeAreaInsets: () => ({ bottom: 0 }),
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EHardwareUiStateAction: { REQUEST_BUTTON: 'REQUEST_BUTTON' },
  EThirdPartyHardwareUiAction: { confirmOnDevice: 'confirmOnDevice' },
  useHardwareUiStateAtom: () => [undefined],
  useThirdPartyHardwareUiStateAtom: () => [undefined],
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/receivePreferences', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useReceivePreferencesPersistAtom: () => {
      const [value, setValue] = React.useState(mockReceivePreferences);
      const update = React.useCallback(
        (
          fn: (
            previous: typeof mockReceivePreferences,
          ) => typeof mockReceivePreferences,
        ) => {
          mockReceivePreferences = fn(mockReceivePreferences);
          setValue(mockReceivePreferences);
        },
        [],
      );
      return [value, update];
    },
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/privacyChain', () => ({
  privacyChainAtom: { atom: () => mockScanAtom },
}));
jest.mock('../components/ReceivePrivacyStatus', () => ({
  ReceivePrivacySyncStatus: () => null,
}));
jest.mock('../../AssetDetails/pages/TokenDetails/PrivacyEnableContent', () => ({
  PrivacyEnableContent: () => null,
  createPrivacyEnableForm: () => ({
    current: { mode: 'date', date: new Date(2026, 6, 28) },
  }),
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    CloseHardwareUiStateDialogManually: 'CloseHardwareUiStateDialogManually',
    BtcFreshAddressUpdated: 'BtcFreshAddressUpdated',
    LocalWalletAccountsChanged: 'LocalWalletAccountsChanged',
  },
  appEventBus: {
    on: (name: string, handler: IMockAppEventHandler) =>
      mockAppEventBusOn(name, handler),
    off: jest.fn(),
    emit: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: new Proxy({}, { get: (_target, key: string) => key }),
  ETranslationsMock: jest.requireActual<
    typeof import('@onekeyhq/shared/src/locale/enum/translationsMock')
  >('@onekeyhq/shared/src/locale/enum/translationsMock').ETranslationsMock,
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    transaction: {
      receive: {
        showReceived: (params: unknown) => mockShowReceived(params),
        receivePageShown: (params: unknown) => mockReceivePageShown(params),
        receiveSwitchNetwork: (params: unknown) =>
          mockReceiveSwitchNetwork(params),
      },
    },
  },
}));

jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  showIntercom: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

jest.mock('@onekeyhq/shared/src/routes', () => ({
  EModalReceiveRoutes: {
    ReceiveSelectAggregateToken: 'ReceiveSelectAggregateToken',
    ReceiveSelectNetwork: 'ReceiveSelectNetwork',
    ReceiveHistory: 'ReceiveHistory',
    ExchangeOpenRedirect: 'ExchangeOpenRedirect',
  },
  EModalRoutes: { ReceiveModal: 'ReceiveModal', SettingModal: 'SettingModal' },
  EModalSettingRoutes: { SettingPrivacyNetwork: 'SettingPrivacyNetwork' },
}));

jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: {
    isQrWallet: ({ walletId }: { walletId: string }) =>
      walletId.startsWith('qr-'),
    isHwWallet: ({ walletId }: { walletId: string }) =>
      walletId.startsWith('hw-'),
    isOthersWallet: ({ walletId }: { walletId: string }) =>
      walletId.startsWith('imported'),
    isAccountCompatibleWithNetwork: ({
      account,
      networkId,
    }: {
      account: { impl?: string };
      networkId: string;
    }) => networkId.startsWith(`${account.impl ?? ''}--`),
    getWalletIdFromAccountId: ({ accountId }: { accountId: string }) =>
      accountId.split('--')[0],
  },
}));

jest.mock('@onekeyhq/shared/src/utils/debug/debugUtils', () => ({
  useDebugComponentRemountLog: () => undefined,
}));

jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: {
    isBTCNetwork: (networkId?: string) => networkId === 'btc--0',
    isLightningNetworkByNetworkId: () => false,
  },
}));

jest.mock('@onekeyhq/shared/src/utils/receiveArrivalTimeUtils', () => ({
  getReceiveArrivalTimeText: () => '~1 min',
}));

jest.mock('@onekeyhq/shared/src/utils/receiveNetworkStandardUtils', () => ({
  getReceiveNetworkDisplayName: ({ networkName }: { networkName?: string }) =>
    networkName ?? '',
}));

jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: { getTimeDurationMs: () => 1000 },
}));

jest.mock('@onekeyhq/shared/types/device', () => ({
  EConfirmOnDeviceType: { EveryItem: 'EveryItem' },
  EHardwareVendor: jest.requireActual<
    typeof import('@onekeyhq/shared/types/device')
  >('@onekeyhq/shared/types/device').EHardwareVendor,
}));

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceToken: {
      findAggregateGroupByNetworkAndAddress: (params: unknown) =>
        mockFindAggregateGroup(params),
    },
    serviceNetwork: {
      getReceiveArrivalConfig: jest.fn(async () => undefined),
      getVaultSettings: (params: unknown) => mockGetVaultSettings(params),
      getNetwork: jest.fn(
        async ({ networkId }: { networkId: string }) => NETWORKS[networkId],
      ),
      getGlobalDeriveTypeOfNetwork: jest.fn(async () => 'default'),
      getDeriveTypeByTemplate: jest.fn(async () => mockDefaultDeriveResp),
    },
    serviceAccount: {
      verifyHWAccountAddresses: (params: unknown) =>
        mockVerifyHWAccountAddresses(params),
      getAccountsByIndexedAccounts: (params: unknown) =>
        mockGetAccountsByIndexedAccounts(params),
      getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes: (
        params: unknown,
      ) => mockGetNetworkAccountsWithDeriveTypes(params),
    },
    serviceWalletBanner: {
      fetchWalletBanner: (params: { accountId?: string }) =>
        mockFetchWalletBanner(params),
    },
    serviceFreshAddress: {
      syncBTCFreshAddressByAccountId: jest.fn(),
    },
    servicePrivacyChain: {
      startForegroundBoost: (params: {
        networkId: string;
        accountId: string;
        trigger: string;
      }) => mockStartForegroundBoost(params),
      getLocalWalletAccountSupport: (params: unknown) =>
        mockGetLocalWalletAccountSupport(params),
      enableLocalWalletAccount: (params: unknown) =>
        mockEnableLocalWalletAccount(params),
      assertLocalWalletAccountAdmission: (params: unknown) =>
        mockAssertLocalWalletAccountAdmission(params),
      getLocalWalletTwinBirthday: (params: unknown) =>
        mockGetLocalWalletTwinBirthday(params),
      getLocalWalletAccountAddresses: (params: unknown) =>
        mockGetLocalWalletAccountAddresses(params),
      getLocalWalletAccountState: (params: unknown) =>
        mockGetLocalWalletAccountState(params),
    },
  },
}));

jest.mock(
  '../../../components/AddressTypeSelector/AddressTypeSelector',
  () => ({
    __esModule: true,
    default: (props: {
      networkId?: string;
      onSelect?: (value: unknown) => Promise<void>;
    }) => {
      mockAddressTypeSelectorProps(props);
      return null;
    },
  }),
);

jest.mock('../../../components/ListItem', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    ListItem: (props: {
      testID: string;
      title: string;
      icon: string;
      drillIn: boolean;
      disabled: boolean;
      onPress: () => void;
      nativePressableStyle?: { flexShrink: number };
      minHeight: string;
    }) =>
      React.createElement(
        'button',
        {
          'data-testid': props.testID,
          disabled: props.disabled,
          onClick: props.onPress,
          'data-icon': props.icon,
          'data-arrow': props.drillIn,
          'data-height': props.minHeight,
          'data-shrink': props.nativePressableStyle?.flexShrink,
        },
        props.title,
      ),
  };
});
jest.mock('../../../components/HighlightAddress', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    HighlightAddress: ({ address }: { address: string }) =>
      React.createElement('span', { 'data-testid': 'address' }, address),
  };
});

jest.mock('../../../components/HyperlinkText', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    // Stands in for the <url> chunk of the real component: a press hands
    // the link to onAction and, with autoExecuteParsedAction off, opens
    // nothing itself. The press does not reach the card either (Tamagui
    // stops propagation on web, the Text claims the responder on native).
    FormatHyperlinkText: ({
      children,
      autoExecuteParsedAction = true,
      onAction,
    }: {
      children?: string;
      autoExecuteParsedAction?: boolean;
      onAction?: (url: string) => void;
    }) =>
      React.createElement(
        'span',
        {
          'data-testid': 'receive-banner-link',
          'data-auto-execute': String(autoExecuteParsedAction),
          onClick: (event: { stopPropagation: () => void }) => {
            event.stopPropagation();
            onAction?.('https://help.onekey.so/articles/12620219');
          },
        },
        children,
      ),
  };
});

jest.mock('../../../components/NetworkAvatar', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    NetworkAvatar: () => null,
    NetworkAvatarBase: ({ networkName }: { networkName?: string }) =>
      React.createElement(
        'span',
        { 'data-testid': 'receive-card-network-avatar' },
        networkName,
      ),
  };
});

// Synchronous stand-in keyed by the ids the page asks for: the page must
// not rely on the hook's previous result after a switch, so a lookup for
// unknown ids returns nothing (the way a pending fetch would).
jest.mock('../../../hooks/useAccountData', () => {
  // Stable identities, as the real hook keeps its result in state: a fresh
  // object per render would re-trigger the page's apply effect forever.
  const vaultSettings = { mergeDeriveAssetsEnabled: false };
  // A page opened on Bitcoin itself (not switched to) reads it from here.
  const bitcoinVaultSettings = { mergeDeriveAssetsEnabled: true };
  const privacyVaultSettings: Record<
    string,
    {
      mergeDeriveAssetsEnabled: boolean;
      localWallet: {
        addressForms: { publicLabel?: string; privateLabel: string };
        accountSetup: {
          requiresBirthday: boolean;
          earliestBirthday: { height: number; timestamp: number };
        };
      };
    }
  > = {
    'zec--0': {
      mergeDeriveAssetsEnabled: false,
      localWallet: {
        accountSetup: {
          requiresBirthday: true,
          earliestBirthday: {
            height: 3_428_143,
            timestamp: Date.UTC(2026, 6, 28),
          },
        },
        addressForms: {
          publicLabel: 'transparent_address',
          privateLabel: 'private_address',
        },
      },
    },
    'xmr--0': {
      mergeDeriveAssetsEnabled: false,
      localWallet: {
        accountSetup: {
          requiresBirthday: true,
          earliestBirthday: { height: 1, timestamp: Date.UTC(2014, 3, 18) },
        },
        addressForms: { privateLabel: 'private_address' },
      },
    },
  };
  const deriveInfo = { label: 'Default' };
  const wallets: Record<
    string,
    { id: string; type: string; associatedDeviceInfo?: { vendor: string } }
  > = {
    'hw-manual': {
      id: 'hw-manual',
      type: 'hw',
      associatedDeviceInfo: { vendor: 'keystone' },
    },
  };
  const run = () => undefined;
  return {
    useAccountData: ({
      accountId,
      networkId,
      walletId,
    }: {
      accountId?: string;
      networkId?: string;
      walletId?: string;
    }) => {
      const account = accountId ? ACCOUNTS[accountId] : undefined;
      if (walletId && !wallets[walletId]) {
        wallets[walletId] = { id: walletId, type: walletId.split('-')[0] };
      }
      return {
        account,
        network: networkId ? NETWORKS[networkId] : undefined,
        wallet: walletId ? wallets[walletId] : undefined,
        vaultSettings:
          privacyVaultSettings[networkId ?? ''] ??
          (networkId === 'btc--0' ? bitcoinVaultSettings : vaultSettings),
        deriveType: account ? 'default' : undefined,
        deriveInfo: account ? deriveInfo : undefined,
        addressType: undefined,
        run,
        isLoading: false,
      };
    },
  };
});

jest.mock('../../../hooks/useDeriveTypesCollapseState', () => ({
  canDeriveTypesCollapse: (params: unknown) =>
    mockCanDeriveTypesCollapse(params),
  useDeriveTypesCollapseState: (params: Record<string, unknown>) =>
    mockUseDeriveTypesCollapseState(params),
}));

jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: mockPush, pushModal: mockPushModal, pop: jest.fn() }),
}));

jest.mock('../../../hooks/useCopyAccountAddress', () => ({
  useCopyAddressWithDeriveType: () => mockCopyAddress,
}));

jest.mock('../../../hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (
      fn: () => Promise<unknown>,
      deps: unknown[],
      options?: { initResult?: unknown },
    ) => {
      const [result, setResult] = React.useState<unknown>(options?.initResult);
      const fnRef = React.useRef(fn);
      fnRef.current = fn;
      const run = React.useCallback(async () => {
        setResult(await fnRef.current());
      }, []);
      React.useEffect(() => {
        let cancelled = false;
        void fn().then((value) => {
          if (!cancelled) setResult(value);
        });
        return () => {
          cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return { result, isLoading: false, run };
    },
  };
});

jest.mock('../../../hooks/useWalletBanner', () => ({
  useWalletBanner: () => ({
    handleBannerOnPress: (item: unknown) => mockHandleBannerOnPress(item),
  }),
}));

jest.mock(
  '../../AssetDetails/pages/TokenDetails/LocalWalletRepairControls',
  () => ({
    readEnableBirthday: () => ({ birthdayTimestamp: Date.UTC(2026, 6, 28) }),
    getBirthdayInputError: () => 'global_select_date',
  }),
);

jest.mock('../components/ReceiveCard', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Cell = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => React.createElement('div', { 'data-testid': testID }, children);
  return {
    ReceiveCard: ({
      headerLeft,
      headerRight,
      children,
      testID,
    }: {
      headerLeft?: ReactNode;
      headerRight?: ReactNode;
      children?: ReactNode;
      testID?: string;
    }) =>
      React.createElement(
        'div',
        { 'data-testid': testID ?? 'receive-card' },
        headerLeft,
        headerRight,
        children,
      ),
    ReceiveCardCell: Cell,
  };
});

jest.mock('../components/ReceiveQRCode', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    ReceiveQRCode: ({ value }: { value: string }) =>
      React.createElement('span', { 'data-testid': 'qr-value' }, value),
  };
});

// The heading and the share image expose the title logo they were handed;
// how each draws it is its own business.
jest.mock('../components/ReceiveShare', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    ShareImageGenerator: ({
      data,
    }: {
      data: { address: string; titleLogo?: { uri: string; symbol: string } };
    }) =>
      React.createElement('span', {
        'data-testid': 'share-image',
        'data-icon': data.titleLogo?.uri,
        'data-symbol': data.titleLogo?.symbol,
        'data-address': data.address,
      }),
    showReceiveShareDialog: jest.fn(),
  };
});

jest.mock('../components/ReceiveTitle', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    ReceiveTitle: ({
      title,
      logo,
      testID,
    }: {
      title: string;
      logo?: { uri: string; symbol: string };
      testID?: string;
    }) =>
      React.createElement(
        'span',
        {
          'data-testid': testID,
          'data-icon': logo?.uri,
          'data-symbol': logo?.symbol,
        },
        title,
      ),
  };
});

// The title logo reaches the heading and the share image as one value, so
// the two can never disagree.
function expectTitleLogo(
  getByTestId: (id: string) => HTMLElement,
  logo: { uri: string; symbol: string } | null,
) {
  for (const testID of ['receive-page-heading', 'share-image']) {
    const element = getByTestId(testID);
    expect(element.getAttribute('data-icon')).toBe(logo?.uri ?? null);
    expect(element.getAttribute('data-symbol')).toBe(logo?.symbol ?? null);
  }
}

function member(
  networkId: string,
  extra: Partial<IAccountToken> = {},
): IAccountToken {
  return {
    $key: `aggregate_USDT_${networkId}`,
    networkId,
    name: 'Tether',
    symbol: 'USDT',
    commonSymbol: 'USDT',
    address: '0xusdt',
    decimals: 6,
    isNative: false,
    ...extra,
  };
}

const AGGREGATE_USDT: IAccountToken = {
  $key: 'aggregate_USDT_',
  isAggregateToken: true,
  commonSymbol: 'USDT',
  name: 'Tether',
  symbol: 'USDT',
  networkId: '',
  address: 'aggregate_USDT_',
  decimals: 0,
  isNative: false,
};

function buildParams(walletPrefix: 'hw' | 'hd', extra: IMockRouteParams = {}) {
  return {
    networkId: 'evm--1',
    accountId: `${walletPrefix}-1--evm1`,
    walletId: `${walletPrefix}-1`,
    indexedAccountId: `${walletPrefix}-1--0`,
    token: member('evm--1', { accountId: `${walletPrefix}-1--evm1` }),
    switchEntry: 'token',
    source: 'tokenDetails',
    aggregateToken: AGGREGATE_USDT,
    aggregateSubTokenList: [
      member('evm--1', { accountId: `${walletPrefix}-1--evm1` }),
    ],
    allAggregateTokenList: [
      member('evm--1'),
      member('evm--8453'),
      member('tron--0x2b6653dc'),
    ],
    ...extra,
  };
}

async function openSelectorAndSelect(
  getByTestId: ReturnType<typeof render>['getByTestId'],
  selected: IAccountToken,
) {
  fireEvent.click(getByTestId('receive-card-network-trigger'));
  // The picker is a modal stacked over this one, not a page in this stack.
  expect(mockPushModal).toHaveBeenCalledWith('ReceiveModal', {
    screen: 'ReceiveSelectAggregateToken',
    params: expect.objectContaining({
      indexedAccountId: expect.any(String),
      closeAfterSelect: true,
      enableNetworkAfterSelect: true,
    }),
  });
  const { params } = mockPushModal.mock.calls[
    mockPushModal.mock.calls.length - 1
  ][1] as {
    params: {
      onSelect: (
        token: IAccountToken,
        context?: { network?: unknown },
      ) => Promise<void>;
    };
  };
  await act(async () => {
    await params.onSelect(selected, {
      network: NETWORKS[selected.networkId ?? ''],
    });
  });
}

describe('ReceiveToken network switch', () => {
  beforeEach(() => {
    getDefaultStore().set(mockScanAtom, { pausedNetworkIds: [] });
    mockStartForegroundBoost.mockReset();
    mockStartForegroundBoost.mockImplementation(async ({ networkId }) => {
      getDefaultStore().set(mockScanAtom, ({ pausedNetworkIds }) => ({
        pausedNetworkIds: pausedNetworkIds.filter((id) => id !== networkId),
      }));
    });
    mockReceivePreferences = { addressForms: {} };
    mockDialogShow.mockReset();
    mockConfirm.mockReset();
    mockGetLocalWalletAccountSupport.mockReset();
    mockGetLocalWalletAccountSupport.mockResolvedValue('supported');
    mockEnableLocalWalletAccount.mockReset();
    mockEnableLocalWalletAccount.mockResolvedValue(undefined);
    mockAssertLocalWalletAccountAdmission.mockReset();
    mockAssertLocalWalletAccountAdmission.mockResolvedValue(undefined);
    mockGetLocalWalletTwinBirthday.mockReset();
    mockGetLocalWalletTwinBirthday.mockResolvedValue(undefined);
    mockPush.mockReset();
    mockPushModal.mockReset();
    mockVerifyHWAccountAddresses.mockReset();
    mockCopyAddress.mockReset();
    mockGetLocalWalletAccountAddresses.mockReset();
    mockGetLocalWalletAccountAddresses.mockResolvedValue({
      privateAddress: 'u1Private',
    });
    mockGetLocalWalletAccountState.mockReset();
    mockGetLocalWalletAccountState.mockResolvedValue({
      enabled: true,
      paused: false,
    });
    mockShowReceived.mockReset();
    mockReceivePageShown.mockReset();
    mockReceiveSwitchNetwork.mockReset();
    mockToastError.mockReset();
    mockFindAggregateGroup.mockReset();
    mockFindAggregateGroup.mockResolvedValue(undefined);
    mockFetchWalletBanner.mockReset();
    mockFetchWalletBanner.mockResolvedValue([]);
    mockHandleBannerOnPress.mockReset();
    mockGetVaultSettings.mockReset();
    mockGetVaultSettings.mockResolvedValue({ mergeDeriveAssetsEnabled: false });
    mockAppEventBusOn.mockReset();
    mockAddressTypeSelectorProps.mockReset();
    mockGetAccountsByIndexedAccounts.mockReset();
    mockGetAccountsByIndexedAccounts.mockResolvedValue({ accounts: [] });
    mockGetNetworkAccountsWithDeriveTypes.mockReset();
    mockGetNetworkAccountsWithDeriveTypes.mockResolvedValue({
      networkAccounts: [],
    });
  });

  it('uses the ordinary network address despite a private receive preference', async () => {
    mockRouteParams = buildParams('hd', { localWalletAddressForm: 'private' });
    const { getByTestId } = render(<ReceiveToken />);

    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xaaa'),
    );
  });

  const zcashHardwareParams = {
    networkId: 'zec--0',
    accountId: 'hw-1--zec',
    walletId: 'hw-1',
    indexedAccountId: 'hw-1--0',
  };
  const expectAddressForm = async (
    getByTestId: (id: string) => HTMLElement,
    form: 'public' | 'private',
  ) =>
    waitFor(() =>
      expect(
        (
          getByTestId(
            'receive-local-wallet-address-form-select',
          ) as HTMLSelectElement
        ).value,
      ).toBe(form),
    );
  // The type selector is available before the private address. Wait for the
  // verification action to become ready before starting the device round-trip.
  const pressVerifyOnDevice = async (
    getByTestId: (id: string) => HTMLElement,
  ) => {
    await waitFor(() => {
      expect(
        (getByTestId('receive-verify-on-device-button') as HTMLButtonElement)
          .disabled,
      ).toBe(false);
    });
    fireEvent.click(getByTestId('receive-verify-on-device-button'));
    await waitFor(() =>
      expect(mockVerifyHWAccountAddresses).toHaveBeenCalled(),
    );
  };

  it.each([
    ['receive', undefined],
    ['copy address', 'copyAddress'],
  ])(
    'opens Zcash on the private form from a private tab %s entry and verifies it',
    async (_entry, source) => {
      mockRouteParams = {
        ...zcashHardwareParams,
        localWalletAddressForm: 'private',
        source,
      };
      mockVerifyHWAccountAddresses.mockResolvedValueOnce(['u1Private']);
      const { getByTestId, queryByTestId } = render(<ReceiveToken />);
      await expectAddressForm(getByTestId, 'private');
      expect(queryByTestId('qr-value')).toBeNull();
      await pressVerifyOnDevice(getByTestId);
      await waitFor(() =>
        expect(mockVerifyHWAccountAddresses).toHaveBeenCalledWith(
          expect.objectContaining({
            expectedAddress: 'u1Private',
            localWalletAddressForm: 'private',
          }),
        ),
      );
      await waitFor(() =>
        expect(getByTestId('qr-value').textContent).toBe('u1Private'),
      );
      expect(queryByTestId('receive-history-button')).toBeNull();
      expect(mockVerifyHWAccountAddresses).toHaveBeenCalledTimes(1);
    },
  );

  // Not scanning: no private address is handed out, so there is nothing to
  // verify until privacy is on.
  it('disables verifying the private form while privacy is off', async () => {
    mockRouteParams = {
      ...zcashHardwareParams,
      localWalletAddressForm: 'private',
    };
    mockGetLocalWalletAccountAddresses.mockResolvedValue({});
    mockGetLocalWalletAccountState.mockResolvedValue({
      enabled: false,
      paused: false,
    });
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('receive-open-privacy-settings')).toBeTruthy(),
    );
    const button = getByTestId(
      'receive-verify-on-device-button',
    ) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(mockVerifyHWAccountAddresses).not.toHaveBeenCalled();
  });

  it.each([
    ['a public tab', 'public'],
    ['an entry without a form', undefined],
  ])(
    'opens Zcash on the public form from %s and verifies it',
    async (_entry, localWalletAddressForm) => {
      mockRouteParams = { ...zcashHardwareParams, localWalletAddressForm };
      mockVerifyHWAccountAddresses.mockResolvedValueOnce(['t1Transparent']);
      const { getByTestId } = render(<ReceiveToken />);
      await expectAddressForm(getByTestId, 'public');
      await pressVerifyOnDevice(getByTestId);
      await waitFor(() =>
        expect(mockVerifyHWAccountAddresses).toHaveBeenCalledWith(
          expect.objectContaining({
            expectedAddress: 't1Transparent',
            localWalletAddressForm: 'public',
            customReceiveAddressPath: "m/44'/133'/0'/0/0",
          }),
        ),
      );
      await waitFor(() =>
        expect(getByTestId('qr-value').textContent).toBe('t1Transparent'),
      );
    },
  );

  it('switches the address form opened from the private tab and verifies the shown one', async () => {
    mockRouteParams = {
      ...zcashHardwareParams,
      localWalletAddressForm: 'private',
    };
    mockVerifyHWAccountAddresses.mockResolvedValueOnce(['u1Private']);
    const { getByTestId, queryByTestId } = render(<ReceiveToken />);
    // Settled first: a verification the page's late account path resets
    // would never show the address.
    await expectAddressForm(getByTestId, 'private');
    await pressVerifyOnDevice(getByTestId);
    await waitFor(() =>
      expect(getByTestId('qr-value').textContent).toBe('u1Private'),
    );

    fireEvent.change(getByTestId('receive-local-wallet-address-form-select'), {
      target: { value: 'public' },
    });
    await expectAddressForm(getByTestId, 'public');
    expect(queryByTestId('qr-value')).toBeNull();
    mockVerifyHWAccountAddresses.mockResolvedValueOnce(['t1Transparent']);
    fireEvent.click(getByTestId('receive-verify-on-device-button'));
    await waitFor(() =>
      expect(mockVerifyHWAccountAddresses).toHaveBeenLastCalledWith(
        expect.objectContaining({
          expectedAddress: 't1Transparent',
          localWalletAddressForm: 'public',
        }),
      ),
    );
    await waitFor(() =>
      expect(getByTestId('qr-value').textContent).toBe('t1Transparent'),
    );
  });

  it('prevents an address-form change during hardware verification', async () => {
    mockRouteParams = {
      networkId: 'zec--0',
      accountId: 'hw-1--zec',
      walletId: 'hw-1',
      indexedAccountId: 'hw-1--0',
    };
    let resolveVerify: (addresses: string[]) => void = () => undefined;
    mockVerifyHWAccountAddresses.mockReturnValue(
      new Promise<string[]>((resolve) => {
        resolveVerify = resolve;
      }),
    );
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(
        getByTestId('receive-local-wallet-address-form-select'),
      ).not.toBeNull(),
    );
    fireEvent.click(getByTestId('receive-verify-on-device-button'));
    const selector = getByTestId(
      'receive-local-wallet-address-form-select',
    ) as HTMLSelectElement;
    expect(selector.disabled).toBe(true);
    fireEvent.change(selector, { target: { value: 'private' } });
    expect(selector.value).toBe('public');
    await act(async () => {
      resolveVerify(['t1Transparent']);
    });
    expect(getByTestId('qr-value').textContent).toBe('t1Transparent');
    expect(selector.disabled).toBe(false);
  });

  it('keeps Monero private without an address-form selector', async () => {
    mockGetLocalWalletAccountAddresses.mockResolvedValue({
      privateAddress: 'xmrPrivate',
    });
    mockRouteParams = {
      networkId: 'xmr--0',
      accountId: 'hd-1--xmr',
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
      // Monero has no public form, so a public entry still receives privately.
      localWalletAddressForm: 'public',
    };
    const { getByTestId, queryByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('qr-value').textContent).toBe('xmrPrivate'),
    );
    expect(
      queryByTestId('receive-local-wallet-address-form-select'),
    ).toBeNull();
  });

  describe('private address of a privacy chain', () => {
    const zcashPrivateParams = {
      networkId: 'zec--0',
      accountId: 'hd-1--zec',
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
      localWalletAddressForm: 'private',
    };
    const runtimeUnavailableError = Object.assign(new Error('worker died'), {
      data: { privacyChainRuntimeFailure: 'handshake' },
    });
    const moneroPrivateParams = {
      networkId: 'xmr--0',
      accountId: 'hd-1--xmr',
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
    };

    it.each([
      { routeParams: zcashPrivateParams, privateAddress: 'u1Resumed' },
      { routeParams: moneroPrivateParams, privateAddress: 'xmrResumed' },
    ])(
      'resumes the paused chain for an enabled $routeParams.networkId account before showing its private address',
      async ({ routeParams, privateAddress }) => {
        const { networkId, accountId } = routeParams;
        getDefaultStore().set(mockScanAtom, {
          pausedNetworkIds: ['zec--0', 'xmr--0'],
        });
        mockGetLocalWalletAccountAddresses.mockImplementation(async () =>
          getDefaultStore()
            .get(mockScanAtom)
            .pausedNetworkIds.includes(networkId)
            ? { privateAddress: undefined }
            : { privateAddress },
        );
        mockRouteParams = routeParams;
        const { getByTestId, queryByTestId } = render(<ReceiveToken />);
        const resumeButton = await waitFor(() => {
          const button = getByTestId('receive-open-privacy-settings');
          expect(button.textContent).toBe('global_resume');
          return button;
        });
        expect(queryByTestId('qr-value')).toBeNull();
        expect(queryByTestId('address')).toBeNull();
        expect(queryByTestId('receive-copy-address-button')).toBeNull();
        expect(queryByTestId('share-image')).toBeNull();
        expect(mockStartForegroundBoost).not.toHaveBeenCalled();

        fireEvent.click(resumeButton);
        await waitFor(() =>
          expect(getByTestId('qr-value').textContent).toBe(privateAddress),
        );
        expect(mockStartForegroundBoost).toHaveBeenCalledTimes(1);
        expect(mockStartForegroundBoost).toHaveBeenCalledWith({
          networkId,
          accountId,
          trigger: 'manual-sync',
        });
        expect(getByTestId('address').textContent).toBe(privateAddress);
        expect(getByTestId('share-image').getAttribute('data-address')).toBe(
          privateAddress,
        );
        expect(mockEnableLocalWalletAccount).not.toHaveBeenCalled();
        expect(mockDialogShow).not.toHaveBeenCalled();
        expect(queryByTestId('receive-privacy-sync-gate')).toBeNull();
      },
    );

    it('hides an existing private address on an external chain pause and waits for a fresh address on resume', async () => {
      mockRouteParams = zcashPrivateParams;
      const { getByTestId, queryByTestId } = render(<ReceiveToken />);
      await waitFor(() =>
        expect(getByTestId('qr-value').textContent).toBe('u1Private'),
      );

      mockGetLocalWalletAccountAddresses.mockResolvedValue(undefined);
      act(() => {
        getDefaultStore().set(mockScanAtom, { pausedNetworkIds: ['zec--0'] });
      });
      expect(queryByTestId('qr-value')).toBeNull();
      expect(queryByTestId('address')).toBeNull();
      expect(queryByTestId('receive-copy-address-button')).toBeNull();
      expect(queryByTestId('share-image')).toBeNull();
      await waitFor(() =>
        expect(getByTestId('receive-open-privacy-settings').textContent).toBe(
          'global_resume',
        ),
      );

      let resolveRead!: (result: { privateAddress: string }) => void;
      mockGetLocalWalletAccountAddresses.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveRead = resolve;
          }),
      );
      const readsWhilePaused =
        mockGetLocalWalletAccountAddresses.mock.calls.length;
      act(() => {
        getDefaultStore().set(mockScanAtom, { pausedNetworkIds: [] });
      });
      await waitFor(() =>
        expect(
          mockGetLocalWalletAccountAddresses.mock.calls.length,
        ).toBeGreaterThan(readsWhilePaused),
      );
      expect(queryByTestId('qr-value')).toBeNull();
      expect(queryByTestId('share-image')).toBeNull();

      await act(async () => {
        resolveRead({ privateAddress: 'u1Fresh' });
      });
      expect(getByTestId('qr-value').textContent).toBe('u1Fresh');
      expect(getByTestId('address').textContent).toBe('u1Fresh');
      expect(mockStartForegroundBoost).not.toHaveBeenCalled();
    });

    it('keeps the Public address during a chain pause and requires an explicit Resume after choosing Private', async () => {
      getDefaultStore().set(mockScanAtom, { pausedNetworkIds: ['zec--0'] });
      mockGetLocalWalletAccountAddresses.mockResolvedValue(undefined);
      mockRouteParams = {
        ...zcashPrivateParams,
        localWalletAddressForm: 'public',
      };
      const { getByTestId, queryByTestId } = render(<ReceiveToken />);
      await waitFor(() =>
        expect(getByTestId('qr-value').textContent).toBe('t1HdTransparent'),
      );
      expect(queryByTestId('receive-privacy-sync-gate')).toBeNull();

      fireEvent.change(
        getByTestId('receive-local-wallet-address-form-select'),
        {
          target: { value: 'private' },
        },
      );
      await waitFor(() =>
        expect(getByTestId('receive-open-privacy-settings').textContent).toBe(
          'global_resume',
        ),
      );
      expect(queryByTestId('qr-value')).toBeNull();
      expect(mockStartForegroundBoost).not.toHaveBeenCalled();
      expect(mockDialogShow).not.toHaveBeenCalled();
    });

    it.each([
      { network: 'Zcash', routeParams: zcashPrivateParams, chainPaused: false },
      {
        network: 'Monero',
        routeParams: moneroPrivateParams,
        chainPaused: false,
      },
      {
        network: 'Zcash with its chain paused',
        routeParams: zcashPrivateParams,
        chainPaused: true,
      },
    ])(
      'offers to enable $network when an account has never provided private addresses',
      async ({ routeParams, chainPaused }) => {
        if (chainPaused) {
          getDefaultStore().set(mockScanAtom, {
            pausedNetworkIds: [routeParams.networkId],
          });
        }
        mockGetLocalWalletAccountAddresses.mockResolvedValue(undefined);
        mockGetLocalWalletAccountState.mockResolvedValue({
          enabled: false,
          paused: false,
        });
        mockRouteParams = routeParams;
        const { getByTestId, queryByTestId } = render(<ReceiveToken />);

        await waitFor(() =>
          expect(
            getByTestId('receive-privacy-sync-gate').textContent,
          ).toContain('privacy_receive_needs_sync__msg'),
        );
        expect(queryByTestId('qr-value')).toBeNull();
        expect(queryByTestId('address')).toBeNull();
        expect(queryByTestId('receive-local-wallet-address-failed')).toBeNull();
        expect(getByTestId('receive-open-privacy-settings').textContent).toBe(
          'global_enable',
        );

        fireEvent.click(getByTestId('receive-open-privacy-settings'));
        await waitFor(() => expect(mockDialogShow).toHaveBeenCalled());
        expect(mockPushModal).not.toHaveBeenCalled();
        await act(async () => {
          await mockDialogShow.mock.calls
            .at(-1)?.[0]
            .onConfirm?.({ preventClose: jest.fn() });
        });
        expect(mockEnableLocalWalletAccount).toHaveBeenCalledWith(
          expect.objectContaining({
            networkId: routeParams.networkId,
            accountId: routeParams.accountId,
          }),
        );
        expect(mockPushModal).not.toHaveBeenCalled();
        expect(mockStartForegroundBoost).not.toHaveBeenCalled();
      },
    );

    it.each([false, true])(
      'offers to resume a paused account without showing an address or QR code (chain paused: %s)',
      async (chainPaused) => {
        if (chainPaused) {
          getDefaultStore().set(mockScanAtom, { pausedNetworkIds: ['zec--0'] });
        }
        mockGetLocalWalletAccountAddresses.mockResolvedValue(undefined);
        mockGetLocalWalletAccountState.mockResolvedValue({
          enabled: true,
          paused: true,
        });
        mockRouteParams = zcashPrivateParams;
        const { getByTestId, queryByTestId } = render(<ReceiveToken />);

        await waitFor(() =>
          expect(getByTestId('receive-open-privacy-settings').textContent).toBe(
            'global_resume',
          ),
        );
        expect(queryByTestId('qr-value')).toBeNull();
        expect(queryByTestId('address')).toBeNull();

        fireEvent.click(getByTestId('receive-open-privacy-settings'));
        await waitFor(() =>
          expect(mockEnableLocalWalletAccount).toHaveBeenCalledWith({
            networkId: 'zec--0',
            accountId: 'hd-1--zec',
          }),
        );
        expect(mockDialogShow).not.toHaveBeenCalled();
        expect(mockPushModal).not.toHaveBeenCalled();
        expect(mockStartForegroundBoost).not.toHaveBeenCalled();
      },
    );

    it('keeps the transparent address when inline enable is cancelled', async () => {
      mockGetLocalWalletAccountAddresses.mockResolvedValue(undefined);
      mockGetLocalWalletAccountState.mockResolvedValue({
        enabled: false,
        paused: false,
      });
      mockRouteParams = {
        ...zcashPrivateParams,
        localWalletAddressForm: undefined,
      };
      const { getByTestId, queryByTestId } = render(<ReceiveToken />);
      await expectAddressForm(getByTestId, 'public');
      expect(getByTestId('qr-value').textContent).toBe('t1HdTransparent');
      await waitFor(() =>
        expect(getByTestId('receive-privacy-promotion')).not.toBeNull(),
      );
      fireEvent.change(
        getByTestId('receive-local-wallet-address-form-select'),
        { target: { value: 'private' } },
      );
      await waitFor(() => expect(mockDialogShow).toHaveBeenCalledTimes(1));
      expect(getByTestId('qr-value').textContent).toBe('t1HdTransparent');
      await act(async () => {
        mockDialogShow.mock.calls[0][0].onClose?.();
      });
      await expectAddressForm(getByTestId, 'public');
      expect(queryByTestId('receive-privacy-sync-gate')).toBeNull();
      expect(mockEnableLocalWalletAccount).not.toHaveBeenCalled();
      expect(
        mockReceivePreferences.addressForms['zec--0:hd-1--zec'],
      ).toBeUndefined();
    });

    it('enables in place and displays a ready address without waiting for scan completion', async () => {
      mockGetLocalWalletAccountAddresses.mockResolvedValue(undefined);
      mockGetLocalWalletAccountState.mockResolvedValue({
        enabled: false,
        paused: false,
      });
      mockEnableLocalWalletAccount.mockImplementation(async () => {
        mockGetLocalWalletAccountState.mockResolvedValue({
          enabled: true,
          paused: false,
        });
        mockGetLocalWalletAccountAddresses.mockResolvedValue({
          privateAddress: 'u1ReadyBeforeScan',
        });
      });
      mockRouteParams = {
        ...zcashPrivateParams,
        localWalletAddressForm: undefined,
      };
      const { getByTestId, queryByTestId } = render(<ReceiveToken />);
      await expectAddressForm(getByTestId, 'public');
      await waitFor(() =>
        expect(getByTestId('receive-privacy-promotion-enable')).not.toBeNull(),
      );
      fireEvent.click(getByTestId('receive-privacy-promotion-enable'));
      await waitFor(() => expect(mockDialogShow).toHaveBeenCalledTimes(1));
      await act(async () => {
        await mockDialogShow.mock.calls[0][0].onConfirm?.({
          preventClose: jest.fn(),
        });
        mockDialogShow.mock.calls[0][0].onClose?.({ flag: 'confirm' });
      });
      await waitFor(() =>
        expect(getByTestId('qr-value').textContent).toBe('u1ReadyBeforeScan'),
      );
      expect(queryByTestId('receive-privacy-promotion')).toBeNull();
      expect(mockPushModal).not.toHaveBeenCalled();
      expect(mockReceivePreferences.addressForms['zec--0:hd-1--zec']).toBe(
        'private',
      );
    });

    it.each(['unsupported', 'tempWallet'] as const)(
      'does not offer private receive for a %s wallet',
      async (support) => {
        mockGetLocalWalletAccountSupport.mockResolvedValue(support);
        mockRouteParams = {
          ...zcashPrivateParams,
          localWalletAddressForm: undefined,
        };
        const { getByTestId, queryByTestId } = render(<ReceiveToken />);
        await waitFor(() =>
          expect(mockGetLocalWalletAccountSupport).toHaveBeenCalled(),
        );
        expect(getByTestId('qr-value').textContent).toBe('t1HdTransparent');
        await expectAddressForm(getByTestId, 'public');
        expect(
          (
            getByTestId(
              'receive-local-wallet-address-form-select',
            ) as HTMLSelectElement
          ).options[1].disabled,
        ).toBe(true);
        expect(queryByTestId('receive-privacy-promotion')).toBeNull();
        expect(mockGetLocalWalletAccountAddresses).not.toHaveBeenCalled();
      },
    );

    it('does not expose a private receive action when remotely disabled', async () => {
      mockGetLocalWalletAccountState.mockResolvedValue({
        enabled: false,
        paused: false,
        privacyDisabled: true,
      });
      mockRouteParams = {
        ...zcashPrivateParams,
        localWalletAddressForm: undefined,
      };
      const { getByTestId, queryByTestId } = render(<ReceiveToken />);
      await waitFor(() =>
        expect(mockGetLocalWalletAccountState).toHaveBeenCalled(),
      );
      await expectAddressForm(getByTestId, 'public');
      expect(
        (
          getByTestId(
            'receive-local-wallet-address-form-select',
          ) as HTMLSelectElement
        ).options[1].disabled,
      ).toBe(true);
      expect(queryByTestId('receive-privacy-promotion')).toBeNull();
      expect(mockGetLocalWalletAccountAddresses).not.toHaveBeenCalled();
    });

    const privateReceiveRestrictions = [
      { name: 'remote disable', support: 'supported', privacyDisabled: true },
      {
        name: 'unsupported wallet',
        support: 'unsupported',
        privacyDisabled: false,
      },
      {
        name: 'temporary wallet',
        support: 'tempWallet',
        privacyDisabled: false,
      },
    ] as const;

    it.each(
      privateReceiveRestrictions.flatMap((restriction) =>
        (['saved preference', 'explicit entry'] as const).map((entry) => ({
          ...restriction,
          entry,
        })),
      ),
    )(
      'requires an explicit Public choice for a private $entry after $name',
      async ({ support, privacyDisabled, entry }) => {
        mockGetLocalWalletAccountSupport.mockResolvedValue(support);
        mockGetLocalWalletAccountState.mockResolvedValue({
          enabled: false,
          paused: false,
          privacyDisabled,
        });
        mockReceivePreferences.addressForms['zec--0:hd-1--zec'] = 'private';
        mockRouteParams = {
          ...zcashPrivateParams,
          localWalletAddressForm:
            entry === 'explicit entry' ? 'private' : undefined,
        };
        const { getByTestId, queryByTestId } = render(<ReceiveToken />);

        await waitFor(() =>
          expect(getByTestId('receive-privacy-unavailable')).not.toBeNull(),
        );
        await expectAddressForm(getByTestId, 'private');
        const selector = getByTestId(
          'receive-local-wallet-address-form-select',
        ) as HTMLSelectElement;
        expect(selector.disabled).toBe(false);
        expect(selector.options[0].disabled).toBe(false);
        expect(selector.options[1].disabled).toBe(true);
        expect(queryByTestId('qr-value')).toBeNull();
        expect(queryByTestId('address')).toBeNull();
        expect(queryByTestId('receive-copy-address-button')).toBeNull();
        expect(queryByTestId('share-image')).toBeNull();
        expect(queryByTestId('receive-privacy-sync-gate')).toBeNull();
        expect(queryByTestId('receive-privacy-promotion')).toBeNull();
        expect(mockReceivePreferences.addressForms['zec--0:hd-1--zec']).toBe(
          'private',
        );
        expect(mockGetLocalWalletAccountAddresses).not.toHaveBeenCalled();

        fireEvent.change(selector, { target: { value: 'public' } });
        await expectAddressForm(getByTestId, 'public');
        expect(getByTestId('qr-value').textContent).toBe('t1HdTransparent');
        expect(getByTestId('address').textContent).toBe('t1HdTransparent');
        expect(getByTestId('share-image').getAttribute('data-address')).toBe(
          't1HdTransparent',
        );
        fireEvent.click(getByTestId('receive-copy-address-button'));
        expect(mockCopyAddress).toHaveBeenCalledWith({
          address: 't1HdTransparent',
          networkName: 'Zcash',
        });
        expect(queryByTestId('receive-privacy-unavailable')).toBeNull();
        expect(mockReceivePreferences.addressForms['zec--0:hd-1--zec']).toBe(
          'public',
        );
        fireEvent.change(
          getByTestId('receive-local-wallet-address-form-select'),
          { target: { value: 'private' } },
        );
        await expectAddressForm(getByTestId, 'public');
        expect(mockEnableLocalWalletAccount).not.toHaveBeenCalled();
        expect(mockDialogShow).not.toHaveBeenCalled();
      },
    );

    it.each(privateReceiveRestrictions)(
      'requires a new hardware verification after choosing Public following $name',
      async ({ support, privacyDisabled }) => {
        mockGetLocalWalletAccountSupport.mockResolvedValue(support);
        mockGetLocalWalletAccountState.mockResolvedValue({
          enabled: false,
          paused: false,
          privacyDisabled,
        });
        mockRouteParams = {
          ...zcashHardwareParams,
          localWalletAddressForm: 'private',
        };
        const { getByTestId, queryByTestId } = render(<ReceiveToken />);
        await waitFor(() =>
          expect(getByTestId('receive-privacy-unavailable')).not.toBeNull(),
        );
        const verifyButton = getByTestId(
          'receive-verify-on-device-button',
        ) as HTMLButtonElement;
        expect(verifyButton.disabled).toBe(true);
        fireEvent.click(verifyButton);
        expect(mockVerifyHWAccountAddresses).not.toHaveBeenCalled();
        expect(queryByTestId('qr-value')).toBeNull();
        expect(queryByTestId('receive-copy-address-button')).toBeNull();
        expect(queryByTestId('share-image')).toBeNull();

        fireEvent.change(
          getByTestId('receive-local-wallet-address-form-select'),
          { target: { value: 'public' } },
        );
        await expectAddressForm(getByTestId, 'public');
        expect(queryByTestId('qr-value')).toBeNull();
        expect(queryByTestId('receive-copy-address-button')).toBeNull();
        expect(queryByTestId('share-image')).toBeNull();
        mockVerifyHWAccountAddresses.mockResolvedValue(['t1Transparent']);
        await pressVerifyOnDevice(getByTestId);
        await waitFor(() =>
          expect(getByTestId('qr-value').textContent).toBe('t1Transparent'),
        );
        expect(mockVerifyHWAccountAddresses).toHaveBeenCalledWith(
          expect.objectContaining({
            expectedAddress: 't1Transparent',
            localWalletAddressForm: 'public',
          }),
        );
        expect(getByTestId('share-image').getAttribute('data-address')).toBe(
          't1Transparent',
        );
        fireEvent.click(getByTestId('receive-copy-address-button'));
        expect(mockCopyAddress).toHaveBeenCalledWith({
          address: 't1Transparent',
          networkName: 'Zcash',
        });
      },
    );

    it.each(
      [
        { failure: 'support lookup', error: new Error('support read failed') },
        { failure: 'runtime unavailable', error: runtimeUnavailableError },
        { failure: 'address read', error: new Error('address read failed') },
      ].flatMap((failure) =>
        (['saved preference', 'explicit entry'] as const).map((entry) => ({
          ...failure,
          entry,
        })),
      ),
    )(
      'keeps Public reachable and Private retryable after $failure for a private $entry',
      async ({ failure, error, entry }) => {
        if (failure === 'support lookup') {
          mockGetLocalWalletAccountSupport.mockRejectedValue(error);
          mockGetLocalWalletAccountState.mockResolvedValue({
            enabled: false,
            paused: false,
          });
        } else {
          mockGetLocalWalletAccountAddresses.mockRejectedValue(error);
        }
        mockReceivePreferences.addressForms['zec--0:hd-1--zec'] = 'private';
        mockRouteParams = {
          ...zcashPrivateParams,
          localWalletAddressForm:
            entry === 'explicit entry' ? 'private' : undefined,
        };
        const { getByTestId, queryByTestId } = render(<ReceiveToken />);
        await waitFor(() =>
          expect(
            getByTestId('receive-local-wallet-address-failed'),
          ).not.toBeNull(),
        );
        await expectAddressForm(getByTestId, 'private');
        expect(
          getByTestId('receive-card').contains(
            getByTestId('receive-local-wallet-address-form-select'),
          ),
        ).toBe(true);
        expect(queryByTestId('qr-value')).toBeNull();
        expect(queryByTestId('receive-copy-address-button')).toBeNull();
        expect(queryByTestId('share-image')).toBeNull();
        expect(mockReceivePreferences.addressForms['zec--0:hd-1--zec']).toBe(
          'private',
        );

        fireEvent.change(
          getByTestId('receive-local-wallet-address-form-select'),
          { target: { value: 'public' } },
        );
        await expectAddressForm(getByTestId, 'public');
        expect(getByTestId('qr-value').textContent).toBe('t1HdTransparent');
        expect(queryByTestId('receive-local-wallet-address-failed')).toBeNull();
        fireEvent.change(
          getByTestId('receive-local-wallet-address-form-select'),
          { target: { value: 'private' } },
        );
        await expectAddressForm(getByTestId, 'private');
        expect(
          getByTestId('receive-local-wallet-address-failed'),
        ).not.toBeNull();
        expect(mockEnableLocalWalletAccount).not.toHaveBeenCalled();
        expect(mockDialogShow).not.toHaveBeenCalled();

        mockGetLocalWalletAccountSupport.mockResolvedValue('supported');
        mockGetLocalWalletAccountState.mockResolvedValue({
          enabled: true,
          paused: false,
        });
        mockGetLocalWalletAccountAddresses.mockResolvedValue({
          privateAddress: 'u1Recovered',
        });
        fireEvent.click(getByTestId('receive-local-wallet-address-retry'));
        await waitFor(() =>
          expect(getByTestId('qr-value').textContent).toBe('u1Recovered'),
        );
        expect(queryByTestId('receive-local-wallet-address-failed')).toBeNull();
        expect(getByTestId('share-image').getAttribute('data-address')).toBe(
          'u1Recovered',
        );
      },
    );

    it.each(['support', 'address'] as const)(
      'keeps Monero private-only when its %s read fails and recovers',
      async (failure) => {
        if (failure === 'support') {
          mockGetLocalWalletAccountSupport.mockRejectedValue(
            new Error('offline'),
          );
        } else {
          mockGetLocalWalletAccountAddresses.mockRejectedValue(
            runtimeUnavailableError,
          );
        }
        mockRouteParams = {
          networkId: 'xmr--0',
          accountId: 'hd-1--xmr',
          walletId: 'hd-1',
          indexedAccountId: 'hd-1--0',
        };
        const { getByTestId, queryByTestId } = render(<ReceiveToken />);
        await waitFor(() =>
          expect(
            getByTestId('receive-local-wallet-address-failed'),
          ).not.toBeNull(),
        );
        expect(
          queryByTestId('receive-local-wallet-address-form-select'),
        ).toBeNull();
        expect(queryByTestId('qr-value')).toBeNull();
        expect(queryByTestId('address')).toBeNull();
        expect(queryByTestId('receive-copy-address-button')).toBeNull();
        expect(queryByTestId('share-image')).toBeNull();
        mockGetLocalWalletAccountSupport.mockResolvedValue('supported');
        mockGetLocalWalletAccountAddresses.mockResolvedValue({
          privateAddress: 'xmrRecovered',
        });
        fireEvent.click(getByTestId('receive-local-wallet-address-retry'));
        await waitFor(() =>
          expect(getByTestId('qr-value').textContent).toBe('xmrRecovered'),
        );
        expect(
          queryByTestId('receive-local-wallet-address-form-select'),
        ).toBeNull();
      },
    );

    it.each(privateReceiveRestrictions)(
      'does not invent a public receive form for Monero after $name',
      async ({ support, privacyDisabled }) => {
        mockGetLocalWalletAccountSupport.mockResolvedValue(support);
        mockGetLocalWalletAccountState.mockResolvedValue({
          enabled: false,
          paused: false,
          privacyDisabled,
        });
        mockRouteParams = {
          networkId: 'xmr--0',
          accountId: 'hd-1--xmr',
          walletId: 'hd-1',
          indexedAccountId: 'hd-1--0',
        };
        const { getByTestId, queryByTestId } = render(<ReceiveToken />);

        await waitFor(() =>
          expect(getByTestId('receive-privacy-unavailable')).not.toBeNull(),
        );
        expect(queryByTestId('qr-value')).toBeNull();
        expect(queryByTestId('address')).toBeNull();
        expect(
          queryByTestId('receive-local-wallet-address-form-select'),
        ).toBeNull();
        expect(mockGetLocalWalletAccountAddresses).not.toHaveBeenCalled();
      },
    );

    it('keeps the private preference while availability is still loading', async () => {
      let resolveSupport: (support: ILocalWalletAccountSupport) => void = () =>
        undefined;
      mockGetLocalWalletAccountSupport.mockReturnValue(
        new Promise((resolve) => {
          resolveSupport = resolve;
        }),
      );
      mockReceivePreferences.addressForms['zec--0:hd-1--zec'] = 'private';
      mockRouteParams = {
        ...zcashPrivateParams,
        localWalletAddressForm: undefined,
      };
      const { getByTestId, queryByTestId } = render(<ReceiveToken />);
      await waitFor(() =>
        expect(mockGetLocalWalletAccountSupport).toHaveBeenCalled(),
      );
      expect(getByTestId('receive-switch-placeholder')).not.toBeNull();
      expect(queryByTestId('qr-value')).toBeNull();
      expect(queryByTestId('address')).toBeNull();

      await act(async () => resolveSupport('supported'));
      await waitFor(() =>
        expect(getByTestId('qr-value').textContent).toBe('u1Private'),
      );
      expect(mockReceivePreferences.addressForms['zec--0:hd-1--zec']).toBe(
        'private',
      );
    });

    it('keeps an explicit Public choice when a pending support lookup later fails', async () => {
      let rejectSupport: (error: Error) => void = () => undefined;
      mockGetLocalWalletAccountSupport.mockReturnValue(
        new Promise((_, reject) => {
          rejectSupport = reject;
        }),
      );
      mockReceivePreferences.addressForms['zec--0:hd-1--zec'] = 'private';
      mockRouteParams = {
        ...zcashPrivateParams,
        localWalletAddressForm: undefined,
      };
      const { getByTestId, queryByTestId } = render(<ReceiveToken />);
      await expectAddressForm(getByTestId, 'private');
      expect(queryByTestId('qr-value')).toBeNull();
      fireEvent.change(
        getByTestId('receive-local-wallet-address-form-select'),
        { target: { value: 'public' } },
      );
      await expectAddressForm(getByTestId, 'public');
      await act(async () => rejectSupport(new Error('offline')));
      expect(getByTestId('qr-value').textContent).toBe('t1HdTransparent');
      expect(queryByTestId('receive-local-wallet-address-failed')).toBeNull();
      expect(mockReceivePreferences.addressForms['zec--0:hd-1--zec']).toBe(
        'public',
      );
      expect(mockGetLocalWalletAccountAddresses).not.toHaveBeenCalled();
    });

    it('keeps preparation distinct from another Enable request', async () => {
      mockGetLocalWalletAccountAddresses.mockResolvedValue(undefined);
      mockGetLocalWalletAccountState.mockResolvedValue({
        enabled: false,
        paused: false,
        pendingOperation: 'enable',
      });
      mockRouteParams = zcashPrivateParams;
      const { queryByTestId, getByTestId } = render(<ReceiveToken />);
      await waitFor(() =>
        expect(mockGetLocalWalletAccountAddresses).toHaveBeenCalled(),
      );
      expect(getByTestId('receive-switch-placeholder')).not.toBeNull();
      expect(queryByTestId('receive-privacy-sync-gate')).toBeNull();
      expect(queryByTestId('qr-value')).toBeNull();
    });

    it('does not enable a stale account after leaving the receive page', async () => {
      mockGetLocalWalletAccountAddresses.mockResolvedValue(undefined);
      mockGetLocalWalletAccountState.mockResolvedValue({
        enabled: false,
        paused: false,
      });
      mockRouteParams = zcashPrivateParams;
      const { getByTestId, unmount } = render(<ReceiveToken />);
      await waitFor(() =>
        expect(getByTestId('receive-open-privacy-settings')).not.toBeNull(),
      );
      fireEvent.click(getByTestId('receive-open-privacy-settings'));
      await waitFor(() => expect(mockDialogShow).toHaveBeenCalledTimes(1));
      unmount();
      await act(async () => {
        await mockDialogShow.mock.calls[0][0].onConfirm?.({
          preventClose: jest.fn(),
        });
      });
      expect(mockEnableLocalWalletAccount).not.toHaveBeenCalled();
    });

    it('restores a saved choice for the same account while an explicit entry wins', async () => {
      mockReceivePreferences.addressForms = {
        'zec--0:hd-1--zec': 'private',
        'zec--0:another-account': 'public',
      };
      mockRouteParams = {
        ...zcashPrivateParams,
        localWalletAddressForm: undefined,
      };
      const first = render(<ReceiveToken />);
      await expectAddressForm(first.getByTestId, 'private');
      first.unmount();
      mockRouteParams = {
        ...zcashPrivateParams,
        localWalletAddressForm: 'public',
      };
      const second = render(<ReceiveToken />);
      await expectAddressForm(second.getByTestId, 'public');
      expect(second.getByTestId('qr-value').textContent).toBe(
        't1HdTransparent',
      );
    });

    it('reloads the private address only after the current account changes', async () => {
      mockGetLocalWalletAccountAddresses.mockResolvedValue(undefined);
      mockGetLocalWalletAccountState.mockResolvedValue({
        enabled: false,
        paused: false,
      });
      mockRouteParams = zcashPrivateParams;
      const { getByTestId, queryByTestId } = render(<ReceiveToken />);
      await waitFor(() =>
        expect(getByTestId('receive-privacy-sync-gate')).not.toBeNull(),
      );

      const refreshCalls = mockAppEventBusOn.mock.calls.filter(
        ([name]) => name === 'LocalWalletAccountsChanged',
      );
      expect(refreshCalls.length).toBeGreaterThan(0);
      const refreshPrivateAddress = refreshCalls[refreshCalls.length - 1][1];
      const initialReadCount =
        mockGetLocalWalletAccountAddresses.mock.calls.length;
      mockGetLocalWalletAccountAddresses.mockResolvedValue({
        privateAddress: 'u1EnabledPrivate',
      });

      await act(async () => {
        refreshPrivateAddress({
          networkId: 'zec--0',
          accountIds: ['hw-1--zec'],
        });
        refreshPrivateAddress({
          networkId: 'xmr--0',
          accountIds: ['hd-1--zec'],
        });
      });
      expect(mockGetLocalWalletAccountAddresses).toHaveBeenCalledTimes(
        initialReadCount,
      );
      expect(queryByTestId('qr-value')).toBeNull();
      expect(getByTestId('receive-privacy-sync-gate')).not.toBeNull();

      await act(async () => {
        refreshPrivateAddress({
          networkId: 'zec--0',
          accountIds: ['hd-1--zec'],
        });
      });
      await waitFor(() =>
        expect(getByTestId('qr-value').textContent).toBe('u1EnabledPrivate'),
      );
      expect(getByTestId('address').textContent).toBe('u1EnabledPrivate');
      expect(queryByTestId('receive-privacy-sync-gate')).toBeNull();
      expect(mockGetLocalWalletAccountAddresses).toHaveBeenCalledTimes(
        initialReadCount + 1,
      );
      expect(mockGetLocalWalletAccountAddresses).toHaveBeenLastCalledWith({
        networkId: 'zec--0',
        accountId: 'hd-1--zec',
      });
    });

    it('never shows the previous network private address after a switch', async () => {
      mockGetVaultSettings.mockImplementation(async (params) =>
        (params as { networkId: string }).networkId === 'xmr--0'
          ? ({
              mergeDeriveAssetsEnabled: false,
              localWallet: {
                addressForms: { privateLabel: 'private_address' },
              },
            } as { mergeDeriveAssetsEnabled: boolean })
          : { mergeDeriveAssetsEnabled: false },
      );
      let resolveMonero: (value: { privateAddress?: string }) => void = () =>
        undefined;
      mockGetLocalWalletAccountAddresses.mockImplementation(async (params) =>
        (params as { networkId: string }).networkId === 'xmr--0'
          ? new Promise<{ privateAddress?: string }>((resolve) => {
              resolveMonero = resolve;
            })
          : { privateAddress: 'u1Private' },
      );
      mockRouteParams = {
        ...zcashPrivateParams,
        switchEntry: 'network',
        source: 'network',
      };
      const { container, getByTestId } = render(<ReceiveToken />);
      await waitFor(() =>
        expect(getByTestId('address').textContent).toBe('u1Private'),
      );

      fireEvent.click(getByTestId('receive-card-network-trigger'));
      const { params } = mockPushModal.mock.calls[
        mockPushModal.mock.calls.length - 1
      ][1] as {
        params: {
          onSelect: (selection: {
            network: unknown;
            accountId: string;
          }) => Promise<void>;
        };
      };
      await act(async () => {
        await params.onSelect({
          network: NETWORKS['xmr--0'],
          accountId: 'hd-1--xmr',
        });
      });

      await waitFor(() =>
        expect(mockGetLocalWalletAccountAddresses).toHaveBeenCalledWith({
          networkId: 'xmr--0',
          accountId: 'hd-1--xmr',
        }),
      );
      expect(getByTestId('receive-card-network-eta').textContent).toContain(
        'Monero',
      );
      expect(getByTestId('receive-switch-placeholder')).not.toBeNull();
      expect(container.textContent).not.toContain('u1Private');

      await act(async () => {
        resolveMonero({ privateAddress: 'xmrPrivate' });
      });
      await waitFor(() =>
        expect(getByTestId('address').textContent).toBe('xmrPrivate'),
      );
      expect(getByTestId('qr-value').textContent).toBe('xmrPrivate');
      expect(container.textContent).not.toContain('u1Private');
    });

    it.each([
      [
        'an unresponsive runtime',
        runtimeUnavailableError,
        'privacy_error_runtime_unavailable__msg',
      ],
      [
        'any other failure',
        new Error('boom'),
        'global_unknown_error_retry_message',
      ],
    ])(
      'words %s and retries by reading again',
      async (_case, error, message) => {
        mockGetLocalWalletAccountAddresses
          .mockRejectedValueOnce(error)
          .mockResolvedValue({ privateAddress: 'u1Private' });
        mockRouteParams = zcashPrivateParams;
        const { getByTestId } = render(<ReceiveToken />);

        await waitFor(() =>
          expect(
            getByTestId('receive-local-wallet-address-failed').textContent,
          ).toContain(message),
        );
        fireEvent.click(getByTestId('receive-local-wallet-address-retry'));
        await waitFor(() =>
          expect(getByTestId('address').textContent).toBe('u1Private'),
        );
        expect(mockGetLocalWalletAccountAddresses).toHaveBeenCalledTimes(2);
      },
    );

    it('sends an identity mismatch to the privacy settings', async () => {
      mockGetLocalWalletAccountAddresses.mockRejectedValue(new Error('boom'));
      mockGetLocalWalletAccountState.mockResolvedValue({
        enabled: true,
        paused: false,
        identityMismatch: true,
      });
      mockRouteParams = zcashPrivateParams;
      const { getByTestId } = render(<ReceiveToken />);

      await waitFor(() =>
        expect(
          getByTestId('receive-local-wallet-address-failed').textContent,
        ).toContain('privacy_error_identity_mismatch__msg'),
      );
      fireEvent.click(
        getByTestId('receive-local-wallet-open-privacy-settings'),
      );
      expect(mockPushModal).toHaveBeenCalledWith('SettingModal', {
        screen: 'SettingPrivacyNetwork',
        params: { networkId: 'zec--0', walletId: 'hd-1' },
      });
    });
  });

  it('renders a single card row with a non-collapsing native target', async () => {
    mockRouteParams = buildParams('hd');
    const { findByTestId } = render(<ReceiveToken />);
    const button = await findByTestId('receive-history-button');
    expect(button.dataset.icon).toBe('ClockTimeHistoryOutline');
    expect(button.dataset.arrow).toBe('true');
    expect(button.dataset.height).toBe('$11');
    expect(button.dataset.shrink).toBe('0');
    expect(button.textContent).toBe('Receive history');
  });

  it.each(['skip', 'manual'])(
    'lets the user check history only after revealing a hardware QR (%s)',
    async (mode) => {
      mockRouteParams = buildParams(
        'hw',
        mode === 'manual' ? { walletId: 'hw-manual' } : {},
      );
      const { findByTestId, queryByTestId, getByTestId } = render(
        <ReceiveToken />,
      );
      const button = await findByTestId(
        mode === 'skip'
          ? 'receive-skip-verify-button'
          : 'receive-verify-on-device-button',
      );
      expect(queryByTestId('receive-history-button')).toBeNull();
      fireEvent.click(button);
      expect(mockConfirm).toHaveBeenCalled();
      expect(queryByTestId('receive-history-button')).toBeNull();
      act(() => mockConfirm.mock.calls[0][0].onConfirm());
      await findByTestId('qr-value');
      fireEvent.click(getByTestId('receive-history-button'));
      expect(mockPush).toHaveBeenCalledWith(
        'ReceiveHistory',
        expect.objectContaining({ accountId: 'hw-1--evm1' }),
      );
    },
  );

  it('opens history for the QR network, account and contract after switching', async () => {
    mockRouteParams = buildParams('hd');
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('receive-history-button')).not.toBeNull(),
    );
    await openSelectorAndSelect(
      getByTestId,
      member('evm--8453', { accountId: 'hd-1--base', address: '0xbase' }),
    );
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xbbb'),
    );
    fireEvent.click(getByTestId('receive-history-button'));
    expect(mockPush).toHaveBeenCalledWith(
      'ReceiveHistory',
      expect.objectContaining({
        networkId: 'evm--8453',
        accountId: 'hd-1--base',
        address: '0xbbb',
        tokenIdOnNetwork: '0xbase',
        symbol: 'USDT',
      }),
    );
  });

  it('does not narrow a network entry to the network coin', async () => {
    mockRouteParams = buildParams('hd', {
      switchEntry: 'network',
      token: undefined,
    });
    const { findByTestId } = render(<ReceiveToken />);
    fireEvent.click(await findByTestId('receive-history-button'));
    expect(mockPush).toHaveBeenCalledWith(
      'ReceiveHistory',
      expect.objectContaining({
        accountId: 'hd-1--evm1',
        networkId: 'evm--1',
        tokenIdOnNetwork: undefined,
      }),
    );
  });

  it('keeps the QR but hides history on a chain with only local records', async () => {
    mockRouteParams = buildParams('hd');
    mockGetVaultSettings.mockImplementation(async () => ({
      mergeDeriveAssetsEnabled: false,
      onChainHistoryDisabled: true,
    }));
    const { getByTestId, queryByTestId, findByTestId } = render(
      <ReceiveToken />,
    );
    await findByTestId('receive-history-button');
    await openSelectorAndSelect(
      getByTestId,
      member('evm--8453', { accountId: 'hd-1--base', address: '0xbase' }),
    );
    await waitFor(() =>
      expect(getByTestId('qr-value').textContent).toBe('0xbbb'),
    );
    expect(queryByTestId('receive-history-button')).toBeNull();
  });

  it('shows the trigger only for a switchable entry', async () => {
    mockRouteParams = buildParams('hd');
    const { getByTestId, queryByTestId, unmount } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('receive-card-network-trigger')).not.toBeNull(),
    );
    expect(getByTestId('receive-card-network-eta').textContent).toBe(
      'Ethereum (~1 min)',
    );
    unmount();

    mockRouteParams = buildParams('hd', { switchEntry: undefined });
    const second = render(<ReceiveToken />);
    await waitFor(() =>
      expect(second.getByTestId('receive-card-network-eta')).not.toBeNull(),
    );
    expect(second.queryByTestId('receive-card-network-trigger')).toBeNull();
    second.unmount();

    mockRouteParams = buildParams('hd', {
      aggregateSubTokenList: undefined,
      allAggregateTokenList: undefined,
    });
    const third = render(<ReceiveToken />);
    await waitFor(() =>
      expect(third.getByTestId('receive-card-network-eta')).not.toBeNull(),
    );
    // No members from the route and no group in the config: plain label.
    expect(third.queryByTestId('receive-card-network-trigger')).toBeNull();
    // The token's own flag travels along: only a native coin may fall back
    // to the native group of its network.
    expect(mockFindAggregateGroup).toHaveBeenCalledWith({
      networkId: 'evm--1',
      address: '0xusdt',
      isNative: false,
    });
    expect(queryByTestId('skeleton')).toBeNull();
  });

  it('resolves members from the config when the entry carried none', async () => {
    mockFindAggregateGroup.mockResolvedValue({
      aggregateToken: AGGREGATE_USDT,
      members: [member('evm--1'), member('tron--0x2b6653dc')],
    } as never);
    mockRouteParams = buildParams('hd', {
      aggregateToken: undefined,
      aggregateSubTokenList: undefined,
      allAggregateTokenList: undefined,
    });
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('receive-card-network-trigger')).not.toBeNull(),
    );
    fireEvent.click(getByTestId('receive-card-network-trigger'));
    expect(mockPushModal).toHaveBeenCalledWith('ReceiveModal', {
      screen: 'ReceiveSelectAggregateToken',
      params: expect.objectContaining({
        aggregateToken: AGGREGATE_USDT,
        hideBalanceAndValue: false,
      }),
    });
  });

  // An Earn shortfall's Another wallet (D122/P458) names what it needs, and
  // drops it on another network
  it('names the amount its opener needs until the user switches away', async () => {
    mockRouteParams = buildParams('hd', { amount: '0.00081' });
    const { getByTestId, queryByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xaaa'),
    );
    expect(getByTestId('receive-requested-amount').textContent).toBe(
      'tx_confirm_fee_add_at_least__title:{"amount":"0.00081 USDT"}',
    );
    await openSelectorAndSelect(
      getByTestId,
      member('evm--8453', { accountId: 'hd-1--base' }),
    );
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xbbb'),
    );
    expect(queryByTestId('receive-requested-amount')).toBeNull();
  });

  it('switches the software wallet page to the selected network address', async () => {
    mockRouteParams = buildParams('hd');
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xaaa'),
    );

    await openSelectorAndSelect(
      getByTestId,
      member('evm--8453', { accountId: 'hd-1--base' }),
    );

    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xbbb'),
    );
    expect(getByTestId('qr-value').textContent).toBe('0xbbb');
    expect(getByTestId('receive-card-network-eta').textContent).toBe(
      'Base (~1 min)',
    );
    expect(getByTestId('receive-page-heading').textContent).toContain(
      '"token":"USDT"',
    );
    expect(mockReceiveSwitchNetwork).toHaveBeenCalledWith(
      expect.objectContaining({
        fromNetworkId: 'evm--1',
        toNetworkId: 'evm--8453',
        listType: 'aggregate',
        createdAddress: false,
        source: 'tokenDetails',
      }),
    );
    // One exposure per resolved network: entry, then the switch.
    expect(mockReceivePageShown).toHaveBeenCalledTimes(2);
    expect(mockReceivePageShown.mock.calls[0][0]).toEqual(
      expect.objectContaining({ networkId: 'evm--1', switched: false }),
    );
    expect(mockReceivePageShown.mock.calls[1][0]).toEqual(
      expect.objectContaining({ networkId: 'evm--8453', switched: true }),
    );
  });

  it('titles a page entered by network after the address, not a token', async () => {
    mockRouteParams = {
      networkId: 'evm--1',
      accountId: 'hd-1--evm1',
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
      switchEntry: 'network',
      source: 'network',
    };
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xaaa'),
    );
    expect(getByTestId('receive-page-heading').textContent).toBe(
      'receive_address__title',
    );
    expectTitleLogo(getByTestId, null);
  });

  it('keeps the title logo and the header avatar in step with a switch', async () => {
    mockRouteParams = buildParams('hd', {
      token: member('evm--1', {
        accountId: 'hd-1--evm1',
        logoURI: 'https://logo/usdt-eth.png',
      }),
      aggregateToken: { ...AGGREGATE_USDT, logoURI: 'https://logo/usdt.png' },
    });
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xaaa'),
    );
    // the token the user came in with
    expectTitleLogo(getByTestId, {
      uri: 'https://logo/usdt-eth.png',
      symbol: 'USDT',
    });
    expect(getByTestId('receive-card-network-avatar').textContent).toBe(
      'Ethereum',
    );

    await openSelectorAndSelect(
      getByTestId,
      member('evm--8453', {
        accountId: 'hd-1--base',
        logoURI: 'https://logo/usdt-base.png',
      }),
    );
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xbbb'),
    );
    // the title now shows the group's symbol, so the group's logo with it
    expectTitleLogo(getByTestId, {
      uri: 'https://logo/usdt.png',
      symbol: 'USDT',
    });
    expect(getByTestId('receive-card-network-avatar').textContent).toBe('Base');
  });

  // The member on screen is the same asset as its group, so its logo stands
  // in rather than the title losing its icon on a switch.
  it('keeps a title logo after a switch when the group has none of its own', async () => {
    mockRouteParams = buildParams('hd', {
      token: member('evm--1', {
        accountId: 'hd-1--evm1',
        logoURI: 'https://logo/usdt-eth.png',
      }),
    });
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xaaa'),
    );

    await openSelectorAndSelect(
      getByTestId,
      member('evm--8453', {
        accountId: 'hd-1--base',
        logoURI: 'https://logo/usdt-base.png',
      }),
    );
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xbbb'),
    );
    expectTitleLogo(getByTestId, {
      uri: 'https://logo/usdt-base.png',
      symbol: 'USDT',
    });
  });

  it('shows no title logo on a page opened without a token', async () => {
    mockRouteParams = {
      networkId: 'evm--1',
      accountId: 'hd-1--evm1',
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
      source: 'copyAddress',
    };
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xaaa'),
    );
    expectTitleLogo(getByTestId, null);
    expect(getByTestId('receive-card-network-avatar').textContent).toBe(
      'Ethereum',
    );
  });

  it('drops the previous network banner as soon as the network switches', async () => {
    let resolveBaseBanners: (banners: unknown[]) => void = () => undefined;
    mockFetchWalletBanner.mockImplementation(({ accountId }) =>
      accountId === 'hd-1--base'
        ? new Promise<unknown[]>((resolve) => {
            resolveBaseBanners = resolve;
          })
        : Promise.resolve([
            { id: 'eth', position: 'receive', networkId: 'evm--1', src: '' },
          ]),
    );
    mockRouteParams = buildParams('hd');
    const { getByTestId, queryByTestId } = render(<ReceiveToken />);
    await waitFor(() => expect(getByTestId('receive-banner')).not.toBeNull());

    await openSelectorAndSelect(
      getByTestId,
      member('evm--8453', { accountId: 'hd-1--base' }),
    );

    // The new network is on screen while its banner request is still out:
    // the Ethereum banner must not sit under it.
    await waitFor(() =>
      expect(getByTestId('receive-card-network-eta').textContent).toBe(
        'Base (~1 min)',
      ),
    );
    expect(queryByTestId('receive-banner')).toBeNull();

    await act(async () => {
      resolveBaseBanners([
        { id: 'base', position: 'receive', networkId: 'evm--8453', src: '' },
      ]);
    });
    await waitFor(() => expect(getByTestId('receive-banner')).not.toBeNull());
  });

  // OK-64672: the BTC fresh-address banner carries its action as
  // mode/payload and names it again as a <url> link inside the title.
  it('hands an inline banner link to the banner action', async () => {
    mockFetchWalletBanner.mockResolvedValue([
      {
        id: 'help-link',
        position: 'receive',
        networkId: 'evm--1',
        src: '',
        mode: 3,
        payload: 'https://help.onekey.so/articles/12620219',
        title:
          '<url>https://help.onekey.so/articles/12620219<text>Learn more</text></url>',
      },
    ]);
    mockRouteParams = buildParams('hd');
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() => expect(getByTestId('receive-banner')).not.toBeNull());

    const link = getByTestId('receive-banner-link');
    // The card owns the tap, so the link must not also open its own URL.
    expect(link.getAttribute('data-auto-execute')).toBe('false');
    fireEvent.click(link);
    expect(mockHandleBannerOnPress).toHaveBeenCalledTimes(1);
    expect(mockHandleBannerOnPress).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'help-link' }),
    );
  });

  it('leaves an inline link to itself when the banner has no action', async () => {
    mockFetchWalletBanner.mockResolvedValue([
      {
        id: 'note',
        position: 'receive',
        networkId: 'evm--1',
        src: '',
        title: '<url>https://help.onekey.so/articles/1<text>More</text></url>',
      },
    ]);
    mockRouteParams = buildParams('hd');
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() => expect(getByTestId('receive-banner')).not.toBeNull());

    const link = getByTestId('receive-banner-link');
    expect(link.getAttribute('data-auto-execute')).toBe('true');
    fireEvent.click(link);
    expect(mockHandleBannerOnPress).not.toHaveBeenCalled();
  });

  it('verifies the new network and derive type on a hardware wallet after a switch', async () => {
    mockVerifyHWAccountAddresses.mockResolvedValue(['0xbbb']);
    mockRouteParams = buildParams('hw');
    const { getByTestId, queryByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('receive-verify-on-device-button')).not.toBeNull(),
    );
    // Unverified hardware page: no address, no QR.
    expect(queryByTestId('receive-history-button')).toBeNull();
    expect(queryByTestId('address')).toBeNull();

    await openSelectorAndSelect(
      getByTestId,
      member('evm--8453', { accountId: 'hw-1--base' }),
    );

    // Back to the unverified state for the new network, nothing re-reported.
    await waitFor(() =>
      expect(getByTestId('receive-card-network-eta').textContent).toBe(
        'Base (~1 min)',
      ),
    );
    expect(queryByTestId('address')).toBeNull();
    expect(mockShowReceived).not.toHaveBeenCalled();

    fireEvent.click(getByTestId('receive-verify-on-device-button'));
    await waitFor(() =>
      expect(mockVerifyHWAccountAddresses).toHaveBeenCalledTimes(1),
    );
    expect(mockVerifyHWAccountAddresses).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 'hw-1',
        networkId: 'evm--8453',
        deriveType: 'default',
        expectedAddress: '0xbbb',
      }),
    );
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xbbb'),
    );
    expect(mockShowReceived).toHaveBeenCalledWith(
      expect.objectContaining({ isSuccess: true }),
    );
    expect(getByTestId('receive-history-button')).not.toBeNull();
  });

  it('does not start a verification against the previous network while a switch is resolving', async () => {
    mockVerifyHWAccountAddresses.mockResolvedValue(['0xbbb']);
    mockRouteParams = buildParams('hw');
    const { getByTestId, queryByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('receive-verify-on-device-button')).not.toBeNull(),
    );

    let finishLookup: (settings: {
      mergeDeriveAssetsEnabled: boolean;
    }) => void = () => undefined;
    mockGetVaultSettings.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishLookup = resolve;
        }),
    );
    fireEvent.click(getByTestId('receive-card-network-trigger'));
    const { params } = mockPushModal.mock.calls[
      mockPushModal.mock.calls.length - 1
    ][1] as {
      params: {
        onSelect: (
          token: IAccountToken,
          context?: { network?: unknown },
        ) => Promise<void>;
      };
    };
    let switching: Promise<void> = Promise.resolve();
    act(() => {
      switching = params.onSelect(
        member('evm--8453', { accountId: 'hw-1--base' }),
        { network: NETWORKS['evm--8453'] },
      );
    });

    // The target lookup is still out and the page still shows Ethereum: a
    // press now would verify the address the page is about to leave.
    fireEvent.click(getByTestId('receive-verify-on-device-button'));
    expect(mockVerifyHWAccountAddresses).not.toHaveBeenCalled();

    await act(async () => {
      finishLookup({ mergeDeriveAssetsEnabled: false });
      await switching;
    });
    await waitFor(() =>
      expect(getByTestId('receive-card-network-eta').textContent).toBe(
        'Base (~1 min)',
      ),
    );
    expect(queryByTestId('address')).toBeNull();

    // Once the target is on screen, verification is aimed at it.
    fireEvent.click(getByTestId('receive-verify-on-device-button'));
    await waitFor(() =>
      expect(mockVerifyHWAccountAddresses).toHaveBeenCalledTimes(1),
    );
    expect(mockVerifyHWAccountAddresses).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--8453',
        expectedAddress: '0xbbb',
      }),
    );
  });

  it('keeps the verified page and tells the user when the target lookup fails', async () => {
    mockVerifyHWAccountAddresses.mockResolvedValue(['0xaaa']);
    mockRouteParams = buildParams('hw');
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('receive-verify-on-device-button')).not.toBeNull(),
    );
    fireEvent.click(getByTestId('receive-verify-on-device-button'));
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xaaa'),
    );

    mockGetVaultSettings.mockRejectedValueOnce(new Error('lookup failed'));
    // The picker closes right after calling back, so the failure has to be
    // handled here rather than surface as an unhandled rejection.
    await openSelectorAndSelect(
      getByTestId,
      member('evm--8453', { accountId: 'hw-1--base' }),
    );
    expect(mockToastError).toHaveBeenCalledWith({
      title: 'global_unknown_error',
    });
    expect(getByTestId('receive-card-network-eta').textContent).toBe(
      'Ethereum (~1 min)',
    );
    // Still the address the device confirmed: no second verification needed.
    expect(getByTestId('address').textContent).toBe('0xaaa');

    // A retry goes through.
    await openSelectorAndSelect(
      getByTestId,
      member('evm--8453', { accountId: 'hw-1--base' }),
    );
    await waitFor(() =>
      expect(getByTestId('receive-card-network-eta').textContent).toBe(
        'Base (~1 min)',
      ),
    );
  });

  it('leaves the page unverified when the shown address changed during a verification', async () => {
    let finishVerify: (addresses: string[]) => void = () => undefined;
    mockVerifyHWAccountAddresses.mockImplementation(
      () =>
        new Promise<string[]>((resolve) => {
          finishVerify = resolve;
        }),
    );
    mockRouteParams = buildParams('hw');
    const { getByTestId, queryByTestId, rerender } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('receive-verify-on-device-button')).not.toBeNull(),
    );
    fireEvent.click(getByTestId('receive-verify-on-device-button'));
    await waitFor(() =>
      expect(mockVerifyHWAccountAddresses).toHaveBeenCalledTimes(1),
    );

    // The account behind the page is replaced while the device is asked.
    const original = ACCOUNTS['hw-1--evm1'];
    ACCOUNTS['hw-1--evm1'] = { ...original, address: '0xccc' };
    try {
      rerender(<ReceiveToken />);
      // The device confirms the address the attempt started with.
      await act(async () => {
        finishVerify(['0xaaa']);
      });
      await waitFor(() =>
        expect(getByTestId('receive-verify-on-device-button')).not.toBeNull(),
      );
      // 0xccc was never confirmed on the device, so it stays hidden.
      expect(queryByTestId('address')).toBeNull();
      expect(queryByTestId('qr-value')).toBeNull();
    } finally {
      ACCOUNTS['hw-1--evm1'] = original;
    }
  });

  it('offers an imported account the switch only across networks it exists on', async () => {
    // Entered from a search result: no members travel with the row, the
    // page resolves the group itself.
    const importedEntry = {
      networkId: 'evm--1',
      accountId: 'imported--60--0xabc',
      walletId: 'imported',
      indexedAccountId: '',
      token: member('evm--1', { accountId: 'imported--60--0xabc' }),
      switchEntry: 'token',
      source: 'home',
    };

    // The token's other members are on networks this account does not exist
    // on, and no address can be created for it: nothing to switch to.
    mockFindAggregateGroup.mockResolvedValue({
      aggregateToken: AGGREGATE_USDT,
      members: [member('evm--1'), member('tron--0x2b6653dc')],
    } as never);
    mockRouteParams = importedEntry;
    const first = render(<ReceiveToken />);
    await waitFor(() =>
      expect(first.getByTestId('address').textContent).toBe('0xabc'),
    );
    await waitFor(() => expect(mockFindAggregateGroup).toHaveBeenCalled());
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(first.queryByTestId('receive-card-network-trigger')).toBeNull();
    fireEvent.click(first.getByTestId('receive-history-button'));
    expect(mockPush).toHaveBeenCalledWith(
      'ReceiveHistory',
      expect.objectContaining({
        accountId: importedEntry.accountId,
        networkId: importedEntry.networkId,
        address: '0xabc',
      }),
    );
    first.unmount();

    // With another EVM member the same account has an address there.
    mockFindAggregateGroup.mockResolvedValue({
      aggregateToken: AGGREGATE_USDT,
      members: [
        member('evm--1'),
        member('evm--8453'),
        member('tron--0x2b6653dc'),
      ],
    } as never);
    mockRouteParams = importedEntry;
    const second = render(<ReceiveToken />);
    await waitFor(() =>
      expect(second.getByTestId('receive-card-network-trigger')).not.toBeNull(),
    );
    fireEvent.click(second.getByTestId('receive-card-network-trigger'));
    expect(mockPushModal).toHaveBeenCalledWith('ReceiveModal', {
      screen: 'ReceiveSelectAggregateToken',
      // The picker resolves its rows through this account.
      params: expect.objectContaining({
        accountId: 'imported--60--0xabc',
        indexedAccountId: '',
      }),
    });
  });

  it('keeps the network on screen when it is picked again while a switch away is resolving', async () => {
    mockRouteParams = buildParams('hd');
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xaaa'),
    );

    let finishLookup: (settings: {
      mergeDeriveAssetsEnabled: boolean;
    }) => void = () => undefined;
    mockGetVaultSettings.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishLookup = resolve;
        }),
    );
    fireEvent.click(getByTestId('receive-card-network-trigger'));
    const { params } = mockPushModal.mock.calls[
      mockPushModal.mock.calls.length - 1
    ][1] as {
      params: {
        onSelect: (
          token: IAccountToken,
          context?: { network?: unknown },
        ) => Promise<void>;
      };
    };
    let switching: Promise<void> = Promise.resolve();
    act(() => {
      switching = params.onSelect(
        member('evm--8453', { accountId: 'hd-1--base' }),
        { network: NETWORKS['evm--8453'] },
      );
    });

    // The user changes their mind and picks Ethereum again before the
    // lookup for Base has come back.
    await act(async () => {
      await params.onSelect(member('evm--1', { accountId: 'hd-1--evm1' }), {
        network: NETWORKS['evm--1'],
      });
    });
    await act(async () => {
      finishLookup({ mergeDeriveAssetsEnabled: false });
      await switching;
    });

    expect(getByTestId('receive-card-network-eta').textContent).toBe(
      'Ethereum (~1 min)',
    );
    expect(getByTestId('address').textContent).toBe('0xaaa');
  });

  describe('to a network with several address types', () => {
    const SEGWIT = {
      id: 'hd-1--btc-segwit',
      address: 'bc1qsegwit',
      template: "m/84'/0'/$$INDEX$$'/0/0",
      indexedAccountId: 'hd-1--0',
      addressDetail: { receiveAddressPath: "m/84'/0'/0'/0/0" },
    };
    const OTHER_TYPES = {
      networkAccounts: [
        {
          deriveType: 'BIP44',
          deriveInfo: { label: 'Legacy' },
          account: {
            id: 'hd-1--btc-legacy',
            address: '1legacy',
            indexedAccountId: 'hd-1--0',
            addressDetail: { receiveAddressPath: "m/44'/0'/0'/0/0" },
          },
        },
        {
          deriveType: 'BIP86',
          deriveInfo: { label: 'Taproot' },
          account: {
            id: 'hd-1--btc-taproot',
            address: 'bc1ptaproot',
            indexedAccountId: 'hd-1--0',
            addressDetail: { receiveAddressPath: "m/86'/0'/0'/0/0" },
          },
        },
      ],
    };

    async function switchToBitcoinFromTaprootRow() {
      mockGetVaultSettings.mockImplementation(async (params) => ({
        mergeDeriveAssetsEnabled:
          (params as { networkId: string }).networkId === 'btc--0',
      }));
      mockRouteParams = buildParams('hd', {
        allAggregateTokenList: [member('evm--1'), member('btc--0')],
      });
      const utils = render(<ReceiveToken />);
      await waitFor(() =>
        expect(utils.getByTestId('address').textContent).toBe('0xaaa'),
      );
      await openSelectorAndSelect(
        utils.getByTestId,
        member('btc--0', { accountId: 'hd-1--btc-taproot' }),
      );
      return utils;
    }

    it('starts from the default address type when the wallet has one', async () => {
      mockGetAccountsByIndexedAccounts.mockResolvedValue({
        accounts: [SEGWIT],
      });
      mockGetNetworkAccountsWithDeriveTypes.mockResolvedValue(OTHER_TYPES);
      const { getByTestId } = await switchToBitcoinFromTaprootRow();
      await waitFor(() =>
        expect(getByTestId('address').textContent).toBe('bc1qsegwit'),
      );
      expect(mockGetAccountsByIndexedAccounts).toHaveBeenCalledWith({
        indexedAccountIds: ['hd-1--0'],
        networkId: 'btc--0',
        deriveType: 'default',
      });
      expect(mockGetNetworkAccountsWithDeriveTypes).not.toHaveBeenCalled();
    });

    it('shows the address of the picked network row even when the wallet has a default address type', async () => {
      mockGetVaultSettings.mockImplementation(async (params) => ({
        mergeDeriveAssetsEnabled:
          (params as { networkId: string }).networkId === 'btc--0',
      }));
      mockGetAccountsByIndexedAccounts.mockResolvedValue({
        accounts: [SEGWIT],
      });
      mockRouteParams = {
        networkId: 'evm--1',
        accountId: 'hd-1--evm1',
        walletId: 'hd-1',
        indexedAccountId: 'hd-1--0',
        switchEntry: 'network',
        source: 'network',
      };
      const { getByTestId } = render(<ReceiveToken />);
      await waitFor(() =>
        expect(getByTestId('address').textContent).toBe('0xaaa'),
      );

      fireEvent.click(getByTestId('receive-card-network-trigger'));
      expect(mockPushModal).toHaveBeenCalledWith('ReceiveModal', {
        screen: 'ReceiveSelectNetwork',
        params: expect.objectContaining({ walletId: 'hd-1' }),
      });
      const { params } = mockPushModal.mock.calls[
        mockPushModal.mock.calls.length - 1
      ][1] as {
        params: {
          onSelect: (selection: {
            network: unknown;
            accountId: string;
            createdAddress?: boolean;
          }) => Promise<void>;
        };
      };
      // The row in the list showed the Taproot address.
      await act(async () => {
        await params.onSelect({
          network: NETWORKS['btc--0'],
          accountId: 'hd-1--btc-taproot',
          createdAddress: false,
        });
      });

      await waitFor(() =>
        expect(getByTestId('address').textContent).toBe('bc1ptaproot'),
      );
      expect(getByTestId('qr-value').textContent).toBe('bc1ptaproot');
      // The default address type is not looked up for a concrete pick.
      expect(mockGetAccountsByIndexedAccounts).not.toHaveBeenCalled();
    });

    it('applies an address type picked on the network on screen, and ignores one that lands after a switch', async () => {
      mockGetAccountsByIndexedAccounts.mockResolvedValue({
        accounts: [SEGWIT],
      });
      const { getByTestId } = await switchToBitcoinFromTaprootRow();
      await waitFor(() =>
        expect(getByTestId('address').textContent).toBe('bc1qsegwit'),
      );
      const selectorCalls = mockAddressTypeSelectorProps.mock.calls;
      const bitcoinSelector = selectorCalls[selectorCalls.length - 1][0];
      expect(bitcoinSelector.networkId).toBe('btc--0');
      const taproot = OTHER_TYPES.networkAccounts[1];

      // On the Bitcoin page the pick applies. The real selector has saved it
      // as the default type by then, which is what the lookup returns.
      mockGetAccountsByIndexedAccounts.mockResolvedValue({
        accounts: [taproot.account],
      });
      await act(async () => {
        await bitcoinSelector.onSelect?.(taproot);
      });
      await waitFor(() =>
        expect(getByTestId('address').textContent).toBe('bc1ptaproot'),
      );

      // The same callback arriving after the page moved to Base is dropped.
      await openSelectorAndSelect(
        getByTestId,
        member('evm--8453', { accountId: 'hd-1--base' }),
      );
      await waitFor(() =>
        expect(getByTestId('address').textContent).toBe('0xbbb'),
      );
      await act(async () => {
        await bitcoinSelector.onSelect?.(OTHER_TYPES.networkAccounts[0]);
      });
      expect(getByTestId('receive-card-network-eta').textContent).toBe(
        'Base (~1 min)',
      );
      expect(getByTestId('address').textContent).toBe('0xbbb');
      expect(getByTestId('qr-value').textContent).toBe('0xbbb');
    });

    it('drops an address refresh of the previous network that lands after a switch', async () => {
      mockGetAccountsByIndexedAccounts.mockResolvedValue({
        accounts: [SEGWIT],
      });
      const { getByTestId } = await switchToBitcoinFromTaprootRow();
      await waitFor(() =>
        expect(getByTestId('address').textContent).toBe('bc1qsegwit'),
      );

      // A switch to Base starts; its target lookup stays out.
      let finishTargetLookup: (settings: {
        mergeDeriveAssetsEnabled: boolean;
      }) => void = () => undefined;
      mockGetVaultSettings.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishTargetLookup = resolve;
          }),
      );
      fireEvent.click(getByTestId('receive-card-network-trigger'));
      const { params } = mockPushModal.mock.calls[
        mockPushModal.mock.calls.length - 1
      ][1] as {
        params: {
          onSelect: (
            token: IAccountToken,
            context?: { network?: unknown },
          ) => Promise<void>;
        };
      };
      let switching: Promise<void> = Promise.resolve();
      act(() => {
        switching = params.onSelect(
          member('evm--8453', { accountId: 'hd-1--base' }),
          { network: NETWORKS['evm--8453'] },
        );
      });

      // Meanwhile the Bitcoin page is told its fresh address changed and
      // looks its account up again; that lookup stays out too.
      let finishBitcoinLookup: (result: { accounts: unknown[] }) => void = () =>
        undefined;
      mockGetAccountsByIndexedAccounts.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishBitcoinLookup = resolve;
          }),
      );
      const refreshCalls = mockAppEventBusOn.mock.calls.filter(
        ([name]) => name === 'BtcFreshAddressUpdated',
      );
      const refreshBitcoinAddress = refreshCalls[refreshCalls.length - 1][1];
      await act(async () => {
        refreshBitcoinAddress();
      });

      await act(async () => {
        finishTargetLookup({ mergeDeriveAssetsEnabled: false });
        await switching;
      });
      await waitFor(() =>
        expect(getByTestId('address').textContent).toBe('0xbbb'),
      );

      // The Bitcoin lookup lands once Base is on screen.
      await act(async () => {
        finishBitcoinLookup({ accounts: [SEGWIT] });
      });
      expect(getByTestId('receive-card-network-eta').textContent).toBe(
        'Base (~1 min)',
      );
      expect(getByTestId('address').textContent).toBe('0xbbb');
      expect(getByTestId('qr-value').textContent).toBe('0xbbb');
    });

    it('still resolves the network on screen when a switch away from it fails', async () => {
      let finishBitcoinLookup: (result: { accounts: unknown[] }) => void = () =>
        undefined;
      const bitcoinLookup = new Promise<{ accounts: unknown[] }>((resolve) => {
        finishBitcoinLookup = resolve;
      });
      mockGetAccountsByIndexedAccounts.mockImplementation(() => bitcoinLookup);
      const { getByTestId, queryByTestId } =
        await switchToBitcoinFromTaprootRow();
      // Bitcoin is on screen and its account is still being looked up.
      expect(getByTestId('receive-card-network-eta').textContent).toBe(
        'Bitcoin (~1 min)',
      );
      expect(queryByTestId('address')).toBeNull();

      // A switch away from it fails at the target lookup.
      mockGetVaultSettings.mockRejectedValueOnce(new Error('lookup failed'));
      await openSelectorAndSelect(
        getByTestId,
        member('evm--8453', { accountId: 'hd-1--base' }),
      );
      expect(mockToastError).toHaveBeenCalledTimes(1);

      // The Bitcoin lookup lands: the page it was started for never left.
      await act(async () => {
        finishBitcoinLookup({ accounts: [SEGWIT] });
      });
      await waitFor(() =>
        expect(getByTestId('address').textContent).toBe('bc1qsegwit'),
      );
    });

    it('reports an unresolved account after a switch when the fallback lookup fails too', async () => {
      mockGetAccountsByIndexedAccounts.mockRejectedValue(
        new Error('account not found'),
      );
      mockGetNetworkAccountsWithDeriveTypes.mockRejectedValue(
        new Error('lookup failed'),
      );
      const { getByTestId, queryByTestId } =
        await switchToBitcoinFromTaprootRow();
      await waitFor(() =>
        expect(mockToastError).toHaveBeenCalledWith({
          title: 'global_unknown_error',
        }),
      );
      // The header stays tappable for another pick.
      expect(getByTestId('receive-switch-placeholder')).not.toBeNull();
      expect(getByTestId('receive-card-network-trigger')).not.toBeNull();
      expect(queryByTestId('address')).toBeNull();
    });

    it.each([
      [
        'comes back empty',
        () =>
          mockGetAccountsByIndexedAccounts.mockResolvedValue({ accounts: [] }),
      ],
      [
        'throws',
        () =>
          mockGetAccountsByIndexedAccounts.mockRejectedValue(
            new Error('account not found'),
          ),
      ],
    ])(
      'shows the address of the selected row when the default type lookup %s',
      async (_label, arrangeDefaultLookup) => {
        arrangeDefaultLookup();
        mockGetNetworkAccountsWithDeriveTypes.mockResolvedValue(OTHER_TYPES);
        const { getByTestId, queryByTestId } =
          await switchToBitcoinFromTaprootRow();
        // The row showed the Taproot address: that one, not just the first
        // address type the wallet happens to have.
        await waitFor(() =>
          expect(getByTestId('address').textContent).toBe('bc1ptaproot'),
        );
        expect(queryByTestId('receive-switch-placeholder')).toBeNull();
        expect(mockToastError).not.toHaveBeenCalled();
      },
    );
  });

  it('keeps the placeholder with a tappable header when the account cannot be resolved', async () => {
    mockRouteParams = buildParams('hd');
    const { getByTestId, queryByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xaaa'),
    );

    // The selected row carries an account the data layer cannot find.
    await openSelectorAndSelect(
      getByTestId,
      member('tron--0x2b6653dc', { accountId: 'hd-1--missing' }),
    );

    await waitFor(() =>
      expect(getByTestId('receive-switch-placeholder')).not.toBeNull(),
    );
    expect(queryByTestId('address')).toBeNull();
    expect(queryByTestId('qr-value')).toBeNull();
    expect(getByTestId('receive-card-network-eta').textContent).toBe(
      'Tron (~1 min)',
    );
    expect(getByTestId('receive-card-network-trigger')).not.toBeNull();
  });

  it('ignores selecting the current network and rows from another wallet', async () => {
    mockRouteParams = buildParams('hd');
    const { getByTestId } = render(<ReceiveToken />);
    await waitFor(() =>
      expect(getByTestId('address').textContent).toBe('0xaaa'),
    );

    await openSelectorAndSelect(
      getByTestId,
      member('evm--1', { accountId: 'hd-1--evm1' }),
    );
    expect(getByTestId('address').textContent).toBe('0xaaa');
    expect(mockReceiveSwitchNetwork).not.toHaveBeenCalled();

    await openSelectorAndSelect(
      getByTestId,
      member('evm--8453', { accountId: 'hd-2--base' }),
    );
    expect(getByTestId('address').textContent).toBe('0xaaa');
    expect(getByTestId('receive-card-network-eta').textContent).toBe(
      'Ethereum (~1 min)',
    );
  });
});

describe('ReceiveToken address type menu', () => {
  const COLLAPSED_STATE: IMockCollapseState = {
    isReady: true,
    collapsed: true,
    isAddressTypeHidden: true,
  };
  const NATIVE_SEGWIT = {
    deriveType: 'BIP84',
    deriveInfo: { label: 'Native SegWit' },
    account: {
      id: 'hd-1--btc-segwit',
      address: 'bc1qsegwit',
      indexedAccountId: 'hd-1--0',
      addressDetail: { receiveAddressPath: "m/84'/0'/0'/0/0" },
    },
  };

  function buildBitcoinParams(extra: IMockRouteParams = {}) {
    return {
      networkId: 'btc--0',
      accountId: 'hd-1--btc-taproot',
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
      token: member('btc--0', {
        name: 'Bitcoin',
        symbol: 'BTC',
        address: '',
        isNative: true,
        accountId: 'hd-1--btc-taproot',
      }),
      source: 'tokenDetails',
      allowAddressTypeMenu: true,
      ...extra,
    };
  }

  async function renderBitcoinPage(extra: IMockRouteParams = {}) {
    mockRouteParams = buildBitcoinParams(extra);
    const page = render(<ReceiveToken />);
    await waitFor(() =>
      expect(page.getByTestId('address').textContent).toBe('bc1ptaproot'),
    );
    return page;
  }

  function latestCardSelector() {
    const calls = mockAddressTypeSelectorProps.mock.calls;
    return calls[calls.length - 1]?.[0];
  }

  function isMenuTrigger(props: ReturnType<typeof latestCardSelector>) {
    const trigger = props?.renderSelectorTrigger as
      | { props?: { testID?: string } }
      | undefined;
    return trigger?.props?.testID === 'receive-address-type-menu-button';
  }

  beforeEach(() => {
    mockAddressTypeSelectorProps.mockReset();
    mockFetchWalletBanner.mockResolvedValue([]);
    mockCanDeriveTypesCollapse.mockReturnValue(true);
    mockUseDeriveTypesCollapseState.mockReturnValue(COLLAPSED_STATE);
  });

  afterEach(() => {
    mockCanDeriveTypesCollapse.mockReturnValue(false);
    mockUseDeriveTypesCollapseState.mockReturnValue(NOT_COLLAPSED_STATE);
  });

  it('puts a "…" in the card switch slot while a collapsed account hides its type', async () => {
    const page = await renderBitcoinPage();
    const card = latestCardSelector();
    expect(isMenuTrigger(card)).toBe(true);
    // The "…" stands for the list itself: nothing hides or locks it.
    expect(card?.whenCollapsed).toBeUndefined();
    expect(card?.disableSelector).toBe(false);
    page.unmount();
  });

  it('keeps the card switch as it is for fixed-destination entries, uncollapsed accounts and before the answer', async () => {
    const cases: [IMockRouteParams, IMockCollapseState][] = [
      [{ allowAddressTypeMenu: undefined }, COLLAPSED_STATE],
      [{}, NOT_COLLAPSED_STATE],
      [{}, { isReady: false, collapsed: false, isAddressTypeHidden: true }],
    ];
    for (const [extra, state] of cases) {
      mockUseDeriveTypesCollapseState.mockReturnValue(state);
      const page = await renderBitcoinPage(extra);
      const card = latestCardSelector();
      expect(isMenuTrigger(card)).toBe(false);
      expect(card?.whenCollapsed).toBe('hide');
      page.unmount();
    }
  });

  it('does not let a token details entry lock the "…"', async () => {
    const page = await renderBitcoinPage({ disableSelector: true });
    const card = latestCardSelector();
    expect(isMenuTrigger(card)).toBe(true);
    expect(card?.disableSelector).toBe(false);
    page.unmount();
  });

  it('switches in place and keeps the "…" until the page is left', async () => {
    const page = await renderBitcoinPage();

    await act(async () => {
      await latestCardSelector()?.onSelect?.(NATIVE_SEGWIT);
    });
    await waitFor(() =>
      expect(page.getByTestId('address').textContent).toBe('bc1qsegwit'),
    );
    expect(page.getByTestId('qr-value').textContent).toBe('bc1qsegwit');

    fireEvent.click(page.getByTestId('receive-history-button'));
    expect(mockPush).toHaveBeenCalledWith(
      'ReceiveHistory',
      expect.objectContaining({
        accountId: 'hd-1--btc-segwit',
        address: 'bc1qsegwit',
        addressType: 'Native SegWit',
        tokenIdOnNetwork: '',
      }),
    );

    // The page keeps the answer it opened with, so the picked type is no
    // longer that default: the card would show the type switch, but the "…"
    // stays where the user just was.
    mockUseDeriveTypesCollapseState.mockReturnValue({
      isReady: true,
      collapsed: true,
      isAddressTypeHidden: false,
    });
    page.rerender(<ReceiveToken />);
    expect(isMenuTrigger(latestCardSelector())).toBe(true);
    page.unmount();
  });

  it('locks the "…" while a network switch looks up its target', async () => {
    const page = await renderBitcoinPage({ switchEntry: 'network' });
    expect(latestCardSelector()?.disableSelector).toBe(false);

    let failLookup: (error: Error) => void = () => undefined;
    mockGetVaultSettings.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failLookup = reject;
        }),
    );
    fireEvent.click(page.getByTestId('receive-card-network-trigger'));
    const { params } = mockPushModal.mock.calls[
      mockPushModal.mock.calls.length - 1
    ][1] as {
      params: {
        onSelect: (selection: {
          network: unknown;
          accountId: string;
        }) => Promise<void>;
      };
    };
    let switching: Promise<void> = Promise.resolve();
    act(() => {
      switching = params.onSelect({
        network: NETWORKS['evm--1'],
        accountId: 'hd-1--evm1',
      });
    });

    // Bitcoin is still on screen, but a pick now would become its default
    // while the page is leaving it.
    expect(isMenuTrigger(latestCardSelector())).toBe(true);
    expect(latestCardSelector()?.disableSelector).toBe(true);

    // A failed lookup keeps the page on Bitcoin, and the "…" usable.
    await act(async () => {
      failLookup(new Error('lookup failed'));
      await switching;
    });
    expect(page.getByTestId('address').textContent).toBe('bc1ptaproot');
    expect(latestCardSelector()?.disableSelector).toBe(false);
    page.unmount();
  });
});
