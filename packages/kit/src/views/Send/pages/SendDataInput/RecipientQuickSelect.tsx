import type { ReactNode } from 'react';
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';
import { Dimensions, Keyboard as ReactNativeKeyboard } from 'react-native';
import { CollapsiblePagerView } from 'react-native-pager-view';

import {
  ActionList,
  Badge,
  Button,
  DashText,
  Empty,
  Icon,
  Keyboard,
  MatchSizeableText,
  Popover,
  SegmentControl,
  SizableText,
  Stack,
  Tooltip,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import { KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET } from '@onekeyhq/components/src/content/Keyboard';
import { BRAND_FONT_NATIVE_FAMILY } from '@onekeyhq/components/src/hocs/Provider/fonts/brandFont';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountAvatar } from '@onekeyhq/kit/src/components/AccountAvatar';
import { addressTypeTooltipMap } from '@onekeyhq/kit/src/components/AddressTypeSelector/AddressTypeSelectorItem';
import { useKeylessSunset } from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessSunset';
import { TOKEN_ROW_CONTAINER_STYLE } from '@onekeyhq/kit/src/components/TokenListView/tokenListRowLayout';
import { WalletAvatar } from '@onekeyhq/kit/src/components/WalletAvatar';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  accountSelectorAccountVisualV2,
  accountSelectorWalletVisualV2,
} from '@onekeyhq/kit/src/views/AccountManagerStacks/pages/AccountSelectorStack/accountSelectorNativeListV2';
import type { IAddressNetworkItem } from '@onekeyhq/kit/src/views/AddressBook/type';
import { SendTestIDs } from '@onekeyhq/kit/src/views/Send/testIDs';
import type {
  IDBIndexedAccount,
  IDBUtxoAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import { useAddressBookPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/addressBooks';
import type { IAccountDeriveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalAddressBookRoutes } from '@onekeyhq/shared/src/routes/addressBook';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import { EInputAddressChangeType } from '@onekeyhq/shared/types/address';

import {
  QuickSelectListItemFrame,
  QuickSelectListSkeleton,
  RecipientDetailLine,
} from './QuickSelectListShared';
import RecentRecipients from './RecentRecipients';
import {
  findLookalikeAddresses,
  formatRecipientExtra,
  getRecipientDetailText,
  isLookalikeAddress,
  shortenRecipientAddress,
} from './recipientListAddressUtils';
import {
  recipientIdentityRow,
  recipientSearchListKey,
  recipientSnapshot,
  useRecipientNativeListTheme,
} from './recipientNativeList';
import {
  type IRecipientQuickSelectTab,
  type IRecipientTabMatchStatus,
  getAutoSwitchRecipientTab,
} from './recipientQuickSelectTabUtils';
import { splitLocalWalletAddressForms } from './recipientSelectionUtils';
import {
  normalizeSearchKey,
  prioritizeNameThenAddressMatches,
} from './searchMatchUtils';
import { useStableItemPress } from './useStableItemPress';

import type {
  IdentityRow,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';
import type { LayoutChangeEvent, ViewInstance } from 'react-native';

type IFocusMeasurable = Pick<ViewInstance, 'measureInWindow'>;
type IFocusVisibilityRequest = (field: IFocusMeasurable | null) => void;

// Tamagui's Web `onLayout` reports getBoundingClientRect() sizes, which include
// ancestor transforms. A desktop modal mounts this page while it is still
// scaling in (0.95 -> overshoot -> 1), so those heights follow the animation
// and the pager moves the tabs and the list after the first paint.
// `offsetHeight` is the untransformed layout height, as native reports it.
function getLayoutHeight(
  event: LayoutChangeEvent,
  node: ViewInstance | null,
): number {
  const offsetHeight = platformEnv.isNative
    ? undefined
    : (node as unknown as HTMLElement | null)?.offsetHeight;
  return offsetHeight ?? event.nativeEvent.layout.height;
}

function DeriveTypeLabelWithTooltip({
  label,
  description,
}: {
  label: string;
  description: string;
}) {
  const trigger = (
    <DashText
      size="$bodyMd"
      $md={{ size: '$bodyLg' }}
      dashThickness={0.5}
      cursor="help"
    >
      {label}
    </DashText>
  );
  if (platformEnv.isNative) {
    return (
      <YStack alignSelf="flex-start">
        <Popover
          title=""
          showHeader={false}
          placement="top"
          renderTrigger={trigger}
          renderContent={
            <YStack p="$5">
              <SizableText size="$bodyMd">{description}</SizableText>
            </YStack>
          }
        />
      </YStack>
    );
  }
  return (
    <YStack alignSelf="flex-start">
      <Tooltip
        placement="top"
        renderTrigger={trigger}
        renderContent={description}
      />
    </YStack>
  );
}

type IRecipientQuickSelectProps = {
  pagerHeader?:
    | ReactNode
    | ((requestFocusVisibility: IFocusVisibilityRequest) => ReactNode);
  accountNetwork?: IRecipientAccountNetwork;
  accountId?: string;
  networkId: string;
  senderDeriveType?: string;
  // Zcash: which receive form the picker opens on (the send's source kind).
  senderAddressForm?: 'public' | 'private';
  searchKey?: string;
  isSearchMode?: boolean;
  activeTab?: IRecipientQuickSelectTab;
  hideTabs?: IRecipientQuickSelectTab[];
  keylessWalletsOnly?: boolean;
  onActiveTabChange?: (tab: IRecipientQuickSelectTab) => void;
  onInputTypeChange?: (type: EInputAddressChangeType) => void;
  onSelect?: (params: {
    address: string;
    memo?: string;
    note?: string;
    quickSelectTab?: IRecipientQuickSelectTab;
    isSearchMode?: boolean;
    searchKeyLength?: number;
    matchCount?: number;
  }) => void;
  onMatchStatusChange?: (hasMatches: boolean) => void;
  // Off where the page already names the network, which the badge repeats.
  showAccountNetworkBadge?: boolean;
  // Every address the tabs list, for checking a typed address against them.
  onListedAddressesChange?: (addresses: string[]) => void;
};

type IAccountRecipientsProps = {
  nativeList?: boolean;
  accountNetwork?: IRecipientAccountNetwork;
  networkId: string;
  showNetworkBadge?: boolean;
  senderDeriveType?: string;
  senderAddressForm?: 'public' | 'private';
  lastUsedDeriveType?: string;
  searchKey?: string;
  debouncedSearchKey?: string;
  isSearchMode?: boolean;
  keylessWalletsOnly?: boolean;
  lookalikeAddresses?: ReadonlySet<string>;
  onAddressesChange?: (addresses: string[]) => void;
  onInputTypeChange?: (type: EInputAddressChangeType) => void;
  onSelect?: (params: { address: string }) => void;
  onMatchStatusChange?: (hasMatches: boolean, matchCount: number) => void;
};

type IRecipientAccountNetwork = {
  logoURI?: string;
  isCustomNetwork?: boolean;
  isAllNetworks?: boolean;
  name?: string;
};

type IQuickItem = {
  id?: string;
  name: string;
  address: string;
  displayAddress?: string;
  memo?: string;
  note?: string;
  deriveLabel?: string;
  walletId?: string;
  wallet?: IDBWallet;
  customRenderAvatar?: () => ReactNode;
};

const QuickSelectListItem = memo(
  ({
    item,
    showFullAddress,
    onPress,
  }: {
    item: IQuickItem;
    showFullAddress: boolean;
    onPress?: (item: IQuickItem) => void;
  }) => {
    const handlePress = useCallback(() => onPress?.(item), [item, onPress]);
    // The first line says who it is: the name, or the short address.
    const displayName = item.name || shortenRecipientAddress(item.address);
    const showAddr = item.displayAddress ?? item.address;

    return (
      <QuickSelectListItemFrame
        address={item.address}
        walletId={item.walletId}
        wallet={item.wallet}
        customRenderAvatar={item.customRenderAvatar}
        onPress={handlePress}
        testID={SendTestIDs.recipientItem(item.address)}
        primary={
          <XStack gap="$2" alignItems="center" flexWrap="nowrap">
            <MatchSizeableText
              size="$bodyLgMedium"
              numberOfLines={1}
              flexShrink={1}
              flexGrow={1}
              flexBasis={0}
            >
              {displayName}
            </MatchSizeableText>
            {item.deriveLabel ? (
              <Badge badgeSize="sm" badgeType="default" flexShrink={0}>
                {item.deriveLabel}
              </Badge>
            ) : null}
          </XStack>
        }
        secondary={
          <RecipientDetailLine
            address={showAddr}
            memo={item.memo}
            note={item.note}
            showFullAddress={showFullAddress}
            before={[item.name ? shortenRecipientAddress(showAddr) : undefined]}
          />
        }
      />
    );
  },
  // Rows compare by data plus the `onPress` identity: parents pass one stable
  // handler (useStableItemPress), so a row only re-renders on real data
  // changes yet never holds on to a stale callback (OK-63928).
  (prevProps, nextProps) =>
    prevProps.onPress === nextProps.onPress &&
    prevProps.showFullAddress === nextProps.showFullAddress &&
    prevProps.item.id === nextProps.item.id &&
    prevProps.item.address === nextProps.item.address &&
    prevProps.item.displayAddress === nextProps.item.displayAddress &&
    prevProps.item.name === nextProps.item.name &&
    prevProps.item.deriveLabel === nextProps.item.deriveLabel &&
    prevProps.item.memo === nextProps.item.memo &&
    prevProps.item.note === nextProps.item.note &&
    prevProps.item.wallet?.id === nextProps.item.wallet?.id,
);
QuickSelectListItem.displayName = 'QuickSelectListItem';

// Account with derive type info
type IAccountWithDeriveInfo = {
  account: INetworkAccount;
  indexedAccount?: IDBIndexedAccount;
  deriveInfo?: IAccountDeriveInfo;
  deriveType?: string;
  // The actual historical address that matched the current search (OK-53313).
  // When set, the row displays this address instead of the account's current
  // rotating address so the user sees the value they actually typed.
  matchedAddress?: string;
  // Zcash's public / private receive form, switched like a BTC address type;
  // a private entry carries its own address.
  addressForm?: { labelId: ETranslations; address?: string };
};

// Wallet account group type
type IWalletGroup = {
  walletId: string;
  walletName: string;
  isHardwareWallet: boolean;
  accounts: IAccountWithDeriveInfo[];
  wallet: IDBWallet;
};

// How long a send from a private pool holds the account list for its private
// entries before showing the public ones.
const PRIVATE_ENTRIES_WAIT_MS = 300;

async function readLocalWalletAddressForms(networkId: string) {
  const settings = await backgroundApiProxy.serviceNetwork.getVaultSettings({
    networkId,
  });
  const forms = settings.localWallet?.addressForms;
  if (!forms?.publicLabel) return undefined;
  const privateAddresses = await backgroundApiProxy.servicePrivacyChain
    .getLocalWalletPrivateAddresses({ networkId })
    .catch(() => ({}));
  return {
    publicLabel: forms.publicLabel,
    privateLabel: forms.privateLabel,
    privateAddresses,
  };
}

// Collect every address an account should be searchable by. For BTC with
// fresh-address mode (OK-52953) the currently-shown address is one of
// many rotating entries stored in `IDBUtxoAccount.addresses` (relPath →
// addr); `customAddresses` covers user-added custom receive addresses.
// Without these a user searching an old receive address gets no hit.
function collectAccountSearchAddresses(
  account: INetworkAccount | undefined,
  extraAddresses?: string[],
): string[] {
  if (!account) return [];
  const utxo = account as Partial<IDBUtxoAccount>;
  const candidates = [
    account.addressDetail?.displayAddress,
    account.address,
    account.addressDetail?.address,
    account.addressDetail?.masterAddress,
    ...(utxo.addresses ? Object.values(utxo.addresses) : []),
    ...(utxo.customAddresses ? Object.values(utxo.customAddresses) : []),
    ...(extraAddresses ?? []),
  ].filter((a): a is string => !!a);
  // Preserve original case so the matched value can be shown back to the
  // user (OK-53313) instead of the current rotating receive address.
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const addr of candidates) {
    const key = addr.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(addr);
    }
  }
  return unique;
}

// The address an account row shows, also what the lookalike check compares.
function getAccountAddress(account: INetworkAccount | undefined): string {
  return (
    account?.addressDetail?.displayAddress ??
    account?.address ??
    account?.addressDetail?.address ??
    ''
  );
}

// Find the actual address on `account` that matches `searchValue`
// (already lowercased). Returns the original-case string so callers can
// display it back to the user.
function findMatchedAccountAddress(
  account: INetworkAccount | undefined,
  searchValue: string,
  extraAddresses?: string[],
): string | undefined {
  if (!searchValue) return undefined;
  return collectAccountSearchAddresses(account, extraAddresses).find((addr) =>
    addr.toLowerCase().includes(searchValue),
  );
}

// A private entry is found only by its own address.
function findMatchedItemAddress(
  item: IAccountWithDeriveInfo,
  searchValue: string,
  extraAddresses?: string[],
): string | undefined {
  const formAddress = item.addressForm?.address;
  if (formAddress) {
    return formAddress.toLowerCase().includes(searchValue)
      ? formAddress
      : undefined;
  }
  return findMatchedAccountAddress(item.account, searchValue, extraAddresses);
}

function AccountRecipients({
  nativeList = false,
  accountNetwork,
  networkId,
  showNetworkBadge = true,
  senderDeriveType,
  senderAddressForm,
  lastUsedDeriveType: lastUsedDeriveTypeProp,
  searchKey,
  debouncedSearchKey: debouncedSearchKeyProp,
  isSearchMode,
  keylessWalletsOnly,
  lookalikeAddresses,
  onAddressesChange,
  onInputTypeChange,
  onSelect,
  onMatchStatusChange,
}: IAccountRecipientsProps) {
  const intl = useIntl();
  const nativeListTheme = useRecipientNativeListTheme();
  const { isSunset: isKeylessSunset } = useKeylessSunset();

  // Single IPC call — all wallet/account aggregation happens in background.
  // useDeferredValue lets React yield to events (close button) mid-render.
  const {
    result: walletGroupsRaw = [],
    isLoading: isLoadingAccounts,
    run: refreshWalletGroups,
  } = usePromiseResult<IWalletGroup[]>(
    async () => {
      if (!networkId) {
        return [];
      }

      const { groups, mergeDeriveAssetsEnabled } =
        await backgroundApiProxy.serviceAccount.getWalletAccountGroupsForNetwork(
          { networkId, keylessWalletsOnly },
        );

      // Drop deactivated bot wallets from the recipient picker — sending
      // to them is blocked elsewhere, so don't even surface them as a
      // selectable target. Use the batch IPC to keep this O(1) round-trip
      // instead of one call per bot wallet.
      const botWalletIds = groups
        .map((g) => g.walletId)
        .filter((id) => accountUtils.isBotWallet({ walletId: id }));
      let filteredGroups = isKeylessSunset
        ? groups.filter(
            (g) => !accountUtils.isKeylessWallet({ walletId: g.walletId }),
          )
        : groups;
      if (botWalletIds.length > 0) {
        let statusMap: Record<string, boolean> = {};
        try {
          statusMap =
            await backgroundApiProxy.serviceAccount.getBotWalletDeactivationStatusMap(
              { walletIds: botWalletIds },
            );
        } catch {
          statusMap = {};
        }
        filteredGroups = filteredGroups.filter((g) => !statusMap[g.walletId]);
      }

      // senderDeriveType filtering stays on UI side (cheap, no IPC)
      if (!mergeDeriveAssetsEnabled) {
        return filteredGroups
          .map((group) => {
            const targetDeriveType =
              senderDeriveType ?? group.accounts[0]?.deriveType;
            if (!targetDeriveType) return group;
            const filtered = group.accounts.filter(
              (a) => !a.deriveType || a.deriveType === targetDeriveType,
            );
            return filtered.length > 0
              ? { ...group, accounts: filtered }
              : group;
          })
          .filter((g) => g.accounts.length > 0);
      }
      return filteredGroups;
    },
    [networkId, senderDeriveType, keylessWalletsOnly, isKeylessSunset],
    { initResult: [], watchLoading: true, undefinedResultIfError: true },
  );
  // Zcash private entries arrive on their own read. Only a send from a
  // private pool waits for them, briefly, so it does not open on public
  // addresses; every other list shows at once.
  const { result: addressFormsRead } = usePromiseResult(
    async () =>
      // Other chains resolve to the initial undefined: no read, no re-render.
      networkUtils.isLocalWalletNetwork({ networkId })
        ? { networkId, forms: await readLocalWalletAddressForms(networkId) }
        : undefined,
    [networkId],
    { undefinedResultIfError: true },
  );
  const isAddressFormsRead = addressFormsRead?.networkId === networkId;
  const localWalletAddressForms = isAddressFormsRead
    ? addressFormsRead.forms
    : undefined;
  const [privateWaitOverFor, setPrivateWaitOverFor] = useState<string>();
  useEffect(() => {
    if (senderAddressForm !== 'private') return;
    const timer = setTimeout(
      () => setPrivateWaitOverFor(networkId),
      PRIVATE_ENTRIES_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [networkId, senderAddressForm]);
  const isWaitingForPrivateEntries =
    senderAddressForm === 'private' &&
    !isAddressFormsRead &&
    privateWaitOverFor !== networkId;
  const walletGroupsWithForms = useMemo(() => {
    if (isWaitingForPrivateEntries) return [];
    return localWalletAddressForms
      ? splitLocalWalletAddressForms({
          groups: walletGroupsRaw,
          ...localWalletAddressForms,
        })
      : walletGroupsRaw;
  }, [isWaitingForPrivateEntries, walletGroupsRaw, localWalletAddressForms]);
  const walletGroups = useDeferredValue(walletGroupsWithForms);

  // Bot wallet activate/deactivate emits WalletUpdate via
  // ServiceAccount.scheduleWalletUpdateForBotMetadata. Re-fetch the
  // recipient list so the picker stays in sync without page refresh.
  useEffect(() => {
    appEventBus.on(EAppEventBusNames.WalletUpdate, refreshWalletGroups);
    return () => {
      appEventBus.off(EAppEventBusNames.WalletUpdate, refreshWalletGroups);
    };
  }, [refreshWalletGroups]);

  useEffect(() => {
    onAddressesChange?.(
      walletGroups
        .flatMap((group) => group.accounts ?? [])
        .map(
          (item) =>
            item.addressForm?.address ?? getAccountAddress(item.account),
        )
        .filter(Boolean),
    );
  }, [walletGroups, onAddressesChange]);

  // BTC fresh address lookup — logic lives in ServiceFreshAddress.
  const { result: btcFreshAddressMap = {} } = usePromiseResult<
    Record<string, string[]>
  >(
    async () => {
      if (!networkUtils.isBTCNetwork(networkId) || !walletGroups.length) {
        return {};
      }
      const accounts = walletGroups.flatMap((group) =>
        (group.accounts ?? []).map((item) => ({
          accountId: item.account.id,
          deriveType: item.deriveType,
        })),
      );
      return backgroundApiProxy.serviceFreshAddress.getSearchableAddressesForAccounts(
        { networkId, accounts },
      );
    },
    [walletGroups, networkId],
    { initResult: {}, undefinedResultIfError: true },
  );

  const debouncedSearchKey = debouncedSearchKeyProp ?? '';
  const trimmedSearchKey = normalizeSearchKey(debouncedSearchKey);
  const isSearchActive = !!(isSearchMode && trimmedSearchKey);
  const searchValue = trimmedSearchKey;
  const isDebouncing = isSearchMode && searchKey !== debouncedSearchKey;

  // Filter accounts (name matches first, then address matches)
  const filteredWalletGroups = useMemo(() => {
    if (!walletGroups || !Array.isArray(walletGroups)) {
      return [];
    }
    if (!isSearchActive) {
      return walletGroups;
    }

    const nameMatchedGroups: typeof walletGroups = [];
    const addressOnlyGroups: typeof walletGroups = [];

    for (const group of walletGroups) {
      if (!group) {
        // skip null/undefined groups
      } else if ((group.walletName ?? '').toLowerCase().includes(searchValue)) {
        nameMatchedGroups.push(group);
      } else {
        const accounts = group.accounts ?? [];
        const { nameMatched, sorted: sortedAccounts } =
          prioritizeNameThenAddressMatches({
            items: accounts,
            isNameMatch: (item) =>
              (item.account?.name ?? '').toLowerCase().includes(searchValue),
            isAddressMatch: (item) =>
              !!findMatchedItemAddress(
                item,
                searchValue,
                item.account?.id
                  ? btcFreshAddressMap[item.account.id]
                  : undefined,
              ),
          });

        if (sortedAccounts.length > 0) {
          // Attach the matched address so the row can display the value the
          // user actually searched for instead of the current fresh address
          // (OK-53313). Name matches keep matchedAddress undefined so the
          // default display path still wins.
          const decoratedAccounts = sortedAccounts.map((item) => {
            const isNameHit = (item.account?.name ?? '')
              .toLowerCase()
              .includes(searchValue);
            if (isNameHit) return item;
            const matchedAddress = findMatchedItemAddress(
              item,
              searchValue,
              item.account?.id
                ? btcFreshAddressMap[item.account.id]
                : undefined,
            );
            return matchedAddress ? { ...item, matchedAddress } : item;
          });
          const updatedGroup = { ...group, accounts: decoratedAccounts };
          if (nameMatched.length > 0) {
            nameMatchedGroups.push(updatedGroup);
          } else {
            addressOnlyGroups.push(updatedGroup);
          }
        }
      }
    }

    return [...nameMatchedGroups, ...addressOnlyGroups];
  }, [walletGroups, isSearchActive, searchValue, btcFreshAddressMap]);

  // Handle account selection. A row's displayAddress is the matched
  // historical address when the search hit one, else the account's current
  // address — the same value the row shows.
  const handleSelectAccount = useStableItemPress((item: IQuickItem) => {
    onInputTypeChange?.(EInputAddressChangeType.AccountSelector);
    onSelect?.({ address: item.displayAddress ?? item.address });
  });

  // Derive type selection per wallet group (for BTC/LTC multi-derive chains)
  const [walletDeriveType, setWalletDeriveType] = useState<
    Record<string, string>
  >({});

  // Convert wallet groups to sections format for SectionList
  const sections = useMemo(() => {
    if (!filteredWalletGroups || !Array.isArray(filteredWalletGroups)) {
      return [];
    }
    return filteredWalletGroups.map((group) => {
      const allAccounts = group?.accounts ?? [];

      // Collect unique derive types for this wallet group. For BTC
      // merge-derive chains we also surface the per-type explanation
      // (Taproot / Native SegWit / ...) as a description so users know
      // what each option means without guessing (OK-53312).
      const deriveTypeMap = new Map<
        string,
        { label: string; description?: string; deriveType: string }
      >();
      for (const item of allAccounts) {
        const dt = item.deriveType;
        if (item.addressForm && dt && !deriveTypeMap.has(dt)) {
          deriveTypeMap.set(dt, {
            label: intl.formatMessage({ id: item.addressForm.labelId }),
            deriveType: dt,
          });
        } else if (dt && !deriveTypeMap.has(dt)) {
          const label = item.deriveInfo?.labelKey
            ? intl.formatMessage({ id: item.deriveInfo.labelKey })
            : (item.deriveInfo?.label ?? dt);
          const tooltipKey = item.deriveInfo?.addressEncoding
            ? addressTypeTooltipMap[item.deriveInfo.addressEncoding]
            : undefined;
          const description = tooltipKey
            ? intl.formatMessage({ id: tooltipKey })
            : undefined;
          deriveTypeMap.set(dt, { label, description, deriveType: dt });
        }
      }
      const deriveTypeOptions = Array.from(deriveTypeMap.values());
      const hasMultipleDeriveTypes = deriveTypeOptions.length > 1;

      // Filter accounts by selected derive type (for multi-derive chains)
      const walletId = group?.walletId ?? '';
      const rawDeriveType =
        walletDeriveType[walletId] ??
        senderAddressForm ??
        lastUsedDeriveTypeProp ??
        senderDeriveType;
      // Validate against available options; fall back to first option if not found
      const activeDeriveType =
        rawDeriveType && deriveTypeMap.has(rawDeriveType)
          ? rawDeriveType
          : deriveTypeOptions[0]?.deriveType;
      // When searching, show all derive types so matches on non-active
      // derive paths aren't hidden. When not searching, filter by active.
      let filteredAccounts = allAccounts;
      if (hasMultipleDeriveTypes && activeDeriveType && !isSearchActive) {
        const filtered = allAccounts.filter(
          (a) => !a.deriveType || a.deriveType === activeDeriveType,
        );
        if (filtered.length > 0) {
          filteredAccounts = filtered;
        }
      }

      return {
        title: group?.walletName ?? '',
        walletId,
        wallet: group?.wallet,
        hasMultipleDeriveTypes,
        deriveTypeOptions,
        activeDeriveType,
        data: filteredAccounts,
      };
    });
  }, [
    filteredWalletGroups,
    walletDeriveType,
    senderAddressForm,
    lastUsedDeriveTypeProp,
    senderDeriveType,
    intl,
    isSearchActive,
  ]);

  // Count visible accounts (after derive type filtering)
  const accountMatchCount = useMemo(
    () => sections.reduce((sum, s) => sum + (s.data?.length ?? 0), 0),
    [sections],
  );

  useEffect(() => {
    if (isDebouncing || isWaitingForPrivateEntries) return;
    onMatchStatusChange?.(accountMatchCount > 0, accountMatchCount);
  }, [
    accountMatchCount,
    onMatchStatusChange,
    isDebouncing,
    isWaitingForPrivateEntries,
  ]);

  // Flatten sections for simple rendering with section headers
  type IFlatItem =
    | {
        type: 'header';
        title: string;
        walletId: string;
        wallet?: IDBWallet;
        hasMultipleDeriveTypes: boolean;
        deriveTypeOptions: {
          label: string;
          description?: string;
          deriveType: string;
        }[];
        activeDeriveType?: string;
      }
    | {
        type: 'account';
        account: INetworkAccount;
        indexedAccount?: IDBIndexedAccount;
        matchedAddress?: string;
        deriveLabel?: string;
        formAddress?: string;
        walletId: string;
        walletName: string;
        wallet?: IDBWallet;
        // Only a wallet with a title can be collapsed.
        collapsible: boolean;
      };

  // A lone wallet needs no title unless it carries the address type switch.
  // Wallets are counted before the search filter, so a search never hides
  // which wallet its matches belong to.
  const showWalletTitles = walletGroups.length > 1;
  const flattenedItems = useMemo<IFlatItem[]>(
    () =>
      sections.flatMap((section) => {
        const items: IFlatItem[] = [];
        const hasTitle =
          !!section.title &&
          (showWalletTitles || section.hasMultipleDeriveTypes);
        if (hasTitle) {
          items.push({
            type: 'header',
            title: section.title,
            walletId: section.walletId,
            wallet: section.wallet,
            hasMultipleDeriveTypes: section.hasMultipleDeriveTypes,
            deriveTypeOptions: section.deriveTypeOptions,
            activeDeriveType: section.activeDeriveType,
          });
        }
        // Add account items
        (section.data ?? []).forEach((item) => {
          items.push({
            type: 'account',
            account: item.account,
            indexedAccount: item.indexedAccount,
            matchedAddress: item.matchedAddress,
            // A search lists every address type, so rows of one account
            // need their type to tell them apart.
            deriveLabel:
              isSearchActive && section.hasMultipleDeriveTypes
                ? section.deriveTypeOptions.find(
                    (option) => option.deriveType === item.deriveType,
                  )?.label
                : undefined,
            formAddress: item.addressForm?.address,
            walletId: section.walletId,
            walletName: section.title,
            wallet: section.wallet,
            collapsible: hasTitle,
          });
        });
        return items;
      }),
    [sections, showWalletTitles, isSearchActive],
  );

  // Collapse state per wallet group (default: all expanded)
  const [collapsedWallets, setCollapsedWallets] = useState<
    Record<string, boolean>
  >({});
  const toggleCollapse = useCallback((walletId: string) => {
    setCollapsedWallets((prev) => ({
      ...prev,
      [walletId]: !prev[walletId],
    }));
  }, []);

  const nativeRowItems = useMemo(() => {
    const rows: IdentityRow[] = [];
    const itemsByKey = new Map<string, IFlatItem>();
    if (!nativeList)
      return { snapshot: recipientSnapshot(rows, nativeListTheme), itemsByKey };
    for (const item of flattenedItems) {
      if (item.type === 'header') {
        const key = `header-${item.walletId}`;
        itemsByKey.set(key, item);
        const activeLabel = item.deriveTypeOptions.find(
          (option) => option.deriveType === item.activeDeriveType,
        )?.label;
        rows.push({
          type: 'identity',
          key,
          testID: SendTestIDs.recipientQuickSelectWalletToggle,
          height: 52,
          leading: item.wallet
            ? accountSelectorWalletVisualV2({
                wallet: item.wallet,
                badgeBackground: nativeListTheme.rowBackground,
                connectionColor: nativeListTheme.accent,
                theme: nativeListTheme,
              })
            : { kind: 'icon', name: 'WalletOutline' },
          title: item.title,
          titleIcon: {
            name: collapsedWallets[item.walletId]
              ? 'ChevronRightSmallOutline'
              : 'ChevronDownSmallOutline',
          },
          trailing:
            item.hasMultipleDeriveTypes && activeLabel
              ? [{ kind: 'button', label: activeLabel, actionKey: 'derive' }]
              : undefined,
          style: {
            container: TOKEN_ROW_CONTAINER_STYLE,
            horizontalPadding: 8,
            verticalPadding: 8,
            leadingGap: 8,
            image: { width: 20, height: 20 },
            title: { fontSize: 14, lineHeight: 20, fontWeight: 'medium' },
          },
        });
      } else if (!(item.collapsible && collapsedWallets[item.walletId])) {
        const account = item.account;
        const address =
          item.matchedAddress ?? item.formAddress ?? getAccountAddress(account);
        const key = `${account.id ?? 'no-id'}-${address}`;
        itemsByKey.set(key, item);
        const name = account.name ?? '';
        const detail = getRecipientDetailText({
          address,
          showFullAddress:
            isSearchActive || isLookalikeAddress(lookalikeAddresses, address),
          before: [name ? shortenRecipientAddress(address) : undefined],
        });
        rows.push(
          recipientIdentityRow({
            key,
            testID: SendTestIDs.recipientItem(address),
            address: address || account.id || '',
            name,
            secondary: detail.text,
            isFullAddress: detail.isFullAddress,
            badges: item.deriveLabel
              ? [{ key: 'deriveType', text: item.deriveLabel }]
              : undefined,
            leading: accountSelectorAccountVisualV2({
              account,
              indexedAccount: item.indexedAccount,
              network: showNetworkBadge ? accountNetwork : undefined,
              theme: nativeListTheme,
            }),
          }),
        );
      }
    }
    return { snapshot: recipientSnapshot(rows, nativeListTheme), itemsByKey };
  }, [
    nativeList,
    flattenedItems,
    collapsedWallets,
    nativeListTheme,
    accountNetwork,
    showNetworkBadge,
    isSearchActive,
    lookalikeAddresses,
  ]);

  const handleNativeAccountAction = useCallback(
    (event: RowActionEvent) => {
      const { actionKey, rowKey } = event;
      const item = rowKey ? nativeRowItems.itemsByKey.get(rowKey) : undefined;
      if (!item) return;
      if (item.type === 'header') {
        if (actionKey === 'press') toggleCollapse(item.walletId);
        if (actionKey === 'derive') {
          ActionList.show({
            triggerRect: event.anchor?.windowRect,
            triggerPosition: event.anchor ? undefined : event.windowPoint,
            title: intl.formatMessage({
              id: ETranslations.address_type_selector_title,
            }),
            sections: [
              {
                items: item.deriveTypeOptions.map((option) => ({
                  label: option.label,
                  renderLabel: option.description
                    ? () => (
                        <DeriveTypeLabelWithTooltip
                          label={option.label}
                          description={option.description ?? ''}
                        />
                      )
                    : undefined,
                  onPress: () =>
                    setWalletDeriveType((prev) => ({
                      ...prev,
                      [item.walletId]: option.deriveType,
                    })),
                })),
              },
            ],
          });
        }
        return;
      }
      if (actionKey !== 'press') return;
      const account = item.account;
      const currentAddress =
        item.formAddress ??
        account.addressDetail?.displayAddress ??
        account.address ??
        account.addressDetail?.address ??
        '';
      const address = item.matchedAddress ?? currentAddress;
      handleSelectAccount({
        id: account.id ?? '',
        name: account.name ?? '',
        address: address || account.id || '',
        displayAddress: address,
      });
    },
    [nativeRowItems.itemsByKey, toggleCollapse, intl, handleSelectAccount],
  );

  // Show skeleton while loading OR while useDeferredValue is still stale
  // (isLoadingAccounts settles before the deferred walletGroups updates,
  // which would briefly show an empty list without this guard).
  const isDeferredStale =
    walletGroupsRaw !== walletGroups && walletGroupsRaw.length > 0;
  const isInitialLoading =
    (isLoadingAccounts !== false ||
      isDeferredStale ||
      isWaitingForPrivateEntries) &&
    walletGroups.length === 0;
  if (nativeList) {
    return (
      <NativeList
        key={recipientSearchListKey(isSearchActive ? searchValue : '')}
        style={{ flex: 1 }}
        snapshot={nativeRowItems.snapshot}
        keyboardShouldPersistTaps="handled"
        listEmpty={
          isInitialLoading ? (
            <QuickSelectListSkeleton />
          ) : (
            <Empty
              mt="$3"
              icon={isSearchActive ? 'SearchOutline' : 'WalletCryptoOutline'}
              title={intl.formatMessage({
                id: isSearchActive
                  ? ETranslations.no_search_results__title
                  : ETranslations.no_account,
              })}
            />
          )
        }
        onRowAction={handleNativeAccountAction}
      />
    );
  }
  if (isInitialLoading) {
    return <QuickSelectListSkeleton />;
  }

  if (filteredWalletGroups.length === 0) {
    return (
      <Empty
        mt="$3"
        icon={isSearchActive ? 'SearchOutline' : 'WalletCryptoOutline'}
        title={intl.formatMessage({
          id: isSearchActive
            ? ETranslations.no_search_results__title
            : ETranslations.no_account,
        })}
      />
    );
  }

  // Use .map() instead of ListView to prevent component remounting on tab switch
  // ListView may unmount children when display changes from none to flex
  return (
    <Stack>
      {flattenedItems.map((item) => {
        // Render section header with collapse toggle
        if (item.type === 'header') {
          const isCollapsed = !!collapsedWallets[item.walletId];
          const activeLabel = item.deriveTypeOptions.find(
            (o) => o.deriveType === item.activeDeriveType,
          )?.label;
          return (
            <XStack
              key={`header-${item.walletId}`}
              px="$5"
              pt="$4"
              pb="$2"
              alignItems="center"
              gap="$2"
            >
              <Button
                testID={SendTestIDs.recipientQuickSelectWalletToggle}
                size="small"
                variant="tertiary"
                flexShrink={1}
                childrenAsText={false}
                onPress={() => toggleCollapse(item.walletId)}
              >
                <XStack alignItems="center" gap="$1.5">
                  {item.wallet ? (
                    <WalletAvatar wallet={item.wallet} size="$5" />
                  ) : null}
                  <XStack alignItems="center" flexShrink={1}>
                    <SizableText
                      size="$bodySmMedium"
                      numberOfLines={1}
                      flexShrink={1}
                    >
                      {item.title}
                    </SizableText>
                    <Icon
                      name={
                        isCollapsed
                          ? 'ChevronRightSmallOutline'
                          : 'ChevronDownSmallOutline'
                      }
                      size="$5"
                      color="$iconSubdued"
                      flexShrink={0}
                    />
                  </XStack>
                </XStack>
              </Button>
              {item.hasMultipleDeriveTypes ? (
                <ActionList
                  title={intl.formatMessage({
                    id: ETranslations.address_type_selector_title,
                  })}
                  items={item.deriveTypeOptions.map((option) => ({
                    label: option.label,
                    renderLabel: option.description
                      ? // eslint-disable-next-line react/no-unstable-nested-components
                        () => (
                          <DeriveTypeLabelWithTooltip
                            label={option.label}
                            description={option.description ?? ''}
                          />
                        )
                      : undefined,
                    onPress: () => {
                      setWalletDeriveType((prev) => ({
                        ...prev,
                        [item.walletId]: option.deriveType,
                      }));
                    },
                  }))}
                  renderTrigger={
                    <Button
                      testID={SendTestIDs.recipientQuickSelectNetworkTrigger}
                      size="small"
                      variant="tertiary"
                      flexShrink={0}
                      childrenAsText={false}
                    >
                      <XStack alignItems="center">
                        <SizableText size="$bodySmMedium" numberOfLines={1}>
                          {activeLabel ?? ''}
                        </SizableText>
                        <Icon
                          name="ChevronDownSmallSolid"
                          size="$5"
                          color="$iconSubdued"
                        />
                      </XStack>
                    </Button>
                  }
                />
              ) : null}
            </XStack>
          );
        }

        // Skip account items when their wallet group is collapsed
        if (item.collapsible && collapsedWallets[item.walletId]) {
          return null;
        }

        if (!item.account) {
          return null;
        }
        const {
          account,
          indexedAccount: itemIndexedAccount,
          matchedAddress,
          deriveLabel,
          formAddress,
          walletId,
          wallet,
        } = item;
        const itemAddress =
          matchedAddress ?? formAddress ?? getAccountAddress(account);
        const itemKey = `${account.id ?? 'no-id'}-${itemAddress}`;
        const displayName = account.name ?? '';

        return (
          <QuickSelectListItem
            key={itemKey}
            item={{
              id: account.id ?? '',
              name: displayName,
              address: itemAddress || account.id || '',
              displayAddress: itemAddress,
              deriveLabel,
              walletId,
              wallet,
              // eslint-disable-next-line react/no-unstable-nested-components -- render prop, not a nested component
              customRenderAvatar: () => (
                <AccountAvatar
                  size="medium"
                  address={
                    itemIndexedAccount
                      ? undefined
                      : account.address ||
                        account.addressDetail?.displayAddress ||
                        account.id
                  }
                  indexedAccount={itemIndexedAccount}
                  account={account}
                  networkId={showNetworkBadge ? networkId : undefined}
                  enableEnterAnimation
                />
              ),
            }}
            showFullAddress={
              isSearchActive ||
              isLookalikeAddress(lookalikeAddresses, itemAddress)
            }
            onPress={handleSelectAccount}
          />
        );
      })}
    </Stack>
  );
}

type IAddressBookRecipientsProps = {
  nativeList?: boolean;
  networkId: string;
  searchKey?: string;
  debouncedSearchKey?: string;
  isSearchMode?: boolean;
  lookalikeAddresses?: ReadonlySet<string>;
  onAddressesChange?: (addresses: string[]) => void;
  onInputTypeChange?: (type: EInputAddressChangeType) => void;
  onSelect?: (params: {
    address: string;
    memo?: string;
    note?: string;
  }) => void;
  onMatchStatusChange?: (hasMatches: boolean, matchCount: number) => void;
};

function AddressBookRecipients({
  nativeList = false,
  networkId,
  searchKey,
  debouncedSearchKey: debouncedSearchKeyProp,
  isSearchMode,
  lookalikeAddresses,
  onAddressesChange,
  onInputTypeChange,
  onSelect,
  onMatchStatusChange,
}: IAddressBookRecipientsProps) {
  const intl = useIntl();
  const nativeListTheme = useRecipientNativeListTheme();
  const navigation = useAppNavigation();
  const debouncedSearchKey = debouncedSearchKeyProp ?? '';
  const trimmedSearchKey = normalizeSearchKey(debouncedSearchKey);
  const searchValue = trimmedSearchKey;
  const isSearchActive = !!(isSearchMode && trimmedSearchKey);
  const isDebouncing = isSearchMode && searchKey !== debouncedSearchKey;
  const [{ updateTimestamp }] = useAddressBookPersistAtom();

  const { result, isLoading } = usePromiseResult<{
    items: IAddressNetworkItem[];
  }>(
    async () => {
      if (!networkId) {
        return {
          items: [],
        };
      }
      const networkImpl = networkUtils.getNetworkImpl({ networkId });
      const addressBookItemsResult =
        await backgroundApiProxy.serviceAddressBook.getNetworkItems({
          networkId,
          // For EVM, allow cross-EVM entries (same as AddressBook picker behavior)
          exact: networkImpl !== IMPL_EVM,
        });
      return {
        items: addressBookItemsResult.items,
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [networkId, updateTimestamp],
    { watchLoading: true, undefinedResultIfError: true },
  );

  const addressBookItems = useMemo(() => result?.items ?? [], [result?.items]);

  useEffect(() => {
    onAddressesChange?.(
      addressBookItems.map((item) => item.address).filter(Boolean),
    );
  }, [addressBookItems, onAddressesChange]);

  const filteredItems = useMemo(() => {
    if (!isSearchActive) {
      return addressBookItems;
    }
    return prioritizeNameThenAddressMatches({
      items: addressBookItems,
      isNameMatch: (item) =>
        (item.name ?? '').toLowerCase().includes(searchValue),
      isAddressMatch: (item) =>
        item.address.toLowerCase().includes(searchValue),
    }).sorted;
  }, [addressBookItems, isSearchActive, searchValue]);

  const handleSelectAddressBookItem = useStableItemPress((item: IQuickItem) => {
    onInputTypeChange?.(EInputAddressChangeType.AddressBook);
    onSelect?.({
      address: item.address,
      memo: item.memo,
      note: item.note,
    });
  });

  // Notify parent of match status and count
  useEffect(() => {
    if (isDebouncing) return;
    onMatchStatusChange?.(filteredItems.length > 0, filteredItems.length);
  }, [filteredItems.length, onMatchStatusChange, isDebouncing]);

  const isInitialLoading = isLoading && !result;

  const nativeAddressBookItems = useMemo(() => {
    const itemsByKey = new Map<string, IQuickItem>();
    if (!nativeList)
      return { snapshot: recipientSnapshot([], nativeListTheme), itemsByKey };
    const rows = filteredItems.map((item) => {
      const key = item.id ?? `${item.address}-${item.networkId}`;
      const quickItem: IQuickItem = {
        id: item.id,
        name: item.name,
        address: item.address,
        memo: item.memo,
        note: item.note,
      };
      itemsByKey.set(key, quickItem);
      const detail = getRecipientDetailText({
        address: item.address,
        extra:
          item.memo || item.note
            ? formatRecipientExtra({
                memo: item.memo,
                note: item.note,
                tagLabel: intl.formatMessage({ id: ETranslations.send_tag }),
                noteLabel: intl.formatMessage({
                  id: ETranslations.global_Note,
                }),
              })
            : undefined,
        showFullAddress:
          isSearchActive ||
          isLookalikeAddress(lookalikeAddresses, item.address),
        before: [item.name ? shortenRecipientAddress(item.address) : undefined],
      });
      return recipientIdentityRow({
        key,
        testID: SendTestIDs.recipientItem(item.address),
        address: item.address,
        name: item.name,
        secondary: detail.text,
        isFullAddress: detail.isFullAddress,
      });
    });
    return { snapshot: recipientSnapshot(rows, nativeListTheme), itemsByKey };
  }, [
    nativeList,
    filteredItems,
    nativeListTheme,
    intl,
    isSearchActive,
    lookalikeAddresses,
  ]);

  let nativeAddressBookEmpty = (
    <Empty
      mt="$3"
      icon="BookOpenOutline"
      title={intl.formatMessage({ id: ETranslations.address_book_title })}
      description={intl.formatMessage({ id: ETranslations.address_book__desc })}
      buttonProps={{
        variant: 'secondary',
        size: 'medium',
        children: intl.formatMessage({
          id: ETranslations.address_book_add_address_title,
        }),
        onPress: () =>
          navigation.pushModal(EModalRoutes.AddressBookModal, {
            screen: EModalAddressBookRoutes.EditItemModal,
            params: { networkId },
          }),
      }}
    />
  );
  if (isSearchActive) {
    nativeAddressBookEmpty = (
      <Empty
        mt="$3"
        icon="SearchOutline"
        title={intl.formatMessage({
          id: ETranslations.no_search_results__title,
        })}
      />
    );
  }
  if (isInitialLoading) {
    nativeAddressBookEmpty = <QuickSelectListSkeleton count={4} />;
  }

  if (nativeList) {
    return (
      <NativeList
        key={recipientSearchListKey(isSearchActive ? searchValue : '')}
        style={{ flex: 1 }}
        snapshot={nativeAddressBookItems.snapshot}
        keyboardShouldPersistTaps="handled"
        listEmpty={nativeAddressBookEmpty}
        onRowAction={(event) => {
          if (event.actionKey !== 'press') return;
          const item = event.rowKey
            ? nativeAddressBookItems.itemsByKey.get(event.rowKey)
            : undefined;
          if (item) handleSelectAddressBookItem(item);
        }}
      />
    );
  }

  if (isInitialLoading) {
    // Keep layout occupied during first load to avoid blank flash
    return <QuickSelectListSkeleton count={4} />;
  }

  if (filteredItems.length === 0) {
    return isSearchActive ? (
      <Empty
        mt="$3"
        icon="SearchOutline"
        title={intl.formatMessage({
          id: ETranslations.no_search_results__title,
        })}
      />
    ) : (
      <Empty
        mt="$3"
        icon="BookOpenOutline"
        title={intl.formatMessage({
          id: ETranslations.address_book_title,
        })}
        description={intl.formatMessage({
          id: ETranslations.address_book__desc,
        })}
        buttonProps={{
          variant: 'secondary',
          size: 'medium',
          children: intl.formatMessage({
            id: ETranslations.address_book_add_address_title,
          }),
          onPress: () => {
            navigation.pushModal(EModalRoutes.AddressBookModal, {
              screen: EModalAddressBookRoutes.EditItemModal,
              params: { networkId },
            });
          },
        }}
      />
    );
  }

  // Use .map() instead of ListView to prevent component remounting on tab switch
  return (
    <Stack>
      {filteredItems.map((item) => (
        <QuickSelectListItem
          key={item.id ?? `${item.address}-${item.networkId}`}
          item={{
            id: item.id,
            name: item.name,
            address: item.address,
            memo: item.memo,
            note: item.note,
          }}
          showFullAddress={
            isSearchActive ||
            isLookalikeAddress(lookalikeAddresses, item.address)
          }
          onPress={handleSelectAddressBookItem}
        />
      ))}
    </Stack>
  );
}

function RecipientQuickSelect({
  pagerHeader,
  accountNetwork,
  accountId,
  networkId,
  searchKey,
  isSearchMode,
  activeTab: activeTabProp,
  onActiveTabChange,
  onSelect,
  onInputTypeChange,
  onMatchStatusChange,
  hideTabs,
  keylessWalletsOnly,
  senderDeriveType,
  showAccountNetworkBadge,
  onListedAddressesChange,
  senderAddressForm,
}: IRecipientQuickSelectProps) {
  const intl = useIntl();
  const theme = useTheme();
  const pagerMode = pagerHeader !== undefined;
  const nativeSegmentedTabs = pagerMode && platformEnv.isNative;
  const pagerRef = useRef<CollapsiblePagerView>(null);
  const pagerViewportRef = useRef<ViewInstance>(null);
  const pagerHeaderRef = useRef<ViewInstance>(null);
  const stickyHeaderRef = useRef<ViewInstance>(null);
  const focusedFieldRef = useRef<IFocusMeasurable | null>(null);
  const keyboardTopRef = useRef<number | null>(null);
  const focusGenerationRef = useRef(0);
  // Native pager slots are exactly sized; zero height prevents the first header layout.
  const [pagerHeaderHeight, setPagerHeaderHeight] = useState(
    platformEnv.isNative ? 180 : 0,
  );
  const [stickyHeaderHeight, setStickyHeaderHeight] = useState(
    nativeSegmentedTabs ? 56 : 48,
  );
  const invalidateFocusMeasurement = useCallback((clearField = false) => {
    focusGenerationRef.current += 1;
    if (clearField) focusedFieldRef.current = null;
  }, []);
  const ensureFocusedFieldVisible = useCallback(() => {
    const field = focusedFieldRef.current;
    const keyboardTop = keyboardTopRef.current;
    if (!pagerMode || !field || keyboardTop === null) return;
    focusGenerationRef.current += 1;
    const generation = focusGenerationRef.current;
    requestAnimationFrame(() => {
      if (generation !== focusGenerationRef.current) return;
      field.measureInWindow((_fieldX, fieldY, _fieldWidth, fieldHeight) => {
        if (generation !== focusGenerationRef.current) return;
        pagerViewportRef.current?.measureInWindow(
          (_pagerX, pagerY, _pagerWidth, pagerHeight) => {
            if (generation !== focusGenerationRef.current) return;
            const visibleTop = pagerY + 12;
            const visibleBottom =
              Math.min(pagerY + pagerHeight, keyboardTop) - 12;
            if (
              ![fieldY, fieldHeight, visibleTop, visibleBottom].every(
                Number.isFinite,
              ) ||
              visibleBottom <= visibleTop
            ) {
              return;
            }
            if (platformEnv.isNative) {
              const overflow = fieldY + fieldHeight - visibleBottom;
              if (overflow > 0)
                pagerRef.current?.scrollHeaderToOffset(overflow);
              return;
            }
            let delta = 0;
            if (
              fieldHeight <= visibleBottom - visibleTop &&
              fieldY < visibleTop
            ) {
              delta = fieldY - visibleTop;
            } else if (fieldY + fieldHeight > visibleBottom) {
              delta = fieldY + fieldHeight - visibleBottom;
            }
            if (delta !== 0) pagerRef.current?.scrollHeaderBy(delta);
          },
        );
      });
    });
  }, [pagerMode]);
  const requestFocusVisibility = useCallback<IFocusVisibilityRequest>(
    (field) => {
      focusedFieldRef.current = field;
      ensureFocusedFieldVisible();
    },
    [ensureFocusedFieldVisible],
  );
  useEffect(() => {
    if (!pagerMode) return undefined;
    if (platformEnv.isNative) {
      const updateKeyboardFrame = (event: {
        endCoordinates: { screenY: number; height: number };
      }) => {
        const { screenY, height } = event.endCoordinates;
        const screenHeight = Dimensions.get('screen').height;
        keyboardTopRef.current =
          height > 0 && Number.isFinite(screenY) && screenY < screenHeight - 1
            ? screenY
            : null;
        if (keyboardTopRef.current === null) invalidateFocusMeasurement();
        else ensureFocusedFieldVisible();
      };
      const show = ReactNativeKeyboard.addListener(
        'keyboardDidShow',
        updateKeyboardFrame,
      );
      const changeFrame = platformEnv.isNativeIOS
        ? ReactNativeKeyboard.addListener(
            'keyboardDidChangeFrame',
            updateKeyboardFrame,
          )
        : null;
      const hide = ReactNativeKeyboard.addListener('keyboardWillHide', () => {
        keyboardTopRef.current = null;
        invalidateFocusMeasurement();
      });
      const didHide = ReactNativeKeyboard.addListener('keyboardDidHide', () => {
        keyboardTopRef.current = null;
        invalidateFocusMeasurement();
      });
      return () => {
        show.remove();
        changeFrame?.remove();
        hide.remove();
        didHide.remove();
        invalidateFocusMeasurement(true);
      };
    }
    const viewport = window.visualViewport;
    let unobstructedHeight = window.innerHeight;
    const updateViewport = () => {
      const bottom = viewport
        ? viewport.offsetTop + viewport.height
        : window.innerHeight;
      keyboardTopRef.current = bottom < unobstructedHeight - 60 ? bottom : null;
      if (keyboardTopRef.current === null) {
        unobstructedHeight = window.innerHeight;
        invalidateFocusMeasurement();
      } else {
        ensureFocusedFieldVisible();
      }
    };
    viewport?.addEventListener('resize', updateViewport);
    viewport?.addEventListener('scroll', updateViewport);
    return () => {
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      invalidateFocusMeasurement(true);
    };
  }, [ensureFocusedFieldVisible, invalidateFocusMeasurement, pagerMode]);
  const pagerHeaderContent =
    typeof pagerHeader === 'function'
      ? pagerHeader(requestFocusVisibility)
      : pagerHeader;
  const isRecentHidden = hideTabs?.includes('recent') ?? false;
  // Use controlled state from parent if provided, otherwise use local state
  const [localActiveTab, setLocalActiveTab] =
    useState<IRecipientQuickSelectTab>(isRecentHidden ? 'account' : 'recent');
  const activeTab = activeTabProp ?? localActiveTab;
  const setActiveTab = onActiveTabChange ?? setLocalActiveTab;
  useEffect(() => {
    invalidateFocusMeasurement(true);
  }, [activeTab, invalidateFocusMeasurement]);

  // Last-used derive type from transfer-recipient API (for BTC/LTC).
  // Bubbled up from RecentRecipients → useRecentRecipientsData.
  const [lastUsedDeriveType, setLastUsedDeriveType] = useState<
    string | undefined
  >();

  // Track match status for each tab (null = not yet reported by component)
  const [tabMatchStatus, setTabMatchStatus] =
    useState<IRecipientTabMatchStatus>({
      recent: null,
      account: null,
      addressBook: null,
    });

  // Track match counts for each tab (for display in tab labels)
  const [tabMatchCounts, setTabMatchCounts] = useState<
    Record<IRecipientQuickSelectTab, number>
  >({
    recent: 0,
    account: 0,
    addressBook: 0,
  });

  // Every tab's addresses are compared together: a lookalike can sit in any
  // of them, and rows that look like another address show it in full.
  const [tabAddresses, setTabAddresses] = useState<
    Record<IRecipientQuickSelectTab, string[]>
  >({ recent: [], account: [], addressBook: [] });
  const reportAddresses = useMemo(() => {
    const forTab = (tab: IRecipientQuickSelectTab) => (addresses: string[]) =>
      setTabAddresses((prev) =>
        isEqual(prev[tab], addresses) ? prev : { ...prev, [tab]: addresses },
      );
    return {
      recent: forTab('recent'),
      account: forTab('account'),
      addressBook: forTab('addressBook'),
    };
  }, []);
  const listedAddresses = useMemo(
    () => Object.values(tabAddresses).flat(),
    [tabAddresses],
  );
  const lookalikeAddresses = useMemo(
    () => findLookalikeAddresses(listedAddresses),
    [listedAddresses],
  );
  useEffect(() => {
    onListedAddressesChange?.(listedAddresses);
  }, [listedAddresses, onListedAddressesChange]);

  // BOLT11 invoices are single-use. Keep the form but hide all recipient lists.
  const visibleTabKeys = useMemo<IRecipientQuickSelectTab[]>(() => {
    if (networkUtils.isLightningNetworkByNetworkId(networkId)) return [];
    const all: IRecipientQuickSelectTab[] = [
      'recent',
      'account',
      'addressBook',
    ];
    return hideTabs?.length ? all.filter((t) => !hideTabs.includes(t)) : all;
  }, [hideTabs, networkId]);

  // Track which tabs have been visited (once visited, stay mounted to avoid AbortError crashes)
  const [visitedTabs, setVisitedTabs] = useState<
    Record<IRecipientQuickSelectTab, boolean>
  >({
    recent: !isRecentHidden,
    account: false,
    addressBook: false,
  });

  // When activeTab changes, mark it as visited.
  useEffect(() => {
    setVisitedTabs((prev) =>
      prev[activeTab] ? prev : { ...prev, [activeTab]: true },
    );
  }, [activeTab]);

  // Defer pre-mounting non-active tabs by ~300ms so the first paint only
  // builds the active tab. Three heavy lists (Recent + Account + AddressBook)
  // each fire their own IPC fan-out and N×blockies avatar work on mount —
  // doing all three simultaneously during the page-in transition caused
  // visible frame drops on web/desktop/ext. After the transition settles,
  // fill in the other tabs so match counts and auto-switch (OK-52952)
  // still work.
  useEffect(() => {
    const timer = setTimeout(() => {
      setVisitedTabs((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const tab of visibleTabKeys) {
          if (!next[tab]) {
            next[tab] = true;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [visibleTabKeys]);

  // Use debounced search key for auto-switch logic
  const debouncedSearchKey = useDebounce(searchKey, 300);
  const [immediateSearchKey, setImmediateSearchKey] = useState<string>();
  const effectiveDebouncedSearchKey =
    immediateSearchKey === searchKey ? immediateSearchKey : debouncedSearchKey;
  const trimmedSearchKey = normalizeSearchKey(effectiveDebouncedSearchKey);
  const isDebouncing =
    isSearchMode && searchKey !== effectiveDebouncedSearchKey;

  // Tracks the last value sent to parent via onMatchStatusChange.
  // Declared here (before prevSearchKeyRef check) so the reset below
  // can clear it when searchKey changes.
  const lastMatchStatusRef = useRef<boolean | undefined>(undefined);

  // When the raw searchKey changes, reset tabMatchStatus to null so that
  // the noResult check waits for children to re-report with the new key.
  // This prevents a race where parent's debounce settles before children's,
  // causing a false noResult event from stale tabMatchStatus. (OK-53073)
  const prevSearchKeyRef = useRef(searchKey);
  if (prevSearchKeyRef.current !== searchKey) {
    prevSearchKeyRef.current = searchKey;
    setTabMatchStatus({ recent: null, account: null, addressBook: null });
    setTabMatchCounts({ recent: 0, account: 0, addressBook: 0 });
    lastMatchStatusRef.current = undefined;
  }

  // Track the search key at the time of last manual tab switch
  // Only allow auto-switch if user has typed something new
  const lastManualSwitchSearchKeyRef = useRef<string | undefined>(undefined);
  // Dedup auto-switch analytics to avoid multiple events per search
  const lastAutoSwitchRef = useRef<string | undefined>(undefined);

  // Callbacks for each tab's match status and count.
  // Return prev when unchanged to avoid unnecessary re-renders that
  // cascade to the parent and cause close-button hover flicker.
  const handleRecentMatchStatus = useCallback(
    (hasMatches: boolean, matchCount: number) => {
      setTabMatchStatus((prev) =>
        prev.recent === hasMatches ? prev : { ...prev, recent: hasMatches },
      );
      setTabMatchCounts((prev) =>
        prev.recent === matchCount ? prev : { ...prev, recent: matchCount },
      );
    },
    [],
  );

  const handleAccountMatchStatus = useCallback(
    (hasMatches: boolean, matchCount: number) => {
      setTabMatchStatus((prev) =>
        prev.account === hasMatches ? prev : { ...prev, account: hasMatches },
      );
      setTabMatchCounts((prev) =>
        prev.account === matchCount ? prev : { ...prev, account: matchCount },
      );
    },
    [],
  );

  const handleAddressBookMatchStatus = useCallback(
    (hasMatches: boolean, matchCount: number) => {
      setTabMatchStatus((prev) =>
        prev.addressBook === hasMatches
          ? prev
          : { ...prev, addressBook: hasMatches },
      );
      setTabMatchCounts((prev) =>
        prev.addressBook === matchCount
          ? prev
          : { ...prev, addressBook: matchCount },
      );
    },
    [],
  );

  // Report match status to parent: true only if a tab has explicitly reported matches
  const lastNoResultKeyRef = useRef<string | undefined>(undefined);

  // Auto-switch to a tab with matches when current tab has no matches
  useEffect(() => {
    const nextTab = getAutoSwitchRecipientTab({
      isSearchMode,
      trimmedSearchKey,
      activeTab,
      tabMatchStatus,
      lastManualSwitchSearchKey: lastManualSwitchSearchKeyRef.current,
      hideTabs,
    });

    if (nextTab) {
      const dedupKey = `${trimmedSearchKey}:${activeTab}:${nextTab}`;
      if (lastAutoSwitchRef.current !== dedupKey) {
        lastAutoSwitchRef.current = dedupKey;
        defaultLogger.transaction.send.quickSelectTabSwitch({
          network: networkId,
          fromTab: activeTab,
          toTab: nextTab,
          isAutoSwitch: true,
        });
      }
      setActiveTab(nextTab);
    }
  }, [
    isSearchMode,
    trimmedSearchKey,
    activeTab,
    tabMatchStatus,
    setActiveTab,
    networkId,
    hideTabs,
  ]);

  const tabOptions = useMemo(() => {
    const formatLabel = (label: string, tab: IRecipientQuickSelectTab) => {
      if (isSearchMode && trimmedSearchKey && tabMatchCounts[tab] > 0) {
        return `${label} (${tabMatchCounts[tab]})`;
      }
      return label;
    };

    const labelMap: Record<IRecipientQuickSelectTab, string> = {
      recent: intl.formatMessage({ id: ETranslations.global_recents }),
      account: intl.formatMessage({ id: ETranslations.global_accounts }),
      addressBook: intl.formatMessage({ id: ETranslations.address_book_title }),
    };
    return visibleTabKeys.map((tab) => ({
      label: formatLabel(labelMap[tab], tab),
      testID:
        tab === 'account'
          ? SendTestIDs.recipientQuickSelectAccountTab
          : undefined,
      value: tab,
    }));
  }, [intl, isSearchMode, trimmedSearchKey, tabMatchCounts, visibleTabKeys]);

  // Report match status to parent. Wait until every visible tab has
  // reported (status !== null) before the first notification — avoids
  // firing once with a partial false then again with the real value,
  // which causes 2 parent re-renders and close-button hover flicker.
  useEffect(() => {
    const visibleStatuses = visibleTabKeys.map((tab) => tabMatchStatus[tab]);
    const allReported = visibleStatuses.every((status) => status !== null);
    if (!allReported) return;

    const anyTabHasMatches = visibleStatuses.some((status) => status === true);
    if (lastMatchStatusRef.current !== anyTabHasMatches) {
      lastMatchStatusRef.current = anyTabHasMatches;
      onMatchStatusChange?.(anyTabHasMatches);
    }

    if (
      isSearchMode &&
      trimmedSearchKey &&
      !isDebouncing &&
      allReported &&
      !anyTabHasMatches &&
      lastNoResultKeyRef.current !== trimmedSearchKey
    ) {
      lastNoResultKeyRef.current = trimmedSearchKey;
      defaultLogger.transaction.send.quickSelectSearchNoResult({
        network: networkId,
        searchKeyLength: trimmedSearchKey.length,
      });
    }
  }, [
    visibleTabKeys,
    tabMatchStatus,
    onMatchStatusChange,
    isSearchMode,
    isDebouncing,
    trimmedSearchKey,
    networkId,
  ]);

  const getSearchContext = useCallback(
    () => ({
      isSearchMode: !!(isSearchMode && trimmedSearchKey),
      searchKeyLength: trimmedSearchKey.length,
      matchCount:
        isSearchMode && trimmedSearchKey
          ? visibleTabKeys.reduce(
              (sum, tab) => sum + (tabMatchCounts[tab] ?? 0),
              0,
            )
          : 0,
    }),
    [isSearchMode, trimmedSearchKey, tabMatchCounts, visibleTabKeys],
  );

  const handleManualTabChange = useCallback(
    (toTab: IRecipientQuickSelectTab) => {
      if (toTab === activeTab) return;
      lastManualSwitchSearchKeyRef.current = trimmedSearchKey;
      defaultLogger.transaction.send.quickSelectTabSwitch({
        network: networkId,
        fromTab: activeTab,
        toTab,
        isAutoSwitch: false,
      });
      setActiveTab(toTab);
    },
    [activeTab, networkId, setActiveTab, trimmedSearchKey],
  );

  // Updating initialPage after a swipe makes iOS apply the page again.
  const [initialPagerIndex] = useState(() =>
    Math.max(0, visibleTabKeys.indexOf(activeTab)),
  );
  const pagerSelectedIndexRef = useRef(initialPagerIndex);
  const pagerSelectedTabRef = useRef<IRecipientQuickSelectTab | undefined>(
    visibleTabKeys[initialPagerIndex],
  );

  useEffect(() => {
    if (!pagerMode) return;
    const index = visibleTabKeys.indexOf(activeTab);
    if (index < 0) return;
    if (
      pagerSelectedTabRef.current === activeTab &&
      pagerSelectedIndexRef.current === index
    ) {
      return;
    }
    pagerSelectedIndexRef.current = index;
    pagerSelectedTabRef.current = activeTab;
    pagerRef.current?.setPageWithoutAnimation(index);
  }, [activeTab, pagerMode, visibleTabKeys]);

  const handlePagerHeaderLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const height = Math.ceil(getLayoutHeight(event, pagerHeaderRef.current));
      setPagerHeaderHeight((previous) =>
        previous === height ? previous : height,
      );
      ensureFocusedFieldVisible();
    },
    [ensureFocusedFieldVisible],
  );
  useEffect(() => {
    ensureFocusedFieldVisible();
  }, [ensureFocusedFieldVisible, pagerHeaderHeight]);
  const handleStickyHeaderLayout = useCallback((event: LayoutChangeEvent) => {
    const height = Math.ceil(getLayoutHeight(event, stickyHeaderRef.current));
    setStickyHeaderHeight((previous) =>
      previous === height ? previous : height,
    );
  }, []);

  // Nothing to render when all tabs are hidden (e.g. web dapp mode)
  if (visibleTabKeys.length === 0) {
    return pagerMode ? (
      <Keyboard.AwareScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        bottomOffset={KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET}
        contentContainerStyle={{ paddingHorizontal: 20 }}
      >
        {pagerHeaderContent}
      </Keyboard.AwareScrollView>
    ) : null;
  }

  const tabs = (
    <SegmentControl
      fullWidth
      value={activeTab}
      options={tabOptions}
      onChange={(value) =>
        handleManualTabChange(value as IRecipientQuickSelectTab)
      }
    />
  );

  if (pagerMode) {
    return (
      <Stack
        ref={pagerViewportRef}
        flex={1}
        minHeight={0}
        onTouchStart={() => invalidateFocusMeasurement()}
        onWheel={() => invalidateFocusMeasurement()}
      >
        <CollapsiblePagerView
          ref={pagerRef}
          style={{
            flex: 1,
            ...(nativeSegmentedTabs
              ? { backgroundColor: theme.bgApp.val }
              : {}),
          }}
          initialPage={initialPagerIndex}
          headerHeight={pagerHeaderHeight}
          stickyHeaderHeight={stickyHeaderHeight}
          header={
            <Stack
              ref={pagerHeaderRef}
              px="$5"
              onLayout={handlePagerHeaderLayout}
            >
              {pagerHeaderContent}
            </Stack>
          }
          stickyHeader={
            nativeSegmentedTabs ? (
              <Stack height={56} bg="$bgApp" pointerEvents="none" />
            ) : (
              <Stack
                ref={stickyHeaderRef}
                px="$5"
                pt="$3"
                pb="$3"
                bg="$bgApp"
                onLayout={handleStickyHeaderLayout}
              >
                {tabs}
              </Stack>
            )
          }
          nativeTabBar={
            nativeSegmentedTabs
              ? {
                  items: tabOptions.map(({ label, value, testID }) => ({
                    key: value,
                    title: label,
                    testID,
                  })),
                  style: {
                    variant: 'segmented',
                    height: 56,
                    contentPaddingHorizontal: 20,
                    contentPaddingVertical: 12,
                    itemSpacing: 0,
                    fontSize: 14,
                    fontFamily: BRAND_FONT_NATIVE_FAMILY.medium,
                    backgroundColor: theme.bgStrong.val,
                    indicatorColor: theme.bgSegmentThumb.val,
                    activeTextColor: theme.text.val,
                    inactiveTextColor: theme.textSubdued.val,
                  },
                }
              : undefined
          }
          nestedScrollEnabled
          {...(platformEnv.isNative
            ? { nativeSmoothHeaderScrollEnabled: true }
            : {})}
          pageRetentionDistance={visibleTabKeys.length}
          onPageSelected={({ nativeEvent }) => {
            invalidateFocusMeasurement(true);
            const tab = visibleTabKeys[nativeEvent.position];
            if (tab) {
              pagerSelectedIndexRef.current = nativeEvent.position;
              pagerSelectedTabRef.current = tab;
              handleManualTabChange(tab);
            }
          }}
          onPageScrollStateChanged={({ nativeEvent }) => {
            if (nativeEvent.pageScrollState === 'dragging')
              invalidateFocusMeasurement(true);
          }}
        >
          {visibleTabKeys.map((tab) => (
            <Stack key={tab} flex={1} minHeight={0}>
              {tab === 'recent' && (activeTab === tab || visitedTabs.recent) ? (
                <RecentRecipients
                  nativeList
                  compact
                  accountId={accountId}
                  networkId={networkId}
                  searchKey={searchKey}
                  isSearchMode={isSearchMode}
                  onSelect={(params) => {
                    onInputTypeChange?.(EInputAddressChangeType.Manual);
                    onSelect?.({
                      ...params,
                      quickSelectTab: 'recent',
                      ...getSearchContext(),
                    });
                  }}
                  onMatchStatusChange={handleRecentMatchStatus}
                  onLastUsedDeriveTypeChange={setLastUsedDeriveType}
                  lookalikeAddresses={lookalikeAddresses}
                  onAddressesChange={reportAddresses.recent}
                />
              ) : null}
              {tab === 'account' &&
              (activeTab === tab || visitedTabs.account) ? (
                <AccountRecipients
                  nativeList
                  networkId={networkId}
                  accountNetwork={accountNetwork}
                  showNetworkBadge={showAccountNetworkBadge}
                  lookalikeAddresses={lookalikeAddresses}
                  onAddressesChange={reportAddresses.account}
                  senderDeriveType={senderDeriveType}
                  senderAddressForm={senderAddressForm}
                  lastUsedDeriveType={lastUsedDeriveType}
                  searchKey={searchKey}
                  debouncedSearchKey={effectiveDebouncedSearchKey}
                  isSearchMode={isSearchMode}
                  keylessWalletsOnly={keylessWalletsOnly}
                  onInputTypeChange={onInputTypeChange}
                  onSelect={({ address }) => {
                    setImmediateSearchKey(address);
                    onSelect?.({
                      address,
                      quickSelectTab: 'account',
                      ...getSearchContext(),
                    });
                  }}
                  onMatchStatusChange={handleAccountMatchStatus}
                />
              ) : null}
              {tab === 'addressBook' &&
              (activeTab === tab || visitedTabs.addressBook) ? (
                <AddressBookRecipients
                  nativeList
                  networkId={networkId}
                  lookalikeAddresses={lookalikeAddresses}
                  onAddressesChange={reportAddresses.addressBook}
                  searchKey={searchKey}
                  debouncedSearchKey={debouncedSearchKey}
                  isSearchMode={isSearchMode}
                  onInputTypeChange={onInputTypeChange}
                  onSelect={(params) =>
                    onSelect?.({
                      ...params,
                      quickSelectTab: 'addressBook',
                      ...getSearchContext(),
                    })
                  }
                  onMatchStatusChange={handleAddressBookMatchStatus}
                />
              ) : null}
            </Stack>
          ))}
        </CollapsiblePagerView>
      </Stack>
    );
  }

  return (
    <YStack mt="$3" gap="$3">
      {tabs}
      <Stack mx={-20} pb="$3">
        {/* Render active tab, or visited tabs (hidden with display:none to avoid unmount crashes) */}
        {!isRecentHidden && (activeTab === 'recent' || visitedTabs.recent) ? (
          <Stack display={activeTab === 'recent' ? 'flex' : 'none'}>
            <RecentRecipients
              compact
              accountId={accountId}
              networkId={networkId}
              searchKey={searchKey}
              isSearchMode={isSearchMode}
              onSelect={(params) => {
                // Reset input type to Manual to prevent auto-navigation from Recent tab
                onInputTypeChange?.(EInputAddressChangeType.Manual);
                onSelect?.({
                  ...params,
                  quickSelectTab: 'recent',
                  ...getSearchContext(),
                });
              }}
              onMatchStatusChange={handleRecentMatchStatus}
              onLastUsedDeriveTypeChange={setLastUsedDeriveType}
              lookalikeAddresses={lookalikeAddresses}
              onAddressesChange={reportAddresses.recent}
            />
          </Stack>
        ) : null}
        {activeTab === 'account' || visitedTabs.account ? (
          <Stack display={activeTab === 'account' ? 'flex' : 'none'}>
            <AccountRecipients
              networkId={networkId}
              showNetworkBadge={showAccountNetworkBadge}
              senderDeriveType={senderDeriveType}
              senderAddressForm={senderAddressForm}
              lastUsedDeriveType={lastUsedDeriveType}
              searchKey={searchKey}
              debouncedSearchKey={effectiveDebouncedSearchKey}
              isSearchMode={isSearchMode}
              keylessWalletsOnly={keylessWalletsOnly}
              lookalikeAddresses={lookalikeAddresses}
              onAddressesChange={reportAddresses.account}
              onInputTypeChange={onInputTypeChange}
              onSelect={({ address }) => {
                setImmediateSearchKey(address);
                onSelect?.({
                  address,
                  quickSelectTab: 'account',
                  ...getSearchContext(),
                });
              }}
              onMatchStatusChange={handleAccountMatchStatus}
            />
          </Stack>
        ) : null}
        {activeTab === 'addressBook' || visitedTabs.addressBook ? (
          <Stack display={activeTab === 'addressBook' ? 'flex' : 'none'}>
            <AddressBookRecipients
              networkId={networkId}
              searchKey={searchKey}
              debouncedSearchKey={debouncedSearchKey}
              isSearchMode={isSearchMode}
              lookalikeAddresses={lookalikeAddresses}
              onAddressesChange={reportAddresses.addressBook}
              onInputTypeChange={onInputTypeChange}
              onSelect={(params) =>
                onSelect?.({
                  ...params,
                  quickSelectTab: 'addressBook',
                  ...getSearchContext(),
                })
              }
              onMatchStatusChange={handleAddressBookMatchStatus}
            />
          </Stack>
        ) : null}
      </Stack>
    </YStack>
  );
}

export default memo(RecipientQuickSelect);
