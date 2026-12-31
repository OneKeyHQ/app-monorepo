import { memo, useCallback, useEffect, useMemo } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { useIntl } from 'react-intl';

import {
  ActionList,
  Divider,
  Empty,
  MatchSizeableText,
  SizableText,
  Spinner,
  Stack,
  XStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useKeylessSunset } from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessSunset';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { getDeactivatedWalletReasonForAddress } from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import { accountSelectorWalletVisualV2 } from '@onekeyhq/kit/src/views/AccountManagerStacks/pages/AccountSelectorStack/accountSelectorNativeListV2';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalAddressBookRoutes } from '@onekeyhq/shared/src/routes/addressBook';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import {
  QuickSelectListItemFrame,
  QuickSelectListSkeleton,
} from './QuickSelectListShared';
import {
  recipientBlockieVisual,
  recipientIdentityRow,
  recipientSnapshot,
  useRecipientNativeListTheme,
} from './recipientNativeList';
import {
  normalizeSearchKey,
  prioritizeNameThenAddressMatches,
} from './searchMatchUtils';
import { useRecentRecipientsData } from './useRecentRecipientsData';
import { useStableItemPress } from './useStableItemPress';

import type { RowActionEvent } from '@onekeyfe/react-native-native-list';

interface IRecentRecipientsProps {
  accountId?: string;
  networkId: string;
  onSelect?: (params: {
    address: string;
    memo?: string;
    note?: string;
  }) => void;
  searchKey?: string;
  isSearchMode?: boolean;
  compact?: boolean;
  nativeList?: boolean;
  onMatchStatusChange?: (hasMatches: boolean, matchCount: number) => void;
  onLastUsedDeriveTypeChange?: (deriveType: string | undefined) => void;
  refreshKey?: number;
}

type IQuickItem = {
  id?: string;
  name: string;
  address: string;
  memo?: string;
  note?: string;
  lastTransferTime?: number;
  lastTransferNetworkName?: string;
  isAddressBook?: boolean;
  walletName?: string;
  walletId?: string;
  wallet?: IDBWallet;
};

