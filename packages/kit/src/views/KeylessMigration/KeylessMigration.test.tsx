import type { ReactElement, ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  waitFor,
  within,
} from '@testing-library/react-native';

import {
  type IDialogShowProps,
  type IPageFooterProps,
  Toast,
  YStack,
} from '@onekeyhq/components';
import {
  useKeylessSunset,
  useKeylessSunsetNotice,
} from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessSunset';
import { getListedNetworkMap } from '@onekeyhq/shared/src/config/networkIds';
import { PrimeLoginDialogCancelError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  evaluateMigrationSelection,
  migrationSummary,
} from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import {
  EKeylessMigrationConfirmationError,
  EKeylessMigrationItemStatus,
  EKeylessMigrationPhase,
  type IKeylessMigrationAccountOption,
  type IKeylessMigrationNetworkOption,
  type IKeylessMigrationPlan,
  type IKeylessMigrationProgress,
  type IMigrationExecutionRequest,
  type IMigrationNativeReview,
} from '@onekeyhq/shared/types/keylessMigration';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { KeylessMigrationGallery } from '../Developer/pages/Gallery/Components/stories/KeylessMigrationGallery';

import { KeylessMigrationAddressSetupPage } from './KeylessMigrationAddressSetupPage';
import { isKeylessMigrationExitBypassed } from './KeylessMigrationExitPrevent';
import { KeylessMigrationNetworksPage } from './KeylessMigrationNetworksPage';
import { KeylessMigrationPreTransferPage } from './KeylessMigrationPreTransferPage';
import { KeylessMigrationPreviewPage } from './KeylessMigrationPreviewPage';
import { KeylessMigrationProgressPage } from './KeylessMigrationProgressPage';
import { KeylessMigrationScanningPage } from './KeylessMigrationScanningPage';
import { KeylessMigrationSourceAccountsPage } from './KeylessMigrationSourceAccountsPage';
import { KeylessMigrationTargetAccountPage } from './KeylessMigrationTargetAccountPage';
import { KeylessMigrationTargetSetupPage } from './KeylessMigrationTargetSetupPage';
import { KeylessSunsetHomeBanner } from './KeylessSunsetHomeBanner';
import { getTransferCopy } from './transfer/transferCopy';
import { TransferProgress } from './transfer/TransferProgress';
import {
  MIGRATION_QUOTE_TTL_MS,
  NativeApproval,
} from './transfer/TransferReview';
import { useOpenLocalMigration } from './useOpenLocalMigration';

jest.mock(
  '../AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/AccountSelectorAddAccountButton',
  () => ({
    InlineAddAccountButton: ({
      walletId,
      onCreated,
    }: {
      walletId: string;
      onCreated: (id: string) => Promise<void>;
    }) =>
      jest
        .requireActual<typeof import('react')>('react')
        .createElement('View', {
          testID: 'account-add-account',
          onPress: () => onCreated(`${walletId}--1`),
        }),
  }),
);

let mockRefocus: () => void;
const mockBackupMenu = jest.fn<
  void,
  [{ onSelected: (method: string) => void }]
>();
const mockScrollToIndex = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockPushModal = jest.fn();
const mockNavigate = jest.fn();
const mockGalleryNavigate = jest.fn();
let mockGalleryWide = true;
const mockPop = jest.fn();
const mockPopStack = jest.fn();
const mockDispatch = jest.fn();
const mockPreventRemoveState: {
  enabled: boolean;
  callback?: (e: {
    data: { action: { type: string; target?: string } };
  }) => void;
} = { enabled: false };
const mockLoginOneKeyId = jest.fn(async () => undefined);
const mockCopyText = jest.fn();
const mockDialogConfirm = jest.fn();
const mockDialogShow = jest.fn();
const mockDialogClose = jest.fn(async () => undefined);
const mockSwitchAccount = jest.fn(async (_params: unknown) => undefined);

const mockState = {
  locale: 'zh-CN',
  focused: true,
  forceSignOnly: false,
  developerMode: true,
  sunsetPhase: EKeylessSunsetPhase.RecoveryOnly as
    | EKeylessSunsetPhase
    | 'remote',
  sunsetTimestamp: undefined as number | undefined,
  activeWalletId: 'hd-keyless-1',
  wallets: [] as Array<{
    id: string;
    name: string;
    avatarInfo?: { img: string };
    backuped?: boolean;
    deprecated?: boolean;
    isMocked?: boolean;
    isKeyless?: boolean;
  }>,
  accountOptionsByWalletId: {} as Record<
    string,
    IKeylessMigrationAccountOption[]
  >,
  networkOptions: [] as IKeylessMigrationNetworkOption[],
  plan: undefined as IKeylessMigrationPlan | undefined,
  progress: {
    phase: EKeylessMigrationPhase.Idle,
    planId: undefined as string | undefined,
    authorizedRequestId: undefined as string | undefined,
    currentItemId: undefined as string | undefined,
    activeItemIds: undefined as string[] | undefined,
    scanScannedCount: 0,
    scanTotalCount: 0,
    scanCurrentAccountName: undefined as string | undefined,
    scanCurrentIndexedAccountId: undefined as string | undefined,
    scanCurrentAccountIdHash: undefined as string | undefined,
    scanCurrentImportedAddress: undefined as string | undefined,
    scanCurrentNetworkName: undefined as string | undefined,
    scanCurrentNetworkId: undefined as string | undefined,
    scanCurrentNetworkLogoURI: undefined as string | undefined,
    totalCount: 0,
    completedCount: 0,
    succeededCount: 0,
    failedCount: 0,
    skippedCount: 0,
    items: [] as unknown[],
  },
  routeParams: {} as Record<string, unknown>,
  sourceParams: {} as Record<string, unknown>,
  scanParams: undefined as Record<string, unknown> | undefined,
  navIndex: 0,
};

const mockGetWallets = jest.fn(async () => ({ wallets: mockState.wallets }));
const mockGetWalletAccountOptions = jest.fn(
  async ({ walletId }: { walletId: string }) =>
    mockState.accountOptionsByWalletId[walletId] ?? [],
);

const mockAppStateListeners = new Set<(state: string) => void>();
jest.mock('react-native', () => ({
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      mockAppStateListeners.add(listener);
      return { remove: () => mockAppStateListeners.delete(listener) };
    },
  },
  useWindowDimensions: () => ({ height: 568, width: 320 }),
  StyleSheet: {
    flatten: (style: unknown) => style,
  },
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'View',
  Circle: 'View',
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: mockState.locale,
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@react-navigation/native', () => ({
  CommonActions: {
    setParams: (params: object) => ({ params }),
    reset: (payload: object) => ({ type: 'RESET', payload }),
  },
  useIsFocused: () => mockState.focused,
  useNavigation: () => ({
    getState: () => ({
      key: 'migration-stack',
      index: mockState.navIndex,
      routes: [
        {
          key: 'source',
          name: 'KeylessMigrationSourceAccounts',
          params: mockState.sourceParams,
        },
        ...(mockState.scanParams
          ? [
              {
                key: 'scan',
                name: 'KeylessMigrationScanning',
                params: mockState.scanParams,
              },
              {
                key: 'preview',
                name: 'KeylessMigrationPreview',
                params: mockState.routeParams,
              },
            ]
          : []),
      ],
    }),
    dispatch: (action: { source?: string; params?: object; type?: string }) => {
      mockDispatch(action);
      if (action.source === 'source' && action.params) {
        Object.assign(mockState.sourceParams, action.params);
      }
      if (action.source === 'scan' && mockState.scanParams && action.params) {
        Object.assign(mockState.scanParams, action.params);
      }
    },
  }),
  useRoute: () => ({ params: mockState.routeParams }),
  useFocusEffect: (cb: () => void) => {
    const React = require('react') as typeof import('react');
    React.useEffect(() => {
      mockRefocus = cb;
      cb();
    }, [cb]);
  },
}));

jest.mock('@onekeyhq/components', () => {
  const React = require('react') as typeof import('react');
  const createEl = (
    tag: string,
    props: Record<string, unknown>,
    ...children: ReactNode[]
  ): ReactNode => React.createElement(tag, props, ...children);
  const Page = ({ children }: { children?: ReactNode }) =>
    createEl('View', {}, children);
  Page.Header = ({
    title,
    headerLeft,
    headerRight,
    headerSearchBarOptions,
  }: {
    title?: string;
    headerLeft?: () => ReactNode;
    headerRight?: () => ReactNode;
    headerSearchBarOptions?: { onSearchTextChange?: (text: string) => void };
  }) =>
    createEl(
      'View',
      {
        testID: 'page-header',
        onSearchTextChange: headerSearchBarOptions?.onSearchTextChange,
      },
      createEl('Text', { testID: 'page-header-title' }, title),
      headerLeft?.(),
      headerRight?.(),
    );
  Page.Body = ({ children }: { children?: ReactNode }) =>
    createEl('View', {}, children);
  const actionButton = (
    footerAction: 'confirm' | 'cancel',
    props: IPageFooterProps['confirmButtonProps'],
    text: string | undefined,
    onPress: () => void,
  ) =>
    props?.testID
      ? createEl(
          'View',
          {
            testID: props.testID,
            footerAction,
            loading: props.loading,
            disabled: props.disabled,
            onPress: props.disabled || props.loading ? undefined : onPress,
          },
          createEl('Text', {}, text),
        )
      : null;
  Page.ConfirmButton = ({
    children,
    onConfirm,
    ...props
  }: IPageFooterProps['confirmButtonProps'] & {
    children: string;
    onConfirm: IPageFooterProps['onConfirm'];
  }) =>
    actionButton('confirm', props, children, () =>
      onConfirm?.(mockPop, mockPopStack),
    );
  Page.FooterActions = ({
    children,
    onConfirm,
    onConfirmText,
    confirmButtonProps,
    confirmButton,
    onCancel,
    onCancelText,
    cancelButtonProps,
    cancelButton,
  }: IPageFooterProps) =>
    createEl(
      'View',
      {},
      children,
      cancelButton ??
        actionButton('cancel', cancelButtonProps, onCancelText, async () => {
          await onCancel?.(mockPop, mockPopStack);
          // FooterCancelButton navigates back when no close argument is declared.
          if (!onCancel?.length) mockPop();
        }),
      confirmButton ??
        actionButton('confirm', confirmButtonProps, onConfirmText, () =>
          onConfirm?.(mockPop, mockPopStack),
        ),
    );
  Page.Footer = (props: IPageFooterProps) =>
    createEl(
      'View',
      { testID: 'page-footer' },
      props.children || Page.FooterActions(props),
    );

  return {
    Page,
    Empty: 'View',
    Checkbox: 'View',
    IconButton: 'View',
    Input: 'View',
    NumberSizeableText: ({
      children,
      formatterOptions,
      ...props
    }: {
      children?: ReactNode;
      formatterOptions?: { tokenSymbol?: string };
    }) =>
      createEl(
        'Text',
        props,
        children,
        formatterOptions?.tokenSymbol
          ? ` ${formatterOptions.tokenSymbol}`
          : null,
      ),
    getTokenValue: (token: string) => Number(token.slice(1)) * 4,
    useTheme: () => ({
      neutral5: { val: '#eee' },
      icon: { val: '#111' },
    }),
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) =>
      createEl('View', {}, renderTrigger),
    Popover: ({
      renderTrigger,
      renderContent,
    }: {
      renderTrigger: ReactNode;
      renderContent:
        | ReactNode
        | ((params: { closePopover: () => void }) => ReactNode);
    }) =>
      createEl(
        'View',
        {},
        renderTrigger,
        typeof renderContent === 'function'
          ? renderContent({ closePopover: jest.fn() })
          : renderContent,
      ),
    usePopoverContext: () => ({ closePopover: jest.fn() }),
    Divider: 'View',
    Notice: ({
      type,
      title,
      description,
    }: {
      type?: string;
      title?: string;
      description?: string;
    }) =>
      createEl(
        'View',
        { testID: `notice-${type}` },
        createEl('Text', {}, title),
        createEl('Text', {}, description),
      ),
    SearchBar: 'View',
    Select: 'View',
    Switch: 'View',
    useMedia: () => ({ gtMd: mockGalleryWide, gtLg: mockGalleryWide }),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
    DesktopDragZoneBox: 'View',
    rootNavigationRef: {
      get current() {
        return { navigate: mockGalleryNavigate, dispatch: mockDispatch };
      },
    },
    HeaderButtonGroup: 'View',
    HeaderIconButton: ({
      onPress,
      testID,
    }: {
      onPress?: () => void;
      testID?: string;
    }) => createEl('View', { testID, onPress }),
    ListView: ({
      ref,
      testID,
      keyExtractor,
      stickyHeaderIndices,
      onViewableItemsChanged,
      onContentSizeChange,
      data,
      renderItem,
      ListHeaderComponent,
      ListEmptyComponent,
      ListFooterComponent,
    }: {
      ref?: import('react').Ref<{ scrollToIndex: typeof mockScrollToIndex }>;
      testID?: string;
      keyExtractor?: (item: { id: string }, index: number) => string;
      stickyHeaderIndices?: number[];
      onViewableItemsChanged?: (info: {
        viewableItems: { index: number }[];
      }) => void;
      onContentSizeChange?: () => void;
      data: { id: string }[];
      renderItem: (info: { item: { id: string }; index: number }) => ReactNode;
      ListHeaderComponent?: ReactNode;
      ListEmptyComponent?: ReactNode;
      ListFooterComponent?: ReactNode;
    }) => {
      React.useImperativeHandle(
        ref,
        () => ({ scrollToIndex: mockScrollToIndex }),
        [],
      );
      React.useEffect(() => {
        onContentSizeChange?.();
      }, [data, onContentSizeChange]);
      return createEl(
        'View',
        {
          testID,
          stickyHeaderIndices,
          onViewableItemsChanged,
          itemKeys: keyExtractor ? data.map(keyExtractor) : undefined,
        },
        ListHeaderComponent,
        data.length
          ? data.map((item, index) =>
              createEl(
                'View',
                { key: keyExtractor?.(item, index) ?? item.id },
                renderItem({ item, index }),
              ),
            )
          : ListEmptyComponent,
        ListFooterComponent,
      );
    },
    ScrollView: ({ children, ...props }: { children?: ReactNode }) =>
      createEl('View', props, children),
    YStack: 'View',
    XStack: ({ children, ...props }: { children?: ReactNode }) =>
      createEl('View', props, children),
    Stack: ({ children, ...props }: { children?: ReactNode }) =>
      createEl('View', props, children),
    SizableText: ({
      children,
      onPress,
      testID,
      color,
      textDecorationLine,
      numberOfLines,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
      color?: string;
      textDecorationLine?: string;
      numberOfLines?: number;
    }) =>
      createEl(
        'Text',
        { testID, color, textDecorationLine, onPress, numberOfLines },
        children,
      ),
    Badge: ({ children }: { children?: ReactNode }) =>
      createEl('Text', {}, children),
    Icon: ({ name }: { name: string }) =>
      createEl('View', { testID: `icon-${name}` }),
    Progress: ({
      value,
      animated,
      testID,
    }: {
      value?: number;
      animated?: boolean;
      testID?: string;
    }) =>
      createEl('View', {
        testID: testID ?? `progress-${value ?? 0}`,
        value,
        animated,
      }),
    Spinner: () => createEl('View', { testID: 'spinner' }),
    Button: ({
      children,
      onPress,
      testID,
      disabled,
      loading,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
      disabled?: boolean;
      loading?: boolean;
    }) =>
      createEl(
        'View',
        {
          testID,
          disabled,
          loading,
          onPress: disabled || loading ? undefined : onPress,
        },
        createEl('Text', {}, children),
      ),
    Dialog: {
      Header: ({
        title,
        description,
      }: {
        title: string;
        description: string;
      }) => createEl('Text', {}, title, description),
      Footer: ({
        beforeConfirmContent,
        confirmButtonProps = {},
        cancelButtonProps,
        onCancelText,
        onCancel,
        onConfirm,
      }: {
        beforeConfirmContent?: ReactNode;
        confirmButtonProps?: { disabled?: boolean; testID?: string };
        cancelButtonProps?: { testID?: string };
        onCancelText?: string;
        onCancel?: () => void;
        onConfirm: () => void;
      }) =>
        createEl(
          'View',
          { testID: 'dialog-footer' },
          cancelButtonProps?.testID
            ? createEl(
                'Text',
                { testID: cancelButtonProps.testID, onPress: onCancel },
                onCancelText,
              )
            : null,
          beforeConfirmContent,
          createEl('View', {
            ...confirmButtonProps,
            onPress: confirmButtonProps.disabled ? undefined : onConfirm,
          }),
        ),
      confirm: (...args: unknown[]) => {
        mockDialogConfirm(...args);
        return { close: jest.fn(async () => undefined) };
      },
      show: (...args: unknown[]) => {
        mockDialogShow(...args);
        return { close: mockDialogClose };
      },
    },
    Toast: {
      success: jest.fn(),
      error: jest.fn(),
      message: jest.fn(),
    },
    useClipboard: () => ({
      copyText: mockCopyText,
    }),
    usePreventRemove: (
      enabled: boolean,
      callback: (e: {
        data: { action: { type: string; target?: string } };
      }) => void,
    ) => {
      mockPreventRemoveState.enabled = enabled;
      mockPreventRemoveState.callback = callback;
    },
  };
});

jest.mock(
  '@onekeyhq/kit/src/components/WalletBackup/WalletBackupActions',
  () => ({
    WalletBackupActions: ({
      children,
      ...options
    }: {
      children: import('react').ReactElement<{ onPress: () => void }>;
      onSelected: (method: string) => void;
    }) => {
      const React = require('react') as typeof import('react');
      return React.cloneElement(children, {
        onPress: () => mockBackupMenu(options),
      });
    },
  }),
);

jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: (props: { symbol: string; networkImageUri?: string }) =>
    jest.requireActual<typeof import('react')>('react').createElement('View', {
      ...props,
      testID: `token-icon-${props.symbol}`,
    }),
}));
jest.mock('@onekeyhq/kit/src/components/AccountAvatar', () => {
  const AccountAvatar = ({
    wallet,
    indexedAccount,
    address,
    compactWalletBadge,
    size,
  }: {
    wallet?: { id: string };
    indexedAccount?: { id: string; idHash?: string };
    address?: string;
    compactWalletBadge?: boolean;
    size?: string;
  }) =>
    jest.requireActual<typeof import('react')>('react').createElement('View', {
      testID: `account-avatar-${wallet?.id}/${indexedAccount?.id}`,
      address,
      compactWalletBadge,
      idHash: indexedAccount?.idHash,
      size,
    });
  AccountAvatar.Loading = () => null;
  return { AccountAvatar };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: 'View',
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatarBase: ({
    networkName,
    logoURI,
    size,
  }: {
    networkName?: string;
    logoURI?: string;
    size?: string;
  }) =>
    jest.requireActual<typeof import('react')>('react').createElement('View', {
      testID: `network-avatar-${networkName}`,
      logoURI,
      size,
    }),
}));
jest.mock('@onekeyhq/kit/src/components/WalletAvatar', () => ({
  WalletAvatar: ({ wallet }: { wallet?: { id: string } }) =>
    jest
      .requireActual<typeof import('react')>('react')
      .createElement('View', { testID: `wallet-avatar-${wallet?.id}` }),
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: ({ children }: { children?: ReactNode }) =>
    jest
      .requireActual<typeof import('react')>('react')
      .createElement('Text', { testID: 'account-cached-balance' }, children),
}));
jest.mock(
  '@onekeyhq/kit/src/provider/Container/HardwareUiStateContainer/HardwareUiStateContainer',
  () => ({
    setGlobalShowDeviceProgressDialogEnabled: jest.fn(),
  }),
);

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    setParams: (params: object) => {
      Object.assign(mockState.routeParams, params);
    },
    push: mockPush,
    replace: mockReplace,
    pushModal: mockPushModal,
    navigate: mockNavigate,
    pop: mockPop,
    popStack: mockPopStack,
  }),
}));

jest.mock('@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({
    loginOneKeyId: mockLoginOneKeyId,
  }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      wallet: { id: mockState.activeWalletId },
    },
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorProvider',
  () => ({
    AccountSelectorProviderMirror: ({
      children,
      ...props
    }: {
      children: ReactNode;
      config: { sceneName: string };
      enabledNum: number[];
    }) =>
      jest
        .requireActual<typeof import('react')>('react')
        .createElement(
          'View',
          { testID: 'account-selector-mirror', ...props },
          children,
        ),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions',
  () => ({
    useAccountSelectorActions: () => ({
      current: { updateSelectedAccountForHdOrHwAccount: mockSwitchAccount },
    }),
  }),
);

jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({
  openTransactionDetailsUrl: jest.fn(),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDevSettingsPersistAtom: () => [
    {
      enabled: mockState.developerMode,
      settings: {
        alwaysSignOnlySendTx: mockState.forceSignOnly,
        keylessSunsetPhaseOverride: mockState.sunsetPhase,
      },
    },
  ],
  useSettingsPersistAtom: () => [
    {
      currencyInfo: { symbol: '$' },
      keylessSunsetConfig: mockState.sunsetTimestamp
        ? {
            phase: EKeylessSunsetPhase.RecoveryOnly,
            sunsetTimestamp: mockState.sunsetTimestamp,
          }
        : undefined,
    },
  ],
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/keyless', () => ({
  keylessMigrationProgressAtom: {
    get: jest.fn(async () => mockState.progress),
    set: jest.fn(async () => undefined),
  },
  useKeylessMigrationProgressAtom: () => [mockState.progress],
}));

const mockScanSourceWalletAssets = jest.fn<Promise<unknown>, unknown[]>();
const mockPrepareScannedAssetPreview = jest.fn<Promise<unknown>, unknown[]>();
const mockBuildMigrationPlan = jest.fn<Promise<unknown>, unknown[]>();
const mockSelectMigrationItems = jest.fn(async (_params: unknown) => undefined);
const mockGetMigrationPlan = jest.fn<
  Promise<IKeylessMigrationPlan | undefined>,
  unknown[]
>();
const mockControlEstimate = jest.fn(async (_params: unknown) => undefined);
const mockEstimateMigrationPlanFees = jest.fn<
  Promise<IKeylessMigrationPlan | undefined>,
  unknown[]
>();
const mockRefreshMigrationPlanSubsidy = jest.fn<
  Promise<IKeylessMigrationPlan | undefined>,
  unknown[]
>();
const mockRefreshMigrationPlanAfterGasTopUp = jest.fn<
  Promise<IKeylessMigrationPlan | undefined>,
  unknown[]
>();
const mockCheckMissingMigrationAddresses = jest.fn<Promise<unknown>, unknown[]>(
  async () => ({ hasMissing: false, totalMissingPairCount: 0 }),
);
const mockCompleteMissingAddressesForWallet = jest.fn<
  Promise<unknown>,
  unknown[]
>();
const mockCancelBatchCreateAccountsFlow = jest.fn(async () => undefined);
const mockCancelScan = jest.fn(async () => undefined);
const mockStopScanWithPartialResults = jest.fn(async () => undefined);
const mockCancelMigration = jest.fn(async (_params: unknown) => undefined);
const mockExecuteMigration = jest.fn(
  async (
    params: IMigrationExecutionRequest,
  ): Promise<Partial<IKeylessMigrationProgress>> => ({
    planId: params.planId,
    authorizedRequestId: params.startRequestId,
    phase: EKeylessMigrationPhase.Completed,
  }),
);
const mockRememberFeeChoices = jest.fn(async (_params: unknown) => undefined);
const mockPrepareNativeReview = jest.fn<
  Promise<IMigrationNativeReview>,
  unknown[]
>();
const mockPauseMigration = jest.fn(async (_params: unknown) => undefined);
const mockRetryFailedItems = jest.fn(async (_params: unknown) => undefined);
const mockRefreshMigrationPlanQuotes = jest.fn<
  Promise<IKeylessMigrationPlan | undefined>,
  unknown[]
>();
const mockCancelMigrationQuoteRefresh = jest.fn(
  async (_params: unknown) => undefined,
);
const mockIsPrimeLoggedIn = jest.fn(async () => true);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getWallets: () => mockGetWallets(),
      generateWalletsMissingMetaWithUserInteraction: jest.fn(),
      getWalletSafe: jest.fn(async ({ walletId }: { walletId: string }) => ({
        id: walletId,
        name:
          walletId === 'hd-keyless-1' ? 'Keyless Wallet' : `Wallet ${walletId}`,
        avatarInfo: { img: 'avatar.png' },
      })),
    },
    serviceBatchCreateAccount: {
      prepareBatchCreate: jest.fn(),
      cancelBatchCreateAccountsFlow: () => mockCancelBatchCreateAccountsFlow(),
    },
    serviceNetwork: {
      getNetworkIdsCompatibleWithWalletId: jest.fn(async () => ({
        networkIdsCompatible: ['evm--1'],
      })),
    },
    serviceAllNetwork: {
      getAllNetworksState: jest.fn(async () => ({
        enabledNetworks: {},
        disabledNetworks: {},
      })),
    },
    servicePrime: {
      isLoggedIn: () => mockIsPrimeLoggedIn(),
    },
    serviceKeylessMigration: {
      getEligibleTargetWallets: jest.fn(async () => mockState.wallets),
      getWalletAccountOptions: (params: { walletId: string }) =>
        mockGetWalletAccountOptions(params),
      getScanNetworkOptions: jest.fn(async () => mockState.networkOptions),
      checkMissingMigrationAddresses: (...args: unknown[]) =>
        mockCheckMissingMigrationAddresses(...args),
      completeMissingAddressesForWallet: (...args: unknown[]) =>
        mockCompleteMissingAddressesForWallet(...args),
      scanSourceWalletAssets: (...args: unknown[]) =>
        mockScanSourceWalletAssets(...args),
      prepareScannedAssetPreview: (...args: unknown[]) =>
        mockPrepareScannedAssetPreview(...args),
      buildMigrationPlan: (...args: unknown[]) =>
        mockBuildMigrationPlan(...args),
      selectMigrationItems: (params: unknown) =>
        mockSelectMigrationItems(params),
      getMigrationPlan: (...args: unknown[]) => mockGetMigrationPlan(...args),
      controlMigrationEstimate: (params: unknown) =>
        mockControlEstimate(params),
      estimateMigrationPlanFees: (...args: unknown[]) =>
        mockEstimateMigrationPlanFees(...args),
      refreshMigrationPlanSubsidy: (...args: unknown[]) =>
        mockRefreshMigrationPlanSubsidy(...args),
      refreshMigrationPlanAfterGasTopUp: (...args: unknown[]) =>
        mockRefreshMigrationPlanAfterGasTopUp(...args),
      cancelScan: () => mockCancelScan(),
      stopScanWithPartialResults: () => mockStopScanWithPartialResults(),
      rememberMigrationFeeChoices: (params: unknown) =>
        mockRememberFeeChoices(params),
      prepareMigrationNativeReview: (params: unknown) =>
        mockPrepareNativeReview(params),
      executeMigrationPlan: (params: IMigrationExecutionRequest) =>
        mockExecuteMigration(params),
      pauseMigration: (params: unknown) => mockPauseMigration(params),
      cancelMigration: (params: unknown) => mockCancelMigration(params),
      retryFailedItems: (params: unknown) => mockRetryFailedItems(params),
      refreshMigrationPlanQuotes: (...args: unknown[]) =>
        mockRefreshMigrationPlanQuotes(...args),
      cancelMigrationQuoteRefresh: (params: unknown) =>
        mockCancelMigrationQuoteRefresh(params),
    },
  },
}));

async function confirmTopUpDialog(dialog = mockDialogShow) {
  const current = dialog.mock.calls.at(-1)?.[0] as {
    onConfirm: () => void | Promise<void>;
  };
  await act(async () => {
    await current.onConfirm();
  });
}

async function confirmTransferReview() {
  const dialog = mockDialogShow.mock.calls.at(-1)?.[0] as {
    title?: string;
    onConfirm?: () => Promise<void>;
  };
  expect(dialog?.title).toEqual('转出前确认');
  await act(async () => {
    await dialog.onConfirm?.();
  });
}
function migrationSections(view: ReturnType<typeof render>) {
  const { sections } = view.getByTestId('migration-filter').props as {
    sections: { title: string; data: { value: string; label: string }[] }[];
  };
  expect(sections.every(({ title }) => !!title)).toBe(true);
  return sections;
}
function migrationOptions(view: ReturnType<typeof render>) {
  return migrationSections(view).flatMap(({ data }) =>
    data.map(({ value, label }) => ({ value, label })),
  );
}

function getFooterAction(view: ReturnType<typeof render>, testID: string) {
  const action = view.getByTestId(testID);
  expect(view.getByTestId('page-footer')).toContainElement(action);
  expect(action).toHaveProp('footerAction');
  return action;
}

function expectSelectionSummary(
  view: ReturnType<typeof render>,
  text: string,
  avatarTestId?: string,
) {
  const summary = within(view.getByTestId('page-footer')).getByTestId(
    'keyless-migration-selection-summary',
  );
  expect(summary).toHaveTextContent(text);
  if (avatarTestId) {
    expect(within(summary).getByTestId(avatarTestId)).toBeTruthy();
  } else {
    expect(within(summary).queryByTestId(/^wallet-avatar-/)).toBeNull();
  }
}

function expectScanProgress(
  view: ReturnType<typeof render>,
  successful: number,
  total: number,
  found: number,
) {
  function expectLabels(title: string, progress: string) {
    expect(view.getByTestId('page-header-title')).toHaveTextContent(title);
    const body = within(view.getByTestId('keyless-migration-scanning-view'));
    expect(body.queryByText(title)).toBeNull();
    expect(body.queryByTestId('spinner')).toBeNull();
    expect(body.queryByTestId('keyless-migration-found-count')).toBeNull();
    expect(
      body.getByTestId('keyless-migration-scan-progress-text'),
    ).toHaveTextContent(progress);
  }
  expect(
    view.getByTestId(`progress-${Math.round((successful / total) * 100)}`),
  ).toHaveProp('animated', false);
  expectLabels('扫描中', `已扫出 ${found} 个资产`);
  mockState.locale = 'en-US';
  view.rerender(<KeylessMigrationScanningPage />);
  expectLabels(
    'Scanning',
    `${found} ${found === 1 ? 'asset' : 'assets'} found`,
  );
  mockState.locale = 'zh-CN';
  view.rerender(<KeylessMigrationScanningPage />);
}

describe('KeylessMigration UI flows', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetMigrationPlan.mockReset();
    mockEstimateMigrationPlanFees.mockReset();
    mockPrepareNativeReview.mockReset();
    mockRefreshMigrationPlanQuotes.mockReset();
    mockCancelMigrationQuoteRefresh.mockClear();
    mockState.locale = 'zh-CN';
    mockGalleryWide = true;
    mockState.focused = true;
    mockState.forceSignOnly = false;
    mockState.developerMode = true;
    mockState.sunsetPhase = EKeylessSunsetPhase.RecoveryOnly;
    mockState.sunsetTimestamp = undefined;
    mockState.activeWalletId = 'hd-keyless-1';
    mockState.wallets = [];
    mockState.accountOptionsByWalletId = {};
    mockState.networkOptions = [];
    mockState.plan = undefined;
    mockState.progress = {
      phase: EKeylessMigrationPhase.Idle,
      planId: undefined,
      authorizedRequestId: undefined,
      currentItemId: undefined,
      activeItemIds: undefined,
      scanScannedCount: 0,
      scanTotalCount: 0,
      scanCurrentAccountName: undefined,
      scanCurrentIndexedAccountId: undefined,
      scanCurrentAccountIdHash: undefined,
      scanCurrentImportedAddress: undefined,
      scanCurrentNetworkName: undefined,
      scanCurrentNetworkId: undefined,
      scanCurrentNetworkLogoURI: undefined,
      totalCount: 0,
      completedCount: 0,
      succeededCount: 0,
      failedCount: 0,
      skippedCount: 0,
      items: [],
    };
    mockState.routeParams = {};
    mockState.sourceParams = {};
    mockState.scanParams = undefined;
    mockState.navIndex = 0;
    mockPreventRemoveState.enabled = false;
    mockPreventRemoveState.callback = undefined;
  });

  it.each([
    {
      phase: EKeylessSunsetPhase.RecoveryOnly,
      title: 'Keyless 钱包即将下线',
      canRecover: true,
    },
    {
      phase: EKeylessSunsetPhase.Retired,
      title: 'Keyless 钱包已下线',
      canRecover: false,
    },
  ])(
    'forces $phase in the banner and onboarding without a server response',
    ({ phase, title, canRecover }) => {
      mockState.sunsetPhase = phase;
      const view = render(<KeylessSunsetHomeBanner />);
      expect(view.getByText(title)).toBeTruthy();
      expect(view.getByTestId('keyless-sunset-home-banner-cta')).toBeTruthy();
      const gates = renderHook(useKeylessSunset);
      expect(gates.result.current).toMatchObject({
        canCreate: false,
        canRecover,
      });
      mockState.developerMode = false;
      gates.rerender({});
      expect(gates.result.current).toMatchObject({
        canCreate: true,
        canRecover: true,
      });
      mockState.developerMode = true;
      mockState.sunsetPhase = 'remote';
      gates.rerender({});
      expect(gates.result.current).toMatchObject({
        canCreate: true,
        canRecover: true,
      });
    },
  );

  it('refreshes the migration countdown at the day boundary and on resume', () => {
    jest.useFakeTimers();
    try {
      mockState.sunsetPhase = 'remote';
      mockState.sunsetTimestamp = Date.now() + 2 * 86_400_000 + 1000;
      const view = render(<KeylessSunsetHomeBanner />);
      expect(view.getByText(/3 天后下线/)).toBeTruthy();
      act(() => jest.advanceTimersByTime(1000));
      expect(view.getByText(/2 天后下线/)).toBeTruthy();
      act(() => {
        mockAppStateListeners.forEach((listener) => listener('background'));
        jest.setSystemTime(Date.now() + 86_400_000);
        mockAppStateListeners.forEach((listener) => listener('active'));
      });
      expect(view.getByText(/1 天后下线/)).toBeTruthy();
      expect(view.getByTestId('keyless-sunset-home-banner-cta')).toBeTruthy();
      expect(jest.getTimerCount()).toBe(1);
      view.unmount();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('replaces the countdown on a new deadline and stops at zero or when switching wallets', () => {
    jest.useFakeTimers();
    try {
      mockState.sunsetPhase = 'remote';
      mockState.sunsetTimestamp = Date.now() + 2 * 86_400_000;
      const { result, rerender } = renderHook(
        (walletId: string) => useKeylessSunsetNotice(walletId),
        { initialProps: 'hd-keyless-1' },
      );
      expect(result.current?.title).toContain('2 天后下线');
      mockState.sunsetTimestamp = Date.now() + 1000;
      rerender('hd-keyless-1');
      expect(result.current?.title).toContain('1 天后下线');
      expect(jest.getTimerCount()).toBe(1);
      rerender('hd-1');
      expect(result.current).toBeUndefined();
      expect(jest.getTimerCount()).toBe(0);
      rerender('hd-keyless-1');
      act(() => jest.advanceTimersByTime(1000));
      expect(result.current?.title).toContain('0 天后下线');
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens the migration from the Keyless banner without requesting subsidy login before asset selection', async () => {
    const { getByTestId } = render(<KeylessSunsetHomeBanner />);
    expect(getByTestId('keyless-sunset-home-banner')).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByTestId('keyless-sunset-home-banner-cta'));
    });

    expect(mockIsPrimeLoggedIn).not.toHaveBeenCalled();
    expect(mockLoginOneKeyId).not.toHaveBeenCalled();
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(mockPushModal).toHaveBeenCalledWith('AccountManagerStacks', {
      screen: 'KeylessMigrationSourceAccounts',
      params: { sourceWalletId: mockState.activeWalletId },
    });
  });

  it.each([EKeylessMigrationPhase.Executing, EKeylessMigrationPhase.Paused])(
    'resumes the active wallet’s %s plan from the banner',
    async (phase) => {
      const params = {
        planId: 'plan-1',
        sourceWalletId: mockState.activeWalletId,
        targetWalletId: 'hd-2',
        targetIndexedAccountId: 'hd-2--0',
        signOnly: false,
        includeNativeGasSweep: true,
      };
      const scanScope = {
        remainingNetworkIds: ['evm--10'],
        networkIds: ['evm--1', 'evm--10'],
        sourceIndexedAccountIds: ['hd-keyless-1--1'],
        skipAutoCreateMissingAccounts: true,
      };
      Object.assign(mockState.progress, { phase, ...params, scanScope });
      const view = render(<KeylessSunsetHomeBanner />);
      await act(async () => {
        fireEvent.press(view.getByTestId('keyless-sunset-home-banner-cta'));
      });
      expect(mockPushModal).toHaveBeenCalledWith('AccountManagerStacks', {
        screen: 'KeylessMigrationProgress',
        params: { ...params, ...scanScope },
      });
      view.unmount();
      mockState.routeParams = mockPushModal.mock.calls[0][1].params;
      const progress = render(<KeylessMigrationProgressPage />);
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      mockState.progress.phase = EKeylessMigrationPhase.Completed;
      progress.rerender(<KeylessMigrationProgressPage />);
      fireEvent.press(
        progress.getByTestId('keyless-migration-progress-scan-remaining-btn'),
      );
      expect(mockReplace).toHaveBeenCalledWith('KeylessMigrationScanning', {
        sourceWalletId: params.sourceWalletId,
        targetWalletId: params.targetWalletId,
        targetIndexedAccountId: params.targetIndexedAccountId,
        sourceIndexedAccountIds: scanScope.sourceIndexedAccountIds,
        networkIds: scanScope.remainingNetworkIds,
        fullNetworkIds: scanScope.networkIds,
        scanRemainingOnly: true,
        skipAutoCreateMissingAccounts: true,
      });
      progress.unmount();
      mockState.routeParams = mockReplace.mock.calls[0][1];
      mockScanSourceWalletAssets.mockResolvedValueOnce({ assets: [] });
      const scan = render(<KeylessMigrationScanningPage />);
      await scan.findByTestId('keyless-migration-scan-completed-view');
      expect(mockScanSourceWalletAssets).toHaveBeenCalledWith({
        sourceWalletId: params.sourceWalletId,
        sourceIndexedAccountIds: scanScope.sourceIndexedAccountIds,
        networkIds: scanScope.remainingNetworkIds,
        scanMode: 'remaining',
        skipAutoCreateMissingAccounts: true,
      });
    },
  );

  it('allows multi-selecting source Keyless accounts in Step 1 and pushes selected IDs to Step 2', async () => {
    mockState.locale = 'en-US';
    mockState.routeParams = { sourceWalletId: 'hd-keyless-1' };
    mockState.accountOptionsByWalletId['hd-keyless-1'] = [
      {
        id: 'hd-keyless-1--0',
        name: 'Account #1',
        addressPreview: '0x1111111111111111111111111111111111111111',
        existingNetworkCount: 3,
        isIndexedAccount: true,
      },
      {
        id: 'hd-keyless-1--1',
        name: 'Account #2',
        addressPreview: '0x2222222222222222222222222222222222222222',
        existingNetworkCount: 1,
        isIndexedAccount: true,
      },
    ];

    const view = render(<KeylessMigrationSourceAccountsPage />);
    expect(view.queryByTestId('keyless-migration-source-wallet')).toBeNull();
    expect(mockGetWallets).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-migration-source-account-hd-keyless-1--0'),
      ).toBeTruthy();
      expect(
        view.getByTestId('keyless-migration-source-account-hd-keyless-1--1'),
      ).toBeTruthy();
    });

    expect(
      view.getByTestId('keyless-migration-source-account-hd-keyless-1--0').props
        .subtitle,
    ).toBeTruthy();
    expect(
      getFooterAction(view, 'keyless-migration-step1-next-btn'),
    ).toHaveTextContent(ETranslations.global_next);
    expectSelectionSummary(
      view,
      'Keyless Wallet·2 accounts',
      'wallet-avatar-hd-keyless-1',
    );
    const toggleAll = view.getByTestId('keyless-migration-toggle-all');
    fireEvent.press(toggleAll);
    expectSelectionSummary(
      view,
      'Keyless Wallet·0 accounts',
      'wallet-avatar-hd-keyless-1',
    );
    fireEvent.press(view.getByTestId('keyless-migration-step1-next-btn'));
    expect(mockPush).not.toHaveBeenCalled();
    fireEvent.press(toggleAll);

    // Uncheck Account #2, keep Account #1 selected
    fireEvent.press(
      view.getByTestId('keyless-migration-source-account-hd-keyless-1--1'),
    );
    expectSelectionSummary(
      view,
      'Keyless Wallet/Account #1',
      'account-avatar-hd-keyless-1/hd-keyless-1--0',
    );
    fireEvent.press(view.getByTestId('keyless-migration-step1-next-btn'));

    expect(mockPush).toHaveBeenCalledWith('KeylessMigrationTargetSetup', {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
    });
  });

  describe('migration gallery shortcut', () => {
    beforeEach(() => {
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        networkIds: ['evm--1'],
        planId: 'plan-1',
        includeNativeGasSweep: false,
      };
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it.each([
      ['step1', KeylessMigrationSourceAccountsPage],
      ['step2', KeylessMigrationTargetSetupPage],
      ['step3', KeylessMigrationTargetAccountPage],
      ['step4', KeylessMigrationNetworksPage],
      ['step5', KeylessMigrationAddressSetupPage],
      ['step6a', KeylessMigrationScanningPage],
      ['step6b', KeylessMigrationPreviewPage],
      ['step7', KeylessMigrationPreTransferPage],
      ['step8', KeylessMigrationProgressPage],
    ] as const)(
      'opens only the %s example without exiting the flow',
      async (initialStep, Screen) => {
        jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
        const view = render(<Screen />);
        await act(async () => {
          fireEvent.press(
            view.getByTestId('keyless-migration-header-gallery-btn'),
          );
        });
        expect(
          view.getByTestId('keyless-migration-header-close-btn'),
        ).toBeTruthy();
        expect(mockPushModal).not.toHaveBeenCalled();
        expect(mockGalleryNavigate).toHaveBeenCalledTimes(1);
        expect(mockGalleryNavigate).toHaveBeenCalledWith('fullScreenPush', {
          screen: 'KeylessMigrationGallery',
          params: {
            screen: 'component-KeylessMigration',
            params: { initialStep },
          },
        });
        expect(mockDialogShow).not.toHaveBeenCalled();
        expect(mockPopStack).not.toHaveBeenCalled();
        expect(mockCancelScan).not.toHaveBeenCalled();
        expect(mockCancelMigration).not.toHaveBeenCalled();
      },
    );

    it('preserves preview edits on return unless the plan changed', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
      const plan = createPreviewPlan();
      mockGetMigrationPlan
        .mockResolvedValueOnce(plan)
        .mockResolvedValueOnce({ ...plan, chains: [...plan.chains] })
        .mockResolvedValueOnce({ ...plan, excludedItemIds: ['usdt'] });
      const view = render(<KeylessMigrationPreviewPage />);
      const rows = await view.findAllByTestId('preview-token-row');
      fireEvent.press(rows[0]);
      const expectSelection = (eth: boolean, usdt: boolean) => {
        const ethBox = view.getByTestId('migration-check-eth');
        const usdtBox = view.getByTestId('migration-check-usdt');
        expect(ethBox).toHaveProp('value', eth);
        expect(usdtBox).toHaveProp('value', usdt);
      };
      expectSelection(false, true);
      fireEvent.press(view.getByTestId('keyless-migration-header-gallery-btn'));
      await act(async () => {
        mockRefocus();
      });
      expectSelection(false, true);
      await act(async () => {
        mockRefocus();
      });
      expectSelection(true, false);
    });

    it('refreshes the same preview after each batch, keeping submitted assets out of the next selection', async () => {
      const plan = createPreviewPlan();
      const [token, native] = plan.chains[0].items;
      const submitted = {
        ...token,
        status: EKeylessMigrationItemStatus.Succeeded,
      };
      mockState.routeParams = { planId: plan.planId };
      mockGetMigrationPlan
        .mockResolvedValueOnce(plan)
        .mockResolvedValueOnce({
          ...plan,
          previousItems: [submitted],
          excludedItemIds: [native.id],
        })
        .mockResolvedValueOnce({
          ...plan,
          previousItems: [
            submitted,
            { ...native, status: EKeylessMigrationItemStatus.Succeeded },
          ],
        });
      const view = render(<KeylessMigrationPreviewPage />);
      await view.findByTestId('migration-check-usdt');
      await act(async () => {
        mockRefocus();
      });
      expect(view.queryByTestId('migration-check-usdt')).toBeNull();
      expect(view.getByTestId('migration-submitted')).toHaveTextContent(
        /已提交 \(1\)/,
      );
      expect(view.getByTestId('migration-check-eth')).toHaveProp(
        'value',
        false,
      );
      fireEvent(view.getByTestId('migration-check-eth'), 'change', true);
      expect(view.getByTestId('migration-check-eth')).toHaveProp('value', true);
      await act(async () => {
        mockRefocus();
      });
      expect(view.getByTestId('migration-submitted')).toHaveTextContent(
        /已提交 \(2\)/,
      );
      expect(view.queryByTestId('migration-check-usdt')).toBeNull();
      expect(view.queryByTestId('migration-check-eth')).toBeNull();
      expect(mockGetMigrationPlan).toHaveBeenLastCalledWith({
        planId: plan.planId,
        forPreview: true,
      });
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it('keeps the close action without the shortcut outside local development', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
      mockGetMigrationPlan.mockResolvedValueOnce(createPreviewPlan());
      const view = render(<KeylessMigrationPreviewPage />);
      await view.findByTestId('migration-check-eth');
      expect(
        view.queryByTestId('keyless-migration-header-gallery-btn'),
      ).toBeNull();
      fireEvent.press(view.getByTestId('keyless-migration-header-close-btn'));
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      expect(mockPushModal).not.toHaveBeenCalled();
    });
  });

  describe('migration gallery', () => {
    it('uses the modal titles and the migration back path inside the preview', async () => {
      mockState.routeParams = { initialStep: 'step1' };
      const view = render(<KeylessMigrationGallery />);
      const preview = within(view.getByTestId('gallery-preview'));
      const title = (text: string) =>
        expect(preview.getByTestId('gallery-preview-title')).toHaveTextContent(
          text,
        );
      const press = (id: string) => fireEvent.press(view.getByTestId(id));
      title('选择转出账户');
      expect(preview.queryByTestId('gallery-preview-back')).toBeNull();
      expect(preview.queryByTestId('gallery-close')).toBeNull();
      expect(
        preview.queryByTestId('keyless-migration-header-close-btn'),
      ).toBeNull();
      press('gallery-step1-next');
      title('选择目标钱包');
      press('gallery-preview-back');
      title('选择转出账户');
      press('gallery-tab-step6a');
      title('扫描中');
      fireEvent(view.getByTestId('gallery-scan-example'), 'change', 'complete');
      title('确认待转移资产');
      press('gallery-preview-back');
      title('选择要扫描的链');
      press('gallery-tab-step7');
      title('转出资产');
      press('gallery-fees-estimating');
      title('预估网络费');
      expect(view.getByTestId('migration-active-count')).toBeTruthy();
      expect(view.queryByTestId('preview-view-mode')).toBeNull();
      press('gallery-preview-back');
      title('确认待转移资产');
      press('gallery-tab-step8');
      title('正在转出');
      press('gallery-preview-back');
      title('已暂停');
      const exit = mockDialogShow.mock.calls.at(-1)?.[0] as {
        onCancel: (close: () => Promise<void>) => Promise<void>;
      };
      await act(async () => {
        await exit.onCancel(mockDialogClose);
      });
      title('确认待转移资产');
      press('gallery-show-all');
      press('gallery-tab-step8');
      title('转出结果');
      press('gallery-preview-back');
      title('确认待转移资产');
      expect(mockPop).not.toHaveBeenCalled();
      expect(mockPopStack).not.toHaveBeenCalled();
      expect(mockCancelScan).not.toHaveBeenCalled();
      expect(mockPauseMigration).not.toHaveBeenCalled();
      expect(mockCancelMigration).not.toHaveBeenCalled();
    });

    const renderGallery = (dialog?: ReactNode) => (
      <YStack>
        <KeylessMigrationGallery />
        {dialog}
      </YStack>
    );

    it('shows the selected networks on both cards with All Ready, without a creation attempt', () => {
      mockState.routeParams = { initialStep: 'step4' };
      const view = render(renderGallery());
      fireEvent.press(
        view.getByTestId('keyless-migration-network-item-evm--10'),
      );
      fireEvent.press(
        view.getByTestId('keyless-migration-network-item-sol--101'),
      );
      fireEvent.press(view.getByTestId('gallery-step4-next'));
      fireEvent.press(view.getByText('All Ready'));
      expect(view.getByTestId('gallery-preview-title')).toHaveTextContent(
        '核对地址',
      );
      expect(view.getByText('2 个地址，覆盖 1 个网络')).toHaveProp(
        'color',
        '$textSuccess',
      );
      expect(view.getByText('1 个地址，覆盖 1 个网络')).toHaveProp(
        'color',
        '$textSuccess',
      );
      expect(view.queryByText('Trading Vault')).toBeNull();
      fireEvent.press(view.getByTestId('gallery-step5-next'));
      expect(view.getByTestId('keyless-migration-scanning-view')).toBeTruthy();
      expect(mockDialogShow).not.toHaveBeenCalled();
    });

    it('keeps the mock creation dialog cancellable, retries only missing addresses, and waits for Next', async () => {
      jest.useFakeTimers();
      try {
        mockState.routeParams = { initialStep: 'step5' };
        const view = render(renderGallery());
        const primary = () => view.getByTestId('gallery-step5-next');
        expect(view.getByTestId('gallery-preview-title')).toHaveTextContent(
          '创建缺失地址',
        );
        expect(
          view.getByTestId('keyless-migration-address-setup-source-subtitle'),
        ).toHaveProp('color', '$textSuccess');
        expect(
          view.getByTestId('keyless-migration-address-setup-target-subtitle'),
        ).toHaveProp('color', '$textCritical');
        expect(view.getByText('缺少 3 个地址，涉及 3 个网络')).toBeTruthy();
        expect(primary()).toHaveTextContent('创建地址');
        fireEvent.press(primary());
        view.rerender(
          renderGallery(mockDialogShow.mock.calls.at(-1)?.[0].renderContent),
        );
        expect(view.getByText('正在创建地址 (0/3)')).toBeTruthy();
        act(() => {
          jest.advanceTimersByTime(850);
        });
        expect(view.getByText('正在创建地址 (1/3)')).toBeTruthy();
        const action = () =>
          fireEvent.press(
            view.getByTestId('keyless-migration-address-dialog-action-btn'),
            { preventClose: jest.fn() },
          );
        action();
        act(() => {
          jest.advanceTimersByTime(4000);
        });
        expect(view.getByText('已取消创建地址')).toBeTruthy();
        action();
        expect(view.getByText('正在创建地址 (0/2)')).toBeTruthy();
        act(() => {
          jest.advanceTimersByTime(4000);
        });
        expect(view.getByText('已成功创建 2 个地址')).toBeTruthy();
        expect(view.getByTestId('gallery-preview-title')).toHaveTextContent(
          '核对地址',
        );
        const from = within(
          view.getByTestId('keyless-migration-address-setup-source'),
        );
        expect(
          from.getByTestId('keyless-migration-address-setup-source-title'),
        ).toHaveTextContent(/Keyless Wallet\s*\(global\.count_accounts\)/);
        expect(from.queryByText('Trading Vault')).toBeNull();
        expect(from.getByText('6 个地址，覆盖 3 个网络')).toHaveProp(
          'color',
          '$textSuccess',
        );
        expect(
          within(
            view.getByTestId('keyless-migration-address-setup-target'),
          ).getByText('3 个地址，覆盖 3 个网络'),
        ).toHaveProp('color', '$textSuccess');
        expect(primary()).toHaveTextContent(ETranslations.global_next);
        view.rerender(renderGallery());
        fireEvent.press(primary());
        expect(
          view.getByTestId('keyless-migration-scanning-view'),
        ).toBeTruthy();
        expect(mockCompleteMissingAddressesForWallet).not.toHaveBeenCalled();
        expect(mockCancelBatchCreateAccountsFlow).not.toHaveBeenCalled();
        expect(mockScanSourceWalletAssets).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it.each([
      [
        'zh-CN',
        false,
        '还有 3 个地址未创建',
        '跳过后仍会扫描资产。缺少收款地址的资产本次无法转出。',
        '重试创建地址',
        '跳过并扫描资产',
      ],
      [
        'zh-CN',
        true,
        '还有 7 个地址未创建',
        '跳过后，只扫描已有转出地址中的资产。缺少收款地址的资产本次无法转出。',
        '重试创建地址',
        '跳过并扫描资产',
      ],
      [
        'en-US',
        false,
        '3 addresses still missing',
        'The asset scan will still run. Assets without a receiving address can’t be transferred this time.',
        'Retry address creation',
        'Skip and scan assets',
      ],
    ] as const)(
      'distinguishes retrying creation from scanning after a partial result in %s (both wallets %s)',
      async (locale, both, title, description, retry, skip) => {
        mockState.routeParams = { initialStep: 'step5' };
        mockState.locale = locale;
        const view = render(renderGallery());
        const press = (id: string) => fireEvent.press(view.getByTestId(id));
        if (both) press('gallery-show-all');
        if (both)
          expect(view.getByText('缺少 4 个地址，涉及 2 个网络')).toBeTruthy();
        if (locale === 'en-US')
          expect(
            view.getByText('Missing 3 addresses across 3 networks'),
          ).toBeTruthy();
        press('gallery-step5-next');
        view.rerender(
          renderGallery(mockDialogShow.mock.calls.at(-1)?.[0].renderContent),
        );
        fireEvent.press(
          view.getByTestId('keyless-migration-address-dialog-action-btn'),
          { preventClose: jest.fn() },
        );
        view.rerender(renderGallery());
        press('gallery-step5-next');
        const prompt = mockDialogShow.mock.calls.at(-1)?.[0] as {
          onConfirm: (instance: {
            close: () => Promise<void>;
          }) => Promise<void>;
        };
        expect(prompt).toMatchObject({
          title,
          description,
          onConfirmText: retry,
          onCancelText: skip,
        });
        await act(async () => {
          await prompt.onConfirm({ close: mockDialogClose });
        });
        expect(mockDialogShow).toHaveBeenCalledTimes(3);
        expect(view.getByTestId('gallery-step5-next')).toBeTruthy();
        expect(
          view.queryByTestId('keyless-migration-scanning-view'),
        ).toBeNull();
        expect(mockCompleteMissingAddressesForWallet).not.toHaveBeenCalled();
      },
    );

    it('keeps the full-size preview between the step rail and independent controls and exits only Gallery', () => {
      mockState.routeParams = { initialStep: 'step7' };
      const view = render(<KeylessMigrationGallery />);
      const steps = within(view.getByTestId('gallery-steps'));
      const controls = within(view.getByTestId('gallery-controls'));
      const preview = within(view.getByTestId('gallery-preview'));
      expect(steps.getAllByTestId(/^gallery-tab-/)).toHaveLength(9);
      expect(controls.getByTestId('gallery-fees-ready')).toBeTruthy();
      expect(controls.getByTestId('gallery-show-all')).toBeTruthy();
      expect(preview.queryByTestId('gallery-controls')).toBeNull();
      expect(
        preview.getByTestId('keyless-pre-transfer-confirm-btn'),
      ).toBeTruthy();
      fireEvent.press(steps.getByTestId('gallery-tab-step6a'));
      expect(controls.getByTestId('gallery-scan-example')).toBeTruthy();
      fireEvent.press(view.getByTestId('gallery-next-step'));
      expect(
        preview.getByTestId('keyless-migration-preview-next-btn'),
      ).toBeTruthy();
      fireEvent.press(view.getByTestId('gallery-close'));
      expect(mockPop).toHaveBeenCalledTimes(1);
      expect(mockPopStack).not.toHaveBeenCalled();
      expect(mockCancelScan).not.toHaveBeenCalled();
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it('keeps controls collapsed on phones and preserves choices after switching widths', () => {
      mockGalleryWide = false;
      mockState.routeParams = { initialStep: 'step7' };
      const view = render(<KeylessMigrationGallery />);
      expect(view.getByTestId('gallery-step-picker')).toHaveProp(
        'value',
        'step7',
      );
      expect(view.queryByTestId('gallery-fees-ready')).toBeNull();
      fireEvent.press(view.getByTestId('gallery-toggle-controls'));
      expect(view.getByTestId('gallery-fees-ready')).toBeTruthy();
      const token = 'migration-check-evm--1::acc0::usdt';
      fireEvent(view.getByTestId(token), 'change', false);
      mockGalleryWide = true;
      view.rerender(<KeylessMigrationGallery />);
      expect(view.getByTestId('gallery-tab-step7')).toBeTruthy();
      expect(view.getByTestId(token)).toHaveProp('value', false);
      mockGalleryWide = false;
      view.rerender(<KeylessMigrationGallery />);
      expect(view.getByTestId(token)).toHaveProp('value', false);
      fireEvent(view.getByTestId('gallery-step-picker'), 'change', 'step6a');
      expect(view.getByTestId('gallery-scan-example')).toBeTruthy();
    });

    it('keeps a large batch compact and lets the user find, collapse and fund addresses without losing their place', async () => {
      mockState.routeParams = { initialStep: 'step7' };
      const view = render(renderGallery());
      fireEvent.press(view.getByTestId('gallery-show-all'));
      fireEvent.press(view.getByTestId('keyless-pre-transfer-confirm-btn'));
      view.rerender(
        renderGallery(mockDialogShow.mock.calls.at(-1)?.[0].renderContent),
      );
      expect(view.queryByTestId('migration-funding-source')).toBeNull();
      expect(view.getByTestId('migration-funding-summary')).toHaveTextContent(
        '8 个网络 · 26 个地址',
      );
      expect(view.getByTestId('migration-funding-review')).toHaveTextContent(
        /将跳过 43 笔转账/,
      );
      fireEvent.press(view.getByTestId('migration-funding-details'));
      expect(mockDialogShow.mock.calls.at(-1)?.[0].description).toBe('43 项');
      fireEvent.press(view.getByTestId('migration-funding-open'));
      view.rerender(renderGallery());
      const list = await view.findByTestId('migration-funding-list');
      expect(view.getAllByText('补充网络费')).toHaveLength(1);
      expect(view.getByTestId('gallery-preview-title')).toHaveTextContent(
        '补充网络费',
      );
      expect(list.props.stickyHeaderIndices).toHaveLength(8);
      expect(view.queryByTestId('keyless-pre-transfer-confirm-btn')).toBeNull();
      expect(view.getAllByTestId('migration-funding-source')).toHaveLength(26);
      const id = 'evm--56::acc0::busd';
      fireEvent.press(view.getByTestId('migration-funding-collapse-evm--56'));
      expect(view.getByTestId('migration-funding-collapse-evm--56')).toHaveProp(
        'aria-expanded',
        false,
      );
      expect(view.queryByTestId(`migration-fund-${id}`)).toBeNull();
      const search = (text: string) =>
        fireEvent(
          view.getByTestId('migration-funding-search'),
          'changeText',
          text,
        );
      search('no such account');
      expect(view.getByTestId('migration-funding-empty')).toBeTruthy();
      search('bnb smart');
      expect(view.getAllByTestId('migration-funding-source')).toHaveLength(1);
      search('Account #3');
      expect(view.getAllByTestId('migration-funding-source')).toHaveLength(1);
      search('0x4444444444444444444444444444444444444444');
      expect(view.getAllByTestId('migration-funding-source')).toHaveLength(1);
      const action = view.getByTestId(/^migration-fund-evm--1::acc2::/);
      fireEvent.press(action);
      await confirmTopUpDialog(mockDialogConfirm);
      await confirmTopUpDialog();
      expect(view.getByTestId('migration-funding-search')).toHaveProp(
        'value',
        '0x4444444444444444444444444444444444444444',
      );
      expect(view.getByTestId('migration-funding-covered')).toHaveTextContent(
        '已补足',
      );
      expect(view.getByTestId('migration-funding-count')).toHaveTextContent(
        '待补充 25 项',
      );
      search('');
      expect(view.queryByTestId(`migration-fund-${id}`)).toBeNull();
      expect(view.getAllByTestId('migration-funding-source')).toHaveLength(25);
      fireEvent.press(view.getByTestId('migration-funding-back'));
      const next = render(mockDialogShow.mock.calls.at(-1)?.[0].renderContent);
      expect(next.getByTestId('migration-funding-summary')).toHaveTextContent(
        '7 个网络 · 25 个地址',
      );
      expect(next.getByTestId('migration-funding-review')).toHaveTextContent(
        /将跳过 41 笔转账/,
      );
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      expect(mockRefreshMigrationPlanAfterGasTopUp).not.toHaveBeenCalled();
    });

    it('opens one funding review in Gallery and preserves unrelated choices after the deposit', async () => {
      mockState.routeParams = { initialStep: 'step7' };
      const view = render(<KeylessMigrationGallery />);
      const id = 'evm--56::acc0::busd';
      const other = () =>
        view.getByTestId('migration-check-evm--1::acc0::usdt');
      fireEvent(other(), 'change', false);
      fireEvent.press(view.getByTestId('preview-view-mode'));
      expect(view.queryByTestId(/^migration-fund-/)).toBeNull();
      expect(view.getByTestId(`migration-check-${id}`)).toHaveProp(
        'value',
        true,
      );
      fireEvent.press(view.getByTestId('keyless-pre-transfer-confirm-btn'));
      const review = render(
        mockDialogShow.mock.calls.at(-1)?.[0].renderContent,
      );
      expect(review.getByTestId('migration-funding-deficit')).toHaveTextContent(
        '还差 0.0019 BNB',
      );
      fireEvent.press(review.getByTestId(`migration-fund-${id}`));
      await confirmTopUpDialog(mockDialogConfirm);
      await confirmTopUpDialog();
      expect(view.getByTestId(`migration-check-${id}`)).toHaveProp(
        'value',
        true,
      );
      expect(other()).toHaveProp('value', false);
      expect(view.getByTestId(`migration-state-${id}`)).toHaveTextContent(
        /网络费.*0.002/,
      );
      expect(mockRememberFeeChoices).not.toHaveBeenCalled();
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it.each(['confirm', 'cancel'] as const)(
      'previews the signed-out subsidy prompt and %s choice without touching real authentication',
      async (flag) => {
        mockState.routeParams = { initialStep: 'step6b' };
        const view = render(<KeylessMigrationGallery />);
        const subsidyId = 'evm--10::acc0::usdc';
        expect(view.getByTestId(`migration-check-${subsidyId}`)).toHaveProp(
          'value',
          true,
        );
        expect(
          view.getByTestId(`migration-state-${subsidyId}`),
        ).toHaveTextContent('网络费 --');
        fireEvent.press(view.getByText('OneKey ID signed out'));
        const next = () =>
          fireEvent.press(
            view.getByTestId('keyless-migration-preview-next-btn'),
          );
        next();
        const first = mockDialogShow.mock.calls.at(-1)?.[0] as IDialogShowProps;
        await act(async () => {
          await first.onClose?.();
        });
        next();
        const dialog = mockDialogShow.mock.calls.at(
          -1,
        )?.[0] as IDialogShowProps;
        expect(dialog.confirmButtonProps?.testID).toBe(
          'keyless-preview-login-btn',
        );
        await act(async () => {
          await dialog.onClose?.({ flag });
        });
        expect(
          view.getByTestId('keyless-pre-transfer-confirm-btn'),
        ).toBeTruthy();
        const fee = view.getByTestId(`migration-state-${subsidyId}`);
        expect(fee).toHaveTextContent(
          flag === 'confirm' ? /网络费补贴/ : /网络费\s*0\.0005 ETH/,
        );
        expect(
          !!view.queryByTestId('keyless-migration-login-subsidy-card'),
        ).toBe(flag === 'cancel');
        expect(mockIsPrimeLoggedIn).not.toHaveBeenCalled();
        expect(mockLoginOneKeyId).not.toHaveBeenCalled();
        expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
      },
    );

    it('offers OneKey ID for a native-only selection without inserting tokens', async () => {
      mockState.routeParams = { initialStep: 'step6b' };
      const view = render(<KeylessMigrationGallery />);
      fireEvent.press(view.getByText('OneKey ID signed out'));
      fireEvent(
        view.getByTestId('preview-selection-checkbox'),
        'change',
        false,
      );
      const id = 'evm--1::acc0::native';
      fireEvent(view.getByTestId(`migration-check-${id}`), 'change', true);
      fireEvent.press(view.getByTestId('keyless-migration-preview-next-btn'));
      const prompt = mockDialogShow.mock.calls.at(-1)?.[0] as IDialogShowProps;
      expect(prompt?.confirmButtonProps?.testID).toBe(
        'keyless-preview-login-btn',
      );
      await act(async () => {
        await prompt.onClose?.({ flag: 'confirm' });
      });
      expect(view.getByTestId('keyless-pre-transfer-confirm-btn')).toBeTruthy();
      expect(view.getAllByTestId('preview-token-row')).toHaveLength(1);
      expect(
        view.queryByTestId('keyless-migration-login-subsidy-card'),
      ).toBeNull();
    });

    it('estimates only the unpriced selection without adding unrelated subsidy or funding examples', () => {
      mockState.routeParams = { initialStep: 'step6b' };
      const view = render(<KeylessMigrationGallery />);
      fireEvent(
        view.getByTestId('preview-selection-checkbox'),
        'change',
        false,
      );
      const id = 'evm--1::acc1::unpriced';
      fireEvent(view.getByTestId(`migration-check-${id}`), 'change', true);
      fireEvent.press(view.getByTestId('keyless-migration-preview-next-btn'));
      expect(view.getAllByTestId('preview-token-row')).toHaveLength(1);
      expect(view.getByTestId(`migration-check-${id}`)).toHaveProp(
        'value',
        false,
      );
      expect(view.getByTestId('migration-count')).toHaveTextContent('0/1');
      expect(view.getByText('≈ --')).toBeTruthy();
    });

    it('carries the preview price examples into estimation without restoring an unchecked token', () => {
      mockState.routeParams = { initialStep: 'step6b' };
      const view = render(<KeylessMigrationGallery />);
      const unknown = 'migration-check-evm--1::acc1::unpriced';
      const tiny = 'migration-check-evm--1::acc1::usdt';
      expect(view.getByTestId(unknown)).toHaveProp('value', true);
      fireEvent(view.getByTestId(tiny), 'change', false);
      fireEvent.press(view.getByTestId('keyless-migration-preview-next-btn'));
      expect(view.getByTestId(unknown)).toHaveProp('value', false);
      expect(view.queryByTestId(tiny)).toBeNull();
      expect(
        view.queryByTestId('keyless-migration-login-subsidy-card'),
      ).toBeNull();
      fireEvent(view.getByTestId('migration-filter'), 'change', 'unpriced');
      expect(view.getAllByTestId('preview-token-row')).toHaveLength(1);
      fireEvent(view.getByTestId(unknown), 'change', true);
      expect(view.getByTestId(unknown)).toHaveProp('value', true);
      expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
    });

    it.each([true, false])(
      'keeps the selected fee order from preview to estimates and back (descending=%s)',
      (descending) => {
        mockState.routeParams = { initialStep: 'step6b' };
        const view = render(<KeylessMigrationGallery />);
        const sort = () => view.getByTestId('migration-sort');
        const rows = () =>
          view.getByTestId('keyless-migration-progress-list').props
            .itemKeys as string[];
        const labels = () =>
          (sort().props.items as { label: string }[]).map((item) => item.label);
        const feeLabels = ['网络费 · 从高到低', '网络费 · 从低到高'];
        const order = `fee-${String(descending)}`;
        fireEvent(sort(), 'change', 'balanceParsed-true');
        const before = rows();
        expect(labels()).toEqual(expect.arrayContaining(feeLabels));
        fireEvent(sort(), 'change', order);
        expect(sort()).toHaveProp('value', order);
        expect(rows()).toEqual(before);
        expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
        fireEvent.press(view.getByTestId('keyless-migration-preview-next-btn'));
        expect(labels()).toEqual(expect.arrayContaining(feeLabels));
        expect(sort()).toHaveProp('value', order);
        const feeOrder = [
          'token:evm--10::acc0::usdc', // sponsored
          'token:evm--1::acc0::native',
          'token:evm--1::acc0::usdt',
        ];
        const ordered = (highFirst: boolean) =>
          highFirst ? feeOrder.toReversed() : feeOrder;
        const visible = () => rows().filter((row) => feeOrder.includes(row));
        expect(visible()).toEqual(ordered(descending));
        const reverse = `fee-${String(!descending)}`;
        fireEvent(sort(), 'change', reverse);
        expect(visible()).toEqual(ordered(!descending));
        fireEvent.press(view.getByTestId('gallery-preview-back'));
        expect(labels()).toEqual(expect.arrayContaining(feeLabels));
        expect(sort()).toHaveProp('value', reverse);
        expect(rows()).toEqual(before);
      },
    );

    it('highlights non-default sort and filter independently and resets both in wide and compact modes', () => {
      mockState.routeParams = { initialStep: 'step6b' };
      const view = render(<KeylessMigrationGallery />);
      const toolbar = () => view.getByTestId('migration-toolbar');
      const select = (kind: 'sort' | 'filter') =>
        view.getByTestId(`migration-${kind}`);
      const trigger = (kind: 'sort' | 'filter') => {
        const props = select(kind).props as {
          renderTrigger: (props: {
            label: string;
            onPress: () => void;
          }) => ReactElement<{ variant: string; icon: string }>;
        };
        return props.renderTrigger({ label: '', onPress: jest.fn() }).props;
      };
      const { items } = select('sort').props as {
        items: { value: string; label: string }[];
      };
      expect(items).toHaveLength(6);
      expect(
        items
          .filter((item) => item.label.includes(ETranslations.global_default))
          .map((item) => item.value),
      ).toEqual(['fiatValue-true']);
      for (const width of [640, 294]) {
        fireEvent(toolbar(), 'layout', { nativeEvent: { layout: { width } } });
        expect(trigger('sort').variant).toBe('secondary');
        expect(trigger('filter').variant).toBe('secondary');
        fireEvent(select('sort'), 'change', 'fiatValue-false');
        expect(trigger('sort').variant).toBe('primary');
        expect(trigger('filter').variant).toBe('secondary');
        fireEvent(select('filter'), 'change', 'unpriced');
        expect(trigger('filter')).toMatchObject({
          variant: 'primary',
          icon: 'Filter1Outline',
        });
        fireEvent(select('sort'), 'change', 'balanceParsed-true');
        expect(trigger('sort').variant).toBe('primary');
        fireEvent(select('sort'), 'change', 'fiatValue-true');
        expect(trigger('sort').variant).toBe('secondary');
        expect(trigger('filter').variant).toBe('primary');
        fireEvent(select('filter'), 'change', 'all');
        expect(trigger('filter').variant).toBe('secondary');
      }
    });

    it('uses equally sized compact controls when the threshold and count share a narrow toolbar', () => {
      mockState.routeParams = { initialStep: 'step6b' };
      const view = render(<KeylessMigrationGallery />);
      const mode = () => view.getByTestId('preview-view-mode');
      const resize = (width: number) =>
        fireEvent(view.getByTestId('migration-toolbar'), 'layout', {
          nativeEvent: { layout: { width } },
        });
      expect(migrationOptions(view)).toEqual(
        expect.arrayContaining([{ value: 'unpriced', label: '无法估值 (1)' }]),
      );
      fireEvent(view.getByTestId('migration-filter'), 'change', 'small');
      fireEvent(view.getByTestId('migration-threshold'), 'change', '100');
      resize(294);
      expect(mode()).toHaveProp('accessibilityLabel', '全部资产');
      expect(mode()).toHaveProp('size', 'small');
      expect(mode()).toHaveProp('variant', 'secondary');
      fireEvent.press(mode());
      expect(mode()).toHaveProp('accessibilityLabel', '按网络');
      expect(view.getByTestId('migration-count')).toHaveTextContent('6/7');
      expect(view.getByTestId('migration-threshold')).toHaveProp(
        'value',
        '100',
      );
      resize(640);
      expect(mode()).toHaveTextContent('按网络');
      expect(view.getByTestId('migration-filter')).toHaveProp('value', 'small');
    });

    it('keeps the view, sort and small-asset limit across migration stages and clears the temporary filter', () => {
      mockState.routeParams = { initialStep: 'step6b' };
      const view = render(<KeylessMigrationGallery />);
      const mode = () => view.getByTestId('preview-view-mode');
      const filter = () => view.getByTestId('migration-filter');
      const sort = () => view.getByTestId('migration-sort');
      fireEvent.press(mode());
      fireEvent(sort(), 'change', 'balanceParsed-false');
      fireEvent(filter(), 'change', 'small');
      fireEvent(view.getByTestId('migration-threshold'), 'change', '10');
      fireEvent.press(view.getByTestId('gallery-next-step'));
      expect(mode()).toHaveTextContent('按网络');
      expect(filter()).toHaveProp('value', 'all');
      expect(sort()).toHaveProp('value', 'balanceParsed-false');
      fireEvent(filter(), 'change', 'small');
      expect(view.getByTestId('migration-threshold')).toHaveProp('value', '10');
      fireEvent.press(view.getByTestId('gallery-next-step'));
      expect(view.queryByTestId('preview-view-mode')).toBeNull();
      expect(view.queryByTestId('migration-filter')).toBeNull();
      expect(view.queryByTestId('migration-sort')).toBeNull();
      expect(view.getByTestId('migration-active-count')).toHaveTextContent(
        /\d+ 项/,
      );
      fireEvent.press(view.getByText('partialFailed'));
      expect(mode()).toHaveTextContent('按网络');
      expect(sort()).toHaveProp('value', 'balanceParsed-false');
      expect(filter()).toHaveProp('value', 'all');
      view.unmount();
      const next = render(<KeylessMigrationGallery />);
      expect(next.getByTestId('preview-view-mode')).toHaveTextContent(
        '全部资产',
      );
      expect(next.getByTestId('migration-sort')).toHaveProp(
        'value',
        'fiatValue-true',
      );
    });

    it('combines failures and offers network reviews in the partial failure example', () => {
      mockState.routeParams = { initialStep: 'step8' };
      const view = render(<KeylessMigrationGallery />);
      fireEvent.press(view.getByText('partialFailed'));
      const filter = view.getByTestId('migration-filter');
      const values = migrationOptions(view).map((option) => option.value);
      expect(values).toEqual(
        expect.arrayContaining([
          'all',
          'selected',
          'unselected',
          'failed',
          'unsupportedNetworks',
          'remainingNetworks',
        ]),
      );
      expect(values).not.toContain('keptByUser');
      fireEvent(filter, 'change', 'unsupportedNetworks');
      expect(mockDialogShow).toHaveBeenCalledWith(
        expect.objectContaining({ title: '不支持的网络' }),
      );
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it('returns from the Gallery native prompt to the remaining inventory, preserving submitted items through the next estimate', () => {
      mockState.routeParams = { initialStep: 'step8' };
      const view = render(renderGallery());
      fireEvent.press(view.getByText('tokensCompleted'));
      expect(view.queryByTestId('migration-back-to-assets')).toBeNull();
      expect(view.queryByTestId('keyless-migration-retry-btn')).toBeNull();
      fireEvent.press(view.getByTestId('migration-native-review'));
      view.rerender(
        renderGallery(mockDialogShow.mock.calls.at(-1)?.[0].renderContent),
      );
      fireEvent.press(view.getByTestId('migration-native-back'));
      view.rerender(renderGallery());
      expect(
        view.getByTestId('migration-check-evm--1::acc0::native'),
      ).toBeTruthy();
      expect(
        view.queryByTestId('migration-check-evm--1::acc0::usdt'),
      ).toBeNull();
      expect(
        view.queryByTestId('migration-check-evm--10::acc0::usdc'),
      ).toBeNull();
      expect(view.getByTestId('migration-submitted')).toHaveTextContent(
        /模拟转账 \(2\)/,
      );
      fireEvent.press(view.getByTestId('keyless-migration-preview-next-btn'));
      expect(
        view.queryByTestId('migration-check-evm--1::acc0::usdt'),
      ).toBeNull();
      expect(view.getByTestId('migration-submitted')).toHaveTextContent(
        /模拟转账 \(2\)/,
      );
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      expect(mockPopStack).not.toHaveBeenCalled();
    });

    it('holds native coins while running token transfers and keeps them isolated from a token retry in Gallery', () => {
      mockState.routeParams = { initialStep: 'step8' };
      const view = render(<KeylessMigrationGallery />);
      expect(
        view.getByTestId('migration-state-evm--10::acc0::usdc'),
      ).toHaveTextContent('签名中');
      expect(view.getByTestId('migration-held')).toHaveTextContent(
        /已保留主币/,
      );
      expect(
        view.queryByTestId('migration-state-evm--1::acc0::native'),
      ).toBeNull();
      fireEvent.press(view.getByText('partialFailed'));
      expect(view.getByTestId('migration-held')).toHaveTextContent(/转出失败/);
      fireEvent(
        view.getByTestId('migration-check-evm--1::acc0::usdt'),
        'change',
        true,
      );
      fireEvent.press(view.getByTestId('keyless-migration-retry-btn'));
      expect(
        view.getByTestId('keyless-migration-progress-counts'),
      ).toHaveTextContent('0/1', { exact: false });
      expect(view.getByTestId('migration-submitted')).toHaveTextContent(
        /模拟转账 \(1\)/,
      );
      expect(view.getByTestId('migration-held')).toBeTruthy();
      expect(mockRetryFailedItems).not.toHaveBeenCalled();
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });
    it('reopens the Gallery asset picker for reserved coins and lets Back restore all assets', async () => {
      mockState.routeParams = { initialStep: 'step8' };
      const view = render(renderGallery());
      fireEvent.press(view.getByText('partialFailed'));
      const review = async () => {
        fireEvent.press(view.getByTestId('migration-native-review'));
        view.rerender(
          renderGallery(mockDialogShow.mock.calls.at(-1)?.[0].renderContent),
        );
        for (const check of view.getAllByTestId('migration-native-check'))
          fireEvent(check, 'change', true);
        await act(async () => {
          fireEvent.press(view.getByTestId('migration-native-confirm'));
        });
        view.rerender(renderGallery());
        expect(
          view.getByTestId('migration-check-evm--1::acc0::native'),
        ).toHaveProp('value', true);
        expect(
          view.queryByTestId('migration-check-evm--1::acc0::usdt'),
        ).toBeNull();
      };
      await review();
      fireEvent.press(view.getByTestId('gallery-preview-back'));
      expect(
        view.getByTestId('migration-check-evm--1::acc0::usdt'),
      ).toBeTruthy();
      fireEvent.press(view.getByTestId('gallery-tab-step8'));
      await review();
      fireEvent.press(view.getByTestId('keyless-migration-preview-next-btn'));
      expect(
        view.getByTestId('migration-check-evm--1::acc0::native'),
      ).toBeTruthy();
      expect(
        view.queryByTestId('migration-check-evm--1::acc0::usdt'),
      ).toBeNull();
      fireEvent.press(view.getByTestId('keyless-pre-transfer-confirm-btn'));
      expect(
        view.getByTestId('keyless-migration-progress-counts'),
      ).toHaveTextContent('0/1', { exact: false });
      expect(view.getByTestId('migration-submitted')).toHaveTextContent(
        /模拟转账 \(1\)/,
      );
      fireEvent.press(view.getByText('completed'));
      expect(view.queryByTestId('migration-native-review')).toBeNull();
      expect(view.getByTestId('migration-submitted')).toHaveTextContent(
        /模拟转账 \(2\)/,
      );
      expect(view.getByTestId('keyless-migration-retry-btn')).toBeTruthy();
      fireEvent.press(view.getByTestId('migration-back-to-assets'));
      expect(
        view.getByTestId('migration-check-evm--1::acc0::usdt'),
      ).toBeTruthy();
      expect(
        view.queryByTestId('migration-check-evm--1::acc0::native'),
      ).toBeNull();
      expect(
        view.queryByTestId('migration-check-evm--10::acc0::usdc'),
      ).toBeNull();
      expect(view.getByTestId('migration-submitted')).toHaveTextContent(
        /模拟转账 \(2\)/,
      );
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });
    it.each([false, true])(
      'requires native consent in Gallery when only a native coin was chosen at the fee step (expired: %s)',
      async (expired) => {
        mockState.routeParams = { initialStep: 'step7' };
        const view = render(<KeylessMigrationGallery />);
        if (expired) fireEvent.press(view.getByTestId('gallery-fees-expired'));
        // Risky examples start unchecked. Select all before clearing the list.
        const selectAll = () => view.getByTestId('preview-selection-checkbox');
        expect(selectAll()).toHaveProp('value', 'indeterminate');
        fireEvent(selectAll(), 'change', true);
        fireEvent(selectAll(), 'change', false);
        fireEvent(
          view.getByTestId('migration-check-evm--1::acc0::native'),
          'change',
          true,
        );
        fireEvent.press(view.getByTestId('keyless-pre-transfer-confirm-btn'));
        await confirmTransferReview();
        const approval = mockDialogShow.mock.calls.at(-1)?.[0];
        expect(approval.title).toBe('转出主币前确认');
        const dialog = render(approval.renderContent);
        expect(dialog.getByTestId('migration-native-omitted')).toBeTruthy();
        expect(dialog.queryByTestId('migration-native-failed')).toBeNull();
        expect(dialog.getAllByTestId('migration-native-check')).toHaveLength(3);
        if (expired) {
          fireEvent.press(dialog.getByTestId('migration-native-external'));
          fireEvent.press(dialog.getByTestId('migration-native-refresh-btn'));
          const refreshDialog = mockDialogShow.mock.calls.at(-1)?.[0] as {
            onConfirm: () => void;
          };
          await act(async () => refreshDialog.onConfirm());
          expect(dialog.getByTestId('migration-native-confirm')).toHaveProp(
            'disabled',
            true,
          );
          expect(
            dialog
              .getAllByTestId('migration-native-check')
              .filter((check) => check.props.value),
          ).toHaveLength(1);
        }
        expect(dialog.queryByTestId('migration-native-refresh-btn')).toBeNull();
        expect(mockPrepareNativeReview).not.toHaveBeenCalled();
        expect(mockRememberFeeChoices).not.toHaveBeenCalled();
        expect(mockExecuteMigration).not.toHaveBeenCalled();
      },
    );
    it('advances through all nine examples using the preview actions', async () => {
      mockState.routeParams = { initialStep: 'step1' };
      const view = render(renderGallery());
      const press = (id: string) => fireEvent.press(view.getByTestId(id));
      for (const step of ['step1', 'step2', 'step3', 'step4']) {
        press(`gallery-${step}-next`);
      }
      jest.useFakeTimers();
      try {
        press('gallery-step5-next');
        view.rerender(
          renderGallery(mockDialogShow.mock.calls.at(-1)?.[0].renderContent),
        );
        act(() => {
          jest.advanceTimersByTime(5000);
        });
        expect(view.getByText('已成功创建 3 个地址')).toBeTruthy();
        view.rerender(renderGallery());
      } finally {
        jest.useRealTimers();
      }
      press('gallery-step5-next');
      expect(view.getByTestId('keyless-migration-scanning-view')).toBeTruthy();
      fireEvent(view.getByTestId('gallery-scan-example'), 'change', 'complete');
      expect(view.queryByTestId('keyless-migration-scan-next-btn')).toBeNull();
      press('keyless-migration-preview-next-btn');
      press('keyless-pre-transfer-confirm-btn');
      await confirmTransferReview();
      expect(view.getByTestId('keyless-migration-pause-btn')).toBeTruthy();
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockScanSourceWalletAssets).not.toHaveBeenCalled();
      expect(mockSelectMigrationItems).not.toHaveBeenCalled();
      expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
    });

    it('previews the scan target and stops directly in Gallery without scanning a real wallet', () => {
      mockState.routeParams = { initialStep: 'step6a' };
      mockState.locale = 'en-US';
      const view = render(<KeylessMigrationGallery />);
      const preview = within(view.getByTestId('gallery-preview'));
      expect(
        preview.getByTestId(
          'account-avatar-hd-keyless-demo/hd-keyless-demo--0',
        ),
      ).toHaveProp('compactWalletBadge', true);
      expect(preview.getByTestId('network-avatar-Ethereum')).toHaveProp(
        'logoURI',
        getListedNetworkMap()['evm--1'].logoURI,
      );
      expect(preview.getByText('4 assets found')).toBeTruthy();
      fireEvent.press(preview.getByTestId('keyless-migration-stop-scan-btn'));
      expect(
        preview.getByTestId('keyless-migration-scan-stopped-view'),
      ).toBeTruthy();
      expect(
        preview.getByTestId('keyless-migration-found-count'),
      ).toHaveTextContent('4 assets found');
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockStopScanWithPartialResults).not.toHaveBeenCalled();
    });

    it.each(['filtered', 'filteredWithAssets'])(
      'previews filtered high-risk tokens in Gallery (%s)',
      (scenario) => {
        mockState.routeParams = { initialStep: 'step6a' };
        const view = render(<KeylessMigrationGallery />);
        fireEvent(view.getByTestId('gallery-scan-example'), 'change', scenario);
        expect(view.getByText('已过滤 2 项高风险代币')).toBeTruthy();
        expect(
          view.getByTestId('keyless-migration-found-count'),
        ).toHaveTextContent(
          scenario === 'filtered'
            ? '本次找到 0 项可转移资产'
            : '已发现 4 项资产',
        );
        fireEvent.press(view.getByTestId('keyless-scan-filtered-details'));
        const dialog = mockDialogShow.mock.calls.at(
          -1,
        )?.[0] as IDialogShowProps;
        expect(
          render(dialog.renderContent as ReactElement).getAllByTestId(
            /^token-icon-/,
          ),
        ).toHaveLength(2);
        expect(mockScanSourceWalletAssets).not.toHaveBeenCalled();
      },
    );

    it('previews repeat failures and both recovery paths without querying real balances', () => {
      mockState.routeParams = { initialStep: 'step6a' };
      const view = render(<KeylessMigrationGallery />);
      const choose = (scenario: string) =>
        fireEvent(view.getByTestId('gallery-scan-example'), 'change', scenario);
      const retry = () =>
        fireEvent.press(
          view.getByTestId('keyless-migration-retry-failed-scans-btn'),
        );
      choose('partial');
      expect(view.getByText('已扫描部分暂未发现可转移资产')).toBeTruthy();
      expect(view.queryByText(/其他余额未知/)).toBeNull();
      retry();
      expect(view.getByText('重试后仍有 2 个网络查询失败')).toBeTruthy();
      fireEvent(
        view.getByTestId('gallery-scan-retry-result'),
        'change',
        'empty',
      );
      retry();
      expect(view.getByText('本次找到 0 项可转移资产')).toBeTruthy();
      expect(
        view.queryByTestId('keyless-migration-failed-scans-card'),
      ).toBeNull();
      choose('unavailable');
      expect(view.getByText('无法确认资产余额')).toBeTruthy();
      fireEvent(
        view.getByTestId('gallery-scan-retry-result'),
        'change',
        'found',
      );
      retry();
      expect(
        view.getByTestId('keyless-migration-preview-next-btn'),
      ).toBeTruthy();
      fireEvent.press(view.getByTestId('gallery-tab-step6a'));
      choose('noAddress');
      fireEvent.press(
        view.getByTestId('keyless-migration-reselect-networks-btn'),
      );
      expect(view.getByTestId('gallery-step4-next')).toHaveTextContent(
        ETranslations.global_next,
      );
      expect(mockScanSourceWalletAssets).not.toHaveBeenCalled();
      expect(mockPrepareScannedAssetPreview).not.toHaveBeenCalled();
      expect(mockPop).not.toHaveBeenCalled();
    });

    it('lets the developer move between examples independently of the mock state', () => {
      const view = render(<KeylessMigrationGallery />);
      const press = (id: string) => fireEvent.press(view.getByTestId(id));
      expect(
        view.getByTestId('keyless-migration-preview-next-btn'),
      ).toBeTruthy();
      press('gallery-prev-step');
      fireEvent(
        view.getByTestId('gallery-scan-example'),
        'change',
        'interrupted',
      );
      press('gallery-next-step');
      press('gallery-prev-step');
      expect(
        view.getByTestId('keyless-migration-scan-failed-view'),
      ).toBeTruthy();
      fireEvent.press(view.getByText('1. Source'));
      expect(
        view.getByTestId('gallery-prev-step').props.onPress,
      ).toBeUndefined();
      fireEvent.press(view.getByText('8. Progress'));
      expect(
        view.getByTestId('gallery-next-step').props.onPress,
      ).toBeUndefined();
    });
  });

  describe('local source wallet selection', () => {
    beforeEach(() => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        selectedWalletId: 'hd-2',
        selectedAccountIdsByWallet: { 'hd-2': 'hd-2--0' },
      };
      mockState.wallets = [
        { id: 'hd-keyless-1', name: 'Keyless' },
        { id: 'hd-2', name: 'Software', backuped: true },
      ];
      for (const { id } of mockState.wallets) {
        mockState.accountOptionsByWalletId[id] = [
          { id: `${id}--0`, name: 'Account', isIndexedAccount: true },
        ];
      }
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('opens the real account step from developer settings without a Keyless wallet or sunset mode', async () => {
      mockState.activeWalletId = 'watching';
      mockState.sunsetPhase = 'remote';
      mockState.wallets = [
        { id: 'watching', name: 'Watch' },
        { id: 'external', name: 'External' },
        { id: 'hd-2', name: 'Software' },
        { id: 'hd-4', name: 'Mock', isMocked: true },
      ];
      const { result } = renderHook(useOpenLocalMigration);
      await act(async () => {
        await Promise.all([result.current(), result.current()]);
      });
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      const view = render(mockDialogShow.mock.calls[0][0].renderContent);
      expect(
        view.queryByTestId('keyless-migration-dev-source-watching'),
      ).toBeNull();
      expect(
        view.queryByTestId('keyless-migration-dev-source-external'),
      ).toBeNull();
      expect(
        view.queryByTestId('keyless-migration-dev-source-hd-4'),
      ).toBeNull();
      expect(mockPushModal).not.toHaveBeenCalled();
      const source = view.getByTestId('keyless-migration-dev-source-hd-2');
      await act(async () => {
        fireEvent.press(source);
        fireEvent.press(source);
      });
      expect(mockDialogClose).toHaveBeenCalledTimes(1);
      expect(mockIsPrimeLoggedIn).not.toHaveBeenCalled();
      expect(mockLoginOneKeyId).not.toHaveBeenCalled();
      expect(mockPushModal).toHaveBeenCalledTimes(1);
      expect(mockPushModal).toHaveBeenCalledWith('AccountManagerStacks', {
        screen: 'KeylessMigrationSourceAccounts',
        params: { sourceWalletId: 'hd-2' },
      });
    });

    it('defers subsidy login when selecting a local Keyless source', async () => {
      const { result } = renderHook(useOpenLocalMigration);
      await act(async () => {
        await result.current();
      });
      const view = render(mockDialogShow.mock.calls[0][0].renderContent);
      await act(async () => {
        fireEvent.press(
          view.getByTestId('keyless-migration-dev-source-hd-keyless-1'),
        );
      });
      expect(mockIsPrimeLoggedIn).not.toHaveBeenCalled();
      expect(mockLoginOneKeyId).not.toHaveBeenCalled();
      expect(mockPushModal).toHaveBeenCalledWith('AccountManagerStacks', {
        screen: 'KeylessMigrationSourceAccounts',
        params: { sourceWalletId: 'hd-keyless-1' },
      });
    });

    it('does not expose wallets or navigate outside local builds', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
      const { result } = renderHook(useOpenLocalMigration);
      await act(async () => {
        await result.current();
      });
      expect(mockGetWallets).not.toHaveBeenCalled();
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockPushModal).not.toHaveBeenCalled();
    });

    it('does not offer derived account creation for a private key', async () => {
      const id = 'imported--60--account';
      mockState.routeParams = { sourceWalletId: 'imported' };
      mockState.wallets.push({ id: 'imported', name: 'Private keys' });
      mockState.accountOptionsByWalletId.imported = [
        { id, name: 'Imported', isIndexedAccount: false },
      ];
      const view = render(<KeylessMigrationSourceAccountsPage />);
      await view.findByTestId(`keyless-migration-source-account-${id}`);
      expect(
        view.queryByTestId('keyless-migration-manage-source-accounts-btn'),
      ).toBeNull();
      expect(view.queryByTestId('account-add-account')).toBeNull();
      fireEvent.press(view.getByTestId('keyless-migration-step1-next-btn'));
      expect(mockPush).toHaveBeenCalledWith('KeylessMigrationTargetSetup', {
        sourceWalletId: 'imported',
        sourceIndexedAccountIds: [id],
      });
    });

    it('offers eligible signing wallets and resets selections on switch', async () => {
      mockState.wallets.push(
        { id: 'hd-keyless-2', name: 'Other Keyless' },
        { id: 'hd-bot--hd-keyless-1--0', name: 'Bot' },
        { id: 'hd-3', name: 'Deprecated', deprecated: true },
        { id: 'hd-4', name: 'Mocked', isMocked: true },
        { id: 'hd-5', name: 'Legacy', isKeyless: true },
        { id: 'hw-1', name: 'Hardware' },
        { id: 'qr-1', name: 'QR' },
        { id: 'watching', name: 'Watch' },
        { id: 'imported', name: 'Imported' },
      );
      const view = render(<KeylessMigrationSourceAccountsPage />);
      const select = () => view.getByTestId('keyless-migration-source-wallet');
      const keylessRow = 'keyless-migration-source-account-hd-keyless-1--0';
      fireEvent.press(await view.findByTestId(keylessRow));
      expect(view.getByTestId('page-header')).toContainElement(select());
      expect(select()).toHaveProp('value', 'hd-keyless-1');
      expect(select()).toHaveProp('items', [
        expect.objectContaining({ value: 'hd-keyless-1' }),
        expect.objectContaining({ value: 'hd-2' }),
        expect.objectContaining({ value: 'hd-keyless-2' }),
        expect.objectContaining({ value: 'hw-1' }),
        expect.objectContaining({ value: 'qr-1' }),
        expect.objectContaining({ value: 'imported' }),
      ]);
      fireEvent(select(), 'change', 'hd-2');
      view.rerender(<KeylessMigrationSourceAccountsPage />);
      expect(
        await view.findByTestId('keyless-migration-source-account-hd-2--0'),
      ).toHaveProp('accessibilityState', { selected: true });
      expect(view.queryByTestId(keylessRow)).toBeNull();
      expectSelectionSummary(
        view,
        'Software/Account',
        'account-avatar-hd-2/hd-2--0',
      );
      expect(mockState.routeParams.selectedWalletId).toBeUndefined();
      expect(mockState.routeParams.selectedAccountIdsByWallet).toBeUndefined();
      fireEvent.press(view.getByTestId('keyless-migration-step1-next-btn'));
      expect(mockPush).toHaveBeenCalledWith('KeylessMigrationTargetSetup', {
        sourceWalletId: 'hd-2',
        sourceIndexedAccountIds: ['hd-2--0'],
      });
      fireEvent(select(), 'change', 'hd-keyless-1');
      view.rerender(<KeylessMigrationSourceAccountsPage />);
      expect(await view.findByTestId(keylessRow)).toHaveProp(
        'accessibilityState',
        { selected: true },
      );
      expectSelectionSummary(
        view,
        'Keyless/Account',
        'account-avatar-hd-keyless-1/hd-keyless-1--0',
      );
    });

    it('does not carry any accounts over to an empty wallet', async () => {
      mockState.accountOptionsByWalletId['hd-2'] = [];
      const view = render(<KeylessMigrationSourceAccountsPage />);
      await view.findByTestId(
        'keyless-migration-source-account-hd-keyless-1--0',
      );
      fireEvent(
        view.getByTestId('keyless-migration-source-wallet'),
        'change',
        'hd-2',
      );
      view.rerender(<KeylessMigrationSourceAccountsPage />);
      await view.findByTestId('keyless-migration-manage-source-accounts-btn');
      fireEvent.press(view.getByTestId('keyless-migration-step1-next-btn'));
      expect(mockPush).not.toHaveBeenCalled();
    });

    it('ignores a late response for the previous source', async () => {
      let resolvePrevious: (accounts: IKeylessMigrationAccountOption[]) => void;
      const pending = new Promise<IKeylessMigrationAccountOption[]>(
        (resolve) => {
          resolvePrevious = resolve;
        },
      );
      mockGetWalletAccountOptions.mockReturnValueOnce(pending);
      const view = render(<KeylessMigrationSourceAccountsPage />);
      const select = () => view.getByTestId('keyless-migration-source-wallet');
      await waitFor(() => expect(select()).toHaveProp('disabled', false));
      fireEvent(select(), 'change', 'hd-2');
      view.rerender(<KeylessMigrationSourceAccountsPage />);
      await view.findByTestId('keyless-migration-source-account-hd-2--0');
      await act(async () => {
        resolvePrevious(mockState.accountOptionsByWalletId['hd-keyless-1']);
      });
      fireEvent.press(view.getByTestId('keyless-migration-step1-next-btn'));
      expect(mockPush).toHaveBeenCalledWith('KeylessMigrationTargetSetup', {
        sourceWalletId: 'hd-2',
        sourceIndexedAccountIds: ['hd-2--0'],
      });
    });

    it('excludes the HD source from receiving wallets', async () => {
      mockState.routeParams = { sourceWalletId: 'hd-2' };
      mockState.wallets.push({ id: 'hd-3', name: 'Target', backuped: true });
      const view = render(<KeylessMigrationTargetSetupPage />);
      expect(
        await view.findByTestId('keyless-migration-target-wallet-hd-3'),
      ).toHaveProp('accessibilityState', { selected: true });
      expect(
        view.queryByTestId('keyless-migration-target-wallet-hd-2'),
      ).toBeNull();
    });
  });

  it.each(['source', 'target'])(
    'adds one %s account in place and selects it',
    async (role) => {
      const source = role === 'source';
      const walletId = source ? 'hd-keyless-1' : 'hd-2';
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        sourceIndexedAccountIds: ['existing'],
      };
      const option = (id: string) => ({ id, name: id, isIndexedAccount: true });
      mockState.accountOptionsByWalletId[walletId] = [option('existing')];
      const view = render(
        source ? (
          <KeylessMigrationSourceAccountsPage />
        ) : (
          <KeylessMigrationTargetAccountPage />
        ),
      );
      const add = await view.findByTestId('account-add-account');
      const row = (id: string) =>
        view.getByTestId(`keyless-migration-${role}-account-${id}`);
      if (source) fireEvent.press(row('existing'));
      const createdId = `${walletId}--1`;
      mockState.accountOptionsByWalletId[walletId] = [
        option('existing'),
        option('other'),
        option(createdId),
      ];
      await act(async () => {
        fireEvent.press(add);
      });
      expect(row('existing')).toHaveProp('accessibilityState', {
        selected: false,
      });
      expect(row(createdId)).toHaveProp('accessibilityState', {
        selected: true,
      });
      expect(row('other')).toHaveProp('accessibilityState', {
        selected: source,
      });
      expect(mockPushModal).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
    },
  );

  it.each(['source', 'target'])(
    'opens the existing batch creation modal for the %s wallet even with an empty list',
    async (role) => {
      const source = role === 'source';
      const walletId = source ? 'hd-keyless-empty' : 'hd-empty';
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-empty',
        targetWalletId: 'hd-empty',
        sourceIndexedAccountIds: ['source-1'],
      };
      const view = render(
        source ? (
          <KeylessMigrationSourceAccountsPage />
        ) : (
          <KeylessMigrationTargetAccountPage />
        ),
      );
      const manage = await view.findByTestId(
        `keyless-migration-manage-${role}-accounts-btn`,
      );
      await act(async () => {
        fireEvent.press(manage);
      });
      expect(mockPushModal).toHaveBeenCalledWith('AccountManagerStacks', {
        screen: 'BatchCreateAccountPreview',
        params: { walletId, networkId: 'evm--1' },
      });
      expect(mockPush).not.toHaveBeenCalled();
    },
  );

  it('retains manual deselection and selects newly created accounts on return', async () => {
    const walletId = 'hd-keyless-refresh';
    mockState.routeParams = { sourceWalletId: walletId };
    const option = (id: string) => ({ id, name: id, isIndexedAccount: true });
    mockState.accountOptionsByWalletId[walletId] = [
      option('first'),
      option('second'),
      option('removed'),
    ];
    const view = render(<KeylessMigrationSourceAccountsPage />);
    fireEvent.press(
      await view.findByTestId('keyless-migration-source-account-second'),
    );
    mockState.accountOptionsByWalletId[walletId] = [
      option('first'),
      option('second'),
      option('new'),
    ];
    await act(async () => {
      mockRefocus();
    });
    fireEvent.press(view.getByTestId('keyless-migration-step1-next-btn'));
    expect(mockPush).toHaveBeenCalledWith('KeylessMigrationTargetSetup', {
      sourceWalletId: walletId,
      sourceIndexedAccountIds: ['first', 'new'],
    });
  });

  it('keeps a new wallet selected after backup until Next is pressed', async () => {
    const sourceWalletId = 'hd-keyless-1';
    mockState.routeParams = {
      sourceWalletId,
      sourceIndexedAccountIds: ['first'],
    };
    mockState.wallets = [{ id: 'hd-old', name: 'Old', backuped: true }];
    const view = render(<KeylessMigrationTargetSetupPage />);
    fireEvent.press(
      await view.findByTestId('keyless-migration-add-wallet-onboarding-btn'),
    );
    mockState.wallets.push({ id: 'hd-new', name: 'New', backuped: false });
    await act(async () => {
      mockRefocus();
    });
    const row = () =>
      view.getByTestId('keyless-migration-target-wallet-hd-new');
    expect(row()).toHaveProp('accessibilityState', { selected: true });
    const button = () => view.getByTestId('keyless-migration-step2-next-btn');
    const next = () => fireEvent.press(button());
    expect(button()).toHaveTextContent('backup.backup_now');
    next();
    expect(mockBackupMenu).toHaveBeenCalledWith(
      expect.objectContaining({
        wallet: expect.objectContaining({ id: 'hd-new' }),
        returnToSource: true,
      }),
    );
    expect(mockPush).not.toHaveBeenCalled();
    mockBackupMenu.mock.lastCall?.[0].onSelected('keyTag');
    await act(async () => {
      mockRefocus();
    });
    expect(row()).toHaveProp('accessibilityState', { selected: true });
    expect(mockPush).not.toHaveBeenCalled();
    expect(button()).toHaveTextContent('backup.backup_now');
    next();
    mockBackupMenu.mock.lastCall?.[0].onSelected('phrase');
    mockState.wallets[1].backuped = true;
    await act(async () => {
      mockRefocus();
    });
    expect(mockPush).not.toHaveBeenCalled();
    expect(row()).toHaveProp('accessibilityState', { selected: true });
    expect(row().props.subtitle).toBeUndefined();
    expect(button()).toHaveTextContent('global.next');
    next();
    expect(mockPush).toHaveBeenCalledWith('KeylessMigrationTargetAccount', {
      sourceWalletId,
      sourceIndexedAccountIds: ['first'],
      targetWalletId: 'hd-new',
      targetWalletName: 'New',
    });
    await act(async () => {
      mockRefocus();
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('selects a newly added eligible wallet and preserves it on return', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['first'],
    };
    mockState.wallets = [{ id: 'hd-old', name: 'Old', backuped: true }];
    const view = render(<KeylessMigrationTargetSetupPage />);
    await view.findByTestId('keyless-migration-target-wallet-hd-old');
    mockState.wallets = [
      ...mockState.wallets,
      { id: 'hd-added', name: 'Added', backuped: true },
    ];
    await act(async () => {
      mockRefocus();
    });
    await act(async () => {
      mockRefocus();
    });
    fireEvent.press(view.getByTestId('keyless-migration-step2-next-btn'));
    expect(mockPush).toHaveBeenCalledWith(
      'KeylessMigrationTargetAccount',
      expect.objectContaining({ targetWalletId: 'hd-added' }),
    );
  });

  it('restores the destination wallet when re-entering step 2 and requires a choice if it disappeared', async () => {
    mockState.routeParams = { sourceWalletId: 'hd-keyless-1' };
    mockState.wallets = [
      { id: 'hd-a', name: 'A', backuped: true },
      { id: 'hd-b', name: 'B', backuped: true },
    ];
    const first = render(<KeylessMigrationTargetSetupPage />);
    const secondId = 'keyless-migration-target-wallet-hd-b';
    fireEvent.press(await first.findByTestId(secondId));
    first.unmount();
    const second = render(<KeylessMigrationTargetSetupPage />);
    expect(await second.findByTestId(secondId)).toHaveProp(
      'accessibilityState',
      { selected: true },
    );
    expect(mockScrollToIndex).toHaveBeenCalledWith(
      expect.objectContaining({ index: 1 }),
    );
    mockState.wallets.pop();
    await act(async () => {
      mockRefocus();
    });
    fireEvent.press(second.getByTestId('keyless-migration-step2-next-btn'));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('keeps a receiving choice per wallet only within this migration', async () => {
    const open = async (walletId: string) => {
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: walletId,
      };
      mockState.accountOptionsByWalletId[walletId] = ['1', '2'].map((id) => ({
        id,
        name: id,
        isIndexedAccount: true,
      }));
      const page = render(<KeylessMigrationTargetAccountPage />);
      const second = await page.findByTestId(
        'keyless-migration-target-account-2',
      );
      return { page, second };
    };
    const first = await open('hd-a');
    fireEvent.press(first.second);
    expectSelectionSummary(
      first.page,
      'Wallet hd-a/2',
      'account-avatar-hd-a/2',
    );
    first.page.unmount();
    const other = await open('hd-b');
    expect(other.second).toHaveProp('accessibilityState', { selected: false });
    expectSelectionSummary(
      other.page,
      'Wallet hd-b/1',
      'account-avatar-hd-b/1',
    );
    other.page.unmount();
    const returning = await open('hd-a');
    expect(returning.second).toHaveProp('accessibilityState', {
      selected: true,
    });
    expectSelectionSummary(
      returning.page,
      'Wallet hd-a/2',
      'account-avatar-hd-a/2',
    );
    mockState.accountOptionsByWalletId['hd-a'].pop();
    await act(async () => {
      mockRefocus();
    });
    fireEvent.press(
      returning.page.getByTestId('keyless-migration-target-account-next-btn'),
    );
    expect(mockPush).not.toHaveBeenCalled();
    returning.page.unmount();
    mockState.sourceParams = {};
    mockState.navIndex = 0;
    const fresh = await open('hd-a');
    expect(fresh.second).toHaveProp('accessibilityState', { selected: false });
  });

  it('requires a choice after batch creation in an empty destination', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-empty',
    };
    const view = render(<KeylessMigrationTargetAccountPage />);
    await view.findByTestId('keyless-migration-manage-target-accounts-btn');
    mockState.accountOptionsByWalletId['hd-empty'] = ['1', '2'].map((id) => ({
      id,
      name: id,
      isIndexedAccount: true,
    }));
    await act(async () => {
      mockRefocus();
    });
    expect(view.getByTestId('keyless-migration-target-account-1')).toHaveProp(
      'accessibilityState',
      { selected: false },
    );
    fireEvent.press(
      view.getByTestId('keyless-migration-target-account-next-btn'),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('refreshes the receiving accounts after batch creation and keeps exactly one selected', async () => {
    const targetWalletId = 'hd-receive';
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['first'],
      targetWalletId,
    };
    const option = (id: string) => ({ id, name: id, isIndexedAccount: true });
    mockState.accountOptionsByWalletId[targetWalletId] = [option('existing')];
    const view = render(<KeylessMigrationTargetAccountPage />);
    await view.findByTestId('keyless-migration-target-account-existing');
    mockState.accountOptionsByWalletId[targetWalletId] = [
      option('existing'),
      option('new1'),
      option('new2'),
    ];
    await act(async () => {
      mockRefocus();
    });
    const row = (id: string) =>
      view.getByTestId(`keyless-migration-target-account-${id}`);
    expect(row('new1')).toHaveProp('accessibilityState', { selected: false });
    expect(row('new2')).toHaveProp('accessibilityState', { selected: false });
    expect(row('existing')).toHaveProp('accessibilityState', {
      selected: true,
    });
    fireEvent.press(row('new2'));
    await act(async () => {
      mockRefocus();
    });
    expect(row('new2')).toHaveProp('accessibilityState', { selected: true });
  });

  it('resumes the selected destination after a cloud backup covers several wallets', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['first'],
    };
    mockState.wallets = [
      { id: 'hd-a', name: 'A', backuped: false },
      { id: 'hd-b', name: 'B', backuped: false },
    ];
    const view = render(<KeylessMigrationTargetSetupPage />);
    fireEvent.press(
      await view.findByTestId('keyless-migration-target-wallet-hd-b'),
    );
    fireEvent.press(view.getByTestId('keyless-migration-step2-next-btn'));
    mockBackupMenu.mock.lastCall?.[0].onSelected('cloud');
    mockState.wallets = mockState.wallets.map((wallet) => ({
      ...wallet,
      backuped: true,
    }));
    await act(async () => {
      mockRefocus();
    });
    expect(mockPush).not.toHaveBeenCalled();
    expect(
      view.getByTestId('keyless-migration-target-wallet-hd-b').props.subtitle,
    ).toBeUndefined();
    fireEvent.press(view.getByTestId('keyless-migration-step2-next-btn'));
    expect(mockPush).toHaveBeenCalledWith(
      'KeylessMigrationTargetAccount',
      expect.objectContaining({ targetWalletId: 'hd-b' }),
    );
  });

  it('rechecks the selected wallet after an in-place Lite backup and ignores other wallets', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['first'],
    };
    mockState.wallets = [
      { id: 'hd-one', name: 'One', backuped: false },
      { id: 'hd-two', name: 'Two', backuped: false },
    ];
    const view = render(<KeylessMigrationTargetSetupPage />);
    fireEvent.press(
      await view.findByTestId('keyless-migration-target-wallet-hd-two'),
    );
    const finish = async () => {
      fireEvent.press(view.getByTestId('keyless-migration-step2-next-btn'));
      const menu = mockBackupMenu.mock.lastCall?.[0];
      await act(async () => {
        menu?.onSelected('lite');
      });
    };
    mockState.wallets[0].backuped = true;
    await finish();
    expect(mockPush).not.toHaveBeenCalled();
    mockState.wallets[1].backuped = true;
    await finish();
    expect(mockPush).not.toHaveBeenCalled();
    expect(
      view.getByTestId('keyless-migration-target-wallet-hd-two').props.subtitle,
    ).toBeUndefined();
    fireEvent.press(view.getByTestId('keyless-migration-step2-next-btn'));
    expect(mockPush).toHaveBeenCalledWith(
      'KeylessMigrationTargetAccount',
      expect.objectContaining({ targetWalletId: 'hd-two' }),
    );
  });

  it('enforces software wallet backup gate in Step 2 and opens onboarding to add wallets', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
    };
    mockState.wallets = [{ id: 'hd-keyless-1', name: 'Keyless' }];

    const emptyView = render(<KeylessMigrationTargetSetupPage />);
    await waitFor(() => {
      expect(
        emptyView.getByTestId('keyless-migration-empty-target-wallets'),
      ).toBeTruthy();
      expect(
        emptyView.getByTestId('keyless-migration-add-wallet-onboarding-btn'),
      ).toBeTruthy();
    });

    fireEvent.press(
      emptyView.getByTestId('keyless-migration-add-wallet-onboarding-btn'),
    );
    expect(mockNavigate).toHaveBeenCalledTimes(1);

    mockState.wallets = [
      { id: 'hd-keyless-1', name: 'Keyless', backuped: true },
      { id: 'hd-unbacked', name: 'Unbacked HD', backuped: false },
      {
        id: 'hd-2',
        name: 'Backed Up HD',
        backuped: true,
        avatarInfo: { img: 'avatar.png' },
      },
    ];
    const listView = render(<KeylessMigrationTargetSetupPage />);
    await waitFor(() => {
      expect(
        listView.getByTestId('keyless-migration-target-wallet-hd-unbacked'),
      ).toBeTruthy();
      expect(
        listView.getByTestId('keyless-migration-target-wallet-hd-2'),
      ).toBeTruthy();
    });

    fireEvent.press(
      listView.getByTestId('keyless-migration-target-wallet-hd-unbacked'),
    );
    expectSelectionSummary(listView, 'Unbacked HD', 'icon-WalletOutline');
    fireEvent.press(listView.getByTestId('keyless-migration-step2-next-btn'));

    expect(mockBackupMenu).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
    fireEvent.press(
      listView.getByTestId('keyless-migration-target-wallet-hd-2'),
    );
    expectSelectionSummary(listView, 'Backed Up HD', 'wallet-avatar-hd-2');
    fireEvent.press(listView.getByTestId('keyless-migration-step2-next-btn'));
    expect(mockPush).toHaveBeenCalledWith('KeylessMigrationTargetAccount', {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetWalletName: 'Backed Up HD',
    });
  });

  it('selects a receiving account in Step 3 and advances to Step 4 network selection', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetWalletName: 'Backed Up HD',
    };
    mockState.accountOptionsByWalletId['hd-2'] = [
      {
        id: 'hd-2--0',
        name: 'Account #1',
        existingNetworkCount: 2,
        isIndexedAccount: true,
      },
      {
        id: 'hd-2--1',
        name: 'Account #2',
        existingNetworkCount: 1,
        isIndexedAccount: true,
      },
    ];

    const view = render(<KeylessMigrationTargetAccountPage />);
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-migration-target-account-hd-2--1'),
      ).toBeTruthy();
    });

    expectSelectionSummary(
      view,
      'Backed Up HD/Account #1',
      'account-avatar-hd-2/hd-2--0',
    );
    fireEvent.press(
      view.getByTestId('keyless-migration-target-account-hd-2--1'),
    );
    expectSelectionSummary(
      view,
      'Backed Up HD/Account #2',
      'account-avatar-hd-2/hd-2--1',
    );
    fireEvent.press(
      view.getByTestId('keyless-migration-target-account-next-btn'),
    );

    expect(mockPush).toHaveBeenCalledWith('KeylessMigrationNetworks', {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      targetWalletName: 'Backed Up HD',
    });
  });

  const completeAddressSummary = {
    hasMissing: false,
    totalMissingPairCount: 0,
    source: {
      walletId: 'hd-keyless-1',
      walletName: 'Keyless Wallet',
      role: 'source',
      isHwWallet: false,
      isQrWallet: false,
      indexedAccountIds: [],
      missingNetworkIds: [],
      missingAccountCount: 0,
      missingPairCount: 0,
      selectedAccountCount: 3,
      existingAddressCount: 15,
      existingNetworkCount: 2,
    },
    target: {
      walletId: 'hd-2',
      walletName: 'My HD Wallet',
      role: 'target',
      isHwWallet: false,
      isQrWallet: false,
      indexedAccountIds: [],
      missingNetworkIds: [],
      missingAccountCount: 0,
      missingPairCount: 0,
      selectedAccountCount: 1,
      targetAccountId: 'hd-2--1',
      accountName: 'Account #2',
      accountIdHash: 'hash-2-1',
      existingAddressCount: 2,
      existingNetworkCount: 2,
    },
  };

  it('Step 4 defaults to enabled networks and always opens the address review before scanning', async () => {
    mockState.locale = 'en-US';
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      targetWalletName: 'My HD Wallet',
    };
    mockState.networkOptions = [
      {
        id: 'evm--1',
        name: 'Ethereum',
        shortName: 'ETH',
        enabledByDefault: true,
        hasCachedBalance: true,
        cachedFiatValue: '2450.00',
      },
      {
        id: 'evm--10',
        name: 'Optimism',
        shortName: 'OP',
        enabledByDefault: false,
      },
    ];

    const view = render(<KeylessMigrationNetworksPage />);
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-migration-network-item-evm--10'),
      ).toBeTruthy();
    });

    expectSelectionSummary(view, 'Ethereum');
    // Cached fiat value renders as subtitle while Enabled badge stays on the right.
    const ethRow = view.getByTestId('keyless-migration-network-item-evm--1');
    expect(
      (ethRow.props.subtitle as { props?: { children?: unknown } })?.props
        ?.children,
    ).toBe('2450.00');
    expect(view.getByText('global.enabled')).toBeTruthy();

    fireEvent.press(ethRow);
    expectSelectionSummary(view, '0 networks selected');
    expect(
      getFooterAction(view, 'keyless-migration-start-scan-btn').props.onPress,
    ).toBeUndefined();
    fireEvent.press(
      view.getByTestId('keyless-migration-networks-reset-enabled-btn'),
    );
    expectSelectionSummary(view, 'Ethereum');
    // Add Optimism on top of default-enabled Ethereum.
    fireEvent.press(view.getByTestId('keyless-migration-network-item-evm--10'));
    expectSelectionSummary(view, 'All 2 networks');
    const next = getFooterAction(view, 'keyless-migration-start-scan-btn');
    expect(next).toHaveTextContent(ETranslations.global_next);
    const pressNext = next.props.onPress as () => void;
    act(() => {
      pressNext();
      pressNext();
    });
    expect(next).toHaveProp('loading', true);
    expect(next).toHaveProp('disabled', true);
    expect(mockCheckMissingMigrationAddresses).not.toHaveBeenCalled();
    fireEvent.press(view.getByTestId('keyless-migration-network-item-evm--10'));
    expectSelectionSummary(view, 'All 2 networks');
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('KeylessMigrationAddressSetup', {
        initialMissingSummary: { hasMissing: false, totalMissingPairCount: 0 },
        sourceWalletId: 'hd-keyless-1',
        sourceIndexedAccountIds: ['hd-keyless-1--0'],
        networkIds: ['evm--1', 'evm--10'],
        targetWalletId: 'hd-2',
        targetIndexedAccountId: 'hd-2--1',
      });
    });
    expect(mockCheckMissingMigrationAddresses).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(next).toHaveProp('loading', true);
    act(() => {
      mockRefocus?.();
    });
    expect(next).toHaveProp('loading', false);
    expect(next).toHaveProp('disabled', false);
  });

  it('shows each wallet’s address and network totals on a complete address review', async () => {
    mockState.locale = 'en-US';
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: [
        'hd-keyless-1--0',
        'hd-keyless-1--1',
        'hd-keyless-1--2',
      ],
      networkIds: ['evm--1', 'btc--0'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      initialMissingSummary: completeAddressSummary,
    };
    const view = render(<KeylessMigrationAddressSetupPage />);
    const from = within(
      await view.findByTestId('keyless-migration-address-setup-source'),
    );
    expect(
      from.getByTestId('keyless-migration-address-setup-source-title'),
    ).toHaveTextContent(/Keyless Wallet\s*\(global\.count_accounts\)/);
    expect(from.getByText('15 addresses across 2 networks')).toHaveProp(
      'color',
      '$textSuccess',
    );
    const target = within(
      view.getByTestId('keyless-migration-address-setup-target'),
    );
    expect(
      target.getByTestId('keyless-migration-address-setup-target-title'),
    ).toHaveTextContent(/My HD Wallet\s*\/ Account #2/);
    expect(target.getByText('2 addresses across 2 networks')).toHaveProp(
      'color',
      '$textSuccess',
    );
    const next = view.getByTestId(
      'keyless-migration-address-setup-confirm-btn',
    );
    expect(next).toHaveTextContent(ETranslations.global_next);
    expect(mockCheckMissingMigrationAddresses).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    fireEvent.press(next);
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        'KeylessMigrationScanning',
        expect.objectContaining({
          skipAutoCreateMissingAccounts: true,
          networkIds: ['evm--1', 'btc--0'],
        }),
      ),
    );
    expect(mockCompleteMissingAddressesForWallet).not.toHaveBeenCalled();
    expect(mockDialogShow).not.toHaveBeenCalled();
  });

  it.each([
    ['zh-CN', '1 个地址，覆盖 1 个网络', '缺少 1 个地址，涉及 1 个网络'],
    [
      'en-US',
      '1 address across 1 network',
      'Missing 1 address across 1 network',
    ],
  ])(
    'uses only affected networks for missing addresses (%s)',
    async (locale, from, to) => {
      mockState.locale = locale;
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        initialMissingSummary: {
          hasMissing: true,
          totalMissingPairCount: 1,
          source: {
            ...completeAddressSummary.source,
            existingAddressCount: 1,
            existingNetworkCount: 1,
          },
          target: {
            ...completeAddressSummary.target,
            missingPairCount: 1,
            missingNetworkIds: ['sol--101'],
          },
        },
      };
      const view = render(<KeylessMigrationAddressSetupPage />);
      expect(await view.findByText(from)).toHaveProp('color', '$textSuccess');
      expect(view.getByText(to)).toHaveProp('color', '$textCritical');
    },
  );

  it('omits unavailable network totals from the address review', async () => {
    mockState.locale = 'en-US';
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      initialMissingSummary: {
        hasMissing: true,
        totalMissingPairCount: 3,
        source: { ...completeAddressSummary.source, existingNetworkCount: 0 },
        target: {
          ...completeAddressSummary.target,
          missingPairCount: 3,
          missingNetworkIds: undefined,
        },
      },
    };
    const view = render(<KeylessMigrationAddressSetupPage />);
    expect(await view.findByText('15 addresses')).toBeTruthy();
    expect(view.getByText('Missing 3 addresses')).toBeTruthy();
    expect(view.queryByText(/across/)).toBeNull();
  });

  it('stays on the address review and retries an unavailable check without starting a scan', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      networkIds: ['evm--1'],
    };
    mockCheckMissingMigrationAddresses
      .mockRejectedValueOnce(new Error('no summary'))
      .mockResolvedValueOnce(completeAddressSummary);
    const view = render(<KeylessMigrationAddressSetupPage />);
    const retry = await view.findByText(ETranslations.global_retry);
    expect(mockReplace).not.toHaveBeenCalled();
    fireEvent.press(retry);
    expect(await view.findByText('15 个地址，覆盖 2 个网络')).toBeTruthy();
    expect(mockCheckMissingMigrationAddresses).toHaveBeenCalledTimes(2);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockCompleteMissingAddressesForWallet).not.toHaveBeenCalled();
  });

  it('only rechecks after an unreadable creation result and never reports success before the read succeeds', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      networkIds: ['evm--1', 'btc--0'],
      initialMissingSummary: {
        ...completeAddressSummary,
        hasMissing: true,
        totalMissingPairCount: 1,
        target: {
          ...completeAddressSummary.target,
          missingPairCount: 1,
          missingAccountCount: 1,
          missingNetworkIds: ['btc--0'],
          indexedAccountIds: ['hd-2--1'],
        },
      },
    };
    mockCheckMissingMigrationAddresses
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce(completeAddressSummary);
    mockCompleteMissingAddressesForWallet.mockResolvedValueOnce({
      walletId: 'hd-2',
      addedCount: 1,
      failedCount: 0,
      remainingMissingNetworkIds: [],
    });
    const page = (dialog?: ReactNode) => (
      <YStack>
        <KeylessMigrationAddressSetupPage />
        {dialog}
      </YStack>
    );
    const view = render(page());
    const confirm = view.getByTestId(
      'keyless-migration-address-setup-confirm-btn',
    ).props.onPress as () => void;
    act(() => {
      confirm();
      confirm();
    });
    await view.findByText(ETranslations.global_retry);
    expect(mockDialogShow).toHaveBeenCalledTimes(1);
    view.rerender(page(mockDialogShow.mock.calls.at(-1)?.[0].renderContent));
    expect(view.getAllByText('地址检查失败，请重试')).toHaveLength(2);
    expect(view.queryByText('已成功创建 1 个地址')).toBeNull();
    view.rerender(page());
    const retry = view.getByTestId(
      'keyless-migration-address-setup-confirm-btn',
    );
    expect(retry).toHaveProp('disabled', false);
    fireEvent.press(retry);
    expect(mockCheckMissingMigrationAddresses).toHaveBeenCalledTimes(2);
    expect(await view.findByText('15 个地址，覆盖 2 个网络')).toBeTruthy();
    expect(
      view.getByTestId('keyless-migration-address-setup-confirm-btn'),
    ).toHaveTextContent(ETranslations.global_next);
    expect(mockCompleteMissingAddressesForWallet).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('Step 4 routes to KeylessMigrationAddressSetup when missing addresses are detected', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      targetWalletName: 'My HD Wallet',
    };
    mockState.networkOptions = [
      {
        id: 'evm--1',
        name: 'Ethereum',
        shortName: 'ETH',
        enabledByDefault: true,
      },
      {
        id: 'sol--101',
        name: 'Solana',
        shortName: 'SOL',
        enabledByDefault: false,
      },
      {
        id: 'evm--10',
        name: 'Optimism',
        shortName: 'OP',
        enabledByDefault: false,
      },
    ];
    mockCheckMissingMigrationAddresses.mockResolvedValueOnce({
      hasMissing: true,
      totalMissingPairCount: 2,
      source: {
        walletId: 'hd-keyless-1',
        walletName: 'Keyless Wallet',
        role: 'source',
        isHwWallet: false,
        isQrWallet: false,
        indexedAccountIds: ['hd-keyless-1--0'],
        missingAccountCount: 1,
        missingNetworkIds: ['sol--101'],
        missingPairCount: 1,
      },
      target: {
        walletId: 'hd-2',
        walletName: 'My HD Wallet',
        role: 'target',
        isHwWallet: false,
        isQrWallet: false,
        indexedAccountIds: ['hd-2--1'],
        missingAccountCount: 1,
        missingNetworkIds: ['sol--101'],
        missingPairCount: 1,
      },
    });

    const view = render(<KeylessMigrationNetworksPage />);
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-migration-network-item-sol--101'),
      ).toBeTruthy();
    });

    fireEvent(view.getByTestId('page-header'), 'searchTextChange', 'Solana');
    expect(
      view.queryByTestId('keyless-migration-network-item-evm--1'),
    ).toBeNull();
    fireEvent.press(
      view.getByTestId('keyless-migration-network-select-all-item'),
    );
    expectSelectionSummary(view, '已选 2 个网络');
    const next = getFooterAction(view, 'keyless-migration-start-scan-btn');
    expect(next).toHaveTextContent(ETranslations.global_next);
    fireEvent.press(next);

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith(
        'KeylessMigrationAddressSetup',
        expect.objectContaining({
          sourceWalletId: 'hd-keyless-1',
          sourceIndexedAccountIds: ['hd-keyless-1--0'],
          networkIds: ['evm--1', 'sol--101'],
          targetWalletId: 'hd-2',
          targetIndexedAccountId: 'hd-2--1',
        }),
      );
    });
  });

  it('KeylessMigrationAddressSetupPage opens global progress dialog, stays on page after completion, and enters scanning on manual Next', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: [
        'hd-keyless-1--0',
        'hd-keyless-1--1',
        'hd-keyless-1--2',
      ],
      networkIds: ['evm--1', 'sol--101'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
    };
    mockCheckMissingMigrationAddresses
      .mockResolvedValueOnce({
        hasMissing: true,
        totalMissingPairCount: 2,
        source: {
          walletId: 'hd-keyless-1',
          walletName: 'Keyless Wallet',
          role: 'source',
          isHwWallet: false,
          isQrWallet: false,
          indexedAccountIds: ['hd-keyless-1--0'],
          missingAccountCount: 1,
          missingNetworkIds: ['sol--101'],
          missingPairCount: 1,
          selectedAccountCount: 3,
        },
        target: {
          walletId: 'hd-2',
          walletName: 'My HD Wallet',
          role: 'target',
          isHwWallet: false,
          isQrWallet: false,
          indexedAccountIds: ['hd-2--1'],
          missingAccountCount: 1,
          missingNetworkIds: ['sol--101'],
          missingPairCount: 1,
          selectedAccountCount: 1,
          targetAccountId: 'hd-2--1',
          accountName: 'Account #2',
          accountIdHash: 'hash-2-1',
        },
      })
      .mockResolvedValueOnce(completeAddressSummary);
    mockCompleteMissingAddressesForWallet.mockResolvedValue({
      walletId: 'hd-keyless-1',
      addedCount: 1,
      failedCount: 0,
      remainingMissingNetworkIds: [],
    });

    const view = render(<KeylessMigrationAddressSetupPage />);
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-migration-address-setup-source'),
      ).toBeTruthy();
      expect(
        view.getByTestId('keyless-migration-address-setup-target'),
      ).toBeTruthy();
    });

    expect(
      view.getByTestId('keyless-migration-address-setup-source-title'),
    ).toHaveTextContent(/Keyless Wallet\s*\(global\.count_accounts\)/);
    expect(
      view.getByTestId('keyless-migration-address-setup-target-title'),
    ).toHaveTextContent(/My HD Wallet\s*\/ Account #2/);
    expect(
      view.queryByTestId('keyless-migration-selection-summary'),
    ).toBeNull();

    // No Skip button before creating addresses.
    expect(
      view.queryByTestId('keyless-migration-address-setup-next-btn'),
    ).toBeNull();

    fireEvent.press(
      view.getByTestId('keyless-migration-address-setup-confirm-btn'),
    );

    await waitFor(() => {
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      expect(mockCompleteMissingAddressesForWallet).toHaveBeenCalledTimes(2);
      expect(view.getByText('15 个地址，覆盖 2 个网络')).toHaveProp(
        'color',
        '$textSuccess',
      );
      expect(view.getByText('2 个地址，覆盖 2 个网络')).toHaveProp(
        'color',
        '$textSuccess',
      );
      expect(
        view.getByTestId('keyless-migration-address-setup-target-title'),
      ).toHaveTextContent(/My HD Wallet\s*\/ Account #2/);
      expect(view.queryByText(/缺少 1 个地址/)).toBeNull();
    });

    // Must not auto-navigate to scanning; user clicks Next manually.
    expect(mockReplace).not.toHaveBeenCalled();
    const next = view.getByTestId(
      'keyless-migration-address-setup-confirm-btn',
    );
    const pressNext = next.props.onPress as () => void;
    act(() => {
      pressNext();
      pressNext();
    });
    expect(next).toHaveProp('loading', true);
    expect(next).toHaveProp('disabled', true);
    expect(mockReplace).not.toHaveBeenCalled();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledTimes(1));
    expect(mockReplace).toHaveBeenCalledWith('KeylessMigrationScanning', {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: [
        'hd-keyless-1--0',
        'hd-keyless-1--1',
        'hd-keyless-1--2',
      ],
      networkIds: ['evm--1', 'sol--101'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      skipAutoCreateMissingAccounts: true,
    });
  });

  it('KeylessMigrationAddressSetupPage shows incomplete confirm dialog on Next when missing addresses remain', async () => {
    const remainingSummary = {
      hasMissing: true,
      totalMissingPairCount: 1,
      source: {
        walletId: 'hd-keyless-1',
        walletName: 'Keyless Wallet',
        role: 'source' as const,
        isHwWallet: false,
        isQrWallet: false,
        indexedAccountIds: ['hd-keyless-1--0'],
        missingAccountCount: 1,
        missingNetworkIds: ['sol--101'],
        missingPairCount: 1,
      },
    };
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      networkIds: ['evm--1', 'sol--101'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
    };
    mockCheckMissingMigrationAddresses
      .mockResolvedValueOnce(remainingSummary)
      .mockResolvedValueOnce(remainingSummary);
    mockCompleteMissingAddressesForWallet.mockResolvedValueOnce({
      walletId: 'hd-keyless-1',
      addedCount: 0,
      failedCount: 1,
      remainingMissingNetworkIds: ['sol--101'],
      errorMessage: 'sol--101: RPC timeout',
    });

    const view = render(<KeylessMigrationAddressSetupPage />);
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-migration-address-setup-source'),
      ).toBeTruthy();
    });

    // Trigger creation (fails partially)
    fireEvent.press(
      view.getByTestId('keyless-migration-address-setup-confirm-btn'),
    );
    await waitFor(() => {
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      expect(mockCompleteMissingAddressesForWallet).toHaveBeenCalledTimes(1);
    });

    // Repeated Next presses must not stack incomplete-address confirmations.
    const next = view.getByTestId(
      'keyless-migration-address-setup-confirm-btn',
    );
    fireEvent.press(next);
    fireEvent.press(next);
    expect(mockDialogShow).toHaveBeenCalledTimes(2);
    expect(mockReplace).not.toHaveBeenCalled();

    const confirmArgs = mockDialogShow.mock.calls[1]?.[0] as {
      onConfirmText?: string;
      onCancelText?: string;
      onCancel?: (close: () => Promise<void>) => Promise<void>;
    };
    expect(confirmArgs).toMatchObject({
      title: '还有 1 个地址未创建',
      description: '跳过后，只扫描已有转出地址中的资产。',
      onConfirmText: '重试创建地址',
      onCancelText: '跳过并扫描资产',
    });
    await act(async () => {
      await confirmArgs.onCancel?.(jest.fn(async () => undefined));
    });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledTimes(1));
    expect(mockReplace).toHaveBeenCalledWith('KeylessMigrationScanning', {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      networkIds: ['evm--1', 'sol--101'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      skipAutoCreateMissingAccounts: true,
    });
  });

  describe('asset scans', () => {
    const fullNetworkIds = ['evm--1', 'evm--10'];
    const assets = [{ id: 'eth' }];
    const failedScans = [0, 1, 2].map((index) => ({
      accountId: `acc-${index}`,
      accountName: `Account #${index + 1}`,
      networkId: 'evm--1',
      networkName: 'Ethereum',
      errorMessage: 'RPC timeout',
    }));

    function deferScan() {
      let finish!: (result: unknown) => void;
      mockScanSourceWalletAssets.mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      return finish;
    }

    async function confirmRescanDialog(
      view: ReturnType<typeof render>,
      dialog: IDialogShowProps,
    ) {
      const close = jest.fn(async (_extra?: { flag?: string }) => {
        dialog.onCloseStart?.();
      });
      const preventClose = jest.fn();
      await act(async () => {
        await dialog.onConfirm?.({
          close,
          preventClose,
          getForm: () => undefined,
          isExist: () => true,
        });
        // Dialog.Footer closes automatically unless onConfirm handles it.
        if (!close.mock.calls.length && !preventClose.mock.calls.length) {
          await close({ flag: 'confirm' });
        }
      });
      expect(close).toHaveBeenCalledTimes(1);
      expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
      expect(
        view.getByTestId('keyless-migration-scan-stopped-view'),
      ).toBeTruthy();
      // Dialog.show forwards the close flag only after the exit animation.
      await act(async () => {
        await dialog.onClose?.(close.mock.calls[0][0]);
      });
      expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(2);
    }

    function stopScan(scope?: {
      sourceIndexedAccountIds: string[];
      skipAutoCreateMissingAccounts: boolean;
    }) {
      mockState.routeParams = {
        ...scope,
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        networkIds: ['evm--10'],
        fullNetworkIds,
        mergeWithPreviousScan: true,
      };
      mockState.progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Scanning,
        scanScannedCount: 1,
        scanTotalCount: 2,
        items: assets,
      };
      const finish = deferScan();
      const view = render(<KeylessMigrationScanningPage />);
      const stop = getFooterAction(view, 'keyless-migration-stop-scan-btn');
      expect(stop).toHaveTextContent('停止扫描');
      expect(
        view.queryByTestId('keyless-migration-stop-and-continue-btn'),
      ).toBeNull();
      expect(
        view.queryByTestId('keyless-migration-cancel-scan-btn'),
      ).toBeNull();
      fireEvent.press(stop);
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockStopScanWithPartialResults).toHaveBeenCalledTimes(1);
      return { view, finish };
    }

    it('keeps one progress bar and shows the current wallet, account, network and live asset count', async () => {
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        networkIds: fullNetworkIds,
      };
      deferScan();
      const view = render(<KeylessMigrationScanningPage />);
      const body = within(view.getByTestId('keyless-migration-scanning-view'));
      const detail = () =>
        body.getByTestId('keyless-migration-scan-detail-text');
      expect(detail()).toHaveTextContent('准备扫描…');
      expect(body.getByText('已扫出 0 个资产')).toBeTruthy();
      expect(body.queryByText(/0\/0/)).toBeNull();
      expect(body.queryByTestId('spinner')).toBeNull();
      const bar = body.getByTestId('progress-0');

      const account = 'Account with a very long name '.repeat(4).trim();
      mockState.progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Scanning,
        scanTotalCount: 10,
        scanCurrentAccountName: account,
        scanCurrentIndexedAccountId: 'hd-keyless-1--0',
        scanCurrentAccountIdHash: 'hash-0',
        scanCurrentNetworkId: 'evm--1',
        scanCurrentNetworkName: 'Ethereum',
        scanCurrentNetworkLogoURI: 'https://example.invalid/eth.png',
      };
      view.rerender(<KeylessMigrationScanningPage />);
      expect(body.getByTestId('progress-0')).toBe(bar);
      const avatar = await body.findByTestId(
        'account-avatar-hd-keyless-1/hd-keyless-1--0',
      );
      expect(avatar).toHaveProp('idHash', 'hash-0');
      expect(avatar).toHaveProp('compactWalletBadge', true);
      expect(avatar).toHaveProp('size', 'small');
      expect(body.getByText(account)).toHaveProp('numberOfLines', 1);
      expect(body.getByText('Ethereum')).toHaveProp('numberOfLines', 1);
      expect(body.getByTestId('network-avatar-Ethereum')).toHaveProp(
        'size',
        '$6',
      );
      expect(body.getByTestId('network-avatar-Ethereum')).toHaveProp(
        'logoURI',
        'https://example.invalid/eth.png',
      );
      expectScanProgress(view, 0, 10, 0);
      mockState.progress = {
        ...mockState.progress,
        scanCurrentAccountName: undefined,
        scanCurrentNetworkId: 'evm--10',
        scanCurrentNetworkName: 'Optimism',
        scanCurrentNetworkLogoURI: undefined,
        scanScannedCount: 1,
        items: assets,
      };
      view.rerender(<KeylessMigrationScanningPage />);
      expect(body.getByTestId('progress-10')).toBe(bar);
      expect(detail()).toHaveTextContent('Optimism', { exact: true });
      expect(body.queryByTestId(/^account-avatar-/)).toBeNull();
      expect(body.getByTestId('network-avatar-Optimism')).toHaveProp(
        'logoURI',
        getListedNetworkMap()['evm--10'].logoURI,
      );
      expectScanProgress(view, 1, 10, 1);
      mockState.progress = {
        ...mockState.progress,
        scanScannedCount: 2,
        scanCurrentAccountName: 'Account #2',
        scanCurrentIndexedAccountId: 'hd-keyless-1--1',
        scanCurrentAccountIdHash: 'hash-1',
        items: [...assets, { id: 'op' }, { id: 'usdc' }],
      };
      view.rerender(<KeylessMigrationScanningPage />);
      expect(
        body.getByTestId('account-avatar-hd-keyless-1/hd-keyless-1--1'),
      ).toHaveProp('idHash', 'hash-1');
      expectScanProgress(view, 2, 10, 3);
      expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
    });

    it('uses the same address-based avatar as the picker for local imported accounts', async () => {
      mockState.routeParams = {
        sourceWalletId: 'imported',
        targetWalletId: 'hd-2',
        networkIds: ['evm--1'],
      };
      deferScan();
      mockState.progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Scanning,
        scanTotalCount: 1,
        scanCurrentAccountName: 'Imported',
        scanCurrentImportedAddress: '0xSource',
        scanCurrentNetworkName: 'Ethereum',
        scanCurrentNetworkId: 'evm--1',
      };
      const view = render(<KeylessMigrationScanningPage />);
      const avatar = await view.findByTestId(
        'account-avatar-imported/undefined',
      );
      expect(avatar).toHaveProp('address', '0xSource');
      expect(avatar).toHaveProp('compactWalletBadge', true);
      expect(view.queryByText('0xSource')).toBeNull();
    });

    it('stops immediately without a prompt and ignores another press while stopping', () => {
      const { view } = stopScan();
      const stop = getFooterAction(view, 'keyless-migration-stop-scan-btn');
      expect(stop).toHaveProp('disabled', true);
      fireEvent.press(stop);
      expect(view.getByTestId('progress-50')).toBeTruthy();
      expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
      expect(mockStopScanWithPartialResults).toHaveBeenCalledTimes(1);
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockCancelScan).not.toHaveBeenCalled();
      view.unmount();
    });

    it('keeps the current assets and re-enables Stop if the stop request fails', async () => {
      mockStopScanWithPartialResults.mockRejectedValueOnce(
        new Error('Stop failed'),
      );
      const { view } = stopScan();
      const stop = getFooterAction(view, 'keyless-migration-stop-scan-btn');
      await waitFor(() => expect(stop).toHaveProp('disabled', false));
      expect(Toast.error).toHaveBeenCalledWith({ title: 'Stop failed' });
      expectScanProgress(view, 1, 2, 1);
      fireEvent.press(stop);
      expect(mockStopScanWithPartialResults).toHaveBeenCalledTimes(2);
      expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
      expect(mockDialogShow).not.toHaveBeenCalled();
    });

    it('waits for Next to preview the final partial results', async () => {
      const sourceIndexedAccountIds = ['hd-keyless-1--1'];
      const { view, finish } = stopScan({
        sourceIndexedAccountIds,
        skipAutoCreateMissingAccounts: true,
      });
      expect(mockStopScanWithPartialResults).toHaveBeenCalledTimes(1);
      expect(
        view.getByTestId('keyless-migration-scan-detail-text'),
      ).toHaveTextContent('正在整理扫描结果…');
      expectScanProgress(view, 1, 2, 1);
      mockState.progress.phase = EKeylessMigrationPhase.Ready;
      view.rerender(<KeylessMigrationScanningPage />);
      expectScanProgress(view, 1, 2, 1);
      const finalAssets = [...assets, { id: 'usdt' }];
      const networkIssues = [
        {
          networkId: 'evm--10',
          networkName: 'Optimism',
          failed: false,
          remaining: true,
        },
      ];
      await act(async () => {
        finish({
          assets: finalAssets,
          networkIssues,
          isPartial: true,
          scannedCount: 1,
          scanTotalCount: 2,
          remainingNetworkIds: ['evm--10'],
        });
      });
      expect(
        view.getByTestId('keyless-migration-scan-stopped-view'),
      ).toBeTruthy();
      expect(
        view.getByTestId('keyless-migration-found-count'),
      ).toHaveTextContent('已发现 2 项资产');
      expect(view.queryByTestId('progress-50')).toBeNull();
      expect(view.queryByText('扫描中')).toBeNull();
      expect(view.getByTestId('keyless-migration-stopped-progress')).toHaveProp(
        'aria-label',
        expect.stringContaining('1 / 2'),
      );
      expect(view.queryByText('继续扫描')).toBeNull();
      expect(
        getFooterAction(view, 'keyless-migration-retry-scan-btn'),
      ).toHaveTextContent('全部重扫');
      expect(mockPrepareScannedAssetPreview).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
      expect(mockPop).not.toHaveBeenCalled();
      mockPrepareScannedAssetPreview.mockResolvedValueOnce({
        planId: 'partial',
      });
      const next = getFooterAction(view, 'keyless-migration-scan-next-btn');
      expect(next).toHaveTextContent(ETranslations.global_next);
      await act(async () => {
        fireEvent.press(next);
      });
      expect(mockPrepareScannedAssetPreview).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceAssets: finalAssets,
          networkIssues,
          sourceIndexedAccountIds,
          skipAutoCreateMissingAccounts: true,
          networkIds: fullNetworkIds,
          remainingNetworkIds: ['evm--10'],
        }),
      );
      expect(mockPush).toHaveBeenCalledWith('KeylessMigrationPreview', {
        sourceWalletId: 'hd-keyless-1',
        sourceIndexedAccountIds,
        targetWalletId: 'hd-2',
        networkIds: fullNetworkIds,
        planId: 'partial',
        remainingNetworkIds: ['evm--10'],
      });
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it('waits for confirmation to close before a full rescan with partial assets', async () => {
      const { view, finish } = stopScan();
      await act(async () => {
        mockState.progress.phase = EKeylessMigrationPhase.Ready;
        finish({
          assets,
          scannedCount: 1,
          scanTotalCount: 2,
          isPartial: true,
          remainingNetworkIds: ['evm--10'],
        });
      });
      const rescan = getFooterAction(view, 'keyless-migration-retry-scan-btn');
      expect(rescan).toHaveTextContent('全部重扫');
      expect(rescan).toHaveProp('footerAction', 'cancel');
      await act(async () => {
        fireEvent.press(rescan);
      });
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
      expect(
        view.getByTestId('keyless-migration-scan-stopped-view'),
      ).toBeTruthy();
      expect(mockPop).not.toHaveBeenCalled();
      const confirm = mockDialogShow.mock.calls[0][0] as IDialogShowProps;
      expect(confirm).toMatchObject({ title: '重新扫描全部网络？' });
      mockScanSourceWalletAssets.mockReturnValueOnce(new Promise(() => {}));
      await confirmRescanDialog(view, confirm);
      expectScanProgress(view, 0, 2, 0);
      expect(mockScanSourceWalletAssets.mock.calls[1][0]).not.toHaveProperty(
        'scanMode',
      );
      expect(mockScanSourceWalletAssets).toHaveBeenLastCalledWith(
        expect.objectContaining({
          networkIds: fullNetworkIds,
          mergeWithPreviousScan: false,
        }),
      );
      expect(mockPrepareScannedAssetPreview).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
    });

    function expectEmptyActions(view: ReturnType<typeof render>) {
      expect(view.queryByTestId('keyless-migration-scan-next-btn')).toBeNull();
      expect(
        getFooterAction(view, 'keyless-migration-reselect-networks-btn'),
      ).toHaveTextContent('重新选择网络');
      expect(
        getFooterAction(view, 'keyless-migration-scan-close-btn'),
      ).toHaveTextContent(ETranslations.global_close);
      expect(mockPrepareScannedAssetPreview).not.toHaveBeenCalled();
    }

    const scanParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
    };

    it('does not leave the scanner behind a different screen while the preview is being prepared', async () => {
      mockState.routeParams = { ...scanParams, networkIds: fullNetworkIds };
      mockScanSourceWalletAssets.mockResolvedValueOnce({
        assets,
        scannedCount: 3,
        scanTotalCount: 3,
      });
      const prepared = Promise.withResolvers<{ planId: string }>();
      mockPrepareScannedAssetPreview.mockReturnValueOnce(prepared.promise);
      const view = render(<KeylessMigrationScanningPage />);
      await waitFor(() =>
        expect(mockPrepareScannedAssetPreview).toHaveBeenCalledTimes(1),
      );
      expect(view.getByTestId('keyless-migration-scanning-view')).toBeTruthy();
      expect(view.queryByTestId('keyless-migration-scan-next-btn')).toBeNull();
      mockState.focused = false;
      view.rerender(<KeylessMigrationScanningPage />);
      await act(async () => prepared.resolve({ planId: 'prepared' }));
      expect(mockReplace).not.toHaveBeenCalled();
      mockState.focused = true;
      view.rerender(<KeylessMigrationScanningPage />);
      expect(mockReplace).toHaveBeenCalledWith(
        'KeylessMigrationPreview',
        expect.objectContaining({ planId: 'prepared' }),
      );
      expect(mockPrepareScannedAssetPreview).toHaveBeenCalledTimes(1);
    });

    it.each(['quit', 'stay'])(
      'respects the pending exit choice when scanning finishes (%s)',
      async (choice) => {
        mockState.routeParams = { ...scanParams, networkIds: fullNetworkIds };
        const finish = deferScan();
        render(<KeylessMigrationScanningPage />);
        act(() =>
          mockPreventRemoveState.callback?.({
            data: { action: { type: 'GO_BACK' } },
          }),
        );
        const dialog = mockDialogShow.mock.calls.at(-1)?.[0] as {
          onCancel: (close: typeof mockDialogClose) => Promise<void>;
          onClose: () => void;
        };
        await act(async () => finish({ assets }));
        expect(mockPrepareScannedAssetPreview).not.toHaveBeenCalled();
        if (choice === 'stay')
          mockPrepareScannedAssetPreview.mockResolvedValueOnce({
            planId: 'kept',
          });
        await act(async () => {
          if (choice === 'quit') await dialog.onCancel(mockDialogClose);
          dialog.onClose();
        });
        expect(mockPrepareScannedAssetPreview).toHaveBeenCalledTimes(
          choice === 'quit' ? 0 : 1,
        );
        expect(mockReplace).toHaveBeenCalledTimes(choice === 'quit' ? 0 : 1);
      },
    );

    it.each(['en-US', 'zh-CN'])(
      'opens the asset picker exactly once after a complete scan (%s)',
      async (locale) => {
        mockState.locale = locale;
        mockState.routeParams = { ...scanParams, networkIds: fullNetworkIds };
        mockScanSourceWalletAssets.mockResolvedValueOnce({
          assets,
          failedScans: [],
          scannedCount: 147,
          scanTotalCount: 147,
        });
        mockPrepareScannedAssetPreview.mockResolvedValueOnce({
          planId: 'auto',
        });
        const view = render(<KeylessMigrationScanningPage />);
        await waitFor(() =>
          expect(mockReplace).toHaveBeenCalledWith(
            'KeylessMigrationPreview',
            expect.objectContaining({
              ...scanParams,
              planId: 'auto',
              networkIds: fullNetworkIds,
            }),
          ),
        );
        view.rerender(<KeylessMigrationScanningPage />);
        expect(
          view.queryByTestId('keyless-migration-scan-completed-view'),
        ).toBeNull();
        expect(
          view.queryByTestId('keyless-migration-scan-next-btn'),
        ).toBeNull();
        expect(mockReplace).toHaveBeenCalledTimes(1);
        expect(mockPush).not.toHaveBeenCalled();
        expect(mockPrepareScannedAssetPreview).toHaveBeenCalledTimes(1);
      },
    );

    it.each([
      {
        total: 10,
        failures: [],
        title: '本次找到 0 项可转移资产',
        subtitle: undefined,
      },
      {
        total: 10,
        failures: failedScans,
        title: '已扫描部分暂未发现可转移资产',
        subtitle: undefined,
      },
      {
        total: 3,
        failures: failedScans,
        title: '无法确认资产余额',
        subtitle: '3 项余额查询全部失败。',
      },
      {
        total: 0,
        failures: [],
        title: '未找到可扫描的地址',
        subtitle: '请检查所选账户和网络，或先补全地址。',
      },
    ])(
      'explains empty scans and allows closing immediately ($title, case $#)',
      async ({ total, failures, title, subtitle }) => {
        mockState.routeParams = { ...scanParams, networkIds: fullNetworkIds };
        mockScanSourceWalletAssets.mockResolvedValueOnce({
          assets: [],
          failedScans: failures,
          scannedCount: total,
          scanTotalCount: total,
        });
        const view = render(<KeylessMigrationScanningPage />);
        await view.findByTestId('keyless-migration-scan-completed-view');
        expect(view.getByText(title)).toBeTruthy();
        expect(view.queryByText(/其他余额未知/)).toBeNull();
        if (subtitle) expect(view.getByText(subtitle)).toBeTruthy();
        else if (failures.length)
          expect(
            view.getByTestId('keyless-migration-failed-scans-card'),
          ).toBeTruthy();
        else
          expect(
            view.getByTestId('keyless-migration-scan-completed-view'),
          ).toHaveTextContent(title);
        if (total === failures.length)
          expect(view.queryByText(/0 项可转移资产/)).toBeNull();
        expectEmptyActions(view);
        fireEvent.press(
          getFooterAction(view, 'keyless-migration-scan-close-btn'),
        );
        expect(mockPopStack).toHaveBeenCalledTimes(1);
        expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
        expect(mockDialogShow).not.toHaveBeenCalled();
        expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['zh-CN', '已扫描部分暂未发现可转移资产', '已发现 1 项资产'],
      ['en-US', 'No transferable assets found yet', '1 asset found'],
    ])(
      'keeps partial scan guidance in network cards and the progress label (%s)',
      async (locale, emptyTitle, foundTitle) => {
        mockState.locale = locale;
        mockState.routeParams = { ...scanParams, networkIds: fullNetworkIds };
        mockScanSourceWalletAssets
          .mockResolvedValueOnce({
            assets: [],
            scannedCount: 96,
            scanTotalCount: 214,
            remainingNetworkIds: ['evm--10'],
          })
          .mockResolvedValueOnce({
            assets,
            scannedCount: 214,
            scanTotalCount: 214,
            failedScans,
          });
        const view = render(<KeylessMigrationScanningPage />);
        expect(await view.findByText(emptyTitle)).toBeTruthy();
        expect(
          view.queryByText(/其他余额未知|balance checks succeeded/),
        ).toBeNull();
        expect(
          view.getByTestId('keyless-migration-stopped-progress'),
        ).toHaveProp('aria-label', expect.stringContaining('96 / 214'));
        fireEvent.press(
          view.getByTestId('keyless-migration-scan-remaining-btn'),
        );
        expect(await view.findByText(foundTitle)).toBeTruthy();
        expect(
          view.getByTestId('keyless-migration-failed-scans-card'),
        ).toBeTruthy();
        expect(
          view.queryByText(/其他余额未知|balance checks succeeded/),
        ).toBeNull();
      },
    );

    it('returns to network selection with the same accounts if opened directly', async () => {
      mockState.routeParams = { ...scanParams, networkIds: fullNetworkIds };
      mockScanSourceWalletAssets.mockResolvedValueOnce({
        assets: [],
        scannedCount: 1,
        scanTotalCount: 1,
      });
      const view = render(<KeylessMigrationScanningPage />);
      await view.findByTestId('keyless-migration-scan-completed-view');
      await act(async () =>
        fireEvent.press(
          getFooterAction(view, 'keyless-migration-reselect-networks-btn'),
        ),
      );
      expect(mockReplace).toHaveBeenCalledWith(
        'KeylessMigrationNetworks',
        scanParams,
      );
      expect(mockPop).not.toHaveBeenCalled();
      expect(mockDialogShow).not.toHaveBeenCalled();
    });

    it('separates unscanned, failed and successful checks when no asset can be previewed', async () => {
      mockState.routeParams = { ...scanParams, networkIds: fullNetworkIds };
      mockScanSourceWalletAssets
        .mockResolvedValueOnce({
          assets: [],
          failedScans,
          scannedCount: 3,
          scanTotalCount: 4,
          remainingNetworkIds: ['evm--10'],
        })
        .mockResolvedValueOnce({
          assets,
          failedScans,
          scannedCount: 4,
          scanTotalCount: 4,
        });
      const view = render(<KeylessMigrationScanningPage />);
      await view.findByTestId('keyless-migration-scan-stopped-view');
      expect(view.getByText('尚未查到余额')).toBeTruthy();
      expect(view.queryByText(/全部失败|0 项可转移资产/)).toBeNull();
      expectEmptyActions(view);
      fireEvent.press(view.getByTestId('keyless-migration-scan-remaining-btn'));
      await view.findByTestId('keyless-migration-scan-completed-view');
      expect(view.getByText('已发现 1 项资产')).toBeTruthy();
      expect(view.queryByText(/其他余额未知/)).toBeNull();
      expect(mockScanSourceWalletAssets).toHaveBeenLastCalledWith(
        expect.objectContaining({
          networkIds: ['evm--10'],
          scanMode: 'remaining',
        }),
      );
      expect(
        getFooterAction(view, 'keyless-migration-scan-next-btn'),
      ).toHaveTextContent('跳过并继续');
    });

    it.each(['zh-CN', 'en-US'])(
      'shows filtered high-risk token details before previewing only transferable assets (%s)',
      async (locale) => {
        mockState.locale = locale;
        const zh = locale === 'zh-CN';
        mockState.routeParams = { ...scanParams, networkIds: fullNetworkIds };
        const first = {
          id: 'evm--1::acc::0xdrop',
          networkId: 'evm--1',
          networkName: 'Ethereum',
          networkLogoURI: 'https://example.invalid/eth.png',
          sourceAccountId: 'acc',
          sourceAccountName: 'Trading',
          sourceAddress: '0x1234567890abcdef',
          tokenAddress: '0xdrop',
          symbol: 'DROP',
          name: 'Drop',
          logoURI: 'https://example.invalid/drop.png',
          balanceParsed: '12.34',
          fiatValue: '5',
        };
        mockScanSourceWalletAssets.mockResolvedValueOnce({
          assets,
          scannedCount: 2,
          scanTotalCount: 2,
          filteredRiskyTokens: [
            first,
            {
              ...first,
              id: 'evm--10::other::0xdrop',
              sourceAccountName: 'Savings',
              sourceAccountId: 'other',
              networkId: 'evm--10',
              networkName: 'Optimism',
              networkLogoURI: 'https://example.invalid/op.png',
              balanceParsed: '9999999999999999.0123456789',
              logoURI: '',
              fiatValue: undefined,
            },
          ],
        });
        const view = render(<KeylessMigrationScanningPage />);
        const button = await view.findByTestId('keyless-scan-filtered-details');
        expect(
          view.getByText(
            zh ? '已过滤 2 项高风险代币' : '2 high-risk tokens filtered out',
          ),
        ).toBeTruthy();
        expect(mockPrepareScannedAssetPreview).not.toHaveBeenCalled();
        fireEvent.press(button);
        const dialog = mockDialogShow.mock.calls.at(
          -1,
        )?.[0] as IDialogShowProps;
        expect(dialog).toMatchObject({
          title: zh
            ? '已过滤的高风险代币 (2)'
            : 'Filtered high-risk tokens (2)',
          description: expect.stringContaining(
            zh
              ? '请返回钱包主界面手动转出'
              : 'transfer them manually from the main wallet',
          ),
          showCancelButton: false,
          onConfirmText: ETranslations.global_close,
        });
        mockPrepareScannedAssetPreview.mockResolvedValueOnce({
          planId: 'safe',
        });
        await act(async () => {
          fireEvent.press(
            getFooterAction(view, 'keyless-migration-scan-next-btn'),
          );
        });
        expect(mockPush).toHaveBeenCalledWith(
          'KeylessMigrationPreview',
          expect.objectContaining({ planId: 'safe' }),
        );
        expect(mockPrepareScannedAssetPreview).toHaveBeenCalledWith(
          expect.objectContaining({ sourceAssets: assets }),
        );
        const details = render(dialog.renderContent as ReactElement);
        expect(details.getByTestId('keyless-scan-filtered-list')).toHaveProp(
          'maxHeight',
          280,
        );
        const [eth, op] = details.getAllByTestId('token-icon-DROP');
        expect(eth).toHaveProp('tokenImageUri', first.logoURI);
        expect(eth).toHaveProp('networkImageUri', first.networkLogoURI);
        expect(op.props.tokenImageUri).toBeUndefined();
        expect(op).toHaveProp(
          'networkImageUri',
          'https://example.invalid/op.png',
        );
        expect(details.getAllByText('DROP')).toHaveLength(2);
        expect(details.getAllByText('0x1234...cdef')).toHaveLength(2);
        for (const text of [
          'Trading',
          'Savings',
          'Ethereum',
          'Optimism',
          '12.34',
          '9999999999999999.0123456789',
          '≈ $5.00',
        ]) {
          expect(details.getByText(text)).toBeTruthy();
        }
        expect(details.getAllByText(/^≈/)).toHaveLength(1);
      },
    );

    it('keeps a count-only filtered token notice without a dead details button', async () => {
      mockState.routeParams = { ...scanParams, networkIds: fullNetworkIds };
      mockScanSourceWalletAssets.mockResolvedValueOnce({
        assets,
        filteredRiskyCount: 1,
        filteredRiskyTokens: [],
      });
      const view = render(<KeylessMigrationScanningPage />);
      expect(await view.findByText('已过滤 1 项高风险代币')).toBeTruthy();
      expect(view.queryByTestId('keyless-scan-filtered-details')).toBeNull();
      expect(mockPrepareScannedAssetPreview).not.toHaveBeenCalled();
    });

    it('shows filtered tokens and read-only holdings on the empty result', async () => {
      mockState.routeParams = { ...scanParams, networkIds: fullNetworkIds };
      mockScanSourceWalletAssets.mockResolvedValueOnce({
        assets: [],
        scannedCount: 2,
        scanTotalCount: 2,
        filteredRiskyCount: 2,
        nonDirectHoldings: {
          hasAny: true,
          nftCount: 2,
          defiPositionCount: 1,
          defiFiatValue: '0',
          perpsEquityUsd: '0',
        },
      });
      const view = render(<KeylessMigrationScanningPage />);
      await view.findByTestId('keyless-migration-scan-completed-view');
      expectEmptyActions(view);
      expect(view.getByText('已过滤 2 项高风险代币')).toBeTruthy();
      expect(view.queryByTestId('keyless-scan-filtered-details')).toBeNull();
      fireEvent.press(view.getByTestId('keyless-migration-scan-holdings-btn'));
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      const details = mockDialogShow.mock.calls[0][0] as IDialogShowProps;
      expect(details).toMatchObject({
        showCancelButton: false,
        onConfirmText: ETranslations.global_close,
      });
      expect(mockPush).not.toHaveBeenCalled();
    });

    it('opens the picker when a restarted scan succeeds after an interruption', async () => {
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        networkIds: fullNetworkIds,
      };
      mockScanSourceWalletAssets
        .mockRejectedValueOnce(new Error('Scan failed'))
        .mockResolvedValueOnce({ assets });
      const view = render(<KeylessMigrationScanningPage />);
      await view.findByTestId('keyless-migration-scan-failed-view');
      expect(view.queryByTestId('keyless-migration-scan-next-btn')).toBeNull();
      expect(view.getByText('扫描未完成')).toBeTruthy();
      expectEmptyActions(view);
      const retry = view.getByTestId('keyless-migration-retry-scan-btn');
      expect(retry).toHaveTextContent('重新扫描');
      mockPrepareScannedAssetPreview.mockResolvedValueOnce({
        planId: 'recovered',
      });
      fireEvent.press(retry);
      await waitFor(() =>
        expect(mockReplace).toHaveBeenCalledWith(
          'KeylessMigrationPreview',
          expect.objectContaining({ planId: 'recovered' }),
        ),
      );
      expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(2);
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockPrepareScannedAssetPreview).toHaveBeenCalledTimes(1);
      expect(mockPop).not.toHaveBeenCalled();
    });

    it.each([
      { label: 'found assets', found: assets, remaining: [] },
      {
        label: 'assets and unscanned networks',
        found: assets,
        remaining: ['evm--10'],
      },
    ])(
      'lets users skip failed networks with $label and does not retry implicitly',
      async ({ found, remaining }) => {
        mockState.routeParams = {
          sourceWalletId: 'hd-keyless-1',
          targetWalletId: 'hd-2',
          networkIds: fullNetworkIds,
        };
        const networkIssues = [
          {
            networkId: 'evm--1',
            networkName: 'Ethereum',
            failed: true,
            remaining: false,
          },
        ];
        mockScanSourceWalletAssets.mockResolvedValueOnce({
          assets: found,
          failedScans,
          remainingNetworkIds: remaining,
          networkIssues,
        });
        mockPrepareScannedAssetPreview.mockResolvedValueOnce({
          planId: 'skipped',
        });
        const view = render(<KeylessMigrationScanningPage />);
        const next = await view.findByTestId('keyless-migration-scan-next-btn');
        expect(next).toHaveTextContent('跳过并继续');
        expect(
          view.getByTestId('keyless-migration-retry-failed-scans-btn'),
        ).toBeTruthy();
        await act(async () => fireEvent.press(next));
        expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
        expect(mockPrepareScannedAssetPreview).toHaveBeenCalledWith(
          expect.objectContaining({
            sourceAssets: found,
            networkIssues: [{ ...networkIssues[0], failedScans }],
          }),
        );
        expect(mockPush).toHaveBeenCalledWith(
          'KeylessMigrationPreview',
          expect.objectContaining({
            planId: 'skipped',
            remainingNetworkIds: remaining,
            hasFailedScans: true,
          }),
        );
      },
    );

    it('keeps the legacy empty preview safe when opened directly', async () => {
      mockState.routeParams = {
        ...scanParams,
        planId: 'skipped',
        networkIds: fullNetworkIds,
        hasFailedScans: true,
      };
      mockGetMigrationPlan.mockResolvedValueOnce({
        ...createPreviewPlan(),
        planId: 'skipped',
        chains: [],
        items: [],
        totalItemCount: 0,
      });
      const preview = render(<KeylessMigrationPreviewPage />);
      await preview.findByTestId('keyless-migration-preview-empty');
      expect(preview.getByText(/部分网络.*可能仍有资产/)).toBeTruthy();
      expect(
        preview.queryByTestId('keyless-migration-preview-next-btn'),
      ).toBeNull();
      expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
    });

    it('can retry just the failed networks even if no asset was found', async () => {
      const sourceIndexedAccountIds = [
        'hd-keyless-1--0',
        'hd-keyless-1--1',
        'hd-keyless-1--2',
      ];
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        sourceIndexedAccountIds,
        targetWalletId: 'hd-2',
        networkIds: fullNetworkIds,
      };
      const partial = {
        assets: [],
        failedScans,
        scannedCount: 6,
        scanTotalCount: 6,
        remainingNetworkIds: [],
      };
      mockScanSourceWalletAssets
        .mockResolvedValueOnce(partial)
        .mockResolvedValueOnce(partial);
      const view = render(<KeylessMigrationScanningPage />);
      await view.findByTestId('keyless-migration-failed-scans-card');
      expect(
        view.getByTestId('keyless-migration-failed-scans-title'),
      ).toHaveTextContent('1 个网络查询失败');
      expectEmptyActions(view);
      fireEvent.press(
        view.getByTestId('keyless-migration-retry-failed-scans-btn'),
      );
      await view.findByText('重试后仍有 1 个网络查询失败');
      expectEmptyActions(view);
      expect(view.queryByTestId('keyless-migration-retry-scan-btn')).toBeNull();
      const retry = view.getByTestId(
        'keyless-migration-retry-failed-scans-btn',
      );
      mockScanSourceWalletAssets.mockResolvedValueOnce({
        assets: [],
        scannedCount: 6,
        scanTotalCount: 6,
        failedScans: [],
      });
      fireEvent.press(retry);
      const completed = await view.findByTestId(
        'keyless-migration-scan-completed-view',
      );
      expect(completed).toHaveTextContent('本次找到 0 项可转移资产');
      expectEmptyActions(view);
      expect(mockScanSourceWalletAssets).toHaveBeenLastCalledWith(
        expect.objectContaining({
          sourceIndexedAccountIds,
          networkIds: ['evm--1'],
          mergeWithPreviousScan: true,
          scanMode: 'retry',
        }),
      );
      expect(
        view.queryByTestId('keyless-migration-failed-scans-card'),
      ).toBeNull();
      expect(mockPrepareScannedAssetPreview).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
    });

    it('keeps the original assets and Next available if a network retry fails', async () => {
      const networkIssues = [
        {
          networkId: 'evm--10',
          networkName: 'Optimism',
          failed: true,
          remaining: false,
        },
      ];
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        networkIds: fullNetworkIds,
      };
      mockScanSourceWalletAssets
        .mockResolvedValueOnce({ assets, failedScans, networkIssues })
        .mockRejectedValueOnce(new Error('Network unavailable'));
      const view = render(<KeylessMigrationScanningPage />);
      const retry = await view.findByTestId(
        'keyless-migration-retry-failed-scans-btn',
      );
      expect(view.getByText('已发现 1 项资产')).toBeTruthy();
      fireEvent.press(retry);
      await view.findByTestId('keyless-migration-failed-scans-card');
      expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(2);
      expect(
        view.getByTestId('keyless-migration-found-count'),
      ).toHaveTextContent('已发现 1 项资产');
      expect(mockPrepareScannedAssetPreview).not.toHaveBeenCalled();
      mockPrepareScannedAssetPreview.mockResolvedValueOnce({
        planId: 'preserved',
      });
      await act(async () => {
        fireEvent.press(
          getFooterAction(view, 'keyless-migration-scan-next-btn'),
        );
      });
      expect(mockPrepareScannedAssetPreview).toHaveBeenCalledWith(
        expect.objectContaining({ sourceAssets: assets, networkIssues }),
      );
    });

    it('matches server-provided scan logos by network ID, including non-preset networks', async () => {
      const ethereum = failedScans[0];
      const robinhood = {
        ...failedScans[1],
        networkId: 'evm--4663',
        networkName: 'Robinhood Chain',
      };
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        networkIds: [ethereum.networkId, robinhood.networkId],
      };
      const networkIssues = [robinhood, ethereum].map(
        ({ networkId, networkName }) => ({
          networkId,
          networkName,
          networkLogoURI: `https://example.invalid/${networkId}.png`,
          failed: true,
          remaining: false,
        }),
      );
      mockScanSourceWalletAssets.mockResolvedValueOnce({
        assets,
        failedScans: [ethereum, robinhood],
        networkIssues,
      });
      const view = render(<KeylessMigrationScanningPage />);
      fireEvent.press(await view.findByTestId('keyless-scan-failure-details'));
      const dialog = mockDialogShow.mock.calls.at(-1)?.[0] as IDialogShowProps;
      const details = render(dialog.renderContent as ReactElement);
      for (const { networkName, networkLogoURI } of networkIssues) {
        expect(details.getByTestId(`network-avatar-${networkName}`)).toHaveProp(
          'logoURI',
          networkLogoURI,
        );
      }
    });

    it.each([
      ['zh-CN', '请求超时', '余额查询失败', '没有可用的错误详情'],
      [
        'en-US',
        'Request timed out',
        'Balance check failed',
        'No error details available',
      ],
    ])(
      'shows each failed account and its original error inline (%s)',
      async (locale, timeout, failed, fallback) => {
        mockState.locale = locale;
        mockState.routeParams = {
          sourceWalletId: 'hd-keyless-1',
          targetWalletId: 'hd-2',
          networkIds: fullNetworkIds,
        };
        const errors = [
          { ...failedScans[0], errorMessage: 'RPC timeout (408)' },
          { ...failedScans[1], errorMessage: 'Node timed out after 8000 ms' },
          {
            ...failedScans[2],
            networkId: 'evm--10',
            networkName: 'Optimism',
            errorMessage: '   ',
          },
        ];
        mockScanSourceWalletAssets.mockResolvedValueOnce({
          assets,
          failedScans: errors,
        });
        const view = render(<KeylessMigrationScanningPage />);
        fireEvent.press(
          await view.findByTestId('keyless-scan-failure-details'),
        );
        const dialog = mockDialogShow.mock.calls.at(
          -1,
        )?.[0] as IDialogShowProps;
        expect(dialog.title).toMatch(/^2 /);
        const details = render(dialog.renderContent as ReactElement);
        for (const { networkName, networkId } of [errors[0], errors[2]]) {
          const logo = details.getByTestId(`network-avatar-${networkName}`);
          expect(logo).toHaveProp('size', '$6');
          expect(logo).toHaveProp(
            'logoURI',
            getListedNetworkMap()[networkId].logoURI,
          );
        }
        expect(details.queryByText(errors[0].errorMessage)).toBeNull();
        const toggle = details.getByText(timeout);
        fireEvent.press(toggle);
        for (const { accountName, errorMessage } of errors.slice(0, 2)) {
          expect(
            details.getByTestId('keyless-review-network-evm--1'),
          ).toHaveTextContent(`${accountName}${errorMessage}`, {
            exact: false,
          });
        }
        expect(details.queryByText(errors[2].accountName)).toBeNull();
        fireEvent.press(toggle);
        expect(details.queryByText(errors[0].errorMessage)).toBeNull();
        fireEvent.press(details.getByText(failed));
        expect(details.getByText(errors[2].accountName)).toBeTruthy();
        expect(details.getByText(fallback)).toBeTruthy();
        expect(mockDialogShow).toHaveBeenCalledTimes(1);
        expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
      },
    );

    it.each(['cancel', 'dismiss'])(
      'does not retry on %s of the failure details dialog',
      async (action) => {
        mockState.routeParams = {
          sourceWalletId: 'hd-keyless-1',
          targetWalletId: 'hd-2',
          networkIds: fullNetworkIds,
        };
        mockScanSourceWalletAssets.mockResolvedValueOnce({
          assets,
          failedScans,
        });
        const view = render(<KeylessMigrationScanningPage />);
        fireEvent.press(
          await view.findByTestId('keyless-scan-failure-details'),
        );
        const details = mockDialogShow.mock.calls[0][0] as IDialogShowProps;
        await act(async () => {
          if (action === 'cancel') details.onCancel?.(mockDialogClose);
          details.onCloseStart?.();
          await details.onClose?.(
            action === 'cancel' ? { flag: 'cancel' } : undefined,
          );
        });
        expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
        expect(
          view.getByTestId('keyless-migration-failed-scans-card'),
        ).toBeTruthy();
      },
    );

    it('waits for the details dialog to close before retrying, then scans the remaining networks in place', async () => {
      const { view, finish } = stopScan();
      const partial = {
        assets,
        isPartial: true,
        scannedCount: 5,
        scanTotalCount: 6,
        remainingNetworkIds: ['evm--10', 'evm--10'],
      };
      await act(async () => {
        mockState.progress = {
          ...mockState.progress,
          phase: EKeylessMigrationPhase.Ready,
          scanScannedCount: 2,
          scanTotalCount: 6,
        };
        finish({ ...partial, failedScans });
      });
      expect(
        view.getByTestId('keyless-migration-partial-scan-card'),
      ).toContainElement(view.getByText('1 个网络尚未扫完'));
      expect(
        view.getByTestId('keyless-migration-retry-failed-scans-btn'),
      ).toBeTruthy();
      fireEvent.press(view.getByTestId('keyless-scan-failure-details'));
      const details = mockDialogShow.mock.calls[0][0] as IDialogShowProps & {
        renderContent: ReactElement;
      };
      expect(details).toMatchObject({
        onCancelText: ETranslations.global_close,
        onConfirmText: ETranslations.global_retry,
      });
      const finishRetry = deferScan();
      await confirmRescanDialog(view, details);
      // Three failed account checks belong to one network. Only two of five processed checks succeeded.
      expectScanProgress(view, 2, 6, 1);
      expect(view.queryByTestId('keyless-migration-scan-next-btn')).toBeNull();
      expect(mockScanSourceWalletAssets).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          networkIds: ['evm--1'],
          mergeWithPreviousScan: true,
          scanMode: 'retry',
        }),
      );
      mockState.progress.phase = EKeylessMigrationPhase.Scanning;
      mockState.progress.scanScannedCount = 3;
      view.rerender(<KeylessMigrationScanningPage />);
      expectScanProgress(view, 3, 6, 1);
      await act(async () => {
        mockState.progress.phase = EKeylessMigrationPhase.Ready;
        mockState.progress.scanScannedCount = 5;
        finishRetry(partial);
      });
      expect(
        view.getByTestId('keyless-migration-scan-stopped-view'),
      ).toBeTruthy();
      expect(
        view.queryByTestId('keyless-migration-failed-scans-card'),
      ).toBeNull();
      expect(
        getFooterAction(view, 'keyless-migration-retry-scan-btn'),
      ).toHaveTextContent('全部重扫');
      // Returning from Preview updates the existing scan route with excluded assets.
      mockState.routeParams = {
        ...mockState.routeParams,
        excludedItemIds: ['eth'],
      };
      view.rerender(<KeylessMigrationScanningPage />);
      const mergedAssets = [...assets, { id: 'op' }];
      const finishRemaining = deferScan();
      fireEvent.press(view.getByTestId('keyless-migration-scan-remaining-btn'));
      expectScanProgress(view, 5, 6, 1);
      expect(mockScanSourceWalletAssets).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({
          networkIds: ['evm--10'],
          mergeWithPreviousScan: true,
          scanMode: 'remaining',
        }),
      );
      mockPrepareScannedAssetPreview.mockResolvedValueOnce({
        planId: 'merged',
      });
      await act(async () => {
        finishRemaining({ assets: mergedAssets, remainingNetworkIds: [] });
      });
      expect(
        view.queryByTestId('keyless-migration-scan-completed-view'),
      ).toBeNull();
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockPrepareScannedAssetPreview).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceAssets: mergedAssets,
          excludedItemIds: ['eth'],
        }),
      );
      expect(mockReplace).toHaveBeenCalledWith(
        'KeylessMigrationPreview',
        expect.objectContaining({
          planId: 'merged',
          networkIds: fullNetworkIds,
          remainingNetworkIds: [],
        }),
      );

      // Rendering the dialog changes the active screen used by fireEvent.
      const content = render(details.renderContent);
      expect(content.getAllByText('Ethereum')).toHaveLength(1);
      expect(content.getByText('请求超时')).toBeTruthy();
      expect(content.queryByText(/RPC timeout/)).toBeNull();
    });

    it('scans the outstanding checks after transfer without merging already transferred assets', async () => {
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        sourceIndexedAccountIds: ['hd-keyless-1--0'],
        targetWalletId: 'hd-2',
        networkIds: ['sol--101'],
        scanRemainingOnly: true,
      };
      mockScanSourceWalletAssets.mockResolvedValueOnce({ assets: [] });
      const view = render(<KeylessMigrationScanningPage />);
      await view.findByTestId('keyless-migration-scan-completed-view');
      expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
      const [request] = mockScanSourceWalletAssets.mock.calls[0] as [
        { mergeWithPreviousScan?: boolean },
      ];
      expect(request).toMatchObject({
        networkIds: ['sol--101'],
        scanMode: 'remaining',
      });
      expect(request.mergeWithPreviousScan).toBeUndefined();
    });

    it('keeps the previous progress until the service reports cumulative progress for the remaining checks', async () => {
      mockState.routeParams = {
        sourceWalletId: 'hd-keyless-1',
        sourceIndexedAccountIds: [
          'hd-keyless-1--0',
          'hd-keyless-1--1',
          'hd-keyless-1--2',
        ],
        targetWalletId: 'hd-2',
        networkIds: fullNetworkIds,
      };
      const finish = deferScan();
      const view = render(<KeylessMigrationScanningPage />);
      mockState.progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Ready,
        scanScannedCount: 3,
        scanTotalCount: 6,
        items: assets,
      };
      await act(async () => {
        finish({
          assets,
          scannedCount: 3,
          scanTotalCount: 6,
          isPartial: true,
          remainingNetworkIds: ['evm--10'],
        });
      });
      deferScan();
      fireEvent.press(view.getByTestId('keyless-migration-scan-remaining-btn'));
      expectScanProgress(view, 3, 6, 1);
      mockState.progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Scanning,
        scanScannedCount: 4,
      };
      view.rerender(<KeylessMigrationScanningPage />);
      expectScanProgress(view, 4, 6, 1);
      // Ready can arrive before the scan promise resolves. Do not flash 3/6.
      mockState.progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Ready,
        scanScannedCount: 5,
      };
      view.rerender(<KeylessMigrationScanningPage />);
      expectScanProgress(view, 5, 6, 1);
      expect(mockScanSourceWalletAssets).toHaveBeenLastCalledWith(
        expect.objectContaining({
          networkIds: ['evm--10'],
          mergeWithPreviousScan: true,
          scanMode: 'remaining',
        }),
      );
    });

    it('opens the picker if all checks finished before the stop request arrived', async () => {
      const { view, finish } = stopScan();
      mockPrepareScannedAssetPreview.mockResolvedValueOnce({
        planId: 'complete',
      });
      await act(async () => {
        finish({ assets, isPartial: false });
      });
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockStopScanWithPartialResults).toHaveBeenCalledTimes(1);
      expect(
        view.queryByTestId('keyless-migration-scan-completed-view'),
      ).toBeNull();
      expect(mockPrepareScannedAssetPreview).toHaveBeenCalledWith(
        expect.objectContaining({ sourceAssets: assets }),
      );
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockReplace).toHaveBeenCalledWith(
        'KeylessMigrationPreview',
        expect.objectContaining({ planId: 'complete' }),
      );
    });
  });

  it('starts scanning on mount and requires confirmation before going back', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      networkIds: ['evm--1', 'evm--10'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
    };

    mockScanSourceWalletAssets.mockReturnValueOnce(new Promise(() => {}));

    mockState.progress = {
      ...mockState.progress,
      phase: EKeylessMigrationPhase.Scanning,
      scanScannedCount: 3,
      scanTotalCount: 10,
      scanCurrentAccountName: 'Account #1',
      scanCurrentNetworkName: 'Ethereum',
    };

    const view = render(<KeylessMigrationScanningPage />);
    expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
    expect(mockScanSourceWalletAssets.mock.calls[0][0]).not.toHaveProperty(
      'scanMode',
    );
    expectScanProgress(view, 3, 10, 0);
    expect(
      view.queryByTestId('keyless-migration-selection-summary'),
    ).toBeNull();
    expect(
      view.getByTestId('keyless-migration-scan-detail-text'),
    ).toHaveTextContent(/Account #1\s*·\s*Ethereum/);
    expect(mockPreventRemoveState.enabled).toBe(true);

    // Back navigation during scan triggers secondary confirmation dialog instead of leaving.
    const backAction = { type: 'GO_BACK' };
    act(() => {
      mockPreventRemoveState.callback?.({ data: { action: backAction } });
    });
    expect(mockDialogShow).toHaveBeenCalledTimes(1);
    expect(mockCancelScan).not.toHaveBeenCalled();

    const dialogArgs = mockDialogShow.mock.calls[0]?.[0] as {
      onConfirmText?: string;
      onCancelText?: string;
      cancelButtonProps?: { variant?: string };
      onCancel?: (close: () => Promise<void>) => Promise<void>;
    };
    expect(dialogArgs.onConfirmText).toBe('继续转移');
    expect(dialogArgs.onCancelText).toBe('global.quit');
    expect(dialogArgs.cancelButtonProps).toEqual({ variant: 'destructive' });
    const mockCloseDialog = jest.fn(async () => undefined);
    await act(async () => {
      await dialogArgs.onCancel?.(mockCloseDialog);
    });

    expect(mockCancelScan).toHaveBeenCalledTimes(1);
    expect(mockCloseDialog).toHaveBeenCalledTimes(1);
    expect(mockDispatch).toHaveBeenCalledWith(backAction);
  });

  it('keeps completed results when preview fails and allows retrying Next without rescanning', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      networkIds: ['evm--1'],
    };
    const assets = [{ id: 'eth' }];
    mockScanSourceWalletAssets.mockResolvedValueOnce({ assets });
    mockPrepareScannedAssetPreview
      .mockRejectedValueOnce(new Error('Preview failed'))
      .mockResolvedValueOnce({ planId: 'retry' });

    const view = render(<KeylessMigrationScanningPage />);
    const next = await view.findByTestId('keyless-migration-scan-next-btn');
    expect(view.getByText('已发现 1 项资产')).toBeTruthy();
    expect(mockPrepareScannedAssetPreview).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(next);
      fireEvent.press(next);
    });
    expect(mockScanSourceWalletAssets).toHaveBeenCalledTimes(1);
    expect(mockPrepareScannedAssetPreview).toHaveBeenCalledTimes(2);
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith(
      'KeylessMigrationPreview',
      expect.objectContaining({ planId: 'retry' }),
    );
  });

  it.each(['full', 'incremental'])(
    'finishes a successful %s scan with no assets in place',
    async (mode) => {
      const fullNetworkIds = ['evm--1', 'evm--10'];
      const params = {
        sourceWalletId: 'hd-keyless-1',
        sourceIndexedAccountIds: ['hd-keyless-1--0'],
        networkIds: fullNetworkIds,
        targetWalletId: 'hd-2',
        targetIndexedAccountId: 'hd-2--1',
      };
      const incremental = mode === 'incremental';
      mockState.routeParams = incremental
        ? {
            ...params,
            networkIds: ['evm--10'],
            fullNetworkIds,
            mergeWithPreviousScan: true,
          }
        : params;
      mockScanSourceWalletAssets.mockResolvedValueOnce({
        sourceWalletId: params.sourceWalletId,
        sourceWalletName: 'My Keyless',
        assets: [],
        failedScans: [],
        nonDirectHoldings: {
          defiFiatValue: '0',
          defiPositionCount: 0,
          perpsEquityUsd: '0',
          nftCount: 0,
          hasAny: false,
        },
        totalFiatValue: '0',
        scannedAt: Date.now(),
        scannedCount: 2,
        scanTotalCount: 2,
      });

      const view = render(<KeylessMigrationScanningPage />);
      await view.findByTestId('keyless-migration-scan-completed-view');
      expect(mockScanSourceWalletAssets).toHaveBeenCalledWith(
        expect.objectContaining({
          networkIds: mockState.routeParams.networkIds,
          ...(incremental ? { mergeWithPreviousScan: true } : undefined),
        }),
      );
      expect(mockPrepareScannedAssetPreview).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
      expect(view.queryByTestId('keyless-migration-scan-next-btn')).toBeNull();
      expect(view.getByText('本次找到 0 项可转移资产')).toBeTruthy();
      fireEvent.press(view.getByTestId('keyless-migration-header-close-btn'));
      expect(mockPopStack).toHaveBeenCalledTimes(1);
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockPrepareScannedAssetPreview).not.toHaveBeenCalled();
      expect(mockBuildMigrationPlan).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      Screen: KeylessMigrationPreviewPage,
      testID: 'keyless-migration-back-to-scan-btn',
    },
    {
      Screen: KeylessMigrationPreTransferPage,
      testID: 'keyless-migration-pre-transfer-back-btn',
    },
  ])(
    'returns from an expired plan via the $testID footer action',
    async ({ Screen, testID }) => {
      mockState.routeParams = { planId: 'expired' };
      mockGetMigrationPlan.mockResolvedValueOnce(undefined);
      const view = render(<Screen />);
      await view.findByTestId(testID);
      await act(async () => {
        fireEvent.press(getFooterAction(view, testID));
      });
      expect(mockPop).toHaveBeenCalledTimes(1);
      expect(mockReplace).not.toHaveBeenCalled();
    },
  );

  function createPreviewPlan(): IKeylessMigrationPlan {
    return {
      planId: 'plan-1',
      sourceWalletId: 'hd-keyless-1',
      sourceWalletName: 'My Keyless',
      sourceAccountCount: 2,
      targetWalletId: 'hd-2',
      targetWalletName: 'My HD Wallet',
      targetIndexedAccountId: 'hd-2--1',
      targetAccountId: 'hd-2--1',
      targetAccountName: 'Account #2',
      requiresOneKeyIdLoginForSubsidy: false,
      hasNativeGasItems: true,
      hasNonNativeTokenItems: true,
      totalItemCount: 2,
      readyItemCount: 2,
      insufficientGasChainCount: 0,
      unsupportedChainCount: 0,
      totalFiatValue: '1600.00',
      createdAt: Date.now(),
      isFeeEstimated: false,
      nonDirectHoldings: {
        defiFiatValue: '50.00',
        defiPositionCount: 1,
        perpsEquityUsd: '0.00',
        nftCount: 2,
        hasAny: true,
      },
      items: [],
      chains: [
        {
          groupKey: 'evm--1::acc1',
          networkId: 'evm--1',
          networkName: 'Ethereum',
          sourceAccountId: 'acc1',
          sourceAccountName: 'Account #1',
          sourceAddress: '0xKeylessEmergencyAddr',
          targetAddress: '0xTargetAddr',
          nativeSymbol: 'ETH',
          nativeBalance: '0.5',
          estimatedTotalGasNative: '0',
          usesSubsidy: false,
          insufficientGas: false,
          unsupportedTarget: false,
          items: [
            {
              id: 'usdt',
              networkId: 'evm--1',
              networkName: 'Ethereum',
              sourceWalletId: 'hd-keyless-1',
              sourceAccountId: 'acc1',
              sourceAccountName: 'Account #1',
              sourceAddress: '0xKeylessEmergencyAddr',
              tokenAddress: '0xusdt',
              symbol: 'USDT',
              name: 'Tether USD',
              decimals: 6,
              balance: '100',
              balanceParsed: '100',
              fiatValue: '100',
              isNative: false,
              isNativeMaxSweep: false,
              status: EKeylessMigrationItemStatus.Ready,
              payer: 'user',
            },
            {
              id: 'eth',
              networkId: 'evm--1',
              networkName: 'Ethereum',
              sourceWalletId: 'hd-keyless-1',
              sourceAccountId: 'acc1',
              sourceAccountName: 'Account #1',
              sourceAddress: '0xKeylessEmergencyAddr',
              tokenAddress: '',
              symbol: 'ETH',
              name: 'Ethereum',
              decimals: 18,
              balance: '0.5',
              balanceParsed: '0.5',
              fiatValue: '1500',
              isNative: true,
              isNativeMaxSweep: true,
              status: EKeylessMigrationItemStatus.Ready,
              payer: 'user',
            },
          ],
        },
      ],
    };
  }

  it('returns from the native fee list to the same scoped picker, with no signing or state reset', async () => {
    const plan = createPreviewPlan();
    const native = plan.chains[0].items[1];
    const nativeConfirmation = {
      reviewId: 'scope',
      checks: ['external', 'networkFee'],
    };
    mockState.navIndex = 3;
    mockState.routeParams = {
      planId: plan.planId,
      sourceWalletId: plan.sourceWalletId,
      targetWalletId: plan.targetWalletId,
      nativeConfirmation,
    };
    mockGetMigrationPlan.mockResolvedValueOnce({
      ...plan,
      signOnly: false,
      items: [native],
      chains: [{ ...plan.chains[0], items: [native] }],
      isFeeEstimated: true,
    });
    const view = render(<KeylessMigrationPreTransferPage />);
    await view.findByTestId('migration-check-eth');
    // The preceding modal exit bypasses stack navigation until its timer resets.
    await waitFor(() => expect(isKeylessMigrationExitBypassed()).toBe(false));
    act(() => {
      mockPreventRemoveState.callback?.({
        data: { action: { type: 'GO_BACK', target: 'migration-stack' } },
      });
    });
    expect(mockReplace).toHaveBeenCalledWith(
      'KeylessMigrationPreview',
      expect.objectContaining({
        planId: plan.planId,
        nativeConfirmation,
      }),
    );
    expect(mockExecuteMigration).not.toHaveBeenCalled();
    expect(mockSelectMigrationItems).not.toHaveBeenCalled();
  });

  it('passes native consent through both editable lists and transfers only checked coins', async () => {
    jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
    const plan = createPreviewPlan();
    const base = {
      ...plan.chains[0].items[1],
      estimatedFeeNative: '0.001',
      estimatedFeeFiat: '3',
      estimatedFeeSymbol: 'ETH',
    };
    const items = [
      base,
      {
        ...base,
        id: 'other',
        sourceAccountId: 'account2',
        sourceAddress: 'other-source',
      },
    ];
    const nativePlan = {
      ...plan,
      items,
      signOnly: true,
      hasNonNativeTokenItems: false,
      chains: [{ ...plan.chains[0], items }],
      isFeeEstimated: false,
    };
    const nativeConfirmation = {
      reviewId: 'native-approval',
      checks: ['external', 'networkFee'],
    };
    mockState.routeParams = { planId: plan.planId, nativeConfirmation };
    mockGetMigrationPlan.mockResolvedValueOnce(nativePlan);
    mockIsPrimeLoggedIn.mockResolvedValue(true);
    const picker = render(<KeylessMigrationPreviewPage />);
    await picker.findByTestId('migration-check-eth');
    expect(mockGetMigrationPlan).toHaveBeenCalledWith({
      planId: plan.planId,
      forPreview: true,
      nativeReviewId: 'native-approval',
    });
    expect(picker.queryByTestId('migration-check-usdt')).toBeNull();
    await act(async () => {
      fireEvent.press(
        getFooterAction(picker, 'keyless-migration-preview-next-btn'),
      );
    });
    expect(mockSelectMigrationItems).toHaveBeenCalledWith({
      planId: plan.planId,
      selectedItemIds: ['eth', 'other'],
      nativeConfirmation,
      signOnly: true,
    });
    expect(mockReplace).toHaveBeenCalledWith(
      'KeylessMigrationPreTransfer',
      expect.objectContaining({ nativeConfirmation }),
    );
    picker.unmount();
    mockState.routeParams = mockReplace.mock.calls[0][1];
    mockReplace.mockClear();
    mockGetMigrationPlan.mockResolvedValueOnce(nativePlan);
    mockEstimateMigrationPlanFees.mockResolvedValueOnce({
      ...nativePlan,
      isFeeEstimated: true,
    });
    const fees = render(<KeylessMigrationPreTransferPage />);
    await fees.findByTestId('migration-check-other');
    expect(fees.queryByTestId('keyless-pre-transfer-sign-only')).toBeNull();
    fireEvent(fees.getByTestId('migration-check-other'), 'change', false);
    expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.press(
        getFooterAction(fees, 'keyless-pre-transfer-confirm-btn'),
      );
    });
    expect(mockPrepareNativeReview).not.toHaveBeenCalled();
    expect(mockExecuteMigration).toHaveBeenCalledWith(
      expect.objectContaining({
        nativeConfirmation,
        signOnly: true,
        includeNativeGasSweep: true,
        selectedItemIds: ['eth'],
      }),
    );
    expect(mockReplace).toHaveBeenCalledWith(
      'KeylessMigrationProgress',
      expect.objectContaining({ signOnly: true, includeNativeGasSweep: true }),
    );
  });

  describe('OneKey ID before fee estimation', () => {
    async function openPreview(sourceWalletId = 'hd-keyless-1') {
      const plan = { ...createPreviewPlan(), sourceWalletId };
      mockState.routeParams = { planId: plan.planId, sourceWalletId };
      mockGetMigrationPlan.mockResolvedValueOnce(plan);
      const view = render(<KeylessMigrationPreviewPage />);
      await view.findByTestId('migration-check-usdt');
      const next = async () => {
        await act(async () => {
          fireEvent.press(
            getFooterAction(view, 'keyless-migration-preview-next-btn'),
          );
        });
      };
      return { view, plan, next };
    }

    async function closePrompt(flag?: 'confirm' | 'cancel') {
      const dialog = mockDialogShow.mock.calls.at(-1)?.[0] as IDialogShowProps;
      expect(dialog?.confirmButtonProps?.testID).toBe(
        'keyless-preview-login-btn',
      );
      expect(dialog?.cancelButtonProps?.testID).toBe(
        'keyless-preview-self-pay-btn',
      );
      await act(async () => {
        await dialog.onClose?.(flag ? { flag } : undefined);
      });
    }

    it.each(['hd-1', 'hd-keyless-1'])(
      'requests login for only native assets from %s before estimation',
      async (sourceWalletId) => {
        const { view, next, plan } = await openPreview(sourceWalletId);
        fireEvent(view.getByTestId('migration-check-usdt'), 'change', false);
        mockIsPrimeLoggedIn.mockResolvedValueOnce(false);
        await next();
        expect(mockPush).not.toHaveBeenCalled();
        await closePrompt('confirm');
        expect(mockSelectMigrationItems).toHaveBeenCalledWith({
          planId: plan.planId,
          selectedItemIds: ['eth'],
        });
        view.unmount();
        mockState.routeParams = mockPush.mock.calls[0][1];
        const native = {
          ...plan,
          hasNonNativeTokenItems: false,
          chains: plan.chains.map((chain) => ({
            ...chain,
            items: chain.items.filter((item) => item.isNative),
          })),
        };
        mockGetMigrationPlan.mockResolvedValueOnce(native);
        mockEstimateMigrationPlanFees.mockResolvedValueOnce({
          ...native,
          isFeeEstimated: true,
        });
        const fees = render(<KeylessMigrationPreTransferPage />);
        await fees.findByTestId('keyless-pre-transfer-confirm-btn');
        expect(mockEstimateMigrationPlanFees).toHaveBeenCalledWith(
          expect.objectContaining({ planId: plan.planId, skipSubsidy: false }),
        );
      },
    );

    it('asks before saving the selection and waits for a verified login', async () => {
      const { next } = await openPreview();
      mockIsPrimeLoggedIn.mockResolvedValueOnce(false);
      await next();
      expect(mockSelectMigrationItems).not.toHaveBeenCalled();
      expect(mockLoginOneKeyId).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
      await closePrompt('confirm');
      expect(mockLoginOneKeyId).toHaveBeenCalledTimes(1);
      expect(mockIsPrimeLoggedIn).toHaveBeenCalledTimes(2);
      expect(mockSelectMigrationItems).toHaveBeenCalledWith({
        planId: 'plan-1',
        selectedItemIds: ['usdt', 'eth'],
      });
      expect(mockPush).toHaveBeenCalledTimes(1);
    });

    it('does not continue with an outdated selection when login status resolves late', async () => {
      const { view, next } = await openPreview();
      let finish: (signedIn: boolean) => void = () => {};
      mockIsPrimeLoggedIn.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            finish = resolve;
          }),
      );
      await next();
      fireEvent(view.getByTestId('migration-check-usdt'), 'change', false);
      await act(async () => {
        finish(false);
      });
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockSelectMigrationItems).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
      await next();
      expect(mockSelectMigrationItems).toHaveBeenCalledWith({
        planId: 'plan-1',
        selectedItemIds: ['eth'],
      });
    });

    it.each(['dismiss', 'cancel', 'incomplete', 'failed'] as const)(
      'keeps the selection without estimating on %s, then allows another attempt',
      async (action) => {
        const { view, next } = await openPreview();
        fireEvent(view.getByTestId('migration-check-eth'), 'change', false);
        mockIsPrimeLoggedIn.mockResolvedValueOnce(false);
        await next();
        if (action === 'cancel') {
          mockLoginOneKeyId.mockRejectedValueOnce(
            new PrimeLoginDialogCancelError(),
          );
        } else if (action === 'failed') {
          mockLoginOneKeyId.mockRejectedValueOnce(new Error('sign-in failed'));
        } else if (action === 'incomplete') {
          mockIsPrimeLoggedIn.mockResolvedValueOnce(false);
        }
        await closePrompt(action === 'dismiss' ? undefined : 'confirm');
        expect(mockPush).not.toHaveBeenCalled();
        expect(mockSelectMigrationItems).not.toHaveBeenCalled();
        expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
        expect(view.getByTestId('migration-check-eth')).toHaveProp(
          'value',
          false,
        );
        expect(Toast.error).toHaveBeenCalledTimes(
          action === 'incomplete' || action === 'failed' ? 1 : 0,
        );
        await next();
        expect(mockSelectMigrationItems).toHaveBeenCalledWith({
          planId: 'plan-1',
          selectedItemIds: ['usdt'],
        });
        expect(mockPush).toHaveBeenCalledTimes(1);
      },
    );

    it('only skips the login gate after explicit self-payment and estimates once', async () => {
      const { view, plan, next } = await openPreview();
      mockIsPrimeLoggedIn.mockResolvedValueOnce(false);
      await next();
      await closePrompt('cancel');
      expect(mockSelectMigrationItems).toHaveBeenCalledWith({
        planId: plan.planId,
        selectedItemIds: ['usdt', 'eth'],
        skipSubsidy: true,
      });
      expect(mockPush).toHaveBeenCalledTimes(1);
      view.unmount();
      mockState.routeParams = mockPush.mock.calls[0][1];
      mockGetMigrationPlan.mockResolvedValueOnce({
        ...plan,
        skipSubsidy: true,
      });
      mockEstimateMigrationPlanFees.mockResolvedValueOnce({
        ...plan,
        skipSubsidy: true,
        isFeeEstimated: true,
      });
      const fees = render(<KeylessMigrationPreTransferPage />);
      await fees.findByTestId('keyless-pre-transfer-confirm-btn');
      expect(mockIsPrimeLoggedIn).toHaveBeenCalledTimes(1);
      expect(mockLoginOneKeyId).not.toHaveBeenCalled();
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledWith(
        expect.objectContaining({ planId: plan.planId, skipSubsidy: true }),
      );
    });

    it.each(['hd-keyless-1', 'hd-1'])(
      'proceeds directly for a signed-in wallet (%s)',
      async (walletId) => {
        const { next } = await openPreview(walletId);
        await next();
        expect(mockIsPrimeLoggedIn).toHaveBeenCalledTimes(1);
        expect(mockDialogShow).not.toHaveBeenCalled();
        expect(mockLoginOneKeyId).not.toHaveBeenCalled();
        expect(mockPush).toHaveBeenCalledTimes(1);
      },
    );
  });

  it('keeps value filters and stable totals for missing prices across selection and grouping', async () => {
    const plan = createPreviewPlan();
    plan.chains[0].items[0].fiatValue = '0';
    mockState.routeParams = { planId: plan.planId };
    mockGetMigrationPlan.mockResolvedValueOnce(plan);
    const view = render(<KeylessMigrationPreviewPage />);
    await view.findByTestId('migration-check-eth');
    const filter = (value: string) =>
      fireEvent(view.getByTestId('migration-filter'), 'change', value);
    const totals = (amount: string, count: string, unpriced = 0) => {
      const panel = within(view.getByTestId('migration-totals'));
      expect(panel.getByText(amount)).toBeTruthy();
      expect(panel.getByText(count)).toBeTruthy();
      if (unpriced) {
        expect(panel.getByText(`+${unpriced} 项无报价`)).toHaveProp(
          'color',
          '$textSubdued',
        );
      } else {
        expect(panel.queryByText(/项无报价/)).toBeNull();
      }
    };
    const checkAll = (next: boolean) =>
      fireEvent(view.getByTestId('preview-selection-checkbox'), 'change', next);
    const sections = migrationSections(view);
    expect(sections.map(({ title }) => title)).toEqual([
      '选择状态',
      '资产类型',
      '价值判断',
    ]);
    expect(sections[1].data.map(({ value }) => value)).toEqual([
      'token',
      'native',
    ]);
    expect(sections[2].data.map(({ label }) => label)).toEqual([
      '小额资产 < $1 (0)',
      '无法估值 (1)',
    ]);
    totals('≈ $1,500.00', '已选 2/2', 1);
    expect(view.getByTestId('migration-state-usdt')).toHaveTextContent(
      '网络费 --',
    );
    filter('unpriced');
    expect(
      within(view.getByTestId('preview-token-row')).getByText('≈ --'),
    ).toBeTruthy();
    expect(view.queryByTestId('migration-check-eth')).toBeNull();
    expect(view.getByTestId('migration-check-usdt')).toBeTruthy();
    checkAll(false);
    totals('≈ $1,500.00', '已选 1/2');
    fireEvent.press(view.getByTestId('preview-view-mode'));
    expect(view.getAllByTestId('preview-token-row')).toHaveLength(1);
    checkAll(true);
    filter('all');
    checkAll(false);
    totals('$0.00', '已选 0/2');
    filter('unpriced');
    checkAll(true);
    totals('≈ --', '已选 1/2', 1);
    expect(
      within(view.getByTestId('preview-token-row')).getByText('≈ --'),
    ).toBeTruthy();
    expect(view.getByTestId('migration-check-usdt')).toHaveProp('value', true);
    expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
  });

  it('renders pure-inventory Step 6b PreviewPage without fee/subsidy/emergency-gas UI and pushes directly to Step 7 PreTransfer', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0', 'hd-keyless-1--1'],
      networkIds: ['evm--1'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      planId: 'plan-1',
    };
    mockState.navIndex = 2;
    mockState.scanParams = {
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
    };

    mockGetMigrationPlan.mockResolvedValueOnce(createPreviewPlan());

    const view = render(<KeylessMigrationPreviewPage />);
    await waitFor(() => {
      expect(view.getByTestId('migration-check-eth')).toBeTruthy();
    });

    // Pure asset inventory: no Refresh, no From/To header, no emergency gas button, no subsidy/non-direct cards.
    expect(view.queryByTestId('keyless-migration-refresh-btn')).toBeNull();
    expect(view.queryByTestId('keyless-migration-from-to-header')).toBeNull();
    expect(view.queryByTestId('keyless-emergency-gas-btn-evm--1')).toBeNull();
    expect(
      view.queryByTestId('keyless-migration-login-subsidy-card'),
    ).toBeNull();
    expect(
      view.queryByTestId('keyless-migration-non-direct-holdings-card'),
    ).toBeNull();

    expect(view.getAllByText('0xKeyl...Addr')).toHaveLength(2);
    expect(view.queryByText('0xKeylessEmergencyAddr')).toBeNull();
    expect(view.queryByText('默认')).toBeNull();
    const rows = () => view.getAllByTestId('preview-token-row');
    const box = (id: string) => view.getByTestId(`migration-check-${id}`);
    const header = () => view.getByTestId('preview-selection-checkbox');
    const mode = () => fireEvent.press(view.getByTestId('preview-view-mode'));
    expect(rows()).toHaveLength(2);
    expect(rows()[0].props.hoverStyle).toEqual({ bg: '$bgHover' });
    expect(view.getByTestId('migration-count')).toHaveTextContent('2/2');
    expect(view.queryByTestId('preview-address-row')).toBeNull();
    fireEvent(header(), 'change', false);
    expect(view.getByTestId('migration-count')).toHaveTextContent('0/2');
    fireEvent(box('eth'), 'change', true);
    expect(header().props.value).toBe('indeterminate');
    fireEvent(header(), 'change', true);
    fireEvent.press(within(rows()[0]).getByText('0xKeyl...Addr'));
    expect(box('eth')).toHaveProp('value', false);
    expect(mockState.scanParams.excludedItemIds).toEqual(['eth']);
    fireEvent.press(within(rows()[0]).getByText('0xKeyl...Addr'));
    expect(mockState.scanParams.excludedItemIds).toEqual([]);
    mode();
    const toggleAddress = () =>
      fireEvent.press(
        within(view.getByTestId('preview-address-row')).getByTestId(
          /^preview-collapse-/,
        ),
      );
    toggleAddress();
    expect(view.queryAllByTestId('preview-token-row')).toHaveLength(0);
    expect(header()).toHaveProp('value', true);
    expect(view.getByTestId('migration-count')).toHaveTextContent('2/2');
    fireEvent.press(view.getByTestId('preview-collapse-evm--1'));
    expect(view.queryByTestId('preview-address-row')).toBeNull();
    expect(header()).toHaveProp('value', true);
    fireEvent.press(view.getByTestId('preview-collapse-evm--1'));
    expect(view.queryAllByTestId('preview-token-row')).toHaveLength(0);
    toggleAddress();
    expect(rows()).toHaveLength(2);
    fireEvent(
      view.getByTestId('migration-sort'),
      'change',
      'balanceParsed-true',
    );
    expect(within(rows()[0]).getByText('USDT')).toBeTruthy();
    fireEvent.press(rows()[0]);
    expect(mockState.scanParams.excludedItemIds).toEqual(['usdt']);
    fireEvent.press(view.getByTestId('preview-undo'));
    expect(mockState.scanParams.excludedItemIds).toEqual([]);
    fireEvent(view.getByTestId('migration-filter'), 'change', 'token');
    expect(rows()).toHaveLength(1);
    fireEvent(header(), 'change', false);
    expect(mockState.scanParams.excludedItemIds).toEqual(['usdt']);
    expect(view.getByTestId('migration-count')).toHaveTextContent('1/2');
    expect(mockCopyText).not.toHaveBeenCalled();
    // Click Next -> pushes to Step 7 KeylessMigrationPreTransfer directly without dialog.
    mockDialogShow.mockClear();
    fireEvent.press(
      getFooterAction(view, 'keyless-migration-preview-next-btn'),
    );
    expect(mockDialogShow).not.toHaveBeenCalled();
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockIsPrimeLoggedIn).toHaveBeenCalledTimes(1);
    expect(mockSelectMigrationItems).toHaveBeenCalledWith({
      planId: 'plan-1',
      selectedItemIds: ['eth'],
    });
    expect(mockPush).toHaveBeenCalledWith('KeylessMigrationPreTransfer', {
      planId: 'plan-1',
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0', 'hd-keyless-1--1'],
      networkIds: ['evm--1'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      remainingNetworkIds: [],
    });
  });

  it('Step 6b explains unavailable assets in both views and warns on Next only for unsupported targets', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      networkIds: ['evm--1', 'cosmos--juno-1'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--0',
      planId: 'plan-skipped-dialog',
    };

    const planWithSkipped: IKeylessMigrationPlan = {
      planId: 'plan-skipped-dialog',
      sourceWalletId: 'hd-keyless-1',
      sourceWalletName: 'My Keyless',
      targetWalletId: 'hd-2',
      targetWalletName: 'My HD Wallet',
      targetIndexedAccountId: 'hd-2--0',
      requiresOneKeyIdLoginForSubsidy: false,
      hasNativeGasItems: true,
      hasNonNativeTokenItems: true,
      totalItemCount: 3,
      readyItemCount: 1,
      insufficientGasChainCount: 1,
      unsupportedChainCount: 1,
      totalFiatValue: '1605',
      createdAt: Date.now(),
      nonDirectHoldings: {
        defiFiatValue: '0',
        defiPositionCount: 0,
        perpsEquityUsd: '0',
        nftCount: 0,
        hasAny: false,
      },
      chains: [
        {
          groupKey: 'evm--1::acc1',
          networkId: 'evm--1',
          networkName: 'Ethereum',
          sourceAccountId: 'acc1',
          sourceAccountName: 'Account #1',
          sourceAddress: '0xsrc',
          targetAddress: '0xdst',
          nativeSymbol: 'ETH',
          nativeBalance: '0.5',
          estimatedTotalGasNative: '0.002',
          usesSubsidy: false,
          insufficientGas: true,
          requiredEmergencyNativeGasAmount: '0.003',
          unsupportedTarget: false,
          items: [
            {
              id: 'usdt',
              networkId: 'evm--1',
              networkName: 'Ethereum',
              sourceWalletId: 'hd-keyless-1',
              sourceAccountId: 'acc1',
              sourceAccountName: 'Account #1',
              sourceAddress: '0xsrc',
              tokenAddress: '0xusdt',
              symbol: 'USDT',
              name: 'Tether USD',
              decimals: 6,
              balance: '100',
              balanceParsed: '100',
              fiatValue: '100',
              isNative: false,
              isNativeMaxSweep: false,
              status: EKeylessMigrationItemStatus.InsufficientGas,
              payer: 'user',
            },
            {
              id: 'eth',
              networkId: 'evm--1',
              networkName: 'Ethereum',
              sourceWalletId: 'hd-keyless-1',
              sourceAccountId: 'acc1',
              sourceAccountName: 'Account #1',
              sourceAddress: '0xsrc',
              tokenAddress: '',
              symbol: 'ETH',
              name: 'Ethereum',
              decimals: 18,
              balance: '0.5',
              balanceParsed: '0.5',
              fiatValue: '1500',
              isNative: true,
              isNativeMaxSweep: true,
              status: EKeylessMigrationItemStatus.Ready,
              payer: 'user',
            },
          ],
        },
        {
          groupKey: 'cosmos--juno-1::acc1',
          networkId: 'cosmos--juno-1',
          networkName: 'Juno',
          sourceAccountId: 'acc1',
          sourceAccountName: 'Account #1',
          sourceAddress: 'juno1src',
          nativeSymbol: 'JUNO',
          nativeBalance: '10',
          estimatedTotalGasNative: '0',
          usesSubsidy: false,
          insufficientGas: false,
          unsupportedTarget: true,
          items: [
            {
              id: 'juno',
              networkId: 'cosmos--juno-1',
              networkName: 'Juno',
              sourceWalletId: 'hd-keyless-1',
              sourceAccountId: 'acc1',
              sourceAccountName: 'Account #1',
              sourceAddress: 'juno1src',
              tokenAddress: '',
              symbol: 'JUNO',
              name: 'Juno',
              decimals: 6,
              balance: '10',
              balanceParsed: '10',
              fiatValue: '5',
              isNative: true,
              isNativeMaxSweep: true,
              status: EKeylessMigrationItemStatus.UnsupportedTarget,
              unsupportedTargetReason: 'skippedAutoCreateMissingAccounts',
              payer: 'user',
            },
          ],
        },
      ],
      items: [],
    };
    planWithSkipped.items = planWithSkipped.chains.flatMap((c) => c.items);
    mockGetMigrationPlan.mockResolvedValueOnce(planWithSkipped);

    const view = render(<KeylessMigrationPreviewPage />);
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-migration-preview-next-btn'),
      ).toBeTruthy();
    });

    const filter = (value: string) =>
      fireEvent(view.getByTestId('migration-filter'), 'change', value);
    const rows = () => view.getAllByTestId('preview-token-row');
    expect(migrationOptions(view)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          value: 'blocked',
          label: '暂时无法转出 (2)',
        }),
        expect.objectContaining({ value: 'unselected', label: '未选 (2)' }),
      ]),
    );
    filter('blocked');
    expect(rows()).toHaveLength(2);
    expect(view.getByTestId('preview-selection-checkbox')).toHaveProp(
      'disabled',
      true,
    );
    expect(view.getByTestId('migration-count')).toHaveTextContent('1/3');
    const stopPropagation = jest.fn();
    fireEvent.press(view.getByTestId('migration-state-juno'), {
      stopPropagation,
    });
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(mockDialogShow).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringContaining('JUNO'),
        description: expect.stringMatching(/Juno.*收款地址/),
        showCancelButton: false,
      }),
    );
    const unavailableDetail = mockDialogShow.mock.calls.at(-1)?.[0]
      .renderContent as ReactElement;
    mockDialogShow.mockClear();
    fireEvent.press(view.getByTestId('preview-view-mode'));
    fireEvent.press(view.getByTestId('migration-check-juno'));
    expect(mockDialogShow).toHaveBeenCalledWith(
      expect.objectContaining({ title: expect.stringContaining('JUNO') }),
    );
    mockDialogShow.mockClear();
    fireEvent.press(rows()[0]);
    expect(mockDialogShow).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '网络费不足',
        description: expect.stringContaining('网络费'),
      }),
    );
    expect(mockSelectMigrationItems).not.toHaveBeenCalled();
    expect(mockCopyText).not.toHaveBeenCalled();
    mockDialogShow.mockClear();
    filter('all');
    fireEvent.press(view.getByTestId('preview-search-toggle'));
    fireEvent.changeText(view.getByTestId('preview-search'), 'juno');
    expect(rows()).toHaveLength(1);
    fireEvent.changeText(view.getByTestId('preview-search'), 'eth');
    expect(view.queryByText('JUNO')).toBeNull();
    fireEvent.press(view.getByTestId('keyless-migration-preview-next-btn'));
    expect(mockDialogShow).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();

    const dialogArgs = mockDialogShow.mock.calls[0][0] as {
      title?: string;
      description?: string;
      onCancel?: () => void;
      onConfirm?: () => Promise<void>;
    };
    expect(dialogArgs.title).toBe('部分资产将被跳过');
    expect(dialogArgs.description).toContain('1 项资产');
    expect(dialogArgs.description).not.toContain('补充网络费');
    act(() => dialogArgs.onCancel?.());
    expect(view.getByText('JUNO')).toBeTruthy();
    expect(rows()).toHaveLength(2);
    expect(mockSelectMigrationItems).not.toHaveBeenCalled();
    const totals = within(view.getByTestId('migration-totals'));
    expect(totals.getByText('≈ $1,500.00')).toBeTruthy();
    expect(totals.getByText('已选 1/3')).toBeTruthy();

    fireEvent.press(view.getByTestId('keyless-migration-preview-next-btn'));
    await act(async () => {
      await (
        mockDialogShow.mock.calls[1][0] as typeof dialogArgs
      ).onConfirm?.();
    });
    expect(mockSelectMigrationItems).toHaveBeenCalledWith({
      planId: 'plan-skipped-dialog',
      selectedItemIds: ['eth'],
    });
    expect(mockPush).toHaveBeenCalledWith(
      'KeylessMigrationPreTransfer',
      expect.objectContaining({
        planId: 'plan-skipped-dialog',
        acknowledgedSkippedUnsupportedCount: 1,
      }),
    );
    const info = render(unavailableDetail);
    expect(info.getByTestId('migration-asset-detail')).toBeTruthy();
    expect(info.queryByTestId('preview-token-row')).toBeNull();
    expect(info.queryByText('无法转出')).toBeNull();
    expect(info.queryByTestId('migration-detail-fee')).toBeNull();
  });

  describe('pre-transfer fee estimation', () => {
    function createFeePlan(
      state: 'pending' | 'partial' | 'failed' | 'estimated',
    ): IKeylessMigrationPlan {
      const plan = createPreviewPlan();
      const [chain] = plan.chains;
      const [usdt, eth] = chain.items;
      const usdc = {
        ...usdt,
        id: 'usdc',
        symbol: 'USDC',
        name: 'USD Coin',
        tokenAddress: '0xusdc',
      };
      const items = [usdt, usdc, eth].map((item) => {
        if (state === 'pending') return item;
        if (state !== 'estimated' && item.isNativeMaxSweep) {
          return {
            ...item,
            status: EKeylessMigrationItemStatus.NativeGasReserved,
          };
        }
        if (state === 'failed' || (state === 'partial' && item.id === 'usdc')) {
          return {
            ...item,
            status: EKeylessMigrationItemStatus.FeeEstimateFailed,
          };
        }
        return {
          ...item,
          estimatedFeeFiat: '0.42',
          estimatedFeeNative: '0.00014',
          estimatedFeeSymbol: 'ETH',
        };
      });
      return {
        ...plan,
        chains: [{ ...chain, items }],
        items,
        totalItemCount: 3,
        readyItemCount: items.filter(
          (item) => item.status === EKeylessMigrationItemStatus.Ready,
        ).length,
        totalFiatValue: '1700.00',
        isFeeEstimated: state !== 'pending',
        nonDirectHoldings: {
          ...plan.nonDirectHoldings,
          hasAny: false,
          defiFiatValue: '0',
          defiPositionCount: 0,
          nftCount: 0,
        },
      };
    }

    function expectReadOnlyTable(view: ReturnType<typeof render>) {
      const rows = view.getAllByTestId('preview-token-row');
      expect(rows).toHaveLength(3);
      expect(rows.at(-1)).toHaveTextContent('ETH', { exact: false });
      expect(view.queryByTestId('preview-view-mode')).toBeNull();
      for (const row of rows) expect(row.props.onPress).toBeUndefined();
      expect(view.queryByTestId('preview-selection-checkbox')).toBeNull();
      expect(view.queryByTestId('preview-search-toggle')).toBeNull();
      expect(view.queryByTestId('preview-small-assets')).toBeNull();
    }

    function tokenRow(view: ReturnType<typeof render>, symbol: string) {
      return view
        .getAllByTestId('preview-token-row')
        .find((row) => within(row).queryAllByText(symbol).length > 0);
    }

    function renderEstimatingPage() {
      const pending = createFeePlan('pending');
      mockState.routeParams = {
        planId: pending.planId,
        sourceWalletId: pending.sourceWalletId,
        targetWalletId: pending.targetWalletId,
        networkIds: ['evm--1'],
      };
      mockGetMigrationPlan.mockResolvedValueOnce(pending);
      return render(<KeylessMigrationPreTransferPage />);
    }

    function inspectRow(view: ReturnType<typeof render>, id: string) {
      const stopPropagation = jest.fn();
      fireEvent.press(view.getByTestId(`migration-state-${id}`), {
        stopPropagation,
      });
      expect(stopPropagation).toHaveBeenCalledTimes(1);
      return mockDialogShow.mock.calls.at(-1)?.[0] as {
        title: string;
        description: string;
        onConfirm?: () => void;
        onConfirmText?: string;
      };
    }
    async function renderQuoted(plan: IKeylessMigrationPlan) {
      mockEstimateMigrationPlanFees.mockResolvedValueOnce(plan);
      const view = renderEstimatingPage();
      await view.findByTestId('migration-count');
      return view;
    }

    function currentReview() {
      const dialog = mockDialogShow.mock.calls.at(-1)?.[0] as IDialogShowProps;
      expect(dialog.title).toBe('转出前确认');
      return { dialog, body: render(dialog.renderContent as ReactElement) };
    }
    function pressTransfer(view: ReturnType<typeof render>) {
      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      return currentReview();
    }
    function twoSourcePlan(first = '0.00014', second = '0') {
      const plan = createFeePlan('estimated');
      const [source] = plan.chains;
      source.nativeBalance = first;
      const account = {
        sourceAccountId: 'second',
        sourceAccountName: 'Savings',
        sourceAddress: '0x9999999999999999999999999999999999999999',
      };
      const other = {
        ...source,
        ...account,
        nativeBalance: second,
        groupKey: 'evm--1::second',
        items: ['dai', 'busd'].map((id) => ({
          ...source.items[0],
          ...account,
          id,
          tokenAddress: `0x${id}`,
          symbol: id.toUpperCase(),
        })),
      };
      plan.chains = [source, other];
      plan.items = plan.chains.flatMap((chain) => chain.items);
      plan.totalItemCount = plan.items.length;
      return plan;
    }
    async function openTwoSourcePage() {
      mockState.navIndex = 1;
      mockEstimateMigrationPlanFees.mockResolvedValueOnce(twoSourcePlan());
      const pending = createFeePlan('pending');
      mockGetMigrationPlan.mockResolvedValueOnce(pending);
      mockState.routeParams = { planId: pending.planId };
      const page = (dialog?: ReactNode) => (
        <YStack>
          <KeylessMigrationPreTransferPage />
          {dialog}
        </YStack>
      );
      const view = render(page());
      await view.findByTestId('migration-count');
      fireEvent(view.getByTestId('migration-check-busd'), 'change', false);
      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      view.rerender(page(mockDialogShow.mock.calls.at(-1)?.[0].renderContent));
      expect(view.getByTestId('migration-funding-summary')).toHaveTextContent(
        '1 个网络 · 2 个地址',
      );
      fireEvent.press(view.getByTestId('migration-funding-open'));
      view.rerender(page());
      await view.findByTestId('migration-funding-list');
      expect(view.getByTestId('page-header-title')).toHaveTextContent(
        '补充网络费',
      );
      return view;
    }
    it('refreshes only the chosen source in the funding page and intercepts step-back to review the updated subset', async () => {
      const view = await openTwoSourcePage();
      fireEvent.press(view.getByTestId('migration-fund-dai'));
      await confirmTopUpDialog(mockDialogConfirm);
      mockRefreshMigrationPlanAfterGasTopUp.mockResolvedValueOnce(
        twoSourcePlan('0.00014', '0.00014'),
      );
      await confirmTopUpDialog();
      expect(mockRefreshMigrationPlanAfterGasTopUp).toHaveBeenCalledWith(
        expect.objectContaining({ itemIds: ['dai'] }),
      );
      expect(view.getByTestId('migration-funding-count')).toHaveTextContent(
        '待补充 1 项',
      );
      expect(view.getByTestId('migration-funding-covered')).toBeTruthy();
      expect(view.queryByTestId('migration-fund-dai')).toBeNull();
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      // A confirmed exit in a preceding test temporarily bypasses stack navigation.
      await waitFor(() => expect(isKeylessMigrationExitBypassed()).toBe(false));
      act(() =>
        mockPreventRemoveState.callback?.({
          data: { action: { type: 'GO_BACK', target: 'migration-stack' } },
        }),
      );
      expect(mockDispatch).not.toHaveBeenCalled();
      expect(view.queryByTestId('migration-funding-list')).toBeNull();
      expect(view.getByTestId('migration-check-busd')).toHaveProp(
        'value',
        false,
      );
      const { body, dialog } = currentReview();
      expect(body.queryByTestId('migration-funding-open')).toBeNull();
      expect(body.getByTestId('migration-funding-deficit')).toHaveTextContent(
        '还差 0.00014 ETH',
      );
      expect(dialog.onConfirmText).toBe('跳过并继续转出');
      await confirmTransferReview();
      expect(mockExecuteMigration).toHaveBeenCalledWith(
        expect.objectContaining({
          selectedItemIds: ['usdt', 'eth', 'dai'],
          includeNativeGasSweep: false,
        }),
      );
    });
    it('refreshes all outstanding checked addresses even in search and requires a fresh review after funding them all', async () => {
      const view = await openTwoSourcePage();
      fireEvent.changeText(
        view.getByTestId('migration-funding-search'),
        'Savings',
      );
      expect(view.getAllByTestId('migration-funding-source')).toHaveLength(1);
      mockRefreshMigrationPlanAfterGasTopUp.mockResolvedValueOnce(
        twoSourcePlan('0.001', '0.001'),
      );
      fireEvent.press(getFooterAction(view, 'migration-funding-refresh'));
      await view.findByTestId('migration-funding-done');
      expect(mockRefreshMigrationPlanAfterGasTopUp).toHaveBeenCalledTimes(1);
      expect(mockRefreshMigrationPlanAfterGasTopUp).toHaveBeenCalledWith(
        expect.objectContaining({ itemIds: ['usdt', 'usdc', 'dai'] }),
      );
      expect(view.getByTestId('migration-funding-count')).toHaveTextContent(
        '已补足',
      );
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      fireEvent.press(getFooterAction(view, 'migration-funding-done'));
      expect(
        currentReview().body.queryByTestId('migration-funding-review'),
      ).toBeNull();
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      expect(mockPrepareNativeReview).not.toHaveBeenCalled();
    });
    it('returns a newly uneconomic transfer to selection instead of marking its address as covered', async () => {
      const view = await openTwoSourcePage();
      const next = twoSourcePlan('0.001', '0.001');
      next.chains[1].items[0].estimatedFeeFiat = '20000';
      mockRefreshMigrationPlanAfterGasTopUp.mockResolvedValueOnce(next);
      fireEvent.press(getFooterAction(view, 'migration-funding-refresh'));
      await view.findByTestId('keyless-pre-transfer-refresh-quotes-btn');
      expect(view.queryByTestId('migration-funding-page')).toBeNull();
      expect(view.getByTestId('migration-check-dai')).toHaveProp(
        'value',
        false,
      );
      expect(view.getByTestId('migration-check-busd')).toHaveProp(
        'value',
        false,
      );
      expect(view.getByTestId('migration-check-usdt')).toHaveProp(
        'value',
        true,
      );
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it('keeps the funding page usable after a refresh error and returns to the unchanged confirmation from the header', async () => {
      const view = await openTwoSourcePage();
      mockRefreshMigrationPlanAfterGasTopUp.mockRejectedValueOnce(
        new Error('offline'),
      );
      fireEvent.press(getFooterAction(view, 'migration-funding-refresh'));
      await waitFor(() =>
        expect(
          getFooterAction(view, 'migration-funding-refresh').props.onPress,
        ).toBeDefined(),
      );
      expect(view.getByTestId('migration-funding-count')).toHaveTextContent(
        '待补充 2 项',
      );
      fireEvent.press(view.getByTestId('migration-funding-back'));
      expect(
        currentReview().body.getByTestId('migration-funding-summary'),
      ).toHaveTextContent('1 个网络 · 2 个地址');
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it('allows selecting an underfunded token and only funds the checked subset on review', async () => {
      const plan = createFeePlan('estimated');
      for (const row of plan.items) {
        if (!row.isNative)
          row.status = EKeylessMigrationItemStatus.InsufficientGas;
      }
      plan.chains[0].nativeBalance = '0.00004';
      const view = await renderQuoted(plan);
      const toggle = (id: string, value: boolean) =>
        fireEvent(view.getByTestId(`migration-check-${id}`), 'change', value);
      toggle('usdt', false);
      toggle('usdc', false);
      toggle('usdc', true);
      toggle('eth', false);
      expect(view.getByTestId('migration-count')).toHaveTextContent('1/3');
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
      const { dialog, body } = pressTransfer(view);
      expect(dialog.onConfirmText).toBe('刷新余额');
      expect(dialog.onCancelText).toBe('返回修改');
      expect(body.getByTestId('migration-funding-deficit')).toHaveTextContent(
        '还差 0.0001 ETH',
      );
      expect(body.queryByTestId('migration-fee-auth-summary')).toBeNull();
      fireEvent.press(body.getByTestId('migration-fund-usdc'));
      expect(mockDialogConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          description: expect.stringContaining('0.000115 ETH'),
        }),
      );
      await confirmTopUpDialog(mockDialogConfirm);
      const updated = createFeePlan('estimated');
      mockRefreshMigrationPlanAfterGasTopUp.mockResolvedValueOnce(updated);
      await confirmTopUpDialog();
      await waitFor(() =>
        expect(mockRefreshMigrationPlanAfterGasTopUp).toHaveBeenCalledWith(
          expect.objectContaining({ itemIds: ['usdc'], planId: plan.planId }),
        ),
      );
      await waitFor(() =>
        expect(mockDialogShow.mock.calls.at(-1)?.[0].title).toBe('转出前确认'),
      );
      expect(
        currentReview().body.queryByTestId('migration-funding-review'),
      ).toBeNull();
      expect(view.getByTestId('migration-check-usdt')).toHaveProp(
        'value',
        false,
      );
      expect(view.getByTestId('migration-check-usdc')).toHaveProp(
        'value',
        true,
      );
      expect(view.getByTestId('migration-check-eth')).toHaveProp(
        'value',
        false,
      );
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      await confirmTransferReview();
      expect(mockExecuteMigration).toHaveBeenCalledWith(
        expect.objectContaining({ selectedItemIds: ['usdc'] }),
      );
    });

    it('skips only uncovered checked tokens and their fee caps, keeps the native reserve and filters without changing the budget', async () => {
      const plan = createFeePlan('estimated');
      plan.chains[0].nativeBalance = '0.00014';
      const view = await renderQuoted(plan);
      expect(view.getByTestId('migration-count')).toHaveTextContent('3/3');
      fireEvent(view.getByTestId('migration-filter'), 'change', 'insufficient');
      expect(view.getAllByTestId('preview-token-row')).toHaveLength(1);
      expect(view.getByTestId('migration-check-usdc')).toHaveProp(
        'value',
        true,
      );
      const { dialog, body } = pressTransfer(view);
      expect(dialog.onConfirmText).toBe('跳过并继续转出');
      expect(body.getByTestId('migration-funding-deficit')).toHaveTextContent(
        '还差 0.00014 ETH',
      );
      expect(body.getByTestId('migration-fee-auth-summary')).toHaveTextContent(
        /0\.42/,
      );
      expect(body.queryByText('暂时无法转出')).toBeNull();
      expect(mockRefreshMigrationPlanAfterGasTopUp).not.toHaveBeenCalled();
      await confirmTransferReview();
      expect(mockExecuteMigration).toHaveBeenCalledTimes(1);
      const request = mockExecuteMigration.mock.calls[0][0];
      expect(request).toMatchObject({
        selectedItemIds: ['usdt', 'eth'],
        includeNativeGasSweep: false,
        approvedRiskIds: [],
      });
      expect(request).not.toHaveProperty('approvedFeeCaps.usdc');
      expect(mockPrepareNativeReview).not.toHaveBeenCalled();
    });

    it('does not enter an empty queue when no token can pay and only reopens review after a balance refresh', async () => {
      const plan = createFeePlan('estimated');
      plan.chains[0].nativeBalance = '0';
      const view = await renderQuoted(plan);
      const { dialog, body } = pressTransfer(view);
      expect(body.getAllByTestId('migration-funding-source')).toHaveLength(1);
      expect(body.getByTestId('migration-funding-deficit')).toHaveTextContent(
        '还差 0.00028 ETH',
      );
      expect(dialog.onConfirmText).toBe('刷新余额');
      mockRefreshMigrationPlanAfterGasTopUp.mockResolvedValueOnce(plan);
      await confirmTransferReview();
      await waitFor(() => expect(mockDialogShow).toHaveBeenCalledTimes(2));
      expect(currentReview().dialog.onConfirmText).toBe('刷新余额');
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      expect(mockPrepareNativeReview).not.toHaveBeenCalled();
    });

    it.each(['checkbox', 'label'])(
      'lets the user recheck a low native balance from the %s, with no automatic submission',
      async (origin) => {
        const plan = createFeePlan('estimated');
        const coin = plan.items[2];
        coin.balanceParsed = '0.00014';
        coin.status = EKeylessMigrationItemStatus.NativeGasReserved;
        coin.nativeSkipReason = 'nativeBalanceBelowFee';
        plan.chains[0].nativeBalance = '0.00014';
        const view = await renderQuoted(plan);
        fireEvent(view.getByTestId('migration-check-usdt'), 'change', false);
        expect(view.getByTestId('migration-check-eth')).toHaveProp(
          'value',
          false,
        );
        if (origin === 'checkbox')
          fireEvent(view.getByTestId('migration-check-eth'), 'change', true);
        else inspectRow(view, 'eth');
        expect(mockDialogShow.mock.calls.at(-1)?.[0]).toMatchObject({
          title: '余额过低',
          onConfirmText: '重新估算',
        });
        expect(mockRefreshMigrationPlanAfterGasTopUp).not.toHaveBeenCalled();
        mockRefreshMigrationPlanAfterGasTopUp.mockResolvedValueOnce(
          createFeePlan('estimated'),
        );
        await confirmTopUpDialog();
        await waitFor(() =>
          expect(view.getByTestId('migration-check-eth')).toHaveProp(
            'value',
            true,
          ),
        );
        expect(mockRefreshMigrationPlanAfterGasTopUp).toHaveBeenCalledWith(
          expect.objectContaining({ planId: plan.planId, itemIds: ['eth'] }),
        );
        expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
        expect(view.getByTestId('migration-check-usdt')).toHaveProp(
          'value',
          false,
        );
        expect(mockExecuteMigration).not.toHaveBeenCalled();
        expect(mockPrepareNativeReview).not.toHaveBeenCalled();
      },
    );

    it('keeps the original quote visible for sponsored and underfunded transfers, with separate explanations', async () => {
      const plan = createFeePlan('estimated');
      const [token, second, native] = plan.items;
      plan.items = [
        { ...token, payer: 'gasAccount', fiatValue: '0.10' },
        {
          ...second,
          fiatValue: '0.12',
          status: EKeylessMigrationItemStatus.InsufficientGas,
          requiredEmergencyNativeGasAmount: '0.00008',
        },
        native,
      ];
      plan.requiresOneKeyIdLoginForSubsidy = true;
      plan.chains[0] = {
        ...plan.chains[0],
        items: plan.items,
        insufficientGas: true,
        nativeBalance: '0.00006',
        requiredEmergencyNativeGasAmount: '0.00008',
      };
      const view = await renderQuoted(plan);
      const original = view.getByTestId('migration-state-usdt');
      expect(view.queryByTestId('migration-fund-usdc')).toBeNull();
      expect(original).toHaveTextContent(/网络费补贴.*0.00014 ETH.*0.42/);
      expect(within(original).getByText(/0.00014 ETH/)).toHaveProp(
        'textDecorationLine',
        'line-through',
      );
      expect(view.getByTestId('migration-state-usdc')).toHaveTextContent(
        /网络费不足.*0.00014 ETH.*0.42/,
      );
      expect(view.queryByText(/0.00008/)).toBeNull();
      expect(view.getByTestId('migration-totals')).toHaveTextContent(
        /网络费.*0.42/,
      );
      expect(inspectRow(view, 'usdt')).toMatchObject({ title: '网络费补贴' });
      expect(inspectRow(view, 'usdc')).toMatchObject({
        title: '网络费不足',
        onConfirmText: '关闭',
      });
      expect(view.getByTestId('migration-count')).toHaveTextContent('2/3');
      expect(mockRememberFeeChoices).not.toHaveBeenCalled();
      fireEvent.press(view.getByTestId('preview-view-mode'));
      expect(
        within(view.getByTestId('preview-address-row')).queryByTestId(
          'migration-fund-usdc',
        ),
      ).toBeNull();
      expect(
        view.getByTestId('keyless-migration-login-subsidy-card'),
      ).toBeTruthy();
      fireEvent(view.getByTestId('migration-filter'), 'change', 'native');
      expect(view.queryByTestId('migration-fund-usdc')).toBeNull();
      expect(
        view.queryByTestId('keyless-migration-login-subsidy-card'),
      ).toBeNull();
      expect(view.getByTestId('migration-count')).toHaveTextContent('2/3');
      fireEvent(view.getByTestId('migration-filter'), 'change', 'insufficient');
      expect(view.queryByTestId('migration-fund-usdc')).toBeNull();
      expect(view.getByTestId('migration-check-usdc')).toHaveProp(
        'value',
        false,
      );
    });

    it('filters without changing the totals or the submitted selection and preserves manual choices', async () => {
      const plan = createFeePlan('estimated');
      plan.items[0].fiatValue = '0.42';
      plan.items[1].estimatedFeeFiat = undefined;
      const view = await renderQuoted(plan);
      const valuation = migrationSections(view).find(
        (group) => group.title === '价值判断',
      );
      expect(valuation?.data.map(({ value }) => value)).toEqual([
        'small',
        'unpriced',
        'uneconomic',
      ]);
      expect(migrationOptions(view)).toEqual(
        expect.arrayContaining([
          { value: 'all', label: '全部 (3)' },
          { value: 'unselected', label: '未选 (2)' },
          { value: 'uneconomic', label: '费用 ≥ 到账价值 (1)' },
          { value: 'unpriced', label: '无法估值 (1)' },
        ]),
      );
      const filter = (value: string) =>
        fireEvent(view.getByTestId('migration-filter'), 'change', value);
      filter('unselected');
      expect(view.getAllByTestId('preview-token-row')).toHaveLength(2);
      expect(view.getByTestId('migration-totals')).toHaveTextContent(
        /1,499.58/,
      );
      filter('unpriced');
      expect(inspectRow(view, 'usdc').description).toContain(
        '网络费的折算价格',
      );
      fireEvent(view.getByTestId('preview-selection-checkbox'), 'change', true);
      expect(mockRememberFeeChoices).toHaveBeenCalledWith(
        expect.objectContaining({ ids: ['usdc'], checked: true }),
      );
      filter('uneconomic');
      expect(view.getByTestId('migration-count')).toHaveTextContent('2/3');
      expect(view.getByTestId('migration-totals')).toHaveTextContent(
        /网络费 ≈ \$0\.42\+（最高 \$0\.53\+）/,
      );
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      const content = render(
        mockDialogShow.mock.calls.at(-1)?.[0].renderContent,
      );
      expect(content.getByTestId('migration-fee-auth-summary')).toBeTruthy();
      expect(content.getByText('仍要转出')).toBeTruthy();
      expect(content.getByText('本次不转出')).toBeTruthy();
      expect(content.getAllByTestId('migration-view-group')).toHaveLength(2);
      await confirmTransferReview();
      expect(mockExecuteMigration).toHaveBeenCalledWith(
        expect.objectContaining({
          selectedItemIds: ['usdc', 'eth'],
          approvedRiskIds: ['usdc'],
          approvedFeeCaps: expect.objectContaining({
            usdc: { maxFeeNative: '0.000175', sponsored: false },
          }),
          includeNativeGasSweep: false,
        }),
      );
    });

    it('updates shortfall labels on checkbox changes without changing other choices or re-estimating', async () => {
      const plan = createFeePlan('estimated');
      plan.chains[0].nativeBalance = '0.00014';
      const view = await renderQuoted(plan);
      expect(view.getByTestId('migration-count')).toHaveTextContent('3/3');
      const first = view.getByTestId('migration-check-usdt');
      const other = view.getByTestId('migration-check-usdc');
      expect(view.getByTestId('migration-state-usdc')).toHaveTextContent(
        /网络费不足/,
      );
      fireEvent(first, 'change', false);
      expect(other).toHaveProp('value', true);
      expect(view.getByTestId('migration-state-usdc')).not.toHaveTextContent(
        /网络费不足/,
      );
      fireEvent(other, 'change', false);
      fireEvent(first, 'change', true);
      expect(other).toHaveProp('value', false);
      fireEvent(other, 'change', true);
      expect(first).toHaveProp('value', true);
      expect(view.getByTestId('migration-state-usdc')).toHaveTextContent(
        /网络费不足/,
      );
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
    });

    it('keeps chain badges on tokens and native coins in flat and grouped rows', async () => {
      const plan = createFeePlan('estimated');
      const logo = 'https://example.invalid/ethereum.png';
      for (const item of plan.items) item.networkLogoURI = logo;
      const view = await renderQuoted(plan);
      for (const grouped of [false, true]) {
        if (grouped) fireEvent.press(view.getByTestId('preview-view-mode'));
        expect(!!view.queryByTestId('preview-address-row')).toBe(grouped);
        for (const { symbol } of plan.items) {
          expect(view.getByTestId(`token-icon-${symbol}`)).toHaveProp(
            'networkImageUri',
            logo,
          );
        }
      }
    });

    it.each(['usdc', 'eth'])(
      'keeps the chain badge in %s asset details',
      async (id) => {
        const plan = createFeePlan('estimated');
        const logo = 'https://example.invalid/ethereum.png';
        for (const item of plan.items) item.networkLogoURI = logo;
        const view = await renderQuoted(plan);
        inspectRow(view, id);
        const detail = render(
          mockDialogShow.mock.calls.at(-1)?.[0].renderContent,
        );
        expect(detail.getByTestId(/^token-icon-/)).toHaveProp(
          'networkImageUri',
          logo,
        );
      },
    );

    it('keeps the fee touch target independent from selection and reveals full amounts in details', async () => {
      const plan = createFeePlan('estimated');
      const [token] = plan.items;
      token.balanceParsed = '123456789098765.123456789012';
      token.fiatValue = '123456789098765.12';
      token.estimatedFeeNative = '0.000012345678999';
      token.sourceAccountName = 'Long-term savings and rewards account';
      const view = await renderQuoted(plan);
      expect(view.getByTestId('migration-amount-usdt')).toHaveTextContent(
        '123.46T',
      );
      for (const grouped of [false, true]) {
        if (grouped) fireEvent.press(view.getByTestId('preview-view-mode'));
        const target = view.getByTestId('migration-state-usdt');
        expect(target).toHaveProp('minHeight', 44);
        expect(target).toHaveProp('minWidth', 44);
        expect(target).toHaveProp('alignSelf', 'flex-end');
        inspectRow(view, 'usdt');
        expect(view.getByTestId('migration-count')).toHaveTextContent('3/3');
      }
      const detail = render(
        mockDialogShow.mock.calls.at(-1)?.[0].renderContent,
      );
      expect(detail.queryByTestId('preview-token-row')).toBeNull();
      expect(detail.queryByTestId('migration-state-usdt')).toBeNull();
      expect(detail.queryByText('0xKeyl...Addr')).toBeNull();
      expect(detail.getByTestId('migration-asset-detail')).toHaveTextContent(
        /Ethereum/,
      );
      expect(detail.getByText(token.balanceParsed)).toBeTruthy();
      expect(detail.getByText(/0.000012345678999 ETH/)).toBeTruthy();
      expect(mockRememberFeeChoices).not.toHaveBeenCalled();
    });
    it('explains a sub-cent loss separately from unavailable asset prices', async () => {
      const plan = createFeePlan('estimated');
      plan.items[0].fiatValue = '0.009';
      plan.items[0].estimatedFeeFiat = '0.00901';
      plan.items[1].fiatValue = '0';
      const view = await renderQuoted(plan);
      expect(inspectRow(view, 'usdt')).toMatchObject({
        title: '费用 ≥ 到账价值',
      });
      expect(inspectRow(view, 'usdc').description).toContain('代币价格');
      expect(view.getByTestId('migration-count')).toHaveTextContent('1/3');
      fireEvent(view.getByTestId('migration-check-usdt'), 'change', true);
      expect(view.getByTestId('migration-count')).toHaveTextContent('2/3');
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
    });

    it('distinguishes a sponsored TRON original, an actual zero fee and an unpriced quote', async () => {
      mockState.locale = 'en-US';
      const plan = createFeePlan('estimated');
      const [token, second, native] = plan.items;
      plan.items = [
        {
          ...token,
          usesTronEnergySubsidy: true,
          estimatedFeeNative: '0',
          estimatedFeeFiat: undefined,
          estimatedFeeSymbol: 'TRX',
          sponsoredFee: { native: '13.5', fiat: '2.7' },
        },
        { ...second, estimatedFeeNative: '0', estimatedFeeFiat: undefined },
        {
          ...token,
          id: 'unpriced',
          estimatedFeeNative: '0.000000047021391',
          estimatedFeeFiat: undefined,
        },
        native,
      ];
      const view = await renderQuoted(plan);
      expect(view.getByTestId('migration-state-usdt')).toHaveTextContent(
        /Fee sponsored.*13.5 TRX.*2.70/,
      );
      expect(view.getByTestId('migration-state-usdc')).toHaveTextContent(
        /Network fee.*0 ETH/,
      );
      expect(view.getByTestId('migration-state-unpriced')).toHaveTextContent(
        /Value unavailable/,
      );
      expect(view.getByTestId('migration-count')).toHaveTextContent('3/4');
      expect(migrationOptions(view)).toEqual(
        expect.arrayContaining([
          { value: 'sponsored', label: 'Fee sponsored (1)' },
          { value: 'unpriced', label: 'Value unavailable (1)' },
        ]),
      );
    });
    it('updates the counts when the user changes the native token choice without re-estimating', async () => {
      const view = await renderQuoted(createFeePlan('estimated'));
      fireEvent(view.getByTestId('migration-check-eth'), 'change', false);
      expect(view.getByTestId('migration-count')).toHaveTextContent('2/3');
      expect(view.getByTestId('migration-totals')).toHaveTextContent(
        /200.00.*0.84/,
      );
      fireEvent(view.getByTestId('migration-filter'), 'change', 'unselected');
      expect(view.getAllByTestId('preview-token-row')).toHaveLength(1);
      expect(tokenRow(view, 'ETH')).toBeTruthy();
      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      await confirmTransferReview();
      expect(mockExecuteMigration).toHaveBeenCalledWith(
        expect.objectContaining({
          selectedItemIds: ['usdt', 'usdc'],
          includeNativeGasSweep: false,
          approvedFeeCaps: expect.objectContaining({
            usdt: expect.objectContaining({ sponsored: false }),
            usdc: expect.objectContaining({ sponsored: false }),
          }),
        }),
      );
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
    });

    it('totals only executable self-paid fees and preserves precision until display', () => {
      const plan = createFeePlan('estimated');
      const [token, second, native] = plan.items;
      plan.items = [
        { ...token, estimatedFeeFiat: '0.00341' },
        { ...second, estimatedFeeFiat: '0.00462' },
        { ...native, estimatedFeeFiat: '0.1' },
        { ...token, id: 'sponsored', payer: 'gasAccount' },
        { ...token, id: 'energy', usesTronEnergySubsidy: true },
        {
          ...token,
          id: 'short',
          status: EKeylessMigrationItemStatus.InsufficientGas,
        },
      ];
      const { payable: eligible } = evaluateMigrationSelection(plan.items);
      const tokens = eligible.filter((row) => !row.isNative);
      expect(tokens).toHaveLength(4);
      expect(migrationSummary(tokens).fee.toFixed()).toBe('0.00803');
      expect(migrationSummary(eligible).fee.toFixed()).toBe('0.10803');
    });
    it('distinguishes unpriced fees from a fully sponsored transfer', () => {
      const [token, second] = createFeePlan('estimated').items;
      const unpriced = { ...second, estimatedFeeFiat: undefined };
      expect(migrationSummary([token, unpriced])).toMatchObject({
        unknownFee: true,
        unpricedAssetCount: 0,
      });
      expect(
        migrationSummary(
          [token, unpriced].map((item) => ({ ...item, fiatValue: '0' })),
        ),
      ).toMatchObject({
        unpricedAssetCount: 2,
        unknownValue: true,
      });
      const sponsored = migrationSummary([
        { ...unpriced, payer: 'gasAccount' },
      ]);
      expect(sponsored.unknownFee).toBe(false);
      expect(sponsored.fee.toFixed()).toBe('0');
    });
    function deferStart() {
      let finish!: (value: Partial<IKeylessMigrationProgress>) => void;
      mockExecuteMigration.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      return (value: Partial<IKeylessMigrationProgress>) => finish(value);
    }

    it('waits for this password approval before navigating and does not wait for the batch to finish', async () => {
      const plan = createFeePlan('estimated');
      const view = await renderQuoted(plan);
      const finish = deferStart();
      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      await confirmTransferReview();
      expect(mockReplace).not.toHaveBeenCalled();
      const { startRequestId } = mockExecuteMigration.mock.calls[0][0];
      expect(startRequestId).toBeTruthy();
      expect(view.getByTestId('migration-check-usdt')).toHaveProp(
        'disabled',
        true,
      );
      expect(view.getByTestId('preview-selection-checkbox')).toHaveProp(
        'disabled',
        true,
      );
      expect(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      ).toHaveProp('onPress', undefined);
      const emit = (planId: string, authorizedRequestId?: string) => {
        mockState.progress = {
          ...mockState.progress,
          planId,
          phase: EKeylessMigrationPhase.Executing,
          authorizedRequestId,
        };
        view.rerender(<KeylessMigrationPreTransferPage />);
      };
      emit(plan.planId);
      emit(plan.planId, 'earlier-attempt');
      emit('another-plan', startRequestId);
      expect(mockReplace).not.toHaveBeenCalled();
      emit(plan.planId, startRequestId);
      expect(mockReplace).toHaveBeenCalledWith(
        'KeylessMigrationProgress',
        expect.objectContaining({ planId: plan.planId }),
      );
      await act(async () =>
        finish({
          planId: plan.planId,
          authorizedRequestId: startRequestId,
          phase: EKeylessMigrationPhase.Completed,
        }),
      );
      expect(mockReplace).toHaveBeenCalledTimes(1);
      view.unmount();
      expect(mockCancelMigration).not.toHaveBeenCalled();
    });

    it.each([true, false])(
      'keeps fee choices and permits another start after a password rejection (cancelled=%s)',
      async (cancelled) => {
        const plan = createFeePlan('estimated');
        const view = await renderQuoted(plan);
        fireEvent(view.getByTestId('migration-check-usdc'), 'change', false);
        mockExecuteMigration.mockRejectedValueOnce(
          cancelled
            ? { className: 'PasswordPromptDialogCancel' }
            : new Error('Could not verify'),
        );
        fireEvent.press(
          getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
        );
        await confirmTransferReview();
        expect(mockReplace).not.toHaveBeenCalled();
        expect(Toast.error).toHaveBeenCalledTimes(cancelled ? 0 : 1);
        expect(view.getByTestId('migration-check-usdc')).toHaveProp(
          'value',
          false,
        );
        expect(view.getByTestId('migration-check-usdt')).toHaveProp(
          'value',
          true,
        );
        expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
        expect(
          getFooterAction(view, 'keyless-pre-transfer-confirm-btn').props
            .onPress,
        ).toBeDefined();
        fireEvent.press(
          getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
        );
        expect(mockDialogShow).toHaveBeenCalledTimes(2);
        await confirmTransferReview();
        expect(mockExecuteMigration).toHaveBeenCalledTimes(2);
        const [first, second] = mockExecuteMigration.mock.calls;
        expect(second[0].selectedItemIds).toEqual(['usdt', 'eth']);
        expect(second[0].startRequestId).not.toBe(first[0].startRequestId);
        expect(mockReplace).toHaveBeenCalledTimes(1);
      },
    );

    it('withdraws a pending password request on exit and ignores a late response', async () => {
      const plan = createFeePlan('estimated');
      const view = await renderQuoted(plan);
      const finish = deferStart();
      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      await confirmTransferReview();
      const { startRequestId } = mockExecuteMigration.mock.calls[0][0];
      view.unmount();
      expect(mockCancelMigration).toHaveBeenCalledWith({
        planId: plan.planId,
        startRequestId,
      });
      await act(async () =>
        finish({
          planId: plan.planId,
          authorizedRequestId: startRequestId,
          phase: EKeylessMigrationPhase.Completed,
        }),
      );
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it.each([true, false])(
      'starts only on explicit approval, once, using the selected development mode (signOnly=%s)',
      async (signOnly) => {
        jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
        const plan = createFeePlan('estimated');
        const view = await renderQuoted(plan);
        const toggle = view.getByTestId('keyless-pre-transfer-sign-only');
        expect(toggle).toHaveProp('value', true);
        if (!signOnly) fireEvent(toggle, 'onChange', false);
        expect(view.getByTestId('keyless-pre-transfer-sign-only')).toHaveProp(
          'value',
          signOnly,
        );
        expect(mockExecuteMigration).not.toHaveBeenCalled();
        const confirm = getFooterAction(
          view,
          'keyless-pre-transfer-confirm-btn',
        );
        expect(confirm).toHaveTextContent('转出代币');
        fireEvent.press(confirm);
        await confirmTransferReview();
        fireEvent.press(confirm);
        expect(mockExecuteMigration).toHaveBeenCalledTimes(1);
        expect(mockReplace).toHaveBeenCalledWith(
          'KeylessMigrationProgress',
          expect.objectContaining({ signOnly }),
        );
        view.unmount();
        mockState.routeParams = mockReplace.mock.calls[0][1];
        const execution = render(<KeylessMigrationProgressPage />);
        execution.rerender(<KeylessMigrationProgressPage />);
        expect(mockExecuteMigration).toHaveBeenCalledTimes(1);
        expect(mockExecuteMigration).toHaveBeenCalledWith(
          expect.objectContaining({
            planId: plan.planId,
            signOnly,
            selectedItemIds: ['usdt', 'usdc', 'eth'],
            approvedRiskIds: [],
            includeNativeGasSweep: false,
            approvedFeeCaps: expect.objectContaining({
              usdt: expect.objectContaining({ sponsored: false }),
              usdc: expect.objectContaining({ sponsored: false }),
            }),
          }),
        );
      },
    );
    it('never applies a manual simulation selection to a real transfer', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
      const plan = createFeePlan('estimated');
      plan.items[1].estimatedFeeFiat = undefined;
      const view = await renderQuoted(plan);
      const check = () => view.getByTestId('migration-count');
      expect(check()).toHaveTextContent('2/3');
      fireEvent(view.getByTestId('migration-check-usdc'), 'change', true);
      expect(check()).toHaveTextContent('3/3');
      fireEvent(
        view.getByTestId('keyless-pre-transfer-sign-only'),
        'onChange',
        false,
      );
      expect(check()).toHaveTextContent('2/3');
      fireEvent(
        view.getByTestId('keyless-pre-transfer-sign-only'),
        'onChange',
        true,
      );
      expect(check()).toHaveTextContent('3/3');
    });
    it('rebuilds the fee budget after switching modes with prior submissions', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
      const plan = createFeePlan('estimated');
      const viewed = await renderQuoted({
        ...plan,
        signOnly: true,
        hasModeHistory: true,
        previousItems: [
          { ...plan.items[1], status: EKeylessMigrationItemStatus.Signed },
        ],
      });
      expect(viewed.getByTestId('migration-count')).toHaveTextContent('2/2');
      const pending = Promise.withResolvers<IKeylessMigrationPlan>();
      mockEstimateMigrationPlanFees.mockReturnValueOnce(pending.promise);
      fireEvent(
        viewed.getByTestId('keyless-pre-transfer-sign-only'),
        'onChange',
        false,
      );
      expect(mockEstimateMigrationPlanFees).toHaveBeenLastCalledWith(
        expect.objectContaining({ signOnly: false }),
      );
      expect(
        viewed.queryByTestId('keyless-pre-transfer-confirm-btn'),
      ).toBeNull();
      await act(async () => {
        pending.resolve({
          ...plan,
          signOnly: false,
          hasModeHistory: true,
          previousItems: [],
        });
      });
      expect(viewed.getByTestId('migration-count')).toHaveTextContent('3/3');
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });
    it('hides the simulation setting in production', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
      const view = await renderQuoted(createFeePlan('estimated'));
      expect(view.queryByTestId('keyless-pre-transfer-sign-only')).toBeNull();
      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      await confirmTransferReview();
      expect(mockExecuteMigration).toHaveBeenCalledWith(
        expect.objectContaining({ signOnly: false }),
      );
    });
    it('respects the app-wide sign-only setting even if enabled during confirmation', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
      const plan = createFeePlan('estimated');
      mockGetMigrationPlan.mockResolvedValueOnce(plan);
      mockState.routeParams = { planId: plan.planId };
      const review = render(<KeylessMigrationPreTransferPage />);
      fireEvent(
        await review.findByTestId('keyless-pre-transfer-sign-only'),
        'onChange',
        false,
      );
      mockState.forceSignOnly = true;
      review.rerender(<KeylessMigrationPreTransferPage />);
      const toggle = review.getByTestId('keyless-pre-transfer-sign-only');
      expect(toggle).toHaveProp('value', true);
      expect(toggle).toHaveProp('disabled', true);
      fireEvent.press(
        getFooterAction(review, 'keyless-pre-transfer-confirm-btn'),
      );
      await confirmTransferReview();
      expect(mockReplace).toHaveBeenCalledWith(
        'KeylessMigrationProgress',
        expect.objectContaining({ signOnly: true }),
      );
    });

    it('never presents a signed hash as a broadcast or restarts a leaving progress screen', () => {
      mockState.scanParams = {};
      mockState.navIndex = 3;
      const plan = createFeePlan('estimated');
      mockState.routeParams = { planId: plan.planId, signOnly: true };
      mockState.progress = {
        ...mockState.progress,
        planId: plan.planId,
        phase: EKeylessMigrationPhase.Completed,
        succeededCount: 1,
        completedCount: 1,
        totalCount: 1,
        items: [
          {
            ...plan.items[0],
            status: EKeylessMigrationItemStatus.Signed,
            targetAddress: '0xTargetAddr',
            txid: 'hash-derived-before-broadcast',
          },
        ],
      };
      const result = render(<KeylessMigrationProgressPage />);
      expect(result.getByTestId('migration-submitted')).toHaveTextContent(
        '模拟转账 (1)',
        { exact: false },
      );
      expect(result.queryByText(/已签名|已提交/)).toBeNull();
      expect(
        result.queryByTestId('keyless-migration-switch-wallet-btn'),
      ).toBeNull();
      fireEvent.press(result.getByTestId('migration-submitted'));
      expect(result.getByText('USDT')).toBeTruthy();
      const state = result.getByTestId(`migration-state-${plan.items[0].id}`);
      expect(state).toHaveTextContent('TxID 模拟转账（未广播）');
      expect(result.queryByText('hash-derived-before-broadcast')).toBeNull();
      fireEvent.press(state, { stopPropagation: jest.fn() });
      const dialog = mockDialogShow.mock.calls.at(-1)?.[0] as IDialogShowProps;
      expect(dialog.title).not.toBe('已提交');
      expect(dialog.description).toBeUndefined();
      fireEvent.press(result.getByTestId('migration-back-to-assets'));
      expect(mockPop).toHaveBeenCalledTimes(1);
      mockState.focused = false;
      result.rerender(<KeylessMigrationProgressPage />);
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      const detail = render(dialog.renderContent as ReactElement);
      expect(detail.getByText('TxID')).toBeTruthy();
      expect(detail.getByText('模拟转账（未广播）')).toBeTruthy();
      expect(detail.queryByText('hash-derived-before-broadcast')).toBeNull();
      expect(detail.queryByTestId('migration-copy-txid')).toBeNull();
      expect(mockCopyText).not.toHaveBeenCalled();
    });

    it('reviews external holdings after pressing transfer and never carries consent across plans', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
      const first = {
        ...createFeePlan('estimated'),
        nonDirectHoldings: createPreviewPlan().nonDirectHoldings,
      };
      const second = { ...first, planId: 'new-risk-plan' };
      mockGetMigrationPlan
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(second);
      mockState.routeParams = { planId: first.planId };
      const view = render(<KeylessMigrationPreTransferPage />);
      const button = await view.findByTestId(
        'keyless-pre-transfer-confirm-btn',
      );
      expect(button).not.toHaveProp('disabled', true);
      expect(
        view.queryByTestId('keyless-pre-transfer-nondirect-ack-checkbox'),
      ).toBeNull();
      fireEvent.press(button);
      const dialog = mockDialogShow.mock.calls.at(-1)?.[0] as {
        title: string;
        renderContent: ReactElement;
        onConfirm: () => Promise<void>;
      };
      expect(dialog.title).toBe('转出前确认');
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      mockState.routeParams = { planId: second.planId };
      view.rerender(<KeylessMigrationPreTransferPage />);
      await view.findByTestId('keyless-pre-transfer-confirm-btn');
      await act(async () => {
        await dialog.onConfirm();
      });
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      const secondButton = getFooterAction(
        view,
        'keyless-pre-transfer-confirm-btn',
      );
      expect(mockGetMigrationPlan).toHaveBeenLastCalledWith({
        planId: second.planId,
      });
      expect(secondButton.props.onPress).toEqual(expect.any(Function));
      fireEvent.press(secondButton);
      expect(mockDialogShow).toHaveBeenCalledTimes(2);
      expect(mockReplace).not.toHaveBeenCalled();
      await confirmTransferReview();
      const content = render(dialog.renderContent);
      expect(content.getByText('本次不转出')).toBeTruthy();
      expect(content.getByText('特殊持仓')).toBeTruthy();
      expect(content.queryByText('仍要转出')).toBeNull();
      fireEvent.press(content.getByTestId('migration-external-details'));
      const details = render(
        mockDialogShow.mock.calls.at(-1)?.[0].renderContent,
      );
      expect(details.getByTestId('keyless-review-holding-defi')).toBeTruthy();
      details.unmount();
      content.unmount();

      expect(mockReplace).toHaveBeenCalledWith(
        'KeylessMigrationProgress',
        expect.objectContaining({ planId: second.planId }),
      );
    });

    it.each(['resolve', 'reject'])(
      'ignores an older estimate that finishes after a plan change (%s)',
      async (outcome) => {
        const oldEstimate = Promise.withResolvers<IKeylessMigrationPlan>();
        mockEstimateMigrationPlanFees.mockReturnValueOnce(oldEstimate.promise);
        const view = renderEstimatingPage();
        await view.findByTestId('keyless-pre-transfer-estimating');
        const current = { ...createFeePlan('estimated'), planId: 'new-plan' };
        mockState.routeParams = {
          ...mockState.routeParams,
          planId: current.planId,
        };
        mockGetMigrationPlan.mockResolvedValueOnce(current);
        view.rerender(<KeylessMigrationPreTransferPage />);
        await view.findByTestId('keyless-pre-transfer-confirm-btn');
        await act(async () => {
          if (outcome === 'resolve')
            oldEstimate.resolve(createFeePlan('estimated'));
          else oldEstimate.reject(new Error('Previous estimate expired'));
        });
        fireEvent.press(
          getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
        );
        await confirmTransferReview();
        expect(mockReplace).toHaveBeenCalledWith(
          'KeylessMigrationProgress',
          expect.objectContaining({ planId: current.planId }),
        );
      },
    );

    it.each([
      ['zh-CN', '预估网络费', '等待中', '转出资产'],
      ['en-US', 'Estimate network fees', 'Waiting', 'Transfer assets'],
    ])(
      'shows fees only for the current plan, then unlocks the same rows in %s',
      async (locale, title, waiting, confirm) => {
        mockState.locale = locale;
        const ready = createFeePlan('estimated');
        const estimate = Promise.withResolvers<IKeylessMigrationPlan>();
        mockEstimateMigrationPlanFees.mockReturnValueOnce(estimate.promise);
        const progress = {
          ...mockState.progress,
          phase: EKeylessMigrationPhase.Estimating,
          planId: ready.planId,
          totalCount: 3,
          completedCount: 1,
          succeededCount: 1,
          currentItemId: 'usdc',
          items: [ready.items[0]],
        };
        mockState.progress = { ...progress, planId: 'other-plan' };
        const view = renderEstimatingPage();
        await view.findByTestId('keyless-pre-transfer-estimating');
        expect(view.getByTestId('page-header-title')).toHaveTextContent(title, {
          exact: false,
        });
        expectReadOnlyTable(view);
        const counts = () =>
          view.getByTestId('keyless-pre-transfer-estimating');
        expect(counts()).toHaveTextContent('0/3', { exact: false });
        expect(tokenRow(view, 'USDT')).not.toHaveTextContent('$0.42', {
          exact: false,
        });
        expect(tokenRow(view, 'USDC')).toHaveTextContent(waiting, {
          exact: false,
        });
        mockState.progress = {
          ...progress,
          phase: EKeylessMigrationPhase.Executing,
        };
        view.rerender(<KeylessMigrationPreTransferPage />);
        expect(tokenRow(view, 'USDT')).not.toHaveTextContent('$0.42', {
          exact: false,
        });
        mockState.progress = progress;
        view.rerender(<KeylessMigrationPreTransferPage />);
        expect(counts()).toHaveTextContent('1/3', { exact: false });
        expect(tokenRow(view, 'USDT')).toHaveTextContent('$0.42', {
          exact: false,
        });
        expect(tokenRow(view, 'USDC')).toHaveTextContent(title, {
          exact: false,
        });
        expect(tokenRow(view, 'ETH')).toHaveTextContent(waiting, {
          exact: false,
        });
        expectReadOnlyTable(view);
        expect(
          view.queryByTestId('keyless-pre-transfer-confirm-btn'),
        ).toBeNull();
        await act(async () => {
          estimate.resolve(ready);
        });
        expect(view.getByTestId('page-header-title')).toHaveTextContent(
          confirm,
          { exact: false },
        );
        expect(
          view.queryByTestId('keyless-pre-transfer-estimating'),
        ).toBeNull();
        expect(view.getByTestId('migration-count')).toHaveTextContent('3/3', {
          exact: false,
        });
        expect(view.getByTestId('migration-totals')).toHaveTextContent(
          '$1.26',
          { exact: false },
        );
        expect(tokenRow(view, 'USDC')).toHaveTextContent('$0.42', {
          exact: false,
        });
        expect(
          getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
        ).toBeTruthy();
        expect(mockReplace).not.toHaveBeenCalled();
      },
    );

    it('pauses and resumes the same estimate and releases it on exit without triggering a transfer', async () => {
      const ready = createFeePlan('estimated');
      const pending = Promise.withResolvers<IKeylessMigrationPlan>();
      mockEstimateMigrationPlanFees.mockReturnValueOnce(pending.promise);
      const job = { planId: ready.planId, estimateId: 'est-1' };
      mockState.progress = {
        ...mockState.progress,
        ...job,
        phase: EKeylessMigrationPhase.Estimating,
        totalCount: 3,
        activeItemIds: ['usdt'],
      };
      const view = renderEstimatingPage();
      await view.findByTestId('keyless-pre-transfer-estimating');
      await act(async () => {
        fireEvent.press(view.getByTestId('migration-estimate-pause'));
      });
      expect(mockControlEstimate).toHaveBeenCalledWith({
        ...job,
        action: 'pause',
      });
      expect(view.getByTestId('migration-estimate-resume')).toBeTruthy();
      expectReadOnlyTable(view);
      await act(async () => {
        fireEvent.press(view.getByTestId('migration-estimate-resume'));
      });
      expect(mockControlEstimate).toHaveBeenCalledWith({
        ...job,
        action: 'resume',
      });
      view.unmount();
      expect(mockControlEstimate).toHaveBeenCalledWith({
        ...job,
        action: 'cancel',
      });
      pending.resolve(ready);
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });
    it('marks every active estimate and locates it only on request, including in collapsed networks', async () => {
      const ready = createFeePlan('estimated');
      mockState.routeParams = {
        planId: ready.planId,
        sourceWalletId: ready.sourceWalletId,
      };
      mockGetMigrationPlan.mockResolvedValueOnce(ready);
      const picker = render(<KeylessMigrationPreviewPage />);
      fireEvent.press(await picker.findByTestId('preview-view-mode'));
      const estimate = Promise.withResolvers<IKeylessMigrationPlan>();
      mockEstimateMigrationPlanFees.mockReturnValueOnce(estimate.promise);
      mockState.progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Estimating,
        planId: ready.planId,
        totalCount: 3,
        currentItemId: 'usdt',
        activeItemIds: ['usdt', 'usdc'],
      };
      const view = renderEstimatingPage();
      const progress = await view.findByTestId(
        'keyless-pre-transfer-estimating',
      );
      expect(progress).toHaveTextContent(/0\/3.*USDT/);
      for (const symbol of ['USDT', 'USDC'])
        expect(tokenRow(view, symbol)).toHaveTextContent('预估网络费', {
          exact: false,
        });
      expect(tokenRow(view, 'ETH')).toHaveTextContent('等待中', {
        exact: false,
      });
      expect(mockScrollToIndex).not.toHaveBeenCalled();
      expect(view.queryByTestId('preview-view-mode')).toBeNull();
      fireEvent.press(
        within(view.getByTestId('preview-address-row')).getByTestId(
          /^preview-collapse-/,
        ),
      );
      fireEvent.press(view.getByTestId('preview-collapse-evm--1'));
      expect(view.queryAllByTestId('preview-token-row')).toHaveLength(0);
      fireEvent.press(view.getByTestId('keyless-pre-transfer-locate'));
      expect(mockScrollToIndex).toHaveBeenCalledTimes(1);
      expect(tokenRow(view, 'USDT')).toHaveTextContent('预估网络费', {
        exact: false,
      });
      mockState.progress = {
        ...mockState.progress,
        currentItemId: 'usdc',
        activeItemIds: ['usdc'],
        items: [ready.items[0]],
        completedCount: 1,
        succeededCount: 1,
      };
      view.rerender(<KeylessMigrationPreTransferPage />);
      expect(progress).toHaveTextContent(/1\/3.*USDC/);
      expect(tokenRow(view, 'USDT')).toHaveTextContent('$0.42', {
        exact: false,
      });
      expect(mockScrollToIndex).toHaveBeenCalledTimes(1);
      fireEvent.press(view.getByTestId('keyless-pre-transfer-locate'));
      expect(mockScrollToIndex).toHaveBeenCalledTimes(2);
      await act(async () => {
        estimate.resolve(ready);
      });
      expect(view.queryByTestId('keyless-pre-transfer-locate')).toBeNull();
    });

    it.each(['checkbox', 'link'])(
      'offers re-estimation from a failed %s without silently changing selection',
      async (origin) => {
        jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
        const partial = createFeePlan('partial');
        const estimate = Promise.withResolvers<IKeylessMigrationPlan>();
        mockEstimateMigrationPlanFees.mockReturnValueOnce(estimate.promise);
        mockState.progress = {
          ...mockState.progress,
          phase: EKeylessMigrationPhase.Estimating,
          planId: partial.planId,
          totalCount: 3,
          completedCount: 2,
          succeededCount: 1,
          failedCount: 1,
          items: partial.items.slice(0, 2),
        };
        const view = renderEstimatingPage();
        expect(
          await view.findByTestId('keyless-pre-transfer-estimating'),
        ).toHaveTextContent('2/3', { exact: false });
        expect(tokenRow(view, 'USDC')).toHaveTextContent('估算失败', {
          exact: false,
        });
        await act(async () => {
          estimate.resolve(partial);
        });
        const filter = view.getByTestId('migration-filter');
        fireEvent(filter, 'change', 'unselected');
        expect(view.getAllByTestId('preview-token-row')).toHaveLength(2);
        if (origin === 'checkbox')
          fireEvent(view.getByTestId('migration-check-usdc'), 'change', true);
        else inspectRow(view, 'usdc');
        expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
        const action = mockDialogShow.mock.calls.at(-1)?.[0] as {
          onConfirm: () => void;
        };
        expect(action).toMatchObject({
          title: '估算失败',
          onConfirmText: '重新估算',
        });
        const retry = Promise.withResolvers<IKeylessMigrationPlan>();
        mockEstimateMigrationPlanFees.mockReturnValueOnce(retry.promise);
        fireEvent(view.getByTestId('migration-filter'), 'change', 'all');
        await act(async () => {
          action.onConfirm();
        });
        expect(mockRememberFeeChoices).toHaveBeenCalledWith(
          expect.objectContaining({ ids: ['usdc'], checked: true }),
        );
        expect(mockEstimateMigrationPlanFees).toHaveBeenLastCalledWith({
          planId: partial.planId,
          signOnly: true,
          skipSubsidy: false,
          retryItemIds: ['usdc'],
        });
        expect(tokenRow(view, 'USDT')).toHaveTextContent('0.00014', {
          exact: false,
        });
        expect(tokenRow(view, 'USDC')).toHaveTextContent('预估网络费', {
          exact: false,
        });
        expect(
          view.getByTestId('keyless-pre-transfer-estimating'),
        ).toHaveTextContent(/0\/1/);
        expect(
          view.queryByTestId('keyless-pre-transfer-confirm-btn'),
        ).toBeNull();
        expect(mockSelectMigrationItems).not.toHaveBeenCalled();
        await act(async () => {
          retry.resolve(createFeePlan('estimated'));
        });
        expect(view.getByTestId('migration-check-usdc')).toHaveProp(
          'value',
          true,
        );
        expect(mockExecuteMigration).not.toHaveBeenCalled();
      },
    );

    it('shows blocked rows in the skip section before sending only the checked token', async () => {
      const view = await renderQuoted(createFeePlan('partial'));
      expect(view.getByTestId('migration-totals')).toHaveTextContent('$0.42', {
        exact: false,
      });
      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      const content = render(mockDialogShow.mock.calls[0][0].renderContent);
      expect(content.getByText('本次不转出')).toBeTruthy();
      expect(content.getByText('暂时无法转出')).toBeTruthy();
      expect(content.queryByText('仍要转出')).toBeNull();
      await confirmTransferReview();
      expect(mockExecuteMigration).toHaveBeenCalledWith(
        expect.objectContaining({
          selectedItemIds: ['usdt'],
          includeNativeGasSweep: false,
        }),
      );
    });

    it('offers a footer retry when nothing can be transferred after failed estimates', async () => {
      const view = await renderQuoted(createFeePlan('failed'));
      expect(view.queryByTestId('keyless-pre-transfer-confirm-btn')).toBeNull();
      const retry = getFooterAction(
        view,
        'keyless-pre-transfer-retry-estimate-btn',
      );
      mockEstimateMigrationPlanFees.mockResolvedValueOnce(
        createFeePlan('estimated'),
      );
      fireEvent.press(retry);
      await view.findByTestId('keyless-pre-transfer-confirm-btn');
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(2);
      expect(mockReplace).not.toHaveBeenCalled();
    });
  });

  it('Step 7 shows login_gate with 0 fee calls when logged out with non-native tokens, estimates once on skip or login, and supports emergency gas top-up dialog', async () => {
    jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
    mockIsPrimeLoggedIn.mockResolvedValueOnce(false);
    mockState.routeParams = {
      planId: 'plan-step7-gate',
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      networkIds: ['evm--1'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--0',
      remainingNetworkIds: [],
    };

    const pendingFeePlan: IKeylessMigrationPlan = {
      planId: 'plan-step7-gate',
      sourceWalletId: 'hd-keyless-1',
      sourceWalletName: 'My Keyless',
      targetWalletId: 'hd-2',
      targetWalletName: 'My HD Wallet',
      targetIndexedAccountId: 'hd-2--0',
      requiresOneKeyIdLoginForSubsidy: false,
      hasNativeGasItems: true,
      hasNonNativeTokenItems: true,
      totalItemCount: 2,
      readyItemCount: 2,
      insufficientGasChainCount: 0,
      unsupportedChainCount: 0,
      totalFiatValue: '1600.00',
      createdAt: Date.now(),
      isFeeEstimated: false,
      nonDirectHoldings: {
        defiFiatValue: '0',
        defiPositionCount: 0,
        perpsEquityUsd: '0',
        nftCount: 0,
        hasAny: false,
      },
      chains: [],
      items: [],
    };
    const estimatedPlanWithEmergency: IKeylessMigrationPlan = {
      ...pendingFeePlan,
      isFeeEstimated: true,
      skipSubsidy: true,
      requiresOneKeyIdLoginForSubsidy: true,
      insufficientGasChainCount: 1,
      readyItemCount: 1,
      chains: [
        {
          groupKey: 'evm--1::acc1',
          networkId: 'evm--1',
          networkName: 'Ethereum',
          sourceAccountId: 'acc1',
          sourceAccountName: 'Account #1',
          sourceAddress: '0xEmergencySource',
          targetAddress: '0xTargetAddr',
          nativeSymbol: 'ETH',
          nativeBalance: '0.0001',
          estimatedTotalGasNative: '0.005',
          usesSubsidy: false,
          insufficientGas: true,
          requiredEmergencyNativeGasAmount: '0.0057',
          unsupportedTarget: false,
          items: [
            {
              id: 'usdt',
              networkId: 'evm--1',
              networkName: 'Ethereum',
              sourceWalletId: 'hd-keyless-1',
              sourceAccountId: 'acc1',
              sourceAccountName: 'Account #1',
              sourceAddress: '0xEmergencySource',
              tokenAddress: '0xusdt',
              symbol: 'USDT',
              name: 'Tether USD',
              decimals: 6,
              balance: '100',
              balanceParsed: '100',
              fiatValue: '100',
              isNative: false,
              isNativeMaxSweep: false,
              status: EKeylessMigrationItemStatus.InsufficientGas,
              payer: 'user',
              estimatedFeeNative: '0.005',
              estimatedFeeFiat: '15',
              estimatedFeeSymbol: 'ETH',
              requiredEmergencyNativeGasAmount: '0.0057',
            },
            {
              id: 'eth',
              networkId: 'evm--1',
              networkName: 'Ethereum',
              sourceWalletId: 'hd-keyless-1',
              sourceAccountId: 'acc1',
              sourceAccountName: 'Account #1',
              sourceAddress: '0xEmergencySource',
              tokenAddress: '',
              symbol: 'ETH',
              name: 'Ethereum',
              decimals: 18,
              balance: '0.0001',
              balanceParsed: '0.0001',
              fiatValue: '0.30',
              isNative: true,
              isNativeMaxSweep: true,
              status: EKeylessMigrationItemStatus.Ready,
              payer: 'user',
            },
          ],
        },
      ],
      items: [],
    };
    estimatedPlanWithEmergency.items =
      estimatedPlanWithEmergency.chains.flatMap((c) => c.items);

    mockGetMigrationPlan.mockResolvedValueOnce(pendingFeePlan);
    mockEstimateMigrationPlanFees.mockResolvedValueOnce(
      estimatedPlanWithEmergency,
    );
    mockRefreshMigrationPlanAfterGasTopUp.mockResolvedValueOnce({
      ...estimatedPlanWithEmergency,
      insufficientGasChainCount: 0,
    });

    const view = render(<KeylessMigrationPreTransferPage />);
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-pre-transfer-login-gate'),
      ).toHaveTextContent(/网络费补贴/);
    });
    expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
    expect(view.queryByTestId('keyless-pre-transfer-confirm-btn')).toBeNull();

    // Skip login -> runs estimateMigrationPlanFees ONCE with skipSubsidy: true.
    fireEvent.press(
      getFooterAction(view, 'keyless-pre-transfer-gate-skip-btn'),
    );
    await waitFor(() => {
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledWith({
        planId: 'plan-step7-gate',
        skipSubsidy: true,
      });
      expect(view.getByTestId('migration-count')).toHaveTextContent('1/2', {
        exact: false,
      });
    });

    expect(mockPop).not.toHaveBeenCalled();

    // A collapsed account still contributes to the review; there is no inline funding action.
    fireEvent.press(view.getByTestId('preview-view-mode'));
    const account = within(view.getByTestId('preview-address-row'));
    expect(account.queryByTestId('migration-fund-usdt')).toBeNull();
    fireEvent.press(account.getByTestId(/^preview-collapse-/));
    expect(view.queryByTestId('preview-token-row')).toBeNull();
    fireEvent.press(getFooterAction(view, 'keyless-pre-transfer-confirm-btn'));
    const review = render(mockDialogShow.mock.calls.at(-1)?.[0].renderContent);
    expect(review.getByTestId('migration-funding-deficit')).toHaveTextContent(
      '还差 0.0049 ETH',
    );
    fireEvent.press(review.getByTestId('migration-fund-usdt'));
    expect(mockDialogConfirm).toHaveBeenCalledTimes(1);
    expect(mockDialogConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '确认补充微量网络费',
        description: expect.stringMatching(
          /网络费不足.*0\.005635 ETH.*15%.*切勿转入/,
        ),
      }),
    );
    // Confirm the warning, then refresh the same source account after topping up.
    const stage1 = mockDialogConfirm.mock.calls[0][0] as {
      onConfirm?: () => void;
    };
    act(() => {
      stage1.onConfirm?.();
    });
    expect(mockDialogShow).toHaveBeenCalledTimes(2);
    expect(mockDialogShow).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringContaining('补充网络费'),
      }),
    );
    const stage2 = mockDialogShow.mock.calls.at(-1)?.[0] as {
      onConfirm?: () => Promise<void>;
    };
    await act(async () => {
      await stage2.onConfirm?.();
    });
    expect(mockRefreshMigrationPlanAfterGasTopUp).toHaveBeenCalledWith({
      planId: 'plan-step7-gate',
      itemIds: ['usdt'],
      signOnly: false,
    });
    view.unmount();

    // Login path from login_gate -> logs in and runs estimateMigrationPlanFees ONCE with skipSubsidy: false.
    mockEstimateMigrationPlanFees.mockClear();
    mockLoginOneKeyId.mockClear();
    mockIsPrimeLoggedIn.mockResolvedValueOnce(false);
    mockGetMigrationPlan.mockResolvedValueOnce(pendingFeePlan);
    mockEstimateMigrationPlanFees.mockResolvedValueOnce({
      ...estimatedPlanWithEmergency,
      skipSubsidy: false,
      requiresOneKeyIdLoginForSubsidy: false,
      insufficientGasChainCount: 0,
    });
    const view2 = render(<KeylessMigrationPreTransferPage />);
    await waitFor(() => {
      expect(
        getFooterAction(view2, 'keyless-pre-transfer-gate-login-btn'),
      ).toBeTruthy();
    });
    fireEvent.press(
      getFooterAction(view2, 'keyless-pre-transfer-gate-login-btn'),
    );
    await waitFor(() => {
      expect(mockLoginOneKeyId).toHaveBeenCalledTimes(1);
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(1);
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledWith({
        planId: 'plan-step7-gate',
        skipSubsidy: false,
      });
    });
    view2.unmount();

    // Error path: if estimateMigrationPlanFees throws, Step 7 stays in estimate_failed (never fake-ready) and supports retry.
    mockEstimateMigrationPlanFees.mockClear();
    mockIsPrimeLoggedIn.mockResolvedValueOnce(true);
    mockGetMigrationPlan.mockResolvedValueOnce(pendingFeePlan);
    mockEstimateMigrationPlanFees
      .mockRejectedValueOnce(new Error('RPC down'))
      .mockResolvedValueOnce({
        ...estimatedPlanWithEmergency,
        skipSubsidy: false,
        requiresOneKeyIdLoginForSubsidy: false,
        insufficientGasChainCount: 0,
      });
    const view3 = render(<KeylessMigrationPreTransferPage />);
    await waitFor(() => {
      expect(
        view3.getByTestId('keyless-pre-transfer-estimate-failed'),
      ).toBeTruthy();
    });
    expect(view3.queryByTestId('keyless-pre-transfer-confirm-btn')).toBeNull();
    fireEvent.press(
      getFooterAction(view3, 'keyless-pre-transfer-retry-estimate-btn'),
    );
    await waitFor(() => {
      expect(mockEstimateMigrationPlanFees).toHaveBeenCalledTimes(2);
      expect(view3.getByTestId('migration-count')).toBeTruthy();
    });
    view3.unmount();
  });

  it('Step 7 KeylessMigrationPreTransferPage gates start on non-direct acknowledgement, supports subsidy refresh and native gas strategy selection', async () => {
    mockState.routeParams = {
      planId: 'plan-step7',
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0', 'hd-keyless-1--1'],
      networkIds: ['evm--1'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      remainingNetworkIds: ['sol--101'],
    };

    const planWithGate: IKeylessMigrationPlan = {
      planId: 'plan-step7',
      sourceWalletId: 'hd-keyless-1',
      sourceWalletName: 'My Keyless',
      sourceAccountCount: 2,
      targetWalletId: 'hd-2',
      targetWalletName: 'My HD Wallet',
      targetIndexedAccountId: 'hd-2--1',
      targetAccountId: 'hd-2--1',
      targetAccountName: 'Account #2',
      requiresOneKeyIdLoginForSubsidy: true,
      hasNativeGasItems: true,
      hasNonNativeTokenItems: true,
      totalItemCount: 2,
      readyItemCount: 2,
      insufficientGasChainCount: 0,
      unsupportedChainCount: 0,
      totalFiatValue: '1600.00',
      createdAt: Date.now(),
      nonDirectHoldings: {
        defiFiatValue: '50.00',
        defiPositionCount: 1,
        perpsEquityUsd: '20.00',
        nftCount: 2,
        hasAny: true,
      },
      chains: [],
      items: [
        {
          id: 'usdt',
          networkId: 'evm--1',
          networkName: 'Ethereum',
          sourceWalletId: 'hd-keyless-1',
          sourceAccountId: 'acc1',
          sourceAccountName: 'Account #1',
          sourceAddress: '0xsrc',
          tokenAddress: '0xusdt',
          symbol: 'USDT',
          name: 'Tether USD',
          decimals: 6,
          balance: '100',
          balanceParsed: '100',
          fiatValue: '100',
          isNative: false,
          isNativeMaxSweep: false,
          status: EKeylessMigrationItemStatus.Ready,
          payer: 'user',
        },
        {
          id: 'eth',
          networkId: 'evm--1',
          networkName: 'Ethereum',
          sourceWalletId: 'hd-keyless-1',
          sourceAccountId: 'acc1',
          sourceAccountName: 'Account #1',
          sourceAddress: '0xsrc',
          tokenAddress: '',
          symbol: 'ETH',
          name: 'Ethereum',
          decimals: 18,
          balance: '0.5',
          balanceParsed: '0.5',
          fiatValue: '1500',
          isNative: true,
          isNativeMaxSweep: true,
          status: EKeylessMigrationItemStatus.Ready,
          payer: 'user',
        },
      ],
    };

    jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
    for (const row of planWithGate.items)
      Object.assign(row, {
        targetAddress: '0xTargetAddr',
        estimatedFeeNative: '0.00014',
        estimatedFeeFiat: '0.42',
        estimatedFeeSymbol: 'ETH',
      });
    mockGetMigrationPlan.mockResolvedValueOnce(planWithGate);
    mockRefreshMigrationPlanSubsidy.mockResolvedValueOnce({
      ...planWithGate,
      requiresOneKeyIdLoginForSubsidy: false,
    });

    const view = render(<KeylessMigrationPreTransferPage />);
    await waitFor(() => {
      expect(view.getByTestId('migration-count')).toHaveTextContent('2/2', {
        exact: false,
      });
      expect(
        view.getByTestId('keyless-migration-login-subsidy-card'),
      ).toBeTruthy();
      expect(
        view.queryByTestId('keyless-migration-non-direct-holdings-card'),
      ).toBeNull();
      expect(view.getByTestId('migration-check-eth')).toHaveProp('value', true);
    });
    expect(view.queryByTestId('keyless-migration-from-to-header')).toBeNull();

    // Special holdings are reviewed together with skipped assets, not in the footer.
    expect(
      getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
    ).not.toHaveProp('disabled', true);

    // Click OneKey ID login for subsidy -> refreshes plan in place.
    fireEvent.press(view.getByTestId('keyless-migration-login-subsidy-btn'));
    await waitFor(() => {
      expect(mockLoginOneKeyId).toHaveBeenCalledTimes(1);
      expect(mockRefreshMigrationPlanSubsidy).toHaveBeenCalledWith({
        planId: 'plan-step7',
      });
      expect(
        view.queryByTestId('keyless-migration-login-subsidy-card'),
      ).toBeNull();
    });

    // Selecting a native coin reserves it, without authorizing the sweep.
    fireEvent.press(getFooterAction(view, 'keyless-pre-transfer-confirm-btn'));
    expect(mockExecuteMigration).not.toHaveBeenCalled();
    await confirmTransferReview();
    expect(mockReplace).toHaveBeenCalledWith('KeylessMigrationProgress', {
      planId: 'plan-step7',
      signOnly: true,
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0', 'hd-keyless-1--1'],
      networkIds: ['evm--1'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      includeNativeGasSweep: false,
      remainingNetworkIds: ['sol--101'],
    });
    view.unmount();

    expect(mockExecuteMigration).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedItemIds: ['usdt', 'eth'],
        includeNativeGasSweep: false,
      }),
    );
    mockExecuteMigration.mockClear();
    mockReplace.mockClear();
    mockDialogShow.mockClear();
    const risky = { ...planWithGate.items[0], estimatedFeeFiat: '101' };
    const native = planWithGate.items[1];
    const failed = {
      ...risky,
      id: 'other',
      symbol: 'USDC',
      status: EKeylessMigrationItemStatus.Failed,
    };
    mockGetMigrationPlan.mockResolvedValueOnce({
      ...planWithGate,
      nonDirectHoldings: { ...planWithGate.nonDirectHoldings, hasAny: false },
      items: [risky, native],
    });
    const fees = render(<KeylessMigrationPreTransferPage />);
    expect(await fees.findByTestId('migration-check-usdt')).toHaveProp(
      'value',
      false,
    );
    fireEvent(fees.getByTestId('migration-check-eth'), 'change', false);
    fireEvent.press(getFooterAction(fees, 'keyless-pre-transfer-confirm-btn'));
    expect(mockDialogShow).not.toHaveBeenCalled();
    fireEvent(fees.getByTestId('migration-check-eth'), 'change', true);
    const required: IMigrationNativeReview['required'] = [
      'omitted',
      'external',
      'networkFee',
      'failed',
    ];
    mockPrepareNativeReview.mockResolvedValueOnce({
      id: 'review',
      required,
      omitted: [risky, { ...risky, id: 'unpriced', fiatValue: '0' }],
      failed: [{ ...failed, fiatValue: '0' }],
      send: [native],
      blocked: [],
    });
    fireEvent.press(getFooterAction(fees, 'keyless-pre-transfer-confirm-btn'));
    expect(mockPrepareNativeReview).not.toHaveBeenCalled();
    await confirmTransferReview();
    expect(mockPrepareNativeReview).toHaveBeenCalledWith({
      planId: 'plan-step7',
      reviewRequestId: expect.any(String),
      signOnly: true,
      selectedItemIds: ['eth'],
    });
    expect(mockDialogShow.mock.calls.at(-1)?.[0].title).toBe('转出主币前确认');
    const review = render(mockDialogShow.mock.calls.at(-1)?.[0].renderContent);
    expect(review.getAllByTestId('migration-native-check')).toHaveLength(4);
    expect(review.getByText(/主币用于支付网络费/)).toBeTruthy();
    expect(review.getByTestId('migration-native-omitted')).toHaveTextContent(
      '≈ $100.00（1 项无法估值）',
      { exact: false },
    );
    expect(review.getByTestId('migration-native-failed')).toHaveTextContent(
      '≈ --（1 项无法估值）',
      { exact: false },
    );
    expect(
      review.getByTestId('migration-native-failed-details'),
    ).toHaveTextContent(/USDC.*之后需先向原地址补充主币支付网络费才能转出/);
    const [, omittedDetails, failedDetails] = review.getAllByTestId(
      'migration-view-group',
    );
    fireEvent.press(omittedDetails);
    expect(mockDialogShow.mock.calls.at(-1)?.[0].title).toBe('未选择的代币');
    const omittedContent = mockDialogShow.mock.calls.at(-1)?.[0].renderContent;
    fireEvent.press(failedDetails);
    expect(mockDialogShow.mock.calls.at(-1)?.[0].title).toBe('转出失败的代币');
    for (const checkbox of review.getAllByTestId('migration-native-check')) {
      expect(checkbox).toHaveProp('value', false);
    }
    const button = () => review.getByTestId('migration-native-confirm');
    for (const key of required) {
      expect(button().props.disabled).toBe(true);
      fireEvent.press(button());
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      fireEvent.press(review.getByTestId(`migration-native-${key}`));
    }
    expect(button().props.disabled).toBe(false);
    await act(async () => {
      fireEvent.press(button());
      expect(mockReplace).not.toHaveBeenCalled();
    });
    expect(mockExecuteMigration).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedItemIds: ['eth'],
        includeNativeGasSweep: true,
        nativeConfirmation: { reviewId: 'review', checks: required },
      }),
    );
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
    fees.unmount();

    const detail = render(omittedContent);
    expect(detail.getByText('≈ --')).toBeTruthy();
    expect(detail.getByText('≈ $100.00')).toBeTruthy();
    expect(detail.queryByTestId('migration-detail-fee')).toBeNull();
  });

  describe('unified migration progress and results', () => {
    beforeEach(() => {
      mockState.routeParams = {
        planId: 'results',
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        signOnly: true,
      };
      mockState.progress.planId = 'results';
      mockState.scanParams = {};
      mockState.navIndex = 3;
    });

    function progressContent(progress: IKeylessMigrationProgress) {
      return (
        <TransferProgress
          embedded
          progress={progress}
          remainingCount={0}
          pausing={false}
          onPause={jest.fn()}
          onResume={jest.fn()}
          onRetry={mockRetryFailedItems}
          onNative={jest.fn()}
          onBack={mockPop}
        />
      );
    }
    function openReview(view: ReturnType<typeof render>, value: string) {
      fireEvent(view.getByTestId('migration-filter'), 'change', value);
      const content = mockDialogShow.mock.calls.at(-1)?.[0].renderContent;
      expect(content).toBeTruthy();
      return content as ReactElement;
    }
    function createResults(signOnly = true): IKeylessMigrationProgress {
      const [token, native] = createPreviewPlan().chains[0].items;
      const status = EKeylessMigrationItemStatus;
      const items: IKeylessMigrationProgress['items'] = [
        {
          ...token,
          id: 'ok',
          status: signOnly ? status.Signed : status.Succeeded,
        },
        { ...token, id: 'failed', status: status.Failed },
        { ...token, id: 'quote-1', status: status.FeeEstimateFailed },
        { ...token, id: 'gas', status: status.InsufficientGas },
        {
          ...native,
          id: 'kept',
          status: status.Skipped,
          nativeSkipReason: 'keptByUser',
        },
        { ...native, id: 'reserved', status: status.NativeGasReserved },
        {
          ...token,
          id: 'quote-2',
          networkId: 'evm--10',
          networkName: 'Optimism',
          status: status.FeeEstimateFailed,
        },
      ];
      return {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Completed,
        planId: 'results',
        signOnly,
        totalCount: items.length,
        completedCount: items.length,
        succeededCount: 1,
        failedCount: 1,
        skippedCount: 5,
        items,
      };
    }

    it.each([true, false])(
      'reviews the remaining inventory without closing or changing wallets after the last native transfer (signOnly=%s)',
      (signOnly) => {
        const [token, native] = createPreviewPlan().chains[0].items;
        const status = signOnly
          ? EKeylessMigrationItemStatus.Signed
          : EKeylessMigrationItemStatus.Succeeded;
        const completed = {
          ...mockState.progress,
          phase: EKeylessMigrationPhase.Completed,
          signOnly,
          items: [
            { ...token, status },
            { ...native, status },
          ],
          retainedNative: [],
        } satisfies IKeylessMigrationProgress;
        mockState.progress = completed;
        const view = render(<KeylessMigrationProgressPage />);
        const footer = within(view.getByTestId('page-footer'));
        expect(
          view.queryByTestId('keyless-migration-switch-wallet-btn'),
        ).toBeNull();
        expect(view.queryByTestId('keyless-migration-close-btn')).toBeNull();
        expect(view.queryByTestId('keyless-migration-retry-btn')).toBeNull();
        expect(view.queryByTestId('migration-native-review')).toBeNull();
        const review = footer.getByTestId('migration-back-to-assets');
        expect(review).toHaveTextContent('查看全部资产');
        fireEvent.press(review);
        expect(mockPop).toHaveBeenCalledTimes(1);
        expect(mockPopStack).not.toHaveBeenCalled();
        expect(mockSwitchAccount).not.toHaveBeenCalled();
        expect(mockExecuteMigration).not.toHaveBeenCalled();
      },
    );

    it('keeps unconfirmed native coins out of retry and rechecks from the reserved card without signing', async () => {
      const native = createPreviewPlan().chains[0].items[1];
      const held = {
        ...native,
        status: EKeylessMigrationItemStatus.Skipped,
        nativeSkipReason: 'priorTokenPending' as const,
      };
      const unverified = (
        ['priorTokenUnresolved', 'priorTokenUnavailable'] as const
      ).map((reason) => ({
        ...held,
        id: reason,
        sourceAddress: reason,
        nativeSkipReason: reason,
      }));
      const retainedNative = [held, ...unverified];
      const progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Completed,
        retainedNative,
        items: retainedNative,
      } satisfies IKeylessMigrationProgress;
      mockState.progress = progress;
      mockPrepareNativeReview.mockResolvedValueOnce({
        id: 'still-pending',
        send: [],
        blocked: retainedNative,
        failed: [],
        omitted: [],
        required: [],
      });
      const view = render(<KeylessMigrationProgressPage />);
      expect(
        within(view.getByTestId('migration-held')).getByText('代币确认中'),
      ).toBeTruthy();
      expect(view.queryByTestId('keyless-migration-retry-btn')).toBeNull();
      const button = view.getByTestId('migration-native-review');
      expect(button).toHaveTextContent('重新检查并转出主币');
      await act(async () => {
        fireEvent.press(button);
      });
      expect(mockPrepareNativeReview).toHaveBeenCalledWith(
        expect.objectContaining({
          risksOnly: true,
          selectedItemIds: retainedNative.map((row) => row.id),
        }),
      );
      const blocked = mockDialogShow.mock.calls.at(-1)?.[0];
      expect(blocked).toMatchObject({
        title: '暂时无法转出主币',
        description: expect.stringContaining('代币仍在链上确认中'),
        onCancelText: '稍后重试',
        onConfirmText: '查看详情',
      });
      expect(blocked.renderContent).toBeUndefined();
      act(blocked.onConfirm as () => void);
      const detailContent = mockDialogShow.mock.calls.at(-1)?.[0].renderContent;
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      expect(mockRetryFailedItems).not.toHaveBeenCalled();
      expect(view.getByTestId('migration-held-review-assets')).toBeTruthy();
      mockPrepareNativeReview.mockResolvedValueOnce({
        id: 'confirmed',
        send: [native],
        blocked: unverified,
        failed: [],
        omitted: [],
        required: ['external', 'networkFee'],
      });
      await act(async () => {
        fireEvent.press(view.getByTestId('migration-native-review'));
      });
      const review = render(
        mockDialogShow.mock.calls.at(-1)?.[0].renderContent,
      );
      expect(review.getByText(/2 项 · 代币交易结果待核实/)).toBeTruthy();
      expect(review.getByTestId('migration-native-confirm')).toHaveProp(
        'disabled',
        true,
      );
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      const details = render(detailContent);
      expect(details.getByText('代币确认中')).toBeTruthy();
      expect(details.queryByTestId('migration-native-confirm')).toBeNull();
    });

    it('interrupts a reserved coin recheck before showing the exit prompt and ignores a late review', async () => {
      const native = createPreviewPlan().chains[0].items[1];
      const progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Completed,
        items: [],
        retainedNative: [native],
      } satisfies IKeylessMigrationProgress;
      mockState.progress = progress;
      const pending = Promise.withResolvers<IMigrationNativeReview>();
      mockPrepareNativeReview.mockReturnValueOnce(pending.promise);
      const view = render(<KeylessMigrationProgressPage />);
      fireEvent.press(view.getByTestId('migration-native-review'));
      const { reviewRequestId } = mockPrepareNativeReview.mock.calls[0][0] as {
        reviewRequestId: string;
      };
      expect(reviewRequestId).toEqual(expect.any(String));
      const reportPending = () => {
        appEventBus.emit(EAppEventBusNames.KeylessMigrationTokenConfirmations, {
          reviewRequestId,
          remaining: 2,
        });
      };
      act(reportPending);
      expect(view.getByTestId('migration-native-review')).toHaveTextContent(
        '正在等待 2 项代币确认上链…',
      );
      fireEvent.press(view.getByTestId('keyless-migration-header-close-btn'));
      expect(mockPauseMigration).toHaveBeenCalledWith({
        planId: mockState.progress.planId,
        reviewRequestId,
      });
      expect(mockPauseMigration.mock.invocationCallOrder[0]).toBeLessThan(
        mockDialogShow.mock.invocationCallOrder[0],
      );
      act(reportPending);
      expect(view.getByTestId('migration-native-review')).toHaveTextContent(
        '重新检查并转出主币',
      );
      await act(async () =>
        pending.resolve({
          id: 'late',
          send: [native],
          blocked: [],
          failed: [],
          omitted: [],
          required: ['external', 'networkFee'],
        }),
      );
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      expect(mockCancelMigration).not.toHaveBeenCalled();
    });

    it('shows why each native coin was kept without labelling the sweep a failed transfer', () => {
      const native = createPreviewPlan().chains[0].items[1];
      const held = (
        [
          'priorTokenTransferFailed',
          'priorTokenUnresolved',
          'priorTokenUnavailable',
          'nativeBalanceUnavailable',
        ] as const
      ).map((reason) => ({
        ...native,
        id: reason,
        status: EKeylessMigrationItemStatus.Skipped,
        nativeSkipReason: reason,
      }));
      const progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Completed,
        retainedNative: held,
        items: held,
      } satisfies IKeylessMigrationProgress;
      mockState.progress = progress;
      const view = render(<KeylessMigrationProgressPage />);
      const card = within(view.getByTestId('migration-held'));
      expect(card.getByText('代币转出失败')).toBeTruthy();
      expect(card.getByText('代币提交结果待核实')).toBeTruthy();
      expect(card.getByText('暂时无法核实代币交易')).toBeTruthy();
      expect(card.getByText('暂时无法核实余额')).toBeTruthy();
      expect(view.queryByTestId('keyless-migration-retry-btn')).toBeNull();
    });

    it('prioritizes the native review and adds only retry when tokens fail', () => {
      const [token, native] = createPreviewPlan().chains[0].items;
      const completed = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Completed,
        retainedNative: [native],
        items: [{ ...token, status: EKeylessMigrationItemStatus.Succeeded }],
      };
      mockState.progress = completed;
      const view = render(<KeylessMigrationProgressPage />);
      const footer = within(view.getByTestId('page-footer'));
      expect(footer.getByTestId('migration-native-review')).toHaveTextContent(
        '重新检查并转出主币',
      );
      expect(view.queryByTestId('migration-back-to-assets')).toBeNull();
      expect(view.queryByTestId('keyless-migration-retry-btn')).toBeNull();
      mockState.progress = {
        ...completed,
        items: [
          ...completed.items,
          { ...token, id: 'retry', status: EKeylessMigrationItemStatus.Failed },
        ],
      };
      view.rerender(<KeylessMigrationProgressPage />);
      expect(footer.getByTestId('migration-native-review')).toBeTruthy();
      expect(view.queryByTestId('migration-back-to-assets')).toBeNull();
      expect(footer.getByTestId('keyless-migration-retry-btn')).toHaveProp(
        'disabled',
        true,
      );
      fireEvent(view.getByTestId('migration-check-retry'), 'change', true);
      expect(footer.getByTestId('keyless-migration-retry-btn')).toHaveProp(
        'onPress',
        expect.any(Function),
      );
      expect(footer.getByTestId('migration-native-review')).toHaveProp(
        'onPress',
        expect.any(Function),
      );
      expect(mockPrepareNativeReview).not.toHaveBeenCalled();
      expect(mockRetryFailedItems).not.toHaveBeenCalled();
      expect(mockPopStack).not.toHaveBeenCalled();
    });

    it('returns to all remaining assets from the native dialog without approving any checks or starting a new scan', async () => {
      const native = createPreviewPlan().chains[0].items[1];
      const completed = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Completed,
        retainedNative: [native],
        items: [],
      } satisfies IKeylessMigrationProgress;
      mockState.progress = completed;
      mockPrepareNativeReview.mockResolvedValueOnce({
        id: 'native-return',
        send: [native],
        blocked: [],
        failed: [],
        omitted: [],
        required: ['external', 'networkFee'],
      });
      const view = render(<KeylessMigrationProgressPage />);
      await act(async () => {
        fireEvent.press(view.getByTestId('migration-native-review'));
      });
      const review = render(
        mockDialogShow.mock.calls.at(-1)?.[0].renderContent,
      );
      expect(review.getByTestId('migration-native-confirm')).toHaveProp(
        'disabled',
        true,
      );
      fireEvent.press(review.getByTestId('migration-native-back'));
      expect(mockPop).toHaveBeenCalledTimes(1);
      expect(mockPopStack).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it.each([false, true])(
      'opens a native-only asset preview after the risk checks without estimating, signing, or starting twice (resumed=%s)',
      async (resumed) => {
        if (resumed) {
          mockState.navIndex = 0;
          mockState.scanParams = undefined;
        }
        const native = createPreviewPlan().chains[0].items[1];
        const retainedNative = [
          { ...native, estimatedFeeNative: '0.01', estimatedFeeFiat: '30' },
          { ...native, id: 'native-2' },
        ];
        const completed = {
          ...mockState.progress,
          ...createResults(),
          retainedNative,
        };
        mockState.progress = completed;
        mockState.routeParams = {
          planId: 'results',
          signOnly: true,
          sourceWalletId: 'hd-keyless-1',
          targetWalletId: 'hd-2',
        };
        const pending = Promise.withResolvers<IMigrationNativeReview>();
        mockPrepareNativeReview.mockReturnValueOnce(pending.promise);
        const view = render(<KeylessMigrationProgressPage />);
        const button = () =>
          within(view.getByTestId('page-footer')).getByTestId(
            'migration-native-review',
          );
        const press = button().props.onPress as () => void;
        act(() => {
          press();
          press();
        });
        expect(mockPrepareNativeReview).toHaveBeenCalledTimes(1);
        expect(mockPrepareNativeReview).toHaveBeenCalledWith({
          planId: 'results',
          reviewRequestId: expect.any(String),
          signOnly: true,
          selectedItemIds: retainedNative.map((row) => row.id),
          risksOnly: true,
        });
        expect(button()).toHaveProp('loading', true);
        expect(button()).toHaveProp('disabled', true);
        const required: IMigrationNativeReview['required'] = [
          'external',
          'networkFee',
        ];
        await act(async () =>
          pending.resolve({
            id: 'native-review',
            send: retainedNative,
            blocked: [],
            failed: [],
            omitted: [],
            required,
          }),
        );
        expect(button()).toHaveProp('loading', false);
        expect(mockDialogShow.mock.calls.at(-1)?.[0].title).toBe(
          '转出主币前确认',
        );
        const review = render(
          mockDialogShow.mock.calls.at(-1)?.[0].renderContent,
        );
        const next = () => review.getByTestId('migration-native-confirm');
        expect(next()).toHaveProp('disabled', true);
        expect(review.queryByTestId('migration-native-stale-bar')).toBeNull();
        expect(review.getByText(/主币用于支付网络费/)).toBeTruthy();
        expect(review.getByText('已保留主币')).toBeTruthy();
        expect(review.getByText('≈ $3,000.00')).toBeTruthy();
        expect(review.getAllByTestId('migration-native-check')).toHaveLength(2);
        expect(review.queryByTestId('migration-native-omitted')).toBeNull();
        expect(review.queryByTestId('migration-native-failed')).toBeNull();
        const showCoins = review.getByTestId('migration-view-group');
        expect(showCoins).toHaveTextContent('查看 (2)');
        fireEvent.press(showCoins);
        const detailsContent =
          mockDialogShow.mock.calls.at(-1)?.[0].renderContent;
        expect(next()).toHaveProp('disabled', true);
        for (const check of required) {
          expect(next()).toHaveProp('disabled', true);
          fireEvent.press(review.getByTestId(`migration-native-${check}`));
        }
        expect(next()).toHaveProp('disabled', false);
        fireEvent.press(review.getByTestId('migration-native-networkFee'));
        expect(next()).toHaveProp('disabled', true);
        fireEvent.press(review.getByTestId('migration-native-networkFee'));
        expect(mockReplace).not.toHaveBeenCalled();
        await act(async () => {
          fireEvent.press(next());
        });
        const confirmation = { reviewId: 'native-review', checks: required };
        if (resumed) {
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: 'RESET',
              target: 'migration-stack',
              payload: {
                index: 1,
                routes: [
                  {
                    name: 'KeylessMigrationPreview',
                    params: expect.objectContaining({ planId: 'results' }),
                  },
                  {
                    name: 'KeylessMigrationPreview',
                    params: expect.objectContaining({
                      planId: 'results',
                      nativeConfirmation: confirmation,
                    }),
                  },
                ],
              },
            }),
          );
          expect(
            mockDispatch.mock.calls.at(-1)?.[0]?.payload.routes[0].params,
          ).not.toHaveProperty('nativeConfirmation');
        } else {
          expect(mockReplace).toHaveBeenCalledWith(
            'KeylessMigrationPreview',
            expect.objectContaining({
              planId: 'results',
              nativeConfirmation: confirmation,
            }),
          );
        }
        expect(mockExecuteMigration).not.toHaveBeenCalled();
        expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
        const details = render(detailsContent);
        expect(
          details.getByTestId('migration-detail-list').props.maxHeight,
        ).toBeLessThanOrEqual(320);
        expect(details.getAllByTestId('migration-asset-detail')).toHaveLength(
          2,
        );
        expect(details.queryByTestId('migration-detail-fee')).toBeNull();
      },
    );

    it('reviews missed assets and networks independently of the transaction counts', async () => {
      const [token, native] = createPreviewPlan().chains[0].items;
      const progress = createResults(false);
      progress.review = {
        networks: [
          {
            networkId: 'evm--10',
            networkName: 'Optimism',
            failed: true,
            remaining: true,
          },
          {
            networkId: 'evm--137',
            networkName: 'Polygon',
            failed: false,
            remaining: true,
          },
        ],
        assets: [
          {
            ...token,
            id: 'incompatible',
            status: EKeylessMigrationItemStatus.UnsupportedTarget,
            unsupportedTargetReason: 'incompatibleNetwork',
          },
          {
            ...native,
            id: 'missing',
            status: EKeylessMigrationItemStatus.UnsupportedTarget,
            unsupportedTargetReason: 'missingTargetIndexedAccount',
          },
          {
            ...native,
            id: 'unknown',
            status: EKeylessMigrationItemStatus.UnsupportedTarget,
          },
          // Asset IDs and the name of a section can coincide.
          { ...token, id: 'unselected' },
        ],
        holdings: {
          hasAny: true,
          defiPositionCount: 2,
          defiFiatValue: '0',
          perpsEquityUsd: '11.2',
          nftCount: 3,
        },
      };
      const view = render(progressContent(progress));
      const options = migrationOptions(view);
      const labels = new Map(options.map(({ value, label }) => [value, label]));
      for (const [key, count] of Object.entries({
        unsupportedNetworks: 1,
        unsupported_target: 1,
        noAddress: 2,
        remainingNetworks: 2,
        failedNetworks: 1,
        holdings: 3,
      })) {
        expect(labels.get(key)).toContain(`(${count})`);
      }
      const sections = view.getByTestId('migration-filter').props.sections as {
        title: string;
      }[];
      expect(new Set(sections.map(({ title }) => title)).size).toBe(
        sections.length,
      );
      expect(labels.has('review')).toBe(false);
      expect(labels.has('skipped')).toBe(false);
      const assetReview = openReview(view, 'unsupported_target');
      const addressReview = openReview(view, 'noAddress');
      const holdingReview = openReview(view, 'holdings');
      const networkReview = openReview(view, 'remainingNetworks');
      const scanReview = openReview(view, 'failedNetworks');
      const unpaid = render(assetReview);
      await act(async () => {
        fireEvent.press(
          unpaid.getByTestId('keyless-review-reason-incompatible'),
        );
      });
      expect(mockDialogShow.mock.calls.at(-1)?.[0].description).toBeTruthy();
      const missing = render(addressReview);
      expect(missing.getByTestId('keyless-review-asset-missing')).toBeTruthy();
      expect(missing.getByTestId('keyless-review-asset-unknown')).toBeTruthy();
      expect(
        missing.queryByTestId('keyless-review-asset-unselected'),
      ).toBeNull();
      const holdings = render(holdingReview);
      for (const type of ['defi', 'perps', 'nft'])
        expect(
          holdings.getByTestId(`keyless-review-holding-${type}`),
        ).toBeTruthy();
      const remaining = render(networkReview);
      expect(
        remaining.getByTestId('keyless-review-network-evm--10'),
      ).toBeTruthy();
      expect(
        remaining.getByTestId('keyless-review-network-evm--137'),
      ).toBeTruthy();
      const failed = render(scanReview);
      expect(failed.getByTestId('keyless-review-network-evm--10')).toBeTruthy();
      expect(
        failed.queryByTestId('keyless-review-network-evm--137'),
      ).toBeNull();
      expect(view.getByTestId('migration-count')).toHaveTextContent('0/1');
      expect(mockRetryFailedItems).not.toHaveBeenCalled();
    });
    it('keeps a retry selection through authentication and clears it once execution starts', () => {
      const progress = createResults();
      const view = render(progressContent(progress));
      fireEvent(view.getByTestId('migration-check-failed'), 'change', true);
      const update = (phase: EKeylessMigrationPhase) =>
        view.rerender(progressContent({ ...progress, phase }));
      update(EKeylessMigrationPhase.Ready);
      update(EKeylessMigrationPhase.Cancelled);
      expect(view.getByTestId('migration-count')).toHaveTextContent('1/1');
      update(EKeylessMigrationPhase.Executing);
      update(EKeylessMigrationPhase.Completed);
      expect(view.getByTestId('migration-count')).toHaveTextContent('0/1');
    });
    it('keeps account errors visible from the failed network review after a transfer', () => {
      const progress = createResults();
      const network = { networkId: 'evm--10', networkName: 'Optimism' };
      const failedScans = ['first RPC error', 'second RPC error'].map(
        (errorMessage, i) => ({
          ...network,
          accountId: `id-${i}`,
          accountName: `Wallet #${i}`,
          errorMessage,
        }),
      );
      progress.review = {
        assets: [],
        networks: [{ ...network, failed: true, remaining: true, failedScans }],
      };
      const view = render(progressContent(progress));
      const failedReview = openReview(view, 'failedNetworks');
      const remainingReview = openReview(view, 'remainingNetworks');
      const details = render(failedReview);
      expect(details.queryByText('first RPC error')).toBeNull();
      fireEvent.press(details.getByText('余额查询失败'));
      for (const { accountName, errorMessage } of failedScans) {
        expect(details.getByText(accountName)).toBeTruthy();
        expect(details.getByText(errorMessage)).toBeTruthy();
      }
      const remaining = render(remainingReview);
      expect(remaining.queryByText('余额查询失败')).toBeNull();
      expect(remaining.getByText(/另有账户尚未扫描/)).toBeTruthy();
    });

    it.each([
      {
        signOnly: true,
        txid: undefined,
        expected: 'Simulated transfer (not broadcast)',
      },
      {
        signOnly: false,
        txid: '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef',
        expected: '0x1234...cdef',
      },
      { signOnly: false, txid: undefined, expected: '--' },
    ])(
      'shows TxID in the row and detail, copying only broadcast IDs ($expected)',
      ({ signOnly, txid, expected }) => {
        mockState.locale = 'en-US';
        const progress = createResults(signOnly);
        progress.items[0].txid = txid;
        const view = render(progressContent(progress));
        const history = view.getByTestId('migration-submitted');
        expect(history).toHaveTextContent(
          signOnly ? 'Simulated (1)' : 'Submitted (1)',
          { exact: false },
        );
        fireEvent.press(history);
        const state = view.getByTestId('migration-state-ok');
        expect(state).toHaveTextContent(`TxID ${expected}`);
        fireEvent(
          view.getByTestId('keyless-migration-progress-list'),
          'layout',
          { nativeEvent: { layout: { width: 320 } } },
        );
        const narrow = view.getByTestId('migration-state-ok');
        expect(narrow).toHaveTextContent(
          `TxID ${txid ? '0x12...def' : expected}`,
        );
        fireEvent.press(narrow, { stopPropagation: jest.fn() });
        const dialog = mockDialogShow.mock.calls.at(
          -1,
        )?.[0] as IDialogShowProps;
        const detail = render(dialog.renderContent as ReactElement);
        expect(detail.getByText('TxID')).toBeTruthy();
        expect(detail.getByText(txid ?? expected)).toBeTruthy();
        if (txid) {
          fireEvent.press(detail.getByTestId('migration-copy-txid'));
          expect(mockCopyText).toHaveBeenCalledTimes(1);
          expect(mockCopyText).toHaveBeenCalledWith(txid);
        } else {
          expect(detail.queryByTestId('migration-copy-txid')).toBeNull();
          expect(mockCopyText).not.toHaveBeenCalled();
        }
      },
    );

    it('identifies each receipt by its own status in a mixed history', () => {
      const progress = createResults(false);
      progress.items[0].txid = 'broadcast-id';
      progress.items.push({
        ...progress.items[0],
        id: 'simulated',
        status: EKeylessMigrationItemStatus.Signed,
        txid: 'never-broadcast',
      });
      const view = render(progressContent(progress));
      const history = view.getByTestId('migration-submitted');
      expect(history).toHaveTextContent(/转出结果 \(2\)/);
      fireEvent.press(history);
      expect(view.getByTestId('migration-state-ok')).toHaveTextContent(
        'TxID broadc...t-id',
      );
      expect(view.getByTestId('migration-state-simulated')).toHaveTextContent(
        'TxID 模拟转账（未广播）',
      );
      expect(view.queryByText(/never-broadcast/)).toBeNull();
    });

    it('shows an unpriced submitted group and its row as an unavailable estimate, never a zero balance', () => {
      const progress = createResults(true);
      progress.items = progress.items.map((item) =>
        item.id === 'ok' ? { ...item, fiatValue: '0' } : item,
      );
      const view = render(progressContent(progress));
      const submitted = view.getByTestId('migration-submitted');
      expect(within(submitted).getByText('≈ --')).toBeTruthy();
      fireEvent.press(submitted);
      expect(view.getAllByText('≈ --')).toHaveLength(2);
    });

    it.each([true, false])(
      'keeps submitted items read-only and only selects failed tokens (simulation=%s)',
      (signOnly) => {
        const progress = createResults(signOnly);
        const view = render(progressContent(progress));
        expect(view.getAllByTestId('preview-token-row')).toHaveLength(1);
        expect(view.getByTestId('migration-count')).toHaveTextContent('0/1');
        const submitted = view.getByTestId('migration-submitted');
        expect(submitted).toHaveTextContent(
          signOnly ? '模拟转账 (1)' : '已提交 (1)',
          { exact: false },
        );
        fireEvent.press(submitted);
        expect(view.getByTestId('migration-state-ok')).toHaveTextContent(
          signOnly ? 'TxID 模拟转账（未广播）' : 'TxID --',
        );
        expect(view.queryByTestId('migration-check-ok')).toBeNull();
        expect(view.queryByText(/已签名/)).toBeNull();
        fireEvent(view.getByTestId('migration-filter'), 'change', 'unselected');
        fireEvent(
          view.getByTestId('preview-selection-checkbox'),
          'change',
          true,
        );
        expect(view.getByTestId('migration-count')).toHaveTextContent('1/1');
        expect(view.queryByTestId('migration-check-failed')).toBeNull();
        fireEvent.press(view.getByTestId('keyless-migration-retry-btn'));
        expect(mockRetryFailedItems).toHaveBeenCalledWith([
          expect.objectContaining({ id: 'failed' }),
        ]);
      },
    );
    it('keeps one sticky header per network, and never changes the folded state while pausing or updating a row', () => {
      const [token] = createPreviewPlan().chains[0].items;
      const op = {
        ...token,
        networkId: 'evm--10',
        networkName: 'Optimism',
        id: 'op',
      };
      const other = {
        ...token,
        sourceAccountId: 'acc2',
        sourceAddress: '0xother',
        id: 'second',
      };
      const progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Executing,
        planId: 'grouped',
        totalCount: 3,
        items: [token, op, other],
      };
      const view = render(
        progressContent({
          ...progress,
          phase: EKeylessMigrationPhase.Completed,
          items: [{ ...token, status: EKeylessMigrationItemStatus.Failed }],
        }),
      );
      fireEvent.press(view.getByTestId('preview-view-mode'));
      view.rerender(progressContent(progress));
      expect(view.queryByTestId('preview-selection-checkbox')).toBeNull();
      expect(view.queryByTestId('preview-view-mode')).toBeNull();
      expect(view.getByTestId('migration-active-count')).toHaveTextContent(
        '3 项',
      );
      const header = () => view.getByTestId('preview-collapse-evm--1');
      const list = () => view.getByTestId('keyless-migration-progress-list');
      expect(header()).toHaveProp('aria-expanded', true);
      expect(header()).toHaveProp('hoverStyle', { bg: '$bgHover' });
      expect(list().props.stickyHeaderIndices).toHaveLength(2);
      for (const row of view.getAllByTestId('preview-token-row')) {
        expect(row.props.onPress).toBeUndefined();
        expect(row.props.hoverStyle).toBeUndefined();
      }
      fireEvent.press(header());
      expect(header()).toHaveProp('aria-expanded', false);
      expect(view.queryByTestId('migration-state-usdt')).toBeNull();
      expect(view.queryByTestId('migration-state-second')).toBeNull();
      expect(view.getByTestId('migration-state-op')).toBeTruthy();
      view.rerender(
        progressContent({ ...progress, phase: EKeylessMigrationPhase.Paused }),
      );
      expect(view.queryByTestId('preview-view-mode')).toBeNull();
      expect(header()).toHaveProp('aria-expanded', false);
      view.rerender(
        progressContent({
          ...progress,
          items: [
            { ...token, status: EKeylessMigrationItemStatus.Signed },
            op,
            other,
          ],
        }),
      );
      expect(header()).toHaveProp('aria-expanded', false);
      expect(view.getByTestId('migration-submitted')).toHaveTextContent(
        /模拟转账 \(1\)/,
      );
      expect(
        view.getByTestId('keyless-migration-progress-counts'),
      ).toHaveTextContent('1/3', { exact: false });
      fireEvent.press(header());
      expect(view.getByTestId('migration-active-count')).toHaveTextContent(
        '3 项',
      );
      expect(view.getByTestId('migration-state-second')).toBeTruthy();
      expect(view.queryByTestId('migration-state-usdt')).toBeNull();
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });
    it.each([
      ['zh-CN', '核对转出结果'],
      ['en-US', 'Checking transfers'],
    ])(
      'keeps progress free of stale fee values while checking a transfer in %s',
      (locale, expected) => {
        mockState.locale = locale;
        const [token, native] = createPreviewPlan().chains[0].items;
        const progress = {
          ...mockState.progress,
          phase: EKeylessMigrationPhase.Executing,
          currentItemId: native.id,
          items: [
            { ...token, status: EKeylessMigrationItemStatus.Succeeded },
            {
              ...native,
              status: EKeylessMigrationItemStatus.Confirming,
              estimatedFeeNative: '0.000433',
              estimatedFeeSymbol: 'ETH',
            },
          ],
        };
        const view = render(progressContent(progress));
        expect(view.getByTestId('migration-state-eth')).toHaveTextContent(
          expected,
        );
        expect(view.queryByText(/0.000433/)).toBeNull();
        expect(view.queryByTestId('migration-check-eth')).toBeNull();
        expect(
          view.getByTestId('keyless-migration-progress-counts'),
        ).toHaveTextContent('1/2', { exact: false });
      },
    );
    it.each([
      [
        EKeylessMigrationConfirmationError.Timeout,
        '重试会重新查询确认状态，不会重复发送已提交的代币交易',
        'Retrying checks the status again without resending submitted token transfers',
      ],
      [
        EKeylessMigrationConfirmationError.Unavailable,
        '无法核实代币转账状态',
        'Couldn’t verify the token transfer',
      ],
      [
        EKeylessMigrationConfirmationError.BalanceUnavailable,
        '无法查询已确认的原生币余额',
        'Couldn’t check the confirmed native token balance',
      ],
      [
        EKeylessMigrationConfirmationError.Reverted,
        '代币交易已在链上回滚',
        'The token transfer reverted on-chain',
      ],
      ['RPC unavailable', 'RPC unavailable', 'RPC unavailable'],
    ])(
      'shows localized details for %s without changing the failure count',
      (errorMessage, zh, en) => {
        const [token, native] = createPreviewPlan().chains[0].items;
        const item =
          errorMessage === EKeylessMigrationConfirmationError.Reverted
            ? token
            : native;
        const failure = {
          ...item,
          status: EKeylessMigrationItemStatus.Failed,
          errorMessage,
        };
        const progress = {
          ...mockState.progress,
          phase: EKeylessMigrationPhase.Completed,
          failedCount: 1,
          items: [failure],
          retainedNative: item.isNative ? [failure] : [],
        };
        const view = render(progressContent(progress));
        const inspect = (text: string) => {
          if (item.isNative) {
            expect(view.getByText(text, { exact: false })).toBeTruthy();
            expect(
              view.queryByTestId('keyless-migration-retry-btn'),
            ).toBeNull();
          } else {
            fireEvent.press(view.getByTestId('migration-state-usdt'), {
              stopPropagation: jest.fn(),
            });
            expect(mockDialogShow.mock.calls.at(-1)?.[0].description).toContain(
              text,
            );
            expect(view.getByTestId('migration-count')).toHaveTextContent(
              '0/1',
            );
          }
        };
        inspect(zh);
        mockState.locale = 'en-US';
        view.rerender(progressContent(progress));
        inspect(en);
      },
    );
    it.each([
      [EKeylessMigrationPhase.Completed, 2, 0],
      [EKeylessMigrationPhase.Completed, 1, 1],
      [EKeylessMigrationPhase.Completed, 0, 2],
      [EKeylessMigrationPhase.Failed, 0, 0],
      [EKeylessMigrationPhase.Cancelled, 1, 0],
    ] as const)(
      'offers the manual network review without a fixed banner at %s (%i succeeded, %i failed)',
      (phase, succeededCount, failedCount) => {
        const progress = {
          ...mockState.progress,
          items: [],
          totalCount: 2,
          completedCount: succeededCount + failedCount,
          succeededCount,
          failedCount,
          phase,
        };

        const view = render(progressContent(progress));
        expect(
          view.queryByTestId('keyless-migration-manual-transfer-notice'),
        ).toBeNull();
        expect(view.queryByText(/闪电网络/)).toBeNull();
        const detail = render(openReview(view, 'unsupportedNetworks'));
        expect(detail.getByText(/闪电网络/)).toBeTruthy();
        expect(detail.getByText(/暂不支持一键迁移.*手动转移/)).toBeTruthy();
        expect(mockExecuteMigration).not.toHaveBeenCalled();
        view.rerender(
          progressContent({
            ...progress,
            phase: EKeylessMigrationPhase.Executing,
          }),
        );
        expect(view.queryByTestId('migration-filter')).toBeNull();
      },
    );
  });

  describe('transfer result footer', () => {
    beforeEach(() => {
      mockState.scanParams = {};
      mockState.navIndex = 3;
      mockState.progress.planId = 'batch';
      mockState.routeParams = {
        planId: 'batch',
        signOnly: false,
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        targetIndexedAccountId: 'hd-2--1',
        includeNativeGasSweep: true,
      };
    });

    it('reopens the original plan instead of closing a directly resumed progress modal', () => {
      mockState.navIndex = 0;
      mockState.scanParams = undefined;
      mockState.progress.phase = EKeylessMigrationPhase.Paused;
      const view = render(<KeylessMigrationProgressPage />);
      mockState.progress.phase = EKeylessMigrationPhase.Completed;
      view.rerender(<KeylessMigrationProgressPage />);
      fireEvent.press(view.getByTestId('migration-back-to-assets'));
      expect(mockReplace).toHaveBeenCalledWith(
        'KeylessMigrationPreview',
        expect.objectContaining({
          planId: 'batch',
          sourceWalletId: 'hd-keyless-1',
          targetWalletId: 'hd-2',
          targetIndexedAccountId: 'hd-2--1',
        }),
      );
      expect(mockPop).not.toHaveBeenCalled();
      expect(mockPopStack).not.toHaveBeenCalled();
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it('confirms changed fees and retries only the chosen failed token, leaving the held coin reserved', async () => {
      const [token, native] = createPreviewPlan().chains[0].items;
      const failed = {
        ...token,
        status: EKeylessMigrationItemStatus.Failed,
        failureReason: 'higher' as const,
        estimatedFeeNative: '0.001',
        estimatedFeeFiat: '3',
      };
      const result = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Completed,
        signOnly: false,
        items: [
          failed,
          { ...failed, id: 'other', failureReason: 'uneconomic' as const },
        ],
        retainedNative: [native],
      } satisfies IKeylessMigrationProgress;
      mockState.progress = result;
      const view = render(<KeylessMigrationProgressPage />);
      expect(view.getByTestId('migration-check-usdt')).toHaveProp(
        'value',
        true,
      );
      expect(view.getByTestId('migration-check-other')).toHaveProp(
        'value',
        false,
      );
      fireEvent.press(view.getByTestId('keyless-migration-retry-btn'));
      const confirm = mockDialogShow.mock.calls.at(-1)?.[0] as {
        onConfirm: () => Promise<void>;
      };
      expect(confirm).toMatchObject({
        title: '重新估算网络费',
        onConfirmText: '重新估算',
      });
      expect(mockSelectMigrationItems).not.toHaveBeenCalled();
      expect(mockRetryFailedItems).not.toHaveBeenCalled();
      await act(async () => {
        await confirm.onConfirm();
      });
      expect(mockSelectMigrationItems).toHaveBeenCalledWith({
        planId: 'batch',
        selectedItemIds: [token.id],
        signOnly: false,
      });
      expect(mockReplace).toHaveBeenCalledWith(
        'KeylessMigrationPreTransfer',
        expect.objectContaining({ planId: 'batch', retryAfterFeeChange: true }),
      );
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it('never displays or retries rows from another transfer plan', () => {
      const [token] = createPreviewPlan().chains[0].items;
      mockState.progress = {
        ...mockState.progress,
        planId: 'earlier-plan',
        phase: EKeylessMigrationPhase.Completed,
        items: [{ ...token, status: EKeylessMigrationItemStatus.Failed }],
      };
      const view = render(<KeylessMigrationProgressPage />);
      expect(view.queryByTestId('migration-check-usdt')).toBeNull();
      expect(view.queryByTestId('keyless-migration-retry-btn')).toBeNull();
      expect(view.queryByTestId('keyless-migration-resume-btn')).toBeNull();
      fireEvent.press(view.getByTestId('migration-back-to-assets'));
      expect(mockPop).toHaveBeenCalledTimes(1);
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });
    it('only resumes a paused queue on demand and keeps the original simulation choice', async () => {
      mockState.routeParams.signOnly = true;
      mockState.progress.phase = EKeylessMigrationPhase.Executing;
      const view = render(<KeylessMigrationProgressPage />);
      await act(async () => {
        fireEvent.press(getFooterAction(view, 'keyless-migration-pause-btn'));
      });
      expect(mockPauseMigration).toHaveBeenCalledWith({ planId: 'batch' });
      mockState.progress.phase = EKeylessMigrationPhase.Paused;
      view.unmount();
      const reopened = render(<KeylessMigrationProgressPage />);
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      fireEvent.press(
        getFooterAction(reopened, 'keyless-migration-resume-btn'),
      );
      expect(mockExecuteMigration).toHaveBeenCalledWith({
        planId: 'batch',
        signOnly: true,
        includeNativeGasSweep: true,
      });
    });

    it('pauses before the exit dialog and cancels only after the user chooses to leave', async () => {
      mockState.progress.phase = EKeylessMigrationPhase.Executing;
      const view = render(<KeylessMigrationProgressPage />);
      expect(view.queryByTestId('keyless-migration-stop-btn')).toBeNull();
      fireEvent.press(view.getByTestId('keyless-migration-header-close-btn'));
      expect(mockPauseMigration).toHaveBeenCalledWith({ planId: 'batch' });
      expect(mockPauseMigration.mock.invocationCallOrder[0]).toBeLessThan(
        mockDialogShow.mock.invocationCallOrder[0],
      );
      expect(mockCancelMigration).not.toHaveBeenCalled();
      const exit = mockDialogShow.mock.calls.at(-1)?.[0] as {
        onCancel: () => Promise<void>;
      };
      jest.useFakeTimers();
      try {
        await act(async () => {
          await exit.onCancel();
        });
        act(() => {
          jest.advanceTimersByTime(501);
        });
      } finally {
        jest.useRealTimers();
      }
      expect(mockCancelMigration).toHaveBeenCalledWith({ planId: 'batch' });
      expect(mockPopStack).toHaveBeenCalledTimes(1);
      expect(mockSwitchAccount).not.toHaveBeenCalled();
    });

    it('keeps retry in the footer without held coins and leaves rescanning optional', async () => {
      mockState.routeParams.networkIds = ['evm--1', 'sol--101'];
      mockState.routeParams.remainingNetworkIds = ['sol--101'];
      mockState.routeParams.sourceIndexedAccountIds = ['hd-keyless-1--0'];
      mockState.scanParams = {
        sourceWalletId: 'hd-keyless-1',
        sourceIndexedAccountIds: ['hd-keyless-1--0'],
        targetWalletId: 'hd-2',
        targetIndexedAccountId: 'hd-2--1',
        networkIds: ['evm--1', 'sol--101'],
        excludedItemIds: ['previous-asset'],
        skipAutoCreateMissingAccounts: true,
      };
      const [token, native] = createPreviewPlan().chains[0].items;
      const failed = {
        ...token,
        status: EKeylessMigrationItemStatus.Failed,
        estimatedFeeNative: '0.001',
        estimatedFeeFiat: '3',
      };
      mockState.progress = {
        ...mockState.progress,
        phase: EKeylessMigrationPhase.Completed,
        totalCount: 3,
        completedCount: 3,
        failedCount: 2,
        succeededCount: 1,
        items: [
          { ...native, status: EKeylessMigrationItemStatus.Succeeded },
          failed,
          { ...failed, id: 'usdc', symbol: 'USDC' },
        ],
      };
      const view = render(<KeylessMigrationProgressPage />);
      const footer = within(view.getByTestId('page-footer'));
      expect(view.getByTestId('migration-submitted')).toHaveTextContent(
        /已提交 \(1\)/,
      );
      expect(view.getByTestId('migration-count')).toHaveTextContent('0/2');
      expect(footer.getByTestId('migration-back-to-assets')).toBeTruthy();
      expect(footer.queryByTestId('migration-native-review')).toBeNull();
      const retry = () => footer.getByTestId('keyless-migration-retry-btn');
      fireEvent.press(retry());
      expect(mockRetryFailedItems).not.toHaveBeenCalled();
      fireEvent(view.getByTestId('migration-check-usdt'), 'change', true);
      await act(async () => {
        fireEvent.press(retry());
      });
      await confirmTransferReview();
      expect(mockRetryFailedItems).toHaveBeenCalledWith(
        expect.objectContaining({
          planId: 'batch',
          includeNativeGasSweep: false,
          signOnly: false,
          approvedRiskIds: [],
          selectedItemIds: ['usdt'],
          approvedFeeCaps: expect.objectContaining({
            usdt: expect.objectContaining({ sponsored: false }),
          }),
        }),
      );
      expect(mockPop).not.toHaveBeenCalled();
      expect(mockPopStack).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent.press(
          view.getByTestId('keyless-migration-progress-scan-remaining-btn'),
        );
      });
      expect(mockReplace).toHaveBeenCalledWith(
        'KeylessMigrationScanning',
        expect.objectContaining({
          networkIds: ['sol--101'],
          fullNetworkIds: ['evm--1', 'sol--101'],
          scanRemainingOnly: true,
          skipAutoCreateMissingAccounts: true,
        }),
      );
      expect(mockReplace.mock.calls[0][1]).not.toHaveProperty(
        'excludedItemIds',
      );
      expect(mockPop).not.toHaveBeenCalled();
      expect(
        view.queryByTestId('keyless-migration-switch-wallet-btn'),
      ).toBeNull();
      expect(mockSwitchAccount).not.toHaveBeenCalled();
      expect(mockPopStack).not.toHaveBeenCalled();
    });
  });

  it('allows fast step-back without confirmation while requiring confirmation when closing the whole modal', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
    };
    mockState.wallets = [{ id: 'hd-2', name: 'Wallet 2', backuped: true }];
    mockState.navIndex = 1;

    render(<KeylessMigrationTargetSetupPage />);
    await waitFor(() => {
      expect(mockPreventRemoveState.enabled).toBe(true);
    });

    // In-stack step back (Step 2 -> Step 1) should not open confirmation dialog.
    act(() => {
      mockPreventRemoveState.callback?.({
        data: { action: { type: 'GO_BACK', target: 'migration-stack' } },
      });
    });
    expect(mockDialogShow).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(mockDispatch).toHaveBeenCalledWith({
        type: 'GO_BACK',
        target: 'migration-stack',
      });
    });

    // Closing the entire modal (parent modal stack goBack) should open confirmation dialog.
    mockDispatch.mockClear();
    mockState.navIndex = 0;
    render(<KeylessMigrationSourceAccountsPage />);
    await waitFor(() => {
      expect(mockPreventRemoveState.enabled).toBe(true);
    });
    act(() => {
      mockPreventRemoveState.callback?.({
        data: { action: { type: 'GO_BACK', target: 'parent-modal-stack' } },
      });
    });
    expect(mockDialogShow).toHaveBeenCalledTimes(1);
    expect(mockDispatch).not.toHaveBeenCalled();

    const confirmArgs = mockDialogShow.mock.calls[0][0] as {
      onConfirmText?: string;
      onCancelText?: string;
      cancelButtonProps?: { variant?: string };
      onCancel?: (close: () => Promise<void>) => Promise<void>;
    };
    expect(confirmArgs.onConfirmText).toBe('继续转移');
    expect(confirmArgs.onCancelText).toBe('global.quit');
    expect(confirmArgs.cancelButtonProps).toEqual({ variant: 'destructive' });
    const mockCloseDialog = jest.fn(async () => undefined);
    await act(async () => {
      await confirmArgs.onCancel?.(mockCloseDialog);
    });
    expect(mockCloseDialog).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(mockDispatch).toHaveBeenCalledWith({
        type: 'GO_BACK',
        target: 'parent-modal-stack',
      });
    });
  });

  it('header close button requires secondary confirmation and exits the entire modal via popStack even when intercepted by usePreventRemove', async () => {
    mockState.navIndex = 3;
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--0',
    };
    mockState.networkOptions = [
      {
        id: 'evm--1',
        name: 'Ethereum',
        shortName: 'ETH',
        enabledByDefault: true,
      },
    ];

    // Simulate React Navigation's beforeRemove interception triggered by popStack()
    // while usePreventRemove is still enabled on the focused screen.
    mockPopStack.mockImplementationOnce(() => {
      if (mockPreventRemoveState.enabled) {
        mockPreventRemoveState.callback?.({
          data: { action: { type: 'GO_BACK' } },
        });
      }
    });

    const view = render(<KeylessMigrationNetworksPage />);
    const closeBtn = await view.findByTestId(
      'keyless-migration-header-close-btn',
    );
    fireEvent.press(closeBtn);

    expect(mockDialogShow).toHaveBeenCalledTimes(1);
    expect(mockPopStack).not.toHaveBeenCalled();
    expect(mockPop).not.toHaveBeenCalled();

    const confirmArgs = mockDialogShow.mock.calls[0]?.[0] as {
      onConfirmText?: string;
      onCancelText?: string;
      cancelButtonProps?: { variant?: string };
      onCancel?: (close: () => Promise<void>) => Promise<void>;
    };
    expect(confirmArgs.onConfirmText).toBe('继续转移');
    expect(confirmArgs.onCancelText).toBe('global.quit');
    expect(confirmArgs.cancelButtonProps).toEqual({ variant: 'destructive' });
    const mockCloseDialog = jest.fn(async () => undefined);
    await act(async () => {
      await confirmArgs.onCancel?.(mockCloseDialog);
    });

    expect(mockCloseDialog).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      // First call intercepted by usePreventRemove; replay must call popStack again
      // (closing the whole modal) rather than dispatching GO_BACK to the inner stack.
      expect(mockPopStack).toHaveBeenCalledTimes(2);
    });
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockPop).not.toHaveBeenCalled();
  });

  it('keeps partial and failed network actions off the preview even with legacy route params', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      networkIds: ['evm--1', 'cosmos--juno-1'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--0',
      planId: 'plan-failed-dedupe',
      isPartialScan: true,
      remainingNetworkIds: ['evm--1'],
      failedScans: [
        {
          accountId: 'acc-0',
          accountName: 'Account #1',
          networkId: 'cosmos--juno-1',
          networkName: 'Juno',
          errorMessage: 'OneKeyServer Unknown Error',
        },
      ],
    };
    mockGetMigrationPlan.mockResolvedValueOnce({
      planId: 'plan-failed-dedupe',
      sourceWalletId: 'hd-keyless-1',
      sourceWalletName: 'Keyless Wallet',
      targetWalletId: 'hd-2',
      targetWalletName: 'My HD Wallet',
      targetIndexedAccountId: 'hd-2--0',
      chains: [],
      items: [],
      nonDirectHoldings: {
        defiFiatValue: '0',
        defiPositionCount: 0,
        perpsEquityUsd: '0',
        nftCount: 0,
        hasAny: false,
      },
      requiresOneKeyIdLoginForSubsidy: false,
      hasNativeGasItems: false,
      hasNonNativeTokenItems: false,
      totalItemCount: 0,
      readyItemCount: 0,
      insufficientGasChainCount: 0,
      unsupportedChainCount: 0,
      totalFiatValue: '0',
      createdAt: Date.now(),
    });

    const view = render(<KeylessMigrationPreviewPage />);
    await view.findByTestId('keyless-migration-preview-empty');
    expect(
      view.queryByTestId('keyless-migration-partial-scan-card'),
    ).toBeNull();
    expect(
      view.queryByTestId('keyless-migration-scan-remaining-btn'),
    ).toBeNull();
    expect(
      view.queryByTestId('keyless-migration-failed-scans-card'),
    ).toBeNull();
    expect(
      view.queryByTestId('keyless-migration-retry-failed-scans-btn'),
    ).toBeNull();
    expect(view.getByText(/闪电网络.*手动转移/)).toBeTruthy();
    expect(view.queryByText(/可以安全切换至新钱包/)).toBeNull();
  });

  it('KeylessMigrationAddressSetupPage always renders both From and To cards when From has 0 missing addresses, and only creates for To', async () => {
    mockState.routeParams = {
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0', 'hd-keyless-1--1'],
      networkIds: ['evm--1', 'sol--101'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
    };
    mockCheckMissingMigrationAddresses
      .mockResolvedValueOnce({
        hasMissing: true,
        totalMissingPairCount: 1,
        source: {
          walletId: 'hd-keyless-1',
          walletName: 'Keyless Wallet',
          role: 'source',
          isHwWallet: false,
          isQrWallet: false,
          indexedAccountIds: [],
          missingAccountCount: 0,
          missingNetworkIds: [],
          missingPairCount: 0,
          existingAddressCount: 3,
          selectedAccountCount: 2,
        },
        target: {
          walletId: 'hd-2',
          walletName: 'My HD Wallet',
          role: 'target',
          isHwWallet: false,
          isQrWallet: false,
          indexedAccountIds: ['hd-2--1'],
          missingAccountCount: 1,
          missingNetworkIds: ['sol--101'],
          missingPairCount: 1,
          selectedAccountCount: 1,
          targetAccountId: 'hd-2--1',
          accountName: 'Account #2',
          accountIdHash: 'hash-2-1',
        },
      })
      .mockResolvedValueOnce({
        hasMissing: false,
        totalMissingPairCount: 0,
      });
    mockCompleteMissingAddressesForWallet.mockResolvedValueOnce({
      walletId: 'hd-2',
      addedCount: 1,
      failedCount: 0,
      remainingMissingNetworkIds: [],
    });

    const view = render(<KeylessMigrationAddressSetupPage />);
    await waitFor(() => {
      expect(
        view.getByTestId('keyless-migration-address-setup-source'),
      ).toBeTruthy();
      expect(
        view.getByTestId('keyless-migration-address-setup-target'),
      ).toBeTruthy();
    });

    expect(
      view.getByTestId('keyless-migration-address-setup-source-subtitle').props
        .children,
    ).toBe('3 个地址');
    expect(
      view.getByTestId('keyless-migration-address-setup-source-subtitle'),
    ).toHaveProp('color', '$textSuccess');
    expect(
      view.getByTestId('keyless-migration-address-setup-target-subtitle'),
    ).toHaveProp('color', '$textCritical');
    expect(
      view.getByTestId('keyless-migration-address-setup-target-title'),
    ).toHaveTextContent(/My HD Wallet\s*\/ Account #2/);

    fireEvent.press(
      view.getByTestId('keyless-migration-address-setup-confirm-btn'),
    );

    await waitFor(() => {
      expect(mockCompleteMissingAddressesForWallet).toHaveBeenCalledTimes(1);
    });
    expect(mockCompleteMissingAddressesForWallet).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 'hd-2',
        role: 'target',
        networkIds: ['sol--101'],
      }),
    );
  });

  describe('fee cap authorization, one-way quote refresh and failure recovery', () => {
    function buildEstimatedPlan(
      overrides?: Partial<IKeylessMigrationPlan>,
    ): IKeylessMigrationPlan {
      const base = createPreviewPlan();
      const [chain] = base.chains;
      const [usdt, eth] = chain.items;
      const usdc = {
        ...usdt,
        id: 'usdc',
        symbol: 'USDC',
        name: 'USD Coin',
        tokenAddress: '0xusdc',
      };
      const items = [usdt, usdc, eth].map((row) => ({
        ...row,
        estimatedFeeFiat: '0.40',
        estimatedFeeNative: '0.0001',
        estimatedFeeSymbol: 'ETH',
        approvedMaxFeeNative: '0.000125',
        approvedMaxFeeFiat: '0.50',
      }));
      return {
        ...base,
        isFeeEstimated: true,
        feeEstimatedAt: Date.now(),
        nonDirectHoldings: {
          ...base.nonDirectHoldings,
          hasAny: false,
          defiFiatValue: '0',
          defiPositionCount: 0,
          nftCount: 0,
        },
        chains: [{ ...chain, nativeBalance: '0.05', items }],
        items,
        totalItemCount: items.length,
        readyItemCount: items.length,
        ...overrides,
      };
    }

    function refocusFeePage(view: ReturnType<typeof render>) {
      mockState.focused = false;
      view.rerender(<KeylessMigrationPreTransferPage />);
      mockState.focused = true;
      view.rerender(<KeylessMigrationPreTransferPage />);
      expect(mockRefreshMigrationPlanQuotes).not.toHaveBeenCalled();
      expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
      expect(mockRefreshMigrationPlanAfterGasTopUp).not.toHaveBeenCalled();
      expect(
        view.getByTestId('keyless-pre-transfer-refresh-quotes-btn'),
      ).toBeEnabled();
    }

    describe('manual-only quote expiry', () => {
      const previousDocument = Object.getOwnPropertyDescriptor(
        globalThis,
        'document',
      );
      const page = Object.assign(new EventTarget(), {
        visibilityState: 'visible',
      });
      beforeEach(() => {
        jest.useFakeTimers();
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          value: page,
        });
      });
      afterEach(() => {
        jest.useRealTimers();
        mockAppStateListeners.clear();
        if (previousDocument)
          Object.defineProperty(globalThis, 'document', previousDocument);
        else Reflect.deleteProperty(globalThis, 'document');
      });

      function resumeAfterExpiry() {
        act(() => {
          page.visibilityState = 'hidden';
          page.dispatchEvent(new Event('visibilitychange'));
          mockAppStateListeners.forEach((listener) => listener('background'));
          jest.advanceTimersByTime(MIGRATION_QUOTE_TTL_MS + 1);
        });
        act(() => {
          mockAppStateListeners.forEach((listener) => listener('active'));
          page.visibilityState = 'visible';
          page.dispatchEvent(new Event('visibilitychange'));
        });
      }

      it('keeps expired estimates and the selection on resume, visibility and navigation focus until the user confirms a refresh', async () => {
        const plan = buildEstimatedPlan();
        mockState.routeParams = { planId: plan.planId };
        mockGetMigrationPlan.mockResolvedValueOnce(plan);
        mockRefreshMigrationPlanQuotes.mockImplementation(async () => ({
          ...plan,
          feeEstimatedAt: Date.now(),
        }));
        const view = render(<KeylessMigrationPreTransferPage />);
        fireEvent(
          await view.findByTestId('migration-check-eth'),
          'change',
          false,
        );
        expect(
          view.queryByTestId('keyless-pre-transfer-refresh-quotes-btn'),
        ).toBeNull();
        resumeAfterExpiry();
        refocusFeePage(view);
        expect(view.getByTestId('migration-count')).toHaveTextContent('2/3');
        expect(mockGetMigrationPlan).toHaveBeenCalledTimes(1);
        expect(mockRefreshMigrationPlanSubsidy).not.toHaveBeenCalled();
        expect(mockPrepareNativeReview).not.toHaveBeenCalled();
        const alert = openFeeAlert(view);
        expect(alert.title).toBe('网络费估算已过期');
        expect(mockRefreshMigrationPlanQuotes).not.toHaveBeenCalled();
        await act(async () => alert.onConfirm?.());
        expect(mockRefreshMigrationPlanQuotes).toHaveBeenCalledTimes(1);
        expect(mockRefreshMigrationPlanQuotes).toHaveBeenCalledWith(
          expect.objectContaining({
            itemIds: ['usdt', 'usdc'],
            showProgress: true,
          }),
        );
        expect(
          view.queryByTestId('keyless-pre-transfer-refresh-quotes-btn'),
        ).toBeNull();
        expect(view.getByTestId('migration-count')).toHaveTextContent('2/3');
        expect(mockExecuteMigration).not.toHaveBeenCalled();
      });

      it('keeps an expired native review and its checks unchanged until manual confirmation', async () => {
        const review: IMigrationNativeReview = {
          id: 'native-review',
          required: ['external', 'networkFee'],
          send: [buildEstimatedPlan().items[2]],
          omitted: [],
          failed: [],
          blocked: [],
          feeEstimatedAt: Date.now(),
        };
        const refresh = jest.fn(async () => ({
          ...review,
          id: 'refreshed',
          feeEstimatedAt: Date.now(),
        }));
        const approve = jest.fn();
        const view = render(
          <NativeApproval
            review={review}
            copy={getTransferCopy('zh-CN')}
            onBack={jest.fn()}
            onApprove={approve}
            onRefreshReview={refresh}
          />,
        );
        fireEvent.press(view.getByTestId('migration-native-external'));
        expect(view.queryByTestId('migration-native-refresh-btn')).toBeNull();
        resumeAfterExpiry();
        expect(refresh).not.toHaveBeenCalled();
        const icon = within(view.getByTestId('dialog-footer')).getByTestId(
          'migration-native-refresh-btn',
        );
        expect(icon).toHaveProp('accessibilityLabel', '网络费估算已过期');
        fireEvent.press(icon);
        expect(refresh).not.toHaveBeenCalled();
        const alert = mockDialogShow.mock.calls.at(-1)?.[0] as {
          onConfirm: () => void;
        };
        await act(async () => alert.onConfirm());
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(view.queryByTestId('migration-native-refresh-btn')).toBeNull();
        expect(view.getAllByTestId('migration-native-check')[0]).toHaveProp(
          'value',
          true,
        );
        expect(view.getByTestId('migration-native-confirm')).toHaveProp(
          'disabled',
          true,
        );
        expect(approve).not.toHaveBeenCalled();
      });
    });

    it('rechecks just the low native coin on explicit retry after returning from a deposit', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
      const plan = buildEstimatedPlan({ feeEstimatedAt: Date.now() - 100_000 });
      const native = plan.items[2];
      native.balanceParsed = '0.0001';
      native.status = EKeylessMigrationItemStatus.NativeGasReserved;
      native.nativeSkipReason = 'nativeBalanceBelowFee';
      plan.chains[0].nativeBalance = '0.0001';
      mockState.routeParams = { planId: plan.planId };
      mockGetMigrationPlan.mockResolvedValueOnce(plan);
      const view = render(<KeylessMigrationPreTransferPage />);
      await view.findByTestId('migration-count');
      fireEvent(view.getByTestId('migration-check-eth'), 'change', true);
      expect(mockDialogShow.mock.calls.at(-1)?.[0].onConfirmText).toBe(
        '重新估算',
      );
      refocusFeePage(view);
      mockRefreshMigrationPlanAfterGasTopUp.mockResolvedValueOnce(
        buildEstimatedPlan(),
      );
      await confirmTopUpDialog();
      await waitFor(() =>
        expect(mockRefreshMigrationPlanAfterGasTopUp).toHaveBeenCalledWith(
          expect.objectContaining({ itemIds: ['eth'] }),
        ),
      );
      expect(view.getByTestId('migration-check-eth')).toHaveProp('value', true);
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it('only refreshes a partial deposit after the user requests a balance check', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
      const plan = buildEstimatedPlan({ feeEstimatedAt: Date.now() - 100_000 });
      plan.chains[0].nativeBalance = '0.0001';
      mockState.routeParams = { planId: plan.planId };
      mockGetMigrationPlan.mockResolvedValueOnce(plan);
      const view = render(<KeylessMigrationPreTransferPage />);
      await view.findByTestId('migration-count');
      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      const review = render(
        mockDialogShow.mock.calls.at(-1)?.[0].renderContent,
      );
      fireEvent.press(review.getByTestId('migration-fund-usdt'));
      await confirmTopUpDialog(mockDialogConfirm);
      refocusFeePage(view);
      mockRefreshMigrationPlanAfterGasTopUp.mockResolvedValueOnce({
        ...plan,
        feeEstimatedAt: Date.now(),
        chains: [{ ...plan.chains[0], nativeBalance: '0.00016' }],
      });
      await confirmTopUpDialog();
      await waitFor(() =>
        expect(mockRefreshMigrationPlanAfterGasTopUp).toHaveBeenCalledWith(
          expect.objectContaining({ itemIds: ['usdt', 'usdc'] }),
        ),
      );
      const result = render(
        mockDialogShow.mock.calls.at(-1)?.[0].renderContent,
      );
      expect(result.getByTestId('migration-funding-deficit')).toHaveTextContent(
        '还差 0.00004 ETH',
      );
      expect(view.getByTestId('migration-count')).toHaveTextContent('3/3');
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it('renders full-sponsorship zero-fee rule without opening an extra review dialog and forwards 0 approvedFeeCaps', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
      const plan = buildEstimatedPlan();
      const sponsoredItems = plan.items
        .filter((row) => !row.isNative)
        .map((row) => ({
          ...row,
          payer: 'gasAccount' as const,
          approvedMaxFeeNative: '0',
          approvedMaxFeeFiat: '0',
        }));
      plan.items = sponsoredItems;
      plan.chains[0].items = sponsoredItems;
      mockState.routeParams = { planId: plan.planId };
      mockGetMigrationPlan.mockResolvedValueOnce(plan);

      const view = render(<KeylessMigrationPreTransferPage />);
      await view.findByTestId('migration-count');
      expect(view.getByTestId('migration-totals')).toHaveTextContent(
        /网络费 \$0\.00（补贴）/,
      );

      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockExecuteMigration).toHaveBeenCalledWith(
        expect.objectContaining({
          planId: plan.planId,
          selectedItemIds: ['usdt', 'usdc'],
          approvedFeeCaps: {
            usdt: { maxFeeNative: '0', sponsored: true },
            usdc: { maxFeeNative: '0', sponsored: true },
          },
        }),
      );
    });

    function startNativeRefresh(approvedGrossBalance?: string) {
      const [token, , native] = buildEstimatedPlan().items;
      const coin = {
        ...native,
        isNetAmount: true,
        balanceParsed: '0.4999',
        approvedGrossBalance,
      };
      const original: IMigrationNativeReview = {
        id: 'original',
        required: ['omitted', 'external', 'networkFee'],
        send: [coin],
        omitted: [token],
        failed: [],
        blocked: [],
        feeEstimatedAt: Date.now() - 95_000,
      };
      const approve = jest.fn();
      const refresh = Promise.withResolvers<IMigrationNativeReview>();
      const dialog = render(
        <NativeApproval
          review={original}
          copy={getTransferCopy('zh-CN')}
          onBack={jest.fn()}
          onRefreshReview={() => refresh.promise}
          onApprove={approve}
        />,
      );
      const confirm = () => dialog.getByTestId('migration-native-confirm');
      for (const key of original.required) {
        fireEvent.press(dialog.getByTestId(`migration-native-${key}`));
      }
      const pendingPress = confirm().props.onPress as (dialog: {
        preventClose: () => void;
      }) => void;
      fireEvent.press(dialog.getByTestId('migration-native-refresh-btn'));
      const refreshDialog = mockDialogShow.mock.calls.at(-1)?.[0] as {
        onConfirm: () => void;
      };
      const preventClose = jest.fn();
      act(() => {
        refreshDialog.onConfirm();
        // A queued press can arrive before React renders the disabled button.
        pendingPress({ preventClose });
      });
      expect(preventClose).toHaveBeenCalledTimes(1);
      expect(confirm()).toHaveProp('disabled', true);
      return { approve, confirm, dialog, original, refresh };
    }

    it('requires a fresh acknowledgement if a different token would be left behind after a native quote refresh', async () => {
      const { approve, confirm, dialog, original, refresh } =
        startNativeRefresh();
      const updated = {
        ...original,
        id: 'updated',
        omitted: [{ ...original.omitted[0], id: 'other', symbol: 'USDC' }],
        feeEstimatedAt: Date.now(),
      };
      await act(async () => refresh.resolve(updated));
      expect(approve).not.toHaveBeenCalled();
      expect(confirm()).toHaveProp('disabled', true);
      fireEvent.press(dialog.getByTestId('migration-native-omitted'));
      expect(confirm()).toHaveProp('disabled', false);
      await act(async () => {
        fireEvent.press(confirm());
      });
      expect(approve).toHaveBeenCalledWith(
        expect.arrayContaining(original.required),
        updated,
      );
    });

    const lowerFee = {
      balanceParsed: '0.49995',
      estimatedFeeNative: '0.00005',
    };
    it.each([
      ['0.5', { ...lowerFee, approvedGrossBalance: '0.5' }, false],
      [undefined, lowerFee, false],
      [undefined, { isNetAmount: false, balanceParsed: '0.5' }, false],
      ['0.5', { approvedGrossBalance: '0.55', balanceParsed: '0.5499' }, true],
      ['0.5', { approvedGrossBalance: '0.500000000000000001' }, true],
      [undefined, { balanceParsed: '0.5499' }, true],
      ['Infinity', { approvedGrossBalance: '0.5' }, true],
      ['0.5', { approvedGrossBalance: 'NaN' }, true],
    ] as const)(
      'NativeApproval requires a fresh click for approvedGrossBalance %s refreshed with %j (notice %s)',
      async (before, changes, changed) => {
        const { approve, confirm, dialog, original, refresh } =
          startNativeRefresh(before);
        const updated = {
          ...original,
          id: 'updated',
          feeEstimatedAt: Date.now(),
          send: [{ ...original.send[0], ...changes }],
        };
        await act(async () => refresh.resolve(updated));
        expect(approve).not.toHaveBeenCalled();
        expect(!!dialog.queryByTestId('migration-native-changed-banner')).toBe(
          changed,
        );
        expect(confirm()).toHaveProp('disabled', false);
        fireEvent.press(confirm());
        expect(approve).toHaveBeenCalledWith(original.required, updated);
      },
    );

    it('replaces approval with the blocked explanation if every source becomes unavailable on refresh', async () => {
      const { dialog, original, refresh } = startNativeRefresh();
      await act(async () =>
        refresh.resolve({
          ...original,
          send: [],
          blocked: [
            {
              ...original.send[0],
              nativeSkipReason: 'nativeBalanceUnavailable',
            },
          ],
        }),
      );
      expect(
        dialog.getByText(/暂时无法转出主币.*暂时无法核实主币余额/),
      ).toBeTruthy();
      expect(dialog.queryByTestId('migration-native-confirm')).toBeNull();
    });

    it('NativeApproval keeps retry available without authorizing the old quote if refresh fails', async () => {
      const { approve, confirm, dialog, refresh } = startNativeRefresh();
      await act(async () => refresh.reject(new Error('Quote unavailable')));
      fireEvent.press(confirm());
      expect(approve).not.toHaveBeenCalled();
      expect(confirm()).toHaveProp('disabled', true);
      expect(dialog.getByTestId('migration-native-refresh-btn')).toHaveProp(
        'disabled',
        false,
      );
    });

    it.each(['close', 'unmount', 'blur', 'parent GO_BACK'])(
      'interrupts pending native preparation on Step 7 %s and never opens a late approval',
      async (action) => {
        jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
        const plan = buildEstimatedPlan();
        plan.items = plan.items.filter((row) => row.isNative);
        plan.chains[0].items = plan.items;
        mockState.routeParams = { planId: plan.planId };
        mockGetMigrationPlan.mockResolvedValueOnce(plan);
        const gate = Promise.withResolvers<IMigrationNativeReview>();
        mockPrepareNativeReview.mockReturnValueOnce(gate.promise);
        const view = render(<KeylessMigrationPreTransferPage />);
        fireEvent.press(
          await view.findByTestId('keyless-pre-transfer-confirm-btn'),
        );
        await waitFor(() =>
          expect(mockPrepareNativeReview).toHaveBeenCalledTimes(1),
        );
        if (action === 'close')
          fireEvent.press(
            view.getByTestId('keyless-migration-header-close-btn'),
          );
        else if (action === 'parent GO_BACK') {
          act(() =>
            mockPreventRemoveState.callback?.({
              data: {
                action: { type: 'GO_BACK', target: 'parent-modal-stack' },
              },
            }),
          );
          expect(mockDialogShow.mock.calls[0][0].title).toBe(
            '确认退出资产转移？',
          );
          expect(mockPauseMigration.mock.invocationCallOrder[0]).toBeLessThan(
            mockDialogShow.mock.invocationCallOrder[0],
          );
        } else if (action === 'blur') {
          mockState.focused = false;
          view.rerender(<KeylessMigrationPreTransferPage />);
        } else view.unmount();
        expect(mockPauseMigration).toHaveBeenCalledWith({
          planId: plan.planId,
          reviewRequestId: expect.any(String),
        });
        const previousDialogs = mockDialogShow.mock.calls.length;
        await act(async () =>
          gate.resolve({
            id: 'late-native-review',
            send: plan.items,
            blocked: [],
            omitted: [],
            failed: [],
            required: ['external', 'networkFee'],
          }),
        );
        expect(mockDialogShow).toHaveBeenCalledTimes(previousDialogs);
        expect(mockExecuteMigration).not.toHaveBeenCalled();
        if (action === 'parent GO_BACK')
          act(mockDialogShow.mock.calls[0][0].onClose as () => void);
      },
    );

    async function startStep7NativeRefresh() {
      const plan = buildEstimatedPlan();
      const coin = plan.items[2];
      const prior = { ...coin, id: 'prior', sourceAddress: '0xPrior' };
      plan.items = [prior, coin];
      plan.chains[0].items = plan.items;
      mockState.routeParams = { planId: plan.planId };
      mockGetMigrationPlan.mockResolvedValueOnce(plan);
      const stale: IMigrationNativeReview = {
        id: 'initial',
        send: [coin],
        blocked: [],
        failed: [],
        omitted: [],
        required: ['external', 'networkFee'],
        feeEstimatedAt: Date.now() - 95_000,
        reconciled: [
          { ...prior, status: EKeylessMigrationItemStatus.Succeeded },
        ],
      };
      const gate = Promise.withResolvers<IMigrationNativeReview>();
      mockPrepareNativeReview
        .mockResolvedValueOnce(stale)
        .mockReturnValueOnce(gate.promise);
      const view = render(<KeylessMigrationPreTransferPage />);
      fireEvent.press(
        await view.findByTestId('keyless-pre-transfer-confirm-btn'),
      );
      await waitFor(() =>
        expect(mockPrepareNativeReview).toHaveBeenCalledTimes(1),
      );
      const dialog = mockDialogShow.mock.calls.at(-1)?.[0] as {
        renderContent: ReactElement;
        onCloseStart: () => void;
      };
      const content = render(dialog.renderContent);
      fireEvent.press(content.getByTestId('migration-native-refresh-btn'));
      act(
        (mockDialogShow.mock.calls.at(-1)?.[0] as { onConfirm: () => void })
          .onConfirm,
      );
      return { plan, prior, coin, gate, stale, dialog, content };
    }

    it('refreshes only unsettled native coins after Step 7 reconciles a previous transfer', async () => {
      const { prior, coin, gate, stale, content } =
        await startStep7NativeRefresh();
      expect(mockPrepareNativeReview.mock.calls).toMatchObject([
        [{ selectedItemIds: [prior.id, coin.id] }],
        [{ selectedItemIds: [coin.id] }],
      ]);
      await act(async () =>
        gate.resolve({
          ...stale,
          id: 'empty',
          send: [],
          blocked: [{ ...coin, nativeSkipReason: 'nativeBalanceBelowFee' }],
        }),
      );
      expect(
        content.getByText(/暂时无法转出主币.*扣除网络费后没有可转出的余额/),
      ).toBeTruthy();
      expect(content.queryByTestId('migration-native-confirm')).toBeNull();
    });

    it('interrupts the current manual refresh when the Step 7 native dialog starts closing', async () => {
      const { plan, stale, gate, dialog } = await startStep7NativeRefresh();
      const refresh = mockPrepareNativeReview.mock.calls[1][0] as {
        reviewRequestId: string;
      };
      expect(refresh.reviewRequestId).toEqual(expect.any(String));
      act(dialog.onCloseStart);
      expect(mockPauseMigration).toHaveBeenCalledWith({
        planId: plan.planId,
        reviewRequestId: refresh.reviewRequestId,
      });
      await act(async () => gate.resolve({ ...stale, id: 'late' }));
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it.each([
      {
        fee: '0.0003',
        cap: '0.000375',
        originalFee: '0.0001',
        originalCap: '0.000125',
        feeFiat: '0.40',
        capFiat: '0.50',
      },
      {
        fee: '0.00120',
        cap: '0.00150',
        originalFee: '0.001',
        originalCap: '0.00125',
        feeFiat: '1.00',
        capFiat: '1.25',
      },
    ])(
      'requires fresh approval when a pending refresh raises the native cap from $originalCap to $cap, even for a quote of $fee',
      async ({ fee, cap, originalFee, originalCap, feeFiat, capFiat }) => {
        jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
        const plan = buildEstimatedPlan();
        const nativeOnly = plan.items.filter((row) => row.isNative);
        plan.items = nativeOnly;
        plan.chains[0].items = nativeOnly;
        mockState.routeParams = { planId: plan.planId };
        mockGetMigrationPlan.mockResolvedValueOnce(plan);

        const initialNative = {
          ...nativeOnly[0],
          isNetAmount: true,
          balanceParsed: '0.4999',
          approvedGrossBalance: '0.5',
          fiatValue: '1499.60',
          estimatedFeeNative: originalFee,
          estimatedFeeFiat: feeFiat,
          approvedMaxFeeNative: originalCap,
          approvedMaxFeeFiat: capFiat,
        };
        mockPrepareNativeReview.mockResolvedValueOnce({
          id: 'review-1',
          required: ['external', 'networkFee'],
          omitted: [],
          failed: [],
          send: [initialNative],
          blocked: [],
          feeEstimatedAt: Date.now() - 95_000,
        });

        const view = render(<KeylessMigrationPreTransferPage />);
        const confirmBtn = await view.findByTestId(
          'keyless-pre-transfer-confirm-btn',
        );
        fireEvent.press(confirmBtn);
        await waitFor(() => {
          expect(mockPrepareNativeReview).toHaveBeenCalledTimes(1);
        });

        const dialogProps = mockDialogShow.mock.calls.at(-1)?.[0] as {
          title: string;
          renderContent: ReactElement;
        };
        expect(dialogProps.title).toBe('转出主币前确认');
        const nativeDialog = render(dialogProps.renderContent);
        expect(
          nativeDialog.getByText(`费用 ≈ $${feeFiat}（最高 $${capFiat}）`, {
            exact: false,
          }),
        ).toBeTruthy();
        expect(
          nativeDialog.getByText(
            /签名前若网络费下降，将按更低实际费用扣除并全额转出剩余主币/,
          ),
        ).toBeTruthy();
        expect(
          nativeDialog.queryByTestId('migration-native-stale-bar'),
        ).toBeNull();
        const refreshIcon = within(
          nativeDialog.getByTestId('dialog-footer'),
        ).getByTestId('migration-native-refresh-btn');
        expect(refreshIcon).toHaveProp(
          'accessibilityLabel',
          '网络费估算已过期',
        );
        fireEvent.press(refreshIcon);
        const alert = mockDialogShow.mock.calls.at(-1)?.[0];
        expect(alert).toMatchObject({
          title: '网络费估算已过期',
          description: expect.stringMatching(/已选 1 项/),
          showCancelButton: true,
          onConfirmText: '重新估算',
        });
        expect(mockPrepareNativeReview).toHaveBeenCalledTimes(1);
        expect(mockExecuteMigration).not.toHaveBeenCalled();

        fireEvent.press(nativeDialog.getByTestId('migration-native-external'));
        fireEvent.press(
          nativeDialog.getByTestId('migration-native-networkFee'),
        );

        // The refreshed fee itself can still be below the original cap.
        const pendingRefresh = Promise.withResolvers<IMigrationNativeReview>();
        mockPrepareNativeReview.mockReturnValueOnce(pendingRefresh.promise);
        fireEvent.press(refreshIcon);
        const refreshDialog = mockDialogShow.mock.calls.at(-1)?.[0] as {
          onConfirm: () => void;
        };
        act(refreshDialog.onConfirm);
        expect(mockPrepareNativeReview).toHaveBeenCalledTimes(2);
        expect(
          nativeDialog.queryByTestId('migration-native-stale-bar'),
        ).toBeNull();
        expect(
          nativeDialog.getByTestId('migration-native-refresh-btn'),
        ).toHaveProp('loading', true);
        expect(nativeDialog.getByTestId('migration-native-confirm')).toHaveProp(
          'disabled',
          true,
        );

        await act(async () => {
          pendingRefresh.resolve({
            id: 'review-2',
            required: ['external', 'networkFee'],
            omitted: [],
            failed: [],
            send: [
              {
                ...initialNative,
                estimatedFeeNative: fee,
                estimatedFeeFiat: '1.20',
                approvedMaxFeeNative: cap,
                approvedMaxFeeFiat: '1.50',
              },
            ],
            blocked: [],
            feeEstimatedAt: Date.now(),
          });
        });

        expect(mockExecuteMigration).not.toHaveBeenCalled();
        expect(
          nativeDialog.queryByTestId('migration-native-refresh-btn'),
        ).toBeNull();
        expect(
          nativeDialog.getByTestId('migration-native-changed-banner'),
        ).toBeTruthy();
        expect(
          nativeDialog.getByText(/费用 ≈ \$1\.20（最高 \$1\.50）/),
        ).toBeTruthy();

        // Re-confirming after reviewing the updated quote submits with latest reviewId and approvedFeeCaps.
        await act(async () => {
          fireEvent.press(nativeDialog.getByTestId('migration-native-confirm'));
        });
        expect(mockExecuteMigration).toHaveBeenCalledWith(
          expect.objectContaining({
            includeNativeGasSweep: true,
            selectedItemIds: ['eth'],
            approvedFeeCaps: {
              eth: { maxFeeNative: cap, sponsored: false },
            },
            nativeConfirmation: {
              reviewId: 'review-2',
              checks: ['external', 'networkFee'],
            },
          }),
        );
      },
    );

    function openFeeAlert(view: ReturnType<typeof render>) {
      fireEvent.press(
        within(view.getByTestId('page-footer')).getByTestId(
          'keyless-pre-transfer-refresh-quotes-btn',
        ),
      );
      return mockDialogShow.mock.calls.at(-1)?.[0] as {
        title: string;
        description: string;
        onConfirm?: () => void;
        onClose?: () => void;
      };
    }

    it('allows transfer with expired display fees without refreshing or widening the approved caps', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
      const plan = buildEstimatedPlan({ feeEstimatedAt: Date.now() - 100_000 });
      mockState.routeParams = { planId: plan.planId };
      mockGetMigrationPlan.mockResolvedValueOnce(plan);
      const view = render(<KeylessMigrationPreTransferPage />);
      await view.findByTestId('keyless-pre-transfer-refresh-quotes-btn');
      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      await confirmTransferReview();
      expect(mockRefreshMigrationPlanQuotes).not.toHaveBeenCalled();
      expect(mockEstimateMigrationPlanFees).not.toHaveBeenCalled();
      expect(mockExecuteMigration).toHaveBeenCalledWith(
        expect.objectContaining({
          selectedItemIds: ['usdt', 'usdc', 'eth'],
          approvedFeeCaps: expect.objectContaining({
            usdt: { maxFeeNative: '0.000125', sponsored: false },
            usdc: { maxFeeNative: '0.000125', sponsored: false },
          }),
        }),
      );
    });

    it('explains stale fees in the footer and shows live work for just the chosen rows', async () => {
      const plan = buildEstimatedPlan({ feeEstimatedAt: Date.now() - 100_000 });
      mockState.routeParams = { planId: plan.planId };
      mockGetMigrationPlan.mockResolvedValueOnce(plan);
      const view = render(<KeylessMigrationPreTransferPage />);
      fireEvent(
        await view.findByTestId('migration-check-eth'),
        'change',
        false,
      );
      expect(view.queryByTestId('keyless-pre-transfer-stale-bar')).toBeNull();
      fireEvent(view.getByTestId('migration-filter'), 'change', 'unselected');
      expect(view.queryByTestId('migration-state-usdc')).toBeNull();
      const alert = openFeeAlert(view);
      expect(alert.description).toMatch(/已选.*2 项/);
      expect(mockRefreshMigrationPlanQuotes).not.toHaveBeenCalled();
      expect(
        view.getByTestId('keyless-pre-transfer-confirm-btn'),
      ).toBeEnabled();
      const refresh = Promise.withResolvers<IKeylessMigrationPlan>();
      mockRefreshMigrationPlanQuotes.mockReturnValueOnce(refresh.promise);
      act(() => alert.onConfirm?.());
      expect(mockRefreshMigrationPlanQuotes).toHaveBeenCalledWith(
        expect.objectContaining({
          planId: plan.planId,
          itemIds: ['usdt', 'usdc'],
          showProgress: true,
        }),
      );
      const job = { planId: plan.planId, estimateId: 'user-refresh' };
      mockState.progress = {
        ...mockState.progress,
        ...job,
        phase: EKeylessMigrationPhase.Estimating,
        activeItemIds: ['usdc'],
        currentItemId: 'usdc',
        totalCount: 2,
        completedCount: 1,
        items: [plan.items[0]],
      };
      view.rerender(<KeylessMigrationPreTransferPage />);
      expect(
        view.getByTestId('keyless-pre-transfer-estimating'),
      ).toHaveTextContent(/1\/2.*USDC/);
      expect(view.getByTestId('migration-state-usdc')).toHaveTextContent(
        '预估网络费',
        { exact: false },
      );
      expect(view.getByTestId('migration-state-eth')).not.toHaveTextContent(
        '预估网络费',
        { exact: false },
      );
      expect(view.queryByTestId('preview-view-mode')).toBeNull();
      expect(view.queryByTestId('keyless-pre-transfer-confirm-btn')).toBeNull();
      fireEvent.press(view.getByTestId('migration-estimate-pause'));
      expect(mockControlEstimate).toHaveBeenCalledWith({
        ...job,
        action: 'pause',
      });
      fireEvent.press(view.getByTestId('migration-estimate-resume'));
      expect(mockControlEstimate).toHaveBeenCalledWith({
        ...job,
        action: 'resume',
      });
      await act(async () =>
        refresh.resolve({ ...plan, feeEstimatedAt: Date.now() }),
      );
      expect(
        view.queryByTestId('keyless-pre-transfer-refresh-quotes-btn'),
      ).toBeNull();
      expect(view.getByTestId('migration-count')).toHaveTextContent('2/3');
      expect(view.getByTestId('migration-filter')).toHaveProp(
        'value',
        'unselected',
      );
      expect(view.queryByTestId('migration-state-usdc')).toBeNull();
      expect(view.getByTestId('migration-check-eth')).toHaveProp(
        'value',
        false,
      );
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it('offers a refresh of all eligible assets with nothing selected and preserves the list on failure', async () => {
      const plan = buildEstimatedPlan({ feeEstimatedAt: Date.now() - 100_000 });
      for (const item of plan.items)
        item.targetAddress = plan.chains[0].targetAddress;
      mockState.routeParams = { planId: plan.planId };
      mockGetMigrationPlan.mockResolvedValueOnce(plan);
      const view = render(<KeylessMigrationPreTransferPage />);
      fireEvent(
        await view.findByTestId('preview-selection-checkbox'),
        'change',
        false,
      );
      expect(view.getByTestId('migration-count')).toHaveTextContent('0/3');
      const alert = openFeeAlert(view);
      expect(alert.description).toMatch(/全部.*3 项/);
      mockRefreshMigrationPlanQuotes.mockRejectedValueOnce(
        new Error('offline'),
      );
      await act(async () => {
        alert.onConfirm?.();
      });
      expect(mockRefreshMigrationPlanQuotes).toHaveBeenCalledWith(
        expect.objectContaining({
          itemIds: ['usdt', 'usdc', 'eth'],
          showProgress: true,
        }),
      );
      expect(Toast.error).toHaveBeenCalledWith(
        expect.objectContaining({ title: '估算失败' }),
      );
      expect(view.getByTestId('migration-count')).toHaveTextContent('0/3');
      expect(
        view.getByTestId('keyless-pre-transfer-refresh-quotes-btn'),
      ).toBeEnabled();
      expect(mockExecuteMigration).not.toHaveBeenCalled();
    });

    it('preserves manual exclusions and unchecks new risks only after a manual quote refresh', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
      const base = buildEstimatedPlan({
        feeEstimatedAt: Date.now() - 100_000,
      });
      const [usdt, usdc, eth] = base.items;
      const dai = {
        ...usdt,
        id: 'dai',
        symbol: 'DAI',
        tokenAddress: '0xdai',
      };
      const shib = {
        ...usdt,
        id: 'shib',
        symbol: 'SHIB',
        tokenAddress: '0xshib',
        fiatValue: '0.30',
        estimatedFeeFiat: '0.40',
      };
      const initialPlan: IKeylessMigrationPlan = {
        ...base,
        items: [
          {
            ...usdt,
            payer: 'gasAccount',
            approvedMaxFeeNative: '0',
            approvedMaxFeeFiat: '0',
          },
          usdc,
          dai,
          shib,
          eth,
        ],
      };
      initialPlan.chains[0].items = initialPlan.items;
      mockState.routeParams = { planId: initialPlan.planId };
      mockGetMigrationPlan.mockResolvedValueOnce(initialPlan);

      const view = render(<KeylessMigrationPreTransferPage />);
      await view.findByTestId('migration-count');

      // Explicitly toggle usdt off then back on (checked_normal), and manually uncheck dai (unchecked).
      fireEvent(view.getByTestId('migration-check-usdt'), 'change', false);
      fireEvent(view.getByTestId('migration-check-usdt'), 'change', true);
      fireEvent(view.getByTestId('migration-check-dai'), 'change', false);
      // Initial selection: usdt (true), usdc (true), eth (true); dai (manual false), shib (uneconomic false).
      expect(view.getByTestId('migration-count')).toHaveTextContent('3/5');
      expect(
        view.getByTestId('keyless-pre-transfer-refresh-quotes-btn'),
      ).toBeTruthy();

      // Confirm the refresh from the footer after expiry.
      // - usdt loses sponsorship -> must force-unselect & clear explicit checked_normal!
      // - usdc drops fee -> stays selected!
      // - dai drops fee -> manual opt-out must never re-select!
      // - shib drops fee below value ($0.10 < $0.30) -> must NOT silently auto-select, shows improved hint if no downgrade, or stays off!
      const refreshedPlan: IKeylessMigrationPlan = {
        ...initialPlan,
        feeEstimatedAt: Date.now(),
        items: [
          {
            ...usdt,
            payer: 'user',
            estimatedFeeNative: '0.0001',
            estimatedFeeFiat: '0.40',
            approvedMaxFeeNative: '0.000125',
            approvedMaxFeeFiat: '0.50',
          },
          {
            ...usdc,
            estimatedFeeNative: '0.00005',
            estimatedFeeFiat: '0.20',
            approvedMaxFeeNative: '0.000075',
            approvedMaxFeeFiat: '0.30',
          },
          {
            ...dai,
            estimatedFeeNative: '0.00005',
            estimatedFeeFiat: '0.20',
            approvedMaxFeeNative: '0.000075',
            approvedMaxFeeFiat: '0.30',
          },
          {
            ...shib,
            estimatedFeeNative: '0.00002',
            estimatedFeeFiat: '0.08',
            approvedMaxFeeNative: '0.000045',
            approvedMaxFeeFiat: '0.18',
          },
          eth,
        ],
      };
      refreshedPlan.chains[0].items = refreshedPlan.items;
      mockRefreshMigrationPlanQuotes.mockResolvedValueOnce(refreshedPlan);

      refocusFeePage(view);
      const refreshAlert = openFeeAlert(view);
      await act(async () => refreshAlert.onConfirm?.());
      expect(mockRefreshMigrationPlanQuotes).toHaveBeenCalledWith({
        planId: initialPlan.planId,
        itemIds: ['usdt', 'usdc', 'eth'],
        signOnly: false,
        showProgress: true,
      });

      expect(openFeeAlert(view).description).toMatch(
        /1 项资产因费用超限、补贴失效或余额不足已自动取消勾选/,
      );
      expect(view.getByTestId('migration-check-usdt')).toHaveProp(
        'value',
        false,
      );
      expect(view.getByTestId('migration-check-usdc')).toHaveProp(
        'value',
        true,
      );
      expect(view.getByTestId('migration-check-dai')).toHaveProp(
        'value',
        false,
      );
      expect(view.getByTestId('migration-check-shib')).toHaveProp(
        'value',
        false,
      );
      expect(mockRememberFeeChoices).toHaveBeenLastCalledWith({
        planId: initialPlan.planId,
        signOnly: false,
        ids: ['usdt'],
        checked: false,
      });

      // A fee reduction can inform the user without selecting the asset.
      view.unmount();

      const planForImprove: IKeylessMigrationPlan = {
        ...base,
        feeEstimatedAt: Date.now() - 100_000,
        items: [usdc, shib],
      };
      planForImprove.chains[0].items = planForImprove.items;
      mockGetMigrationPlan.mockResolvedValueOnce(planForImprove);
      mockRefreshMigrationPlanQuotes.mockResolvedValueOnce({
        ...planForImprove,
        feeEstimatedAt: Date.now(),
        items: [
          usdc,
          {
            ...shib,
            estimatedFeeNative: '0.00002',
            estimatedFeeFiat: '0.08',
            approvedMaxFeeNative: '0.000045',
            approvedMaxFeeFiat: '0.18',
          },
        ],
      });
      const view2 = render(<KeylessMigrationPreTransferPage />);
      await view2.findByTestId('keyless-pre-transfer-refresh-quotes-btn');
      const refresh = openFeeAlert(view2);
      await act(async () => {
        refresh.onConfirm?.();
      });
      expect(openFeeAlert(view2).description).toMatch(/1 项未选资产现已划算/);
      expect(view2.getByTestId('migration-check-shib')).toHaveProp(
        'value',
        false,
      );
      // User can still manually check shib after seeing the hint.
      fireEvent(view2.getByTestId('migration-check-shib'), 'change', true);
      expect(view2.getByTestId('migration-check-shib')).toHaveProp(
        'value',
        true,
      );
    });

    it('requires a fresh transfer click after a manual refresh and uses only the updated fee caps', async () => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);
      const plan = buildEstimatedPlan({
        feeEstimatedAt: Date.now() - 100_000,
      });
      mockState.routeParams = { planId: plan.planId };
      mockGetMigrationPlan.mockResolvedValueOnce(plan);

      const view = render(<KeylessMigrationPreTransferPage />);
      await view.findByTestId('keyless-pre-transfer-refresh-quotes-btn');
      const refreshFromFooter = () => {
        const alert = openFeeAlert(view);
        act(() => alert.onConfirm?.());
        expect(
          view.queryByTestId('keyless-pre-transfer-confirm-btn'),
        ).toBeNull();
        expect(mockExecuteMigration).not.toHaveBeenCalled();
      };

      // Case 1: In-flight refresh spikes usdt above original approvedMaxFeeNative (0.000125 -> 0.0005) -> confirm must abort.
      const spikeRefresh = Promise.withResolvers<IKeylessMigrationPlan>();
      mockRefreshMigrationPlanQuotes.mockReturnValueOnce(spikeRefresh.promise);
      refreshFromFooter();

      const spikedPlan: IKeylessMigrationPlan = {
        ...plan,
        feeEstimatedAt: Date.now() - 100_000,
        items: plan.items.map((row) =>
          row.id === 'usdt'
            ? {
                ...row,
                estimatedFeeNative: '0.0005',
                estimatedFeeFiat: '2.00',
                approvedMaxFeeNative: '0.000625',
                approvedMaxFeeFiat: '2.50',
              }
            : row,
        ),
      };
      spikedPlan.chains[0].items = spikedPlan.items;
      await act(async () => {
        spikeRefresh.resolve(spikedPlan);
      });
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      expect(
        view.getByTestId('keyless-pre-transfer-refresh-quotes-btn'),
      ).toBeTruthy();
      expect(view.getByTestId('migration-check-usdt')).toHaveProp(
        'value',
        false,
      );

      // A safe fee reduction still requires the user to initiate the transfer.
      const safeRefresh = Promise.withResolvers<IKeylessMigrationPlan>();
      mockRefreshMigrationPlanQuotes.mockReturnValueOnce(safeRefresh.promise);
      refreshFromFooter();

      const loweredPlan: IKeylessMigrationPlan = {
        ...spikedPlan,
        feeEstimatedAt: Date.now(),
        items: spikedPlan.items.map((row) =>
          row.id === 'usdc'
            ? {
                ...row,
                estimatedFeeNative: '0.00005',
                estimatedFeeFiat: '0.20',
                approvedMaxFeeNative: '0.000075',
                approvedMaxFeeFiat: '0.30',
              }
            : row,
        ),
      };
      loweredPlan.chains[0].items = loweredPlan.items;
      await act(async () => {
        safeRefresh.resolve(loweredPlan);
      });
      expect(mockDialogShow).toHaveBeenCalledTimes(2);
      expect(mockExecuteMigration).not.toHaveBeenCalled();
      fireEvent.press(
        getFooterAction(view, 'keyless-pre-transfer-confirm-btn'),
      );
      await confirmTransferReview();
      expect(mockExecuteMigration).toHaveBeenCalledWith(
        expect.objectContaining({
          selectedItemIds: ['usdc', 'eth'],
          approvedFeeCaps: expect.objectContaining({
            usdc: { maxFeeNative: '0.000075', sponsored: false },
          }),
        }),
      );
    });

    it('renders inline short failure tags, auto-selects only higher/quote/subsidy failures, and inlines held native coin errors inside the top held card', () => {
      const [token, native] = createPreviewPlan().chains[0].items;
      const mkFailed = (
        id: string,
        failureReason: NonNullable<typeof token.failureReason>,
      ) => ({
        ...token,
        id,
        symbol: id.toUpperCase(),
        status: EKeylessMigrationItemStatus.Failed,
        failureReason,
      });
      const failedNative = {
        ...native,
        status: EKeylessMigrationItemStatus.Failed,
        failureReason: 'higher' as const,
      };
      const resultProgress = {
        ...mockState.progress,
        planId: 'result-tags',
        phase: EKeylessMigrationPhase.Completed,
        signOnly: false,
        items: [
          mkFailed('f-higher', 'higher'),
          mkFailed('f-subsidy', 'subsidy'),
          mkFailed('f-quote', 'quote'),
          mkFailed('f-uneconomic', 'uneconomic'),
          mkFailed('f-balance', 'balance'),
        ],
        retainedNative: [failedNative],
      };
      mockState.progress = resultProgress;
      mockState.routeParams = {
        planId: 'result-tags',
        signOnly: false,
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
      };

      const view = render(<KeylessMigrationProgressPage />);
      expect(view.getByTestId('migration-state-f-higher')).toHaveTextContent(
        '费用超上限',
      );
      expect(view.getByTestId('migration-state-f-subsidy')).toHaveTextContent(
        '补贴已失效',
      );
      expect(view.getByTestId('migration-state-f-quote')).toHaveTextContent(
        '获取费用失败',
      );
      expect(
        view.getByTestId('migration-state-f-uneconomic'),
      ).toHaveTextContent('费用 ≥ 到账价值');
      expect(view.getByTestId('migration-state-f-balance')).toHaveTextContent(
        '网络费不足',
      );

      // Auto-selects recoverable quote/fee-change failures (3/5), leaves uneconomic & balance unchecked.
      expect(view.getByTestId('migration-count')).toHaveTextContent('3/5');
      expect(view.getByTestId('migration-check-f-higher')).toHaveProp(
        'value',
        true,
      );
      expect(view.getByTestId('migration-check-f-subsidy')).toHaveProp(
        'value',
        true,
      );
      expect(view.getByTestId('migration-check-f-quote')).toHaveProp(
        'value',
        true,
      );
      expect(view.getByTestId('migration-check-f-uneconomic')).toHaveProp(
        'value',
        false,
      );
      expect(view.getByTestId('migration-check-f-balance')).toHaveProp(
        'value',
        false,
      );

      // Held native coin failure is rendered directly inside the top migration-held card.
      const heldCard = view.getByTestId('migration-held');
      expect(
        within(heldCard).getByTestId(`migration-held-error-${native.id}`),
      ).toHaveTextContent('ETH · 网络费超出已授权上限，请重新估算。');
      expect(view.queryByTestId('migration-back-to-assets')).toBeNull();
      expect(view.getByTestId('migration-native-review')).toHaveTextContent(
        '重新检查并转出主币',
      );
    });

    it.each([
      [
        'zh-CN',
        {
          sponsored: '网络费 $0.00（补贴）',
          priced: '网络费 ≈ $1.20（最高 $1.50）',
          mixed: '网络费 ≈ $0.40+（最高 $0.50+）',
          unpricedOnly: '网络费待定（上限 +25%）',
          unpricedSuffix: '+1 项无报价',
          back: '查看全部资产',
        },
      ],
      [
        'en-US',
        {
          sponsored: 'Fee $0.00 (Sponsored)',
          priced: 'Fee ≈ $1.20 (max $1.50)',
          mixed: 'Fee ≈ $0.40+ (max $0.50+)',
          unpricedOnly: 'Fee unpriced (max +25%)',
          unpricedSuffix: '+1 unpriced',
          back: 'Review all assets',
        },
      ],
    ] as const)(
      'renders compact desktop-safe footer copy and gallery footer scenarios in %s',
      async (locale, expected) => {
        mockState.locale = locale;
        jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', false);

        // 1. All-priced self-pay + unpriced asset suffix (manually check unpriced usdt)
        const basePlan = buildEstimatedPlan();
        basePlan.items[0].fiatValue = '0';
        basePlan.chains[0].items = basePlan.items;
        mockState.routeParams = { planId: basePlan.planId };
        mockGetMigrationPlan.mockResolvedValueOnce(basePlan);
        const pricedView = render(<KeylessMigrationPreTransferPage />);
        await pricedView.findByTestId('migration-count');
        fireEvent(
          pricedView.getByTestId('migration-check-usdt'),
          'change',
          true,
        );
        const pricedTotals = within(pricedView.getByTestId('migration-totals'));
        expect(pricedTotals.getByText(expected.unpricedSuffix)).toBeTruthy();
        expect(pricedTotals.getByText(expected.priced)).toBeTruthy();
        pricedView.unmount();

        // 2. Sponsored-only
        const sponsoredPlan = buildEstimatedPlan();
        const sponsoredItems = sponsoredPlan.items
          .filter((row) => !row.isNative)
          .map((row) => ({
            ...row,
            payer: 'gasAccount' as const,
            approvedMaxFeeNative: '0',
            approvedMaxFeeFiat: '0',
          }));
        sponsoredPlan.items = sponsoredItems;
        sponsoredPlan.chains[0].items = sponsoredItems;
        mockGetMigrationPlan.mockResolvedValueOnce(sponsoredPlan);
        const sponsoredView = render(<KeylessMigrationPreTransferPage />);
        await sponsoredView.findByTestId('migration-count');
        expect(
          within(sponsoredView.getByTestId('migration-totals')).getByText(
            expected.sponsored,
          ),
        ).toBeTruthy();
        sponsoredView.unmount();

        // 3. Mixed priced + unpriced fee & unpriced-only fee
        const unpricedFeePlan = buildEstimatedPlan();
        unpricedFeePlan.items = unpricedFeePlan.items
          .filter((row) => !row.isNative)
          .map((row, idx) =>
            idx === 0
              ? {
                  ...row,
                  estimatedFeeFiat: undefined,
                  approvedMaxFeeFiat: undefined,
                }
              : row,
          );
        unpricedFeePlan.chains[0].items = unpricedFeePlan.items;
        mockGetMigrationPlan.mockResolvedValueOnce(unpricedFeePlan);
        const mixedView = render(<KeylessMigrationPreTransferPage />);
        await mixedView.findByTestId('migration-count');
        // Manually select the unpriced-fee token (usdt) alongside priced token (usdc)
        fireEvent(
          mixedView.getByTestId('migration-check-usdt'),
          'change',
          true,
        );
        expect(
          within(mixedView.getByTestId('migration-totals')).getByText(
            expected.mixed,
          ),
        ).toBeTruthy();
        // Uncheck priced token (usdc) -> leaves only unpriced-fee token (usdt)
        fireEvent(
          mixedView.getByTestId('migration-check-usdc'),
          'change',
          false,
        );
        expect(
          within(mixedView.getByTestId('migration-totals')).getByText(
            expected.unpricedOnly,
          ),
        ).toBeTruthy();
        mixedView.unmount();

        // 4. Return destination stays explicit in the result footer.
        const compactProgress = {
          ...mockState.progress,
          planId: 'compact-result',
          phase: EKeylessMigrationPhase.Completed,
          signOnly: false,
          items: basePlan.items.map((row) => ({
            ...row,
            status: EKeylessMigrationItemStatus.Succeeded,
          })),
        };
        mockState.progress = compactProgress;
        mockState.routeParams = {
          planId: 'compact-result',
          signOnly: false,
          sourceWalletId: 'hd-keyless-1',
          targetWalletId: 'hd-2',
        };
        const progressView = render(<KeylessMigrationProgressPage />);
        expect(
          progressView.getByTestId('migration-back-to-assets'),
        ).toHaveTextContent(expected.back);
        progressView.unmount();

        const galleryView = render(<KeylessMigrationGallery />);
        fireEvent.press(galleryView.getByTestId('gallery-footer-audit-toggle'));
        expect(galleryView.getByTestId('gallery-footer-audit')).toBeTruthy();
        expect(
          galleryView.getByTestId(
            'gallery-footer-scenario-step7-ready-mixed-unpriced',
          ),
        ).toBeTruthy();
        galleryView.unmount();
      },
    );
  });
});