function QuickSelectListItemBase({
  item,
  onPress,
  formatRelativeTime,
  intl,
  networkId,
}: {
  item: IQuickItem;
  onPress?: (item: IQuickItem) => void;
  formatRelativeTime?: (time: number) => string;
  intl: ReturnType<typeof useIntl>;
  networkId: string;
}) {
  const navigation = useAppNavigation();
  const handlePress = useCallback(() => onPress?.(item), [item, onPress]);

  // Determine display mode based on available info
  const hasName = !!item.name;

  // Build primary text: Name or shortened address as identifier
  const primaryText = useMemo(() => {
    if (hasName) {
      return item.name;
    }
    return accountUtils.shortenAddress({ address: item.address });
  }, [hasName, item.name, item.address]);

  // Show network name badge only on EVM (where recipients may span multiple chains)
  const isEvmNetwork = networkUtils.isEvmNetwork({ networkId });
  const showNetworkBadge =
    isEvmNetwork && !hasName && !!item.lastTransferNetworkName;

  // Only show menu for items NOT already in address book
  // Lightning Network doesn't support address book
  const isLightningNetwork =
    networkUtils.isLightningNetworkByNetworkId(networkId);
  const showAddToAddressBook = !item.isAddressBook && !isLightningNetwork;

  const addToAddressBookLabel = intl.formatMessage({
    id: ETranslations.add_to_address_book__action,
  });

  const handleAddToAddressBook = useCallback(() => {
    navigation.pushModal(EModalRoutes.AddressBookModal, {
      screen: EModalAddressBookRoutes.EditItemModal,
      params: {
        address: item.address,
        networkId,
      },
    });
  }, [navigation, item.address, networkId]);

  const handleLongPress = useCallback(() => {
    if (!showAddToAddressBook) return;
    ActionList.show({
      title: primaryText,
      sections: [
        {
          items: [
            {
              label: addToAddressBookLabel,
              icon: 'BookOpenOutline',
              onPress: handleAddToAddressBook,
            },
          ],
        },
      ],
    });
  }, [
    showAddToAddressBook,
    primaryText,
    addToAddressBookLabel,
    handleAddToAddressBook,
  ]);

  return (
    <QuickSelectListItemFrame
      address={item.address}
      walletId={item.walletId}
      wallet={item.wallet}
      onPress={handlePress}
      onLongPress={platformEnv.isNative ? handleLongPress : undefined}
      testID={`recent-item-${item.address}`}
      primary={
        <XStack gap="$2" alignItems="center">
          <SizableText
            size="$bodyLgMedium"
            numberOfLines={1}
            flexShrink={1}
            minWidth="$20"
          >
            {primaryText}
          </SizableText>
          {item.isAddressBook && isEvmNetwork ? (
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              flexShrink={0}
              maxWidth="$32"
              numberOfLines={1}
            >
              EVM
            </SizableText>
          ) : null}
          {showNetworkBadge ? (
            <SizableText
              size="$bodySm"
              color="$textDisabled"
              flexShrink={0}
              maxWidth="$24"
              numberOfLines={1}
            >
              {item.lastTransferNetworkName}
            </SizableText>
          ) : null}
          {item.lastTransferTime && formatRelativeTime ? (
            <SizableText
              size="$bodySm"
              color="$textDisabled"
              flexShrink={0}
              numberOfLines={1}
            >
              {formatRelativeTime(item.lastTransferTime)}
            </SizableText>
          ) : null}
        </XStack>
      }
      secondary={
        <MatchSizeableText
          size="$bodyMd"
          color="$textSubdued"
          wordWrap="break-word"
        >
          {item.memo || item.note
            ? `${item.address} · ${accountUtils.shortenAddress({
                address: item.memo || item.note,
                leadingLength: 6,
                trailingLength: 4,
              })}`
            : item.address}
        </MatchSizeableText>
      }
      trailing={
        showAddToAddressBook ? (
          <ActionList
            title={primaryText}
            items={[
              {
                label: addToAddressBookLabel,
                icon: 'BookOpenOutline',
                onPress: handleAddToAddressBook,
              },
            ]}
            renderTrigger={
              <ListItem.IconButton
                icon="DotVerSolid"
                testID={`recent-menu-${item.address}`}
              />
            }
          />
        ) : null
      }
    />
  );
}

// Rows compare by data plus the `onPress` identity: the parent passes one
// stable handler (useStableItemPress), so a row only re-renders on real data
// changes yet never holds on to a stale callback.
const QuickSelectListItem = memo(
  QuickSelectListItemBase,
  (prevProps, nextProps) =>
    prevProps.onPress === nextProps.onPress &&
    prevProps.item.id === nextProps.item.id &&
    prevProps.item.address === nextProps.item.address &&
    prevProps.item.name === nextProps.item.name &&
    prevProps.item.memo === nextProps.item.memo &&
    prevProps.item.note === nextProps.item.note &&
    prevProps.item.lastTransferTime === nextProps.item.lastTransferTime &&
    prevProps.item.lastTransferNetworkName ===
      nextProps.item.lastTransferNetworkName &&
    prevProps.item.isAddressBook === nextProps.item.isAddressBook &&
    prevProps.item.walletName === nextProps.item.walletName &&
    prevProps.item.walletId === nextProps.item.walletId &&
    prevProps.item.wallet?.id === nextProps.item.wallet?.id &&
    prevProps.networkId === nextProps.networkId &&
    prevProps.intl.locale === nextProps.intl.locale &&
    prevProps.formatRelativeTime === nextProps.formatRelativeTime,
);

function RecentRecipients(props: IRecentRecipientsProps) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const {
    accountId,
    networkId,
    searchKey: rawSearchKey,
    isSearchMode,
    onSelect,
    compact = false,
    nativeList = false,
    onMatchStatusChange,
    onLastUsedDeriveTypeChange,
    refreshKey,
  } = props;

  const { formatDistanceToNowStrict } = useFormatDate();
  const nativeListTheme = useRecipientNativeListTheme();

  // Compact time format: "2h ago" / "3d ago" for Latin, "2小时前" / "3天前" for CJK
  const formatCompactTime = useCallback(
    (date: Date | number) => {
      const now = Date.now();
      const ts = typeof date === 'number' ? date : date.getTime();
      const diffMs = now - ts;
      const diffSec = Math.floor(diffMs / 1000);
      const diffMin = Math.floor(diffSec / 60);
      const diffHour = Math.floor(diffMin / 60);
      const diffDay = Math.floor(diffHour / 24);
      const diffMonth = Math.floor(diffDay / 30);
      const diffYear = Math.floor(diffDay / 365);

      // For CJK locales, use the localized strict format
      if (/^(zh|ja|ko)/.test(intl.locale)) {
        return formatDistanceToNowStrict(date);
      }

      // Short English-style format for all other locales
      if (diffYear > 0) return `${diffYear}y ago`;
      if (diffMonth > 0) return `${diffMonth}mo ago`;
      if (diffDay > 0) return `${diffDay}d ago`;
      if (diffHour > 0) return `${diffHour}h ago`;
      if (diffMin > 0) return `${diffMin}m ago`;
      return 'now';
    },
    [intl.locale, formatDistanceToNowStrict],
  );

  const {
    recentRecipients,
    isLoadingRecent,
    isLoadingMore,
    lastUsedDeriveType,
  } = useRecentRecipientsData({
    accountId,
    networkId,
    refreshKey,
  });

  useEffect(() => {
    onLastUsedDeriveTypeChange?.(lastUsedDeriveType);
  }, [lastUsedDeriveType, onLastUsedDeriveTypeChange]);

  const debouncedSearchKey = useDebounce(rawSearchKey, 300);
  const trimmedSearchKey = normalizeSearchKey(debouncedSearchKey);
  const isSearchActive = !!(isSearchMode && trimmedSearchKey);
  // Detect debounce gap: searchKey changed but debounce hasn't settled yet
  const isDebouncing = isSearchMode && rawSearchKey !== debouncedSearchKey;

  const filteredRecentRecipients = useMemo(() => {
    if (!isSearchActive) {
      return recentRecipients;
    }
    return prioritizeNameThenAddressMatches({
      items: recentRecipients,
      isNameMatch: (recipient) =>
        (recipient.walletAccountName
          ?.toLowerCase()
          .includes(trimmedSearchKey) ??
          false) ||
        (recipient.addressBookName?.toLowerCase().includes(trimmedSearchKey) ??
          false),
      isAddressMatch: (recipient) =>
        (recipient.input?.toLowerCase().includes(trimmedSearchKey) ?? false) ||
        (recipient.validAddress?.toLowerCase().includes(trimmedSearchKey) ??
          false),
    }).sorted;
  }, [isSearchActive, recentRecipients, trimmedSearchKey]);

  const recentWalletIds = useMemo(
    () =>
      Array.from(
        new Set(
          recentRecipients
            .map((recipient) => recipient.walletId)
            .filter((walletId): walletId is string => !!walletId),
        ),
      ),
    [recentRecipients],
  );
  const { result: recentWalletMap = new Map<string, IDBWallet>() } =
    usePromiseResult<Map<string, IDBWallet>>(
      async () => {
        if (recentWalletIds.length === 0) {
          return new Map();
        }

        const walletEntries = await Promise.all(
          recentWalletIds.map(async (walletId) => {
            try {
              const wallet = await backgroundApiProxy.serviceAccount.getWallet({
                walletId,
              });
              return [walletId, wallet] as const;
            } catch {
              return undefined;
            }
          }),
        );

        return new Map(
          walletEntries.filter(
            (entry): entry is readonly [string, IDBWallet] => !!entry,
          ),
        );
      },
      [recentWalletIds],
      { initResult: new Map(), undefinedResultIfError: true },
    );

  const { isSunset: isKeylessSunset } = useKeylessSunset();
  // Pre-compute deactivated-bot-wallet status for every recent recipient so
  // the per-tap check is a sync map lookup instead of an IPC round-trip.
  // Recipients without a walletId are external addresses and can't belong
  // to a bot wallet — they default to false.
  const { result: deactivatedRecipientWalletIds = new Set<string>() } =
    usePromiseResult<Set<string>>(
      async () => {
        if (recentWalletIds.length === 0) {
          return new Set();
        }
        try {
          const statusMap =
            await backgroundApiProxy.serviceAccount.getBotWalletDeactivationStatusMap(
              { walletIds: recentWalletIds },
            );
          return new Set(
            Object.entries(statusMap)
              .filter(([, isDeactivated]) => isDeactivated)
              .map(([walletId]) => walletId),
          );
        } catch {
          return new Set();
        }
      },
      [recentWalletIds],
      { initResult: new Set(), undefinedResultIfError: true },
    );

  const handleRecipientPress = useStableItemPress(async (item: IQuickItem) => {
    // Recents may include addresses that belong to a bot wallet
    // which has since been deactivated. Block selection so we
    // don't paste a dead address into the recipient input — show
    // a toast so the user understands why the row is rejected.
    // Fast path: recipients with a known walletId resolve via the
    // precomputed set (no IPC). Recipients without a walletId
    // (e.g. BTC fresh addresses) still need the async lookup.
    if (item.walletId) {
      if (
        isKeylessSunset &&
        accountUtils.isKeylessWallet({ walletId: item.walletId })
      ) {
        showBotWalletDisabledToast('beReceiver', 'keylessSunset');
        return;
      }
      if (deactivatedRecipientWalletIds.has(item.walletId)) {
        showBotWalletDisabledToast('beReceiver', 'bot');
        return;
      }
    } else {
      const blockReason = await getDeactivatedWalletReasonForAddress({
        networkId,
        address: item.address,
      });
      if (blockReason) {
        showBotWalletDisabledToast('beReceiver', blockReason);
        return;
      }
    }
    onSelect?.({
      address: item.address,
      memo: item.memo,
    });
  });

  const nativeItems = useMemo(
    () =>
      nativeList
        ? filteredRecentRecipients.map((recipient) => {
            const address = recipient.validAddress ?? recipient.input ?? '';
            return {
              id: address,
              name:
                recipient.addressBookName ?? recipient.walletAccountName ?? '',
              address,
              memo: recipient.recipientMemo,
              lastTransferTime: recipient.lastTransferTime,
              lastTransferNetworkName: recipient.lastTransferNetworkName,
              isAddressBook: recipient.isAddressBook,
              walletName: recipient.walletName,
              walletId: recipient.walletId,
              wallet: recipient.walletId
                ? recentWalletMap.get(recipient.walletId)
                : undefined,
            } satisfies IQuickItem;
          })
        : [],
    [nativeList, filteredRecentRecipients, recentWalletMap],
  );
  const nativeItemByKey = useMemo(
    () =>
      new Map(
        nativeItems.map((item, index) => [`${index}-${item.address}`, item]),
      ),
    [nativeItems],
  );
  const nativeSnapshot = useMemo(
    () =>
      recipientSnapshot(
        nativeItems.map((item, index) => {
          const hasName = !!item.name;
          const isEvmNetwork = networkUtils.isEvmNetwork({ networkId });
          const isLightningNetwork =
            networkUtils.isLightningNetworkByNetworkId(networkId);
          const showMenu = !item.isAddressBook && !isLightningNetwork;
          const titleSuffixes: NonNullable<
            Parameters<typeof recipientIdentityRow>[0]['titleSuffixes']
          >[number][] = [];
          if (item.isAddressBook && isEvmNetwork) {
            titleSuffixes.push({
              text: 'EVM',
              tone: 'secondary',
              maxWidth: 128,
            });
          } else if (isEvmNetwork && !hasName) {
            if (item.lastTransferNetworkName) {
              titleSuffixes.push({
                text: item.lastTransferNetworkName,
                tone: 'disabled',
                maxWidth: 96,
              });
            }
          }
          if (item.lastTransferTime) {
            titleSuffixes.push({
              text: formatCompactTime(item.lastTransferTime),
              tone: 'disabled',
            });
          }
          const note = item.memo
            ? ` · ${accountUtils.shortenAddress({
                address: item.memo,
                leadingLength: 6,
                trailingLength: 4,
              })}`
            : '';
          const blockie = recipientBlockieVisual(item.address);
          const walletVisual = item.wallet
            ? accountSelectorWalletVisualV2({
                wallet: item.wallet,
                badgeBackground: nativeListTheme.rowBackground,
                connectionColor: nativeListTheme.accent,
                theme: nativeListTheme,
              })
            : undefined;
          const leading =
            walletVisual?.kind === 'wallet'
              ? {
                  ...blockie,
                  overlays: [
                    ...(walletVisual.overlays?.filter(
                      (overlay) => overlay.position === 'topLeft',
                    ) ?? []),
                    {
                      position: 'bottomRight' as const,
                      size: 20,
                      padding: 2,
                      offset: 6,
                      backgroundColor: nativeListTheme.rowBackground,
                      image: walletVisual.image,
                      fallbackIcon: walletVisual.fallbackIcon,
                      text: walletVisual.fallbackText,
                    },
                  ],
                }
              : blockie;
          return recipientIdentityRow({
            key: `${index}-${item.address}`,
            testID: `recent-item-${item.address}`,
            address: item.address,
            leading,
            name: item.name,
            secondary: `${item.address}${note}`,
            titleSuffixes: titleSuffixes.length ? titleSuffixes : undefined,
            longPressActionKey: showMenu ? 'menu' : undefined,
            trailing: showMenu
              ? [{ kind: 'menu', actionKey: 'menu' }]
              : undefined,
          });
        }),
        nativeListTheme,
      ),
    [nativeItems, networkId, formatCompactTime, nativeListTheme],
  );
  const showNativeMenu = useCallback(
    (item: IQuickItem, event: RowActionEvent) => {
      const isLightningNetwork =
        networkUtils.isLightningNetworkByNetworkId(networkId);
      if (item.isAddressBook || isLightningNetwork) return;
      const primaryText =
        item.name || accountUtils.shortenAddress({ address: item.address });
      ActionList.show({
        triggerRect: event.anchor?.windowRect,
        triggerPosition: event.anchor ? undefined : event.windowPoint,
        title: primaryText,
        sections: [
          {
            items: [
              {
                label: intl.formatMessage({
                  id: ETranslations.add_to_address_book__action,
                }),
                icon: 'BookOpenOutline',
                onPress: () => {
                  navigation.pushModal(EModalRoutes.AddressBookModal, {
                    screen: EModalAddressBookRoutes.EditItemModal,
                    params: { address: item.address, networkId },
                  });
                },
              },
            ],
          },
        ],
      });
    },
    [intl, navigation, networkId],
  );

  // Notify parent of match status and count.
  // Skip during debounce — parent resets tabMatchStatus to null on
  // searchKey change, so allReported stays false until we re-report.
  useEffect(() => {
    if (isDebouncing) return;
    onMatchStatusChange?.(
      filteredRecentRecipients.length > 0,
      filteredRecentRecipients.length,
    );
  }, [filteredRecentRecipients.length, onMatchStatusChange, isDebouncing]);

  const renderContent = useCallback(() => {
    if (!filteredRecentRecipients.length && isLoadingRecent) {
      return <QuickSelectListSkeleton />;
    }
    if (filteredRecentRecipients.length > 0) {
      return filteredRecentRecipients.map((recipient) => {
        const canonicalAddress =
          recipient.validAddress ?? recipient.input ?? '';
        return (
          <QuickSelectListItem
            key={canonicalAddress}
            item={{
              id: canonicalAddress,
              name:
                recipient.addressBookName ?? recipient.walletAccountName ?? '',
              address: canonicalAddress,
              memo: recipient.recipientMemo,
              lastTransferTime: recipient.lastTransferTime,
              lastTransferNetworkName: recipient.lastTransferNetworkName,
              isAddressBook: recipient.isAddressBook,
              walletName: recipient.walletName,
              walletId: recipient.walletId,
              wallet: recipient.walletId
                ? recentWalletMap.get(recipient.walletId)
                : undefined,
            }}
            intl={intl}
            networkId={networkId}
            formatRelativeTime={formatCompactTime}
            onPress={handleRecipientPress}
          />
        );
      });
    }
    if (isSearchActive) {
      return (
        <Empty
          mt="$3"
          icon="SearchOutline"
          title={intl.formatMessage({
            id: ETranslations.no_search_results__title,
          })}
        />
      );
    }
    return (
      <Empty
        mt="$3"
        icon="ClockTimeHistoryOutline"
        title={intl.formatMessage({
          id: ETranslations.transfer_recent_transfers,
        })}
        description={intl.formatMessage({
          id: ETranslations.transfer_recent_transfers_empty,
        })}
      />
    );
  }, [
    filteredRecentRecipients,
    formatCompactTime,
    intl,
    isLoadingRecent,
    isSearchActive,
    networkId,
    handleRecipientPress,
    recentWalletMap,
  ]);

  let nativeEmpty = (
    <Empty
      mt="$3"
      icon="ClockTimeHistoryOutline"
      title={intl.formatMessage({
        id: ETranslations.transfer_recent_transfers,
      })}
      description={intl.formatMessage({
        id: ETranslations.transfer_recent_transfers_empty,
      })}
    />
  );
  if (isSearchActive) {
    nativeEmpty = (
      <Empty
        mt="$3"
        icon="SearchOutline"
        title={intl.formatMessage({
          id: ETranslations.no_search_results__title,
        })}
      />
    );
  }
  if (!nativeItems.length && isLoadingRecent) {
    nativeEmpty = <QuickSelectListSkeleton />;
  }

  if (nativeList) {
    return (
      <NativeList
        style={{ flex: 1 }}
        snapshot={nativeSnapshot}
        keyboardShouldPersistTaps="handled"
        listEmpty={nativeEmpty}
        listFooter={
          isLoadingMore ? (
            <XStack justifyContent="center" py="$3">
              <Spinner size="small" />
            </XStack>
          ) : null
        }
        onRowAction={(event) => {
          const item = event.rowKey
            ? nativeItemByKey.get(event.rowKey)
            : undefined;
          if (!item) return;
          if (event.actionKey === 'press') void handleRecipientPress(item);
          if (event.actionKey === 'menu') showNativeMenu(item, event);
        }}
      />
    );
  }

  return (
    <Stack mx={compact ? 0 : -20}>
      {compact ? null : <Divider mb="$5" borderColor="$borderSubdued" />}
      {compact ? null : (
        <SizableText size="$bodyMd" color="$textSubdued" mb="$2" ml="$5">
          {intl.formatMessage({ id: ETranslations.transfer_recent_transfers })}
        </SizableText>
      )}
      {renderContent()}
      {isLoadingMore ? (
        <XStack justifyContent="center" py="$3">
          <Spinner size="small" />
        </XStack>
      ) : null}
    </Stack>
  );
}

export default RecentRecipients;
