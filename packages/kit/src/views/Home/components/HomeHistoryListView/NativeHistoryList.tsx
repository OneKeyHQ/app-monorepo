import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';
import { View } from 'react-native';

import type { IKeyOfIcons } from '@onekeyhq/components';
import {
  ActionList,
  Stack,
  useScrollContentTabBarOffset,
  useTheme,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { EmptySearch } from '@onekeyhq/kit/src/components/Empty';
import { EmptyHistory } from '@onekeyhq/kit/src/components/Empty/EmptyHistory';
import { HistoryLoadingView } from '@onekeyhq/kit/src/components/Loading';
import { ListFooterComponent } from '@onekeyhq/kit/src/components/TxHistoryListView';
import TxHistoryAddressInfo from '@onekeyhq/kit/src/components/TxHistoryListView/TxHistoryAddressInfo';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useReplaceTx } from '@onekeyhq/kit/src/hooks/useReplaceTx';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  useAddressesInfoAtom,
  useSearchKeyAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/historyList';
import {
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import {
  buildAddressMapInfoKey,
  convertToSectionGroups,
  getFilteredHistoryBySearchKey,
  getHistoryTxDisplayStatus,
  setHistoryNativeSymbol,
} from '@onekeyhq/shared/src/utils/historyUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { promiseAllSettledEnhanced } from '@onekeyhq/shared/src/utils/promiseUtils';
import type { IAddressBadge } from '@onekeyhq/shared/types/address';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EDecodedTxStatus, EReplaceTxType } from '@onekeyhq/shared/types/tx';

import { useHomeNativeListTheme } from '../../hooks/useHomeNativeListTheme';
import { useHomeNativeRefresh } from '../../hooks/useHomeNativeRefresh';
import {
  FREEZE_ENGAGE_OFFSET,
  FREEZE_RELEASE_OFFSET,
} from '../../pages/hooks/historyTopFreezeUtils';
import {
  historySectionKey,
  prepareHomeNativeListSnapshot,
} from '../homeNativeListSnapshot';

import {
  buildHistoryActivityRow,
  formatHistoryNumber,
} from './historyActivityRows';

import type { IHistoryNetworkBadge } from './historyActivityRows';
import type { IHomeHistoryListViewProps } from './types';
import type {
  ActivityRow,
  FooterAction,
  NativeListActionAnchor,
  NativeListRef,
  NativeListSnapshot,
  RowActionEvent,
  RowModel,
} from '@onekeyfe/react-native-native-list';
import type { LayoutChangeEvent, ViewInstance } from 'react-native';

// NativeList applies this inset to the rows and to its header and empty slots.
// Web activity rows carry the same 8px as their own margin instead.
const getHistoryListContentInset = () => (platformEnv.isNative ? 8 : 0);

type IHistoryNetworkData = {
  vault: Awaited<
    ReturnType<typeof backgroundApiProxy.serviceNetwork.getVaultSettings>
  >;
  token: Awaited<
    ReturnType<typeof backgroundApiProxy.serviceToken.getNativeToken>
  >;
};
// A network's vault settings and native asset don't change with the rows shown. The list remounts whenever the
// history filter changes (its key is the filter identity), so a per-mount cache made every row's fee disappear and
// come back after each filter change (OK-69450). Keep what was read for the life of the app, for the first frame of
// the next mount; each mount still reads it again.
const historyNetworkDataCache = new Map<string, IHistoryNetworkData>();
// When each kept entry's read started: reads of one network can land out of order (a pull to refresh while a
// mount's read is still out), and one that started earlier never replaces one that started later.
const historyNetworkDataReadStarts = new Map<string, number>();
let historyNetworkDataReadCount = 0;

function readCachedHistoryNetworkData(networkRequestIdentity: string) {
  const { targets } = JSON.parse(networkRequestIdentity) as {
    targets: [string, unknown][];
  };
  return Object.fromEntries(
    targets.flatMap(([key]) => {
      const value = historyNetworkDataCache.get(key);
      return value ? [[key, value] as const] : [];
    }),
  );
}

// The names an address goes by (address book, wallet accounts), kept the same way for the next mount's first frame:
// after a filter change its rows showed bare addresses until the names were read again (OK-69560). Each mount still
// reads them. Only names found are kept, and past the limit the least recently read go first, so a long session
// doesn't keep every address it showed.
const HISTORY_ADDRESS_LABEL_LIMIT = 200;
const historyAddressLabelCache = new Map<string, string>();
// Reads land out of order, as for the network data above: one that started earlier never replaces the latest that came
// back for its address, whether that found a name or none. An address is tracked only while its reads are out.
const historyAddressLabelReads = new Map<
  string,
  { out: number; latest: number }
>();
let historyAddressLabelReadCount = 0;
// Names also change while no list is mounted (an address-book entry edited in Settings), so the kept ones are dropped
// for as long as the app runs, and a read that started before the last drop stays out of the cache.
let historyAddressLabelDroppedAt = 0;
let historyAddressLabelDropRegistered = false;

function registerHistoryAddressLabelDrop() {
  if (historyAddressLabelDropRegistered) return;
  historyAddressLabelDropRegistered = true;
  const drop = () => {
    historyAddressLabelCache.clear();
    historyAddressLabelDroppedAt = historyAddressLabelReadCount;
  };
  appEventBus.on(EAppEventBusNames.WalletUpdate, drop);
  appEventBus.on(EAppEventBusNames.AccountUpdate, drop);
  appEventBus.on(EAppEventBusNames.AddressBookUpdate, drop);
}

function startHistoryAddressLabelRead(key: string) {
  historyAddressLabelReadCount += 1;
  const reads = historyAddressLabelReads.get(key) ?? { out: 0, latest: 0 };
  reads.out += 1;
  historyAddressLabelReads.set(key, reads);
  return historyAddressLabelReadCount;
}

// `found` is left out for a read that failed, which changes nothing kept.
function settleHistoryAddressLabelRead(
  key: string,
  readStart: number,
  found?: { label?: string },
) {
  const reads = historyAddressLabelReads.get(key);
  if (!reads) return;
  if (
    found &&
    readStart > reads.latest &&
    readStart > historyAddressLabelDroppedAt
  ) {
    reads.latest = readStart;
    // Set again at the end, so the limit lets the least recently read go first.
    historyAddressLabelCache.delete(key);
    if (found.label) {
      historyAddressLabelCache.set(key, found.label);
      if (historyAddressLabelCache.size > HISTORY_ADDRESS_LABEL_LIMIT) {
        const [oldest] = historyAddressLabelCache.keys();
        historyAddressLabelCache.delete(oldest);
      }
    }
  }
  reads.out -= 1;
  if (!reads.out) historyAddressLabelReads.delete(key);
}

function readCachedHistoryAddressLabels(addressRequestIdentity: string) {
  const { targets } = JSON.parse(addressRequestIdentity) as {
    targets: [string, unknown][];
  };
  return Object.fromEntries(
    targets.flatMap(([key]) => {
      const label = historyAddressLabelCache.get(key);
      return label ? [[key, label] as const] : [];
    }),
  );
}

type IPendingActions = {
  actions: FooterAction[];
  onAction: (event: RowActionEvent) => void;
};

function PendingActionsController({
  history,
  onUpdate,
}: {
  history: IAccountHistoryTx;
  onUpdate: (key: string, actions?: IPendingActions) => void;
}) {
  const intl = useIntl();
  const replacement = useReplaceTx({ historyTx: history });
  const {
    canReplaceTx,
    canCancelTx,
    cancelTxEnabled,
    speedUpCancelEnabled,
    checkSpeedUpStateEnabled,
    handleReplaceTx,
    handleCheckSpeedUpState,
  } = replacement;
  const actions = useMemo<FooterAction[]>(() => {
    const result: FooterAction[] = [];
    if (canReplaceTx && canCancelTx) {
      result.push({
        key: 'speed-up',
        label: intl.formatMessage({ id: ETranslations.global_speed_up }),
        tone: 'primary',
      });
      if (cancelTxEnabled)
        result.push({
          key: 'cancel',
          label: intl.formatMessage({ id: ETranslations.global_cancel }),
        });
    } else if (canReplaceTx && speedUpCancelEnabled)
      result.push({
        key: 'speed-up',
        label: intl.formatMessage({ id: ETranslations.speed_up_cancellation }),
        tone: 'primary',
      });
    if (checkSpeedUpStateEnabled)
      result.push({
        key: 'check-speed-up',
        label: intl.formatMessage({
          id: ETranslations.tx_accelerate_order_inquiry_label,
        }),
        tone: 'primary',
      });
    return result;
  }, [
    canReplaceTx,
    canCancelTx,
    cancelTxEnabled,
    speedUpCancelEnabled,
    checkSpeedUpStateEnabled,
    intl,
  ]);
  const onAction = useCallback(
    (event: RowActionEvent) => {
      if (
        !actions.some(
          (action) => action.key === event.actionKey && !action.disabled,
        )
      )
        return;
      if (event.actionKey === 'cancel') {
        void handleReplaceTx({ replaceType: EReplaceTxType.Cancel });
        return;
      }
      if (event.actionKey === 'check-speed-up') {
        void handleCheckSpeedUpState();
        return;
      }
      if (
        networkUtils.isBTCNetwork(history.decodedTx.networkId) &&
        canCancelTx
      ) {
        ActionList.show({
          title: intl.formatMessage({ id: ETranslations.global_speed_up }),
          triggerRect: event.anchor?.windowRect,
          sections: [
            {
              items: [
                {
                  label: 'RBF (coming soon)',
                  icon: 'RepeatOutline',
                  disabled: true,
                },
              ],
            },
            {
              items: [
                {
                  label: intl.formatMessage(
                    {
                      id: ETranslations.tx_accelerate_accelerator_selector_item_label,
                    },
                    { name: 'F2Pool' },
                  ),
                  icon: 'F2PoolSolid' as IKeyOfIcons,
                  onPress: () =>
                    handleReplaceTx({ replaceType: EReplaceTxType.SpeedUp }),
                },
              ],
            },
          ],
        });
      } else void handleReplaceTx({ replaceType: EReplaceTxType.SpeedUp });
    },
    [
      actions,
      handleReplaceTx,
      handleCheckSpeedUpState,
      history.decodedTx.networkId,
      canCancelTx,
      intl,
    ],
  );
  useEffect(() => {
    onUpdate(history.id, { actions, onAction });
  }, [history.id, actions, onAction, onUpdate]);
  useEffect(() => () => onUpdate(history.id), [history.id, onUpdate]);
  return null;
}

export function NativeHistoryList(
  props: IHomeHistoryListViewProps & {
    refreshEnabled?: boolean;
    isAllNetworks?: boolean;
    hideUndatedHeaders?: boolean;
    webScrollHost?: HTMLElement | null;
    webContentPadding?: { top: number; bottom: number };
  },
) {
  const {
    data,
    tableLayout: requestedTableLayout,
    initialized,
    frozenTopEnabled,
    observeFrozenTop,
    onAwayFromTopChange,
    ListHeaderComponent,
    onEndReached,
    isLoadingMore,
    hasMore,
    onPressHistory,
    hideValue,
    showIcon = true,
    refreshEnabled = true,
    webScrollHost,
    webContentPadding,
  } = props;
  const [nativeListWidth, setNativeListWidth] = useState(0);
  const handleNativeLayout = useCallback((event: LayoutChangeEvent) => {
    setNativeListWidth(event.nativeEvent.layout.width);
  }, []);
  const tableLayout =
    requestedTableLayout ??
    (platformEnv.isNative ? nativeListWidth >= 768 : false);
  const intl = useIntl();
  const nativeListTheme = useHomeNativeListTheme();
  const componentTheme = useTheme();
  const isDark = useThemeVariant() === 'dark';
  const theme = useMemo(
    () =>
      platformEnv.isNative
        ? nativeListTheme
        : {
            ...nativeListTheme,
            cautionBackground: componentTheme.bgCaution.val,
            accent: componentTheme.focusRing.val,
            imageFallbackBackground: tableLayout
              ? undefined
              : componentTheme.gray5.val,
          },
    [nativeListTheme, componentTheme, tableLayout],
  );
  const bottom = useScrollContentTabBarOffset();
  const { refreshing, onRefresh: triggerRefresh } = useHomeNativeRefresh();
  const [networkMetadataRetry, setNetworkMetadataRetry] = useState(0);
  const onRefresh = useCallback(() => {
    setNetworkMetadataRetry((value) => value + 1);
    triggerRefresh();
  }, [triggerRefresh]);
  const [searchKey] = useSearchKeyAtom();
  const [addressesInfo] = useAddressesInfoAtom();
  const [settings] = useSettingsPersistAtom();
  const [settingsValue] = useSettingsValuePersistAtom();
  const effectiveHideValue = !!hideValue && settingsValue.hideValue;
  const {
    activeAccount: { network },
  } = useActiveAccount({ num: 0 });
  const isAllNetworks = props.isAllNetworks ?? network?.isAllNetworks;
  const filtered = useMemo(
    () => getFilteredHistoryBySearchKey({ history: data, searchKey }),
    [data, searchKey],
  );
  const networkTargets = useMemo(
    () => [
      ...new Map(
        filtered.map((history) => {
          const { networkId, accountId } = history.decodedTx;
          return [
            JSON.stringify([networkId, accountId]),
            { networkId, accountId },
          ] as const;
        }),
      ).entries(),
    ],
    [filtered],
  );
  const networkRequestIdentity = JSON.stringify({
    scope: props.frozenTopIdentityKey,
    targets: networkTargets.toSorted(([a], [b]) => a.localeCompare(b)),
    retry: networkMetadataRetry,
  });
  // Each mount and each pull to refresh still reads every network once, so an
  // edited network's symbol or a lookup that came back without one comes right.
  const revalidatedRef = useRef({
    retry: networkMetadataRetry,
    keys: new Set<string>(),
  });
  const { result: readNetworkData } = usePromiseResult(
    async () => {
      // This JSON is produced locally above; derive requests from its identity so
      // value-only row updates never restart metadata queries.
      const { targets, retry } = JSON.parse(networkRequestIdentity) as {
        targets: [string, { networkId: string; accountId: string }][];
        retry: number;
      };
      if (revalidatedRef.current.retry !== retry) {
        revalidatedRef.current = { retry, keys: new Set() };
      }
      const revalidated = revalidatedRef.current.keys;
      const cache = historyNetworkDataCache;
      // Reads without a native symbol serve this render only and are tried again
      const incomplete = new Map<string, IHistoryNetworkData>();
      await promiseAllSettledEnhanced(
        targets
          .filter(([key]) => !revalidated.has(key))
          .map(([key, target]) => async () => {
            historyNetworkDataReadCount += 1;
            const readStart = historyNetworkDataReadCount;
            const [vault, token] = await Promise.all([
              backgroundApiProxy.serviceNetwork.getVaultSettings({
                networkId: target.networkId,
              }),
              backgroundApiProxy.serviceToken.getNativeToken(target),
            ]);
            if (!token?.symbol) {
              incomplete.set(key, { vault, token });
              return;
            }
            revalidated.add(key);
            if ((historyNetworkDataReadStarts.get(key) ?? 0) > readStart)
              return;
            historyNetworkDataReadStarts.set(key, readStart);
            cache.set(key, { vault, token });
            setHistoryNativeSymbol(target.networkId, token.symbol);
          }),
        { concurrency: 4, continueOnError: true },
      );
      return Object.fromEntries(
        targets.flatMap(([key]) => {
          const value = cache.get(key) ?? incomplete.get(key);
          return value ? [[key, value] as const] : [];
        }),
      );
    },
    [networkRequestIdentity],
    { revalidateOnReconnect: true },
  );
  // What any mount has read draws at once, also for rows that arrive after the
  // first frame (a filtered list often mounts empty); a read without a native
  // symbol only fills what nothing has read yet.
  const networkData = useMemo(
    () => ({
      ...readNetworkData,
      ...readCachedHistoryNetworkData(networkRequestIdentity),
    }),
    [networkRequestIdentity, readNetworkData],
  );
  const localNetworkLogos = useMemo(
    () =>
      Object.fromEntries(
        [
          ...new Set(filtered.map((history) => history.decodedTx.networkId)),
        ].map((networkId) => [
          networkId,
          networkUtils.getLocalNetworkInfo(networkId)?.logoURI,
        ]),
      ),
    [filtered],
  );
  // Render rows from transaction and preset logos immediately. Only missing
  // badges need an asynchronous lookup in the background runtime.
  const missingBadgeNetworkIds = useMemo(
    () =>
      isAllNetworks
        ? [
            ...new Set(
              filtered
                .filter(
                  (history) =>
                    !history.decodedTx.networkLogoURI &&
                    !localNetworkLogos[history.decodedTx.networkId],
                )
                .map((history) => history.decodedTx.networkId),
            ),
          ].toSorted()
        : [],
    [filtered, localNetworkLogos, isAllNetworks],
  );
  const badgeRequestIdentity = JSON.stringify({
    scope: props.frozenTopIdentityKey,
    networkIds: missingBadgeNetworkIds,
    retry: networkMetadataRetry,
  });
  const badgeCacheRef = useRef(new Map<string, IHistoryNetworkBadge>());
  const { result: fetchedBadges } = usePromiseResult(
    async () => {
      const { networkIds } = JSON.parse(badgeRequestIdentity) as {
        networkIds: string[];
      };
      const cache = badgeCacheRef.current;
      await promiseAllSettledEnhanced(
        networkIds
          .filter((networkId) => !cache.has(networkId))
          .map((networkId) => async () => {
            const result =
              await backgroundApiProxy.serviceNetwork.getNetworkSafe({
                networkId,
              });
            if (result?.id !== networkId) return;
            const letter = result.isCustomNetwork
              ? Array.from(result.name.trim())[0]?.toUpperCase()
              : undefined;
            const logoURI = result.isCustomNetwork ? undefined : result.logoURI;
            // Cache only usable badges; failed or empty lookups remain
            // eligible for refresh and reconnect retries.
            if (logoURI || letter) cache.set(networkId, { logoURI, letter });
          }),
        { concurrency: 4, continueOnError: true },
      );
      return Object.fromEntries(
        networkIds.flatMap((networkId) => {
          const badge = cache.get(networkId);
          return badge ? [[networkId, badge] as const] : [];
        }),
      );
    },
    [badgeRequestIdentity],
    { revalidateOnReconnect: true },
  );
  // Async badge results rebuild the snapshot with stable row keys, allowing
  // NativeList to update the affected visuals without remounting the list.
  const models = useMemo(
    () =>
      new Map(
        filtered.map((history) => [
          history.id,
          buildHistoryActivityRow({
            history,
            intl,
            tableLayout,
            isUTXO:
              networkData?.[
                JSON.stringify([
                  history.decodedTx.networkId,
                  history.decodedTx.accountId,
                ])
              ]?.vault?.isUtxo,
            localWallet:
              networkData?.[
                JSON.stringify([
                  history.decodedTx.networkId,
                  history.decodedTx.accountId,
                ])
              ]?.vault?.localWallet,
            hideValue: effectiveHideValue,
            currency: settings.currencyInfo.symbol,
            isAllNetworks,
            networkBadge: {
              logoURI:
                localNetworkLogos[history.decodedTx.networkId] ||
                fetchedBadges?.[history.decodedTx.networkId]?.logoURI,
              letter: fetchedBadges?.[history.decodedTx.networkId]?.letter,
              textColor: theme.primaryText,
              backgroundColor: theme.rowBackground,
            },
            tokenFallbackTheme: {
              inverseBackground: theme.inverseBackground,
              inverseText: theme.inverseText,
            },
          }),
        ]),
      ),
    [
      filtered,
      intl,
      tableLayout,
      networkData,
      localNetworkLogos,
      fetchedBadges,
      effectiveHideValue,
      settings.currencyInfo.symbol,
      isAllNetworks,
      theme.primaryText,
      theme.rowBackground,
      theme.inverseBackground,
      theme.inverseText,
    ],
  );
  const addressTargets = useMemo(
    () => [
      ...new Map(
        filtered
          .map((history) => {
            const address = models.get(history.id)?.address ?? '';
            const networkId = history.decodedTx.networkId;
            return [
              buildAddressMapInfoKey({ networkId, address }),
              { networkId, address },
            ] as const;
          })
          .filter(([, target]) => !!target.address),
      ).entries(),
    ],
    [filtered, models],
  );
  const addressRequestIdentity = JSON.stringify({
    scope: props.frozenTopIdentityKey,
    targets: addressTargets.toSorted(([a], [b]) => a.localeCompare(b)),
  });
  const addressCacheRef = useRef(new Map<string, string | undefined>());
  const { result: readLabels, run: refreshLabels } =
    usePromiseResult(async () => {
      const { targets } = JSON.parse(addressRequestIdentity) as {
        targets: [string, { networkId: string; address: string }][];
      };
      const cache = addressCacheRef.current;
      await promiseAllSettledEnhanced(
        targets
          .filter(([key]) => !cache.has(key))
          .map(([key, target]) => async () => {
            const readStart = startHistoryAddressLabelRead(key);
            let found: { label?: string } | undefined;
            try {
              const result =
                await backgroundApiProxy.serviceAccountProfile.queryAddress({
                  ...target,
                  enableAddressBook: true,
                  enableWalletName: true,
                  skipValidateAddress: true,
                });
              const label = result.addressBookName || result.walletAccountName;
              cache.set(key, label);
              found = { label };
            } finally {
              settleHistoryAddressLabelRead(key, readStart, found);
            }
          }),
        { concurrency: 4, continueOnError: true },
      );
      // A read that failed leaves its address out, so a name kept from an earlier mount stays.
      return Object.fromEntries(
        targets.flatMap(([key]) =>
          cache.has(key) ? [[key, cache.get(key)] as const] : [],
        ),
      );
    }, [addressRequestIdentity]);
  // This mount's reads win once they are in, also where a name was dropped.
  const localLabels = useMemo(
    () => ({
      ...readCachedHistoryAddressLabels(addressRequestIdentity),
      ...readLabels,
    }),
    [addressRequestIdentity, readLabels],
  );
  useEffect(() => {
    // Ahead of this list's own refresh, so the drop comes first on each change.
    registerHistoryAddressLabelDrop();
    const update = async () => {
      addressCacheRef.current = new Map();
      await backgroundApiProxy.serviceAccount.clearAccountNameFromAddressCache();
      await refreshLabels({ alwaysSetState: true });
    };
    appEventBus.on(EAppEventBusNames.WalletUpdate, update);
    appEventBus.on(EAppEventBusNames.AccountUpdate, update);
    appEventBus.on(EAppEventBusNames.AddressBookUpdate, update);
    return () => {
      appEventBus.off(EAppEventBusNames.WalletUpdate, update);
      appEventBus.off(EAppEventBusNames.AccountUpdate, update);
      appEventBus.off(EAppEventBusNames.AddressBookUpdate, update);
    };
  }, [refreshLabels]);
  const pendingActionsRef = useRef(new Map<string, IPendingActions>());
  const [pendingActions, setPendingActions] = useState(
    new Map<string, FooterAction[]>(),
  );
  const updatePending = useCallback((key: string, value?: IPendingActions) => {
    if (value) pendingActionsRef.current.set(key, value);
    else pendingActionsRef.current.delete(key);
    setPendingActions((previous) => {
      if (isEqual(previous.get(key), value?.actions)) return previous;
      const next = new Map(previous);
      if (value) next.set(key, value.actions);
      else next.delete(key);
      return next;
    });
  }, []);
  const sections = useMemo(
    () =>
      convertToSectionGroups({
        items: filtered,
        formatDate: (date) =>
          formatDate(new Date(date), { hideTimeForever: true }),
        hideUndatedHeaders: props.hideUndatedHeaders,
      }),
    [filtered, props.hideUndatedHeaders],
  );
  const rows = useMemo<RowModel[]>(
    () =>
      sections.flatMap((section, sectionIndex) => {
        const pending =
          getHistoryTxDisplayStatus(section.data[0]) ===
          EDecodedTxStatus.Pending;
        const sectionKey =
          pending || section.title
            ? historySectionKey(section.data[0].id)
            : undefined;
        const headers: RowModel[] = [];
        if (sectionKey) {
          headers.push({
            key: sectionKey,
            type: 'sectionHeader',
            variant: platformEnv.isNative ? undefined : 'history',
            sectionKey,
            height:
              (sectionIndex === 0 ? 32 : 52) +
              (pending && platformEnv.isNative ? 4 : 0),
            // The header pairs its height with unscaled padding and lineHeight,
            // so it must not take Android's legacy sub-400dp 0.9 scale (OK-66072).
            heightRounding: 'nearest',
            ...(!platformEnv.isNative ? { pressDisabled: true } : {}),
            titleLoading: pending,
            title: pending
              ? intl.formatMessage({ id: ETranslations.global_confirming })
              : section.title || intl.formatMessage({ id: section.titleKey }),
            style: {
              container: { contentVerticalAlignment: 'bottom' },
              horizontalPadding: 20 - getHistoryListContentInset(),
              verticalPadding: 8,
              title: {
                fontSize: 12,
                lineHeight: 16,
                fontWeight: 'semibold',
                color: pending ? theme.caution : theme.secondaryText,
              },
            },
          });
        }
        return [
          ...headers,
          ...section.data.map((history): ActivityRow => {
            const model = models.get(history.id);
            if (!model)
              throw new OneKeyLocalError('Missing native history row model');
            const addressKey = buildAddressMapInfoKey({
              networkId: history.decodedTx.networkId,
              address: model.address,
            });
            const badge = addressesInfo[addressKey];
            const localLabel = badge?.label || localLabels?.[addressKey];
            // A label replaces the address part and keeps the text in front
            // of it; the label itself may hold any characters.
            const description = localLabel
              ? `${model.descriptionPrefix}${localLabel}`
              : model.row.description;
            const info =
              networkData?.[
                JSON.stringify([
                  history.decodedTx.networkId,
                  history.decodedTx.accountId,
                ])
              ];
            let leading = model.row.leading;
            let secondaryLeading = model.row.secondaryLeading;
            const amounts =
              !platformEnv.isNative && tableLayout
                ? model.row.amounts?.map((amount) =>
                    amount.leading?.kind === 'token' && amount.leading.image
                      ? {
                          ...amount,
                          leading: {
                            ...amount.leading,
                            backgroundColor: isDark
                              ? componentTheme.neutral6Dark.val
                              : componentTheme.bgApp.val,
                            borderColor: isDark
                              ? componentTheme.neutral2Dark.val
                              : undefined,
                          },
                        }
                      : amount,
                  )
                : model.row.amounts;
            if (
              !platformEnv.isNative &&
              tableLayout &&
              leading?.kind === 'token'
            ) {
              leading = {
                ...leading,
                backgroundColor: componentTheme.gray2.val,
                borderColor: componentTheme.gray3.val,
                fallbackIcon: leading.fallbackIcon
                  ? {
                      ...leading.fallbackIcon,
                      tintColor: componentTheme.icon.val,
                    }
                  : undefined,
              };
            } else if (
              !platformEnv.isNative &&
              !tableLayout &&
              leading?.kind === 'token' &&
              leading.image &&
              !model.row.secondaryLeading
            ) {
              leading = {
                ...leading,
                backgroundColor: isDark
                  ? componentTheme.neutral6Dark.val
                  : componentTheme.bgApp.val,
                borderColor: isDark
                  ? componentTheme.neutral2Dark.val
                  : undefined,
              };
            } else if (
              !platformEnv.isNative &&
              !tableLayout &&
              leading?.kind === 'icon'
            ) {
              leading = {
                ...leading,
                backgroundColor: componentTheme.gray5.val,
                tintColor: componentTheme.iconSubdued.val,
              };
            } else if (
              !platformEnv.isNative &&
              !tableLayout &&
              leading?.kind === 'token' &&
              !leading.image &&
              leading.fallbackIcon
            ) {
              leading = {
                ...leading,
                backgroundColor: isDark
                  ? componentTheme.neutral6Dark.val
                  : componentTheme.bgApp.val,
                borderColor: isDark
                  ? componentTheme.neutral2Dark.val
                  : undefined,
                fallbackIcon: {
                  ...leading.fallbackIcon,
                  tintColor: componentTheme.iconSubdued.val,
                },
              };
            }
            if (!platformEnv.isNative && !tableLayout && secondaryLeading) {
              [leading, secondaryLeading] = [leading, secondaryLeading].map(
                (source) =>
                  source?.kind === 'token'
                    ? {
                        ...source,
                        backgroundColor: isDark
                          ? componentTheme.neutral6Dark.val
                          : componentTheme.bgApp.val,
                        borderColor: isDark
                          ? componentTheme.neutral2Dark.val
                          : undefined,
                        fallbackIcon: source.fallbackIcon
                          ? {
                              ...source.fallbackIcon,
                              tintColor: componentTheme.iconSubdued.val,
                            }
                          : undefined,
                      }
                    : source,
              );
            }
            let height = model.row.height;
            if (!platformEnv.isNative && !tableLayout) {
              if (pending) {
                height = pendingActions.get(history.id)?.length
                  ? undefined
                  : 60;
              } else if (!showIcon) {
                height = props.inTabList ? 68 : 60;
              }
            }
            return {
              ...model.row,
              hideLeading: showIcon ? undefined : true,
              height,
              style: showIcon
                ? model.row.style
                : {
                    ...model.row.style,
                    verticalPadding: 8,
                  },
              leading,
              secondaryLeading,
              amounts,
              sectionKey,
              description,
              descriptionActionKey: badge ? 'address-info' : undefined,
              descriptionActionStart: badge
                ? model.descriptionPrefix.length
                : undefined,
              footerActions: pendingActions.get(history.id),
              fee: tableLayout
                ? {
                    label: intl.formatMessage({
                      id: ETranslations.swap_history_detail_network_fee,
                    }),
                    primary: formatHistoryNumber(
                      history.decodedTx.totalFeeInNative ?? '-',
                      {
                        balance: true,
                        symbol: info?.token?.symbol,
                        hideValue: effectiveHideValue,
                      },
                    ).text,
                    primaryTextSegments: formatHistoryNumber(
                      history.decodedTx.totalFeeInNative ?? '-',
                      {
                        balance: true,
                        symbol: info?.token?.symbol,
                        hideValue: effectiveHideValue,
                      },
                    ).textSegments,
                    secondaryTextSegments: history.decodedTx.totalFeeFiatValue
                      ? formatHistoryNumber(
                          history.decodedTx.totalFeeFiatValue,
                          {
                            currency: settings.currencyInfo.symbol,
                            hideValue: effectiveHideValue,
                          },
                        ).textSegments
                      : undefined,
                    secondary: history.decodedTx.totalFeeFiatValue
                      ? formatHistoryNumber(
                          history.decodedTx.totalFeeFiatValue,
                          {
                            currency: settings.currencyInfo.symbol,
                            hideValue: effectiveHideValue,
                          },
                        ).text
                      : undefined,
                    hidden:
                      !info?.vault || !!info.vault.hideFeeInfoInHistoryList,
                  }
                : undefined,
            };
          }),
        ];
      }),
    [
      sections,
      intl,
      theme,
      models,
      addressesInfo,
      localLabels,
      networkData,
      pendingActions,
      tableLayout,
      componentTheme,
      isDark,
      effectiveHideValue,
      showIcon,
      props.inTabList,
      settings.currencyInfo.symbol,
    ],
  );
  const rowStructure = useMemo(
    () => JSON.stringify(rows.map((row) => row.key)),
    [rows],
  );
  const [webGeneration, setWebGeneration] = useState({
    structure: rowStructure,
    generation: 1,
  });
  if (!platformEnv.isNative && webGeneration.structure !== rowStructure) {
    // Commit structure and generation together, including interrupted renders.
    setWebGeneration({
      structure: rowStructure,
      generation: webGeneration.generation + 1,
    });
  }
  const generation = platformEnv.isNative ? 1 : webGeneration.generation;
  const snapshot = useMemo<NativeListSnapshot>(
    () => ({
      schemaVersion: 1,
      generation,
      layout: {
        kind: 'sectioned',
        stickyHeaders: false,
        contentPaddingHorizontal: getHistoryListContentInset(),
        contentPaddingTop: webContentPadding?.top ?? 12,
        contentPaddingBottom: webContentPadding?.bottom ?? bottom ?? 0,
      },
      rows,
      theme,
      capabilities: {
        pullToRefresh: refreshEnabled,
        refreshing: refreshEnabled && refreshing,
        refreshTriggerDistance: 65,
        loadMore:
          webScrollHost === undefined &&
          !!onEndReached &&
          !!hasMore &&
          !isLoadingMore,
        endReachedThreshold: props.onEndReachedThreshold ?? 0.2,
      },
    }),
    [
      rows,
      generation,
      theme,
      bottom,
      webContentPadding,
      refreshing,
      refreshEnabled,
      onEndReached,
      hasMore,
      isLoadingMore,
      props.onEndReachedThreshold,
      webScrollHost,
    ],
  );
  const preparedSnapshot = useMemo(
    () => prepareHomeNativeListSnapshot(snapshot),
    [snapshot],
  );
  const [webSnapshot, setWebSnapshot] = useState(preparedSnapshot);
  if (!platformEnv.isNative && !isEqual(webSnapshot, preparedSnapshot)) {
    // Equal Web refreshes must not invalidate an open row action anchor.
    setWebSnapshot(preparedSnapshot);
  }
  const containerRef = useRef<ViewInstance>(null);
  const listRef = useRef<NativeListRef>(null);
  const [addressInfo, setAddressInfo] = useState<{
    address: string;
    badge: IAddressBadge;
    anchor: NativeListActionAnchor;
    left: number;
    top: number;
  }>();
  const closeAddressInfo = useCallback(() => {
    setAddressInfo((current) => {
      if (current)
        listRef.current?.setActionAnchorState({
          token: current.anchor.token,
          open: false,
          restoreFocus: true,
        });
      return undefined;
    });
  }, []);
  const handleRowAction = useCallback(
    (event: RowActionEvent) => {
      if (!event.rowKey) return;
      const history = filtered.find((tx) => tx.id === event.rowKey);
      if (!history) return;
      if (event.actionKey === 'press') onPressHistory?.(history);
      else if (event.actionKey === 'address-info') {
        const address = models.get(history.id)?.address ?? '';
        const badge =
          addressesInfo[
            buildAddressMapInfoKey({
              networkId: history.decodedTx.networkId,
              address,
            })
          ];
        const anchor = event.anchor;
        if (badge && anchor) {
          listRef.current?.setActionAnchorState({
            token: anchor.token,
            open: true,
          });
          containerRef.current?.measureInWindow((x, y) =>
            setAddressInfo({
              address,
              badge,
              anchor,
              left: anchor.windowRect.x - x,
              top: anchor.windowRect.y - y,
            }),
          );
        }
      } else pendingActionsRef.current.get(history.id)?.onAction(event);
    },
    [filtered, onPressHistory, models, addressesInfo],
  );
  const empty = useMemo(() => {
    if (props.ListEmptyComponent !== undefined) return props.ListEmptyComponent;
    if (!initialized)
      return (
        <Stack mx={-getHistoryListContentInset()}>
          <HistoryLoadingView tableLayout={tableLayout} />
        </Stack>
      );
    if (searchKey && data.length) return <EmptySearch />;
    return (
      <EmptyHistory
        showViewInExplorer={props.showViewInExplorer ?? true}
        walletId={props.walletId}
        accountId={props.accountId}
        networkId={props.networkId}
        indexedAccountId={props.indexedAccountId}
        isSingleAccount={props.isSingleAccount}
        tokenMap={props.tokenMap}
      />
    );
  }, [
    initialized,
    tableLayout,
    searchKey,
    data.length,
    props.walletId,
    props.accountId,
    props.networkId,
    props.indexedAccountId,
    props.isSingleAccount,
    props.tokenMap,
    props.showViewInExplorer,
    props.ListEmptyComponent,
  ]);
  return (
    <View
      ref={containerRef}
      onLayout={
        platformEnv.isNative && requestedTableLayout === undefined
          ? handleNativeLayout
          : undefined
      }
      style={
        webScrollHost === undefined
          ? { flex: 1 }
          : {
              flexGrow: 0,
              flexShrink: 0,
              // Match the legacy empty list's extent without moving its content.
              marginBottom: rows.length ? 0 : -(webContentPadding?.top ?? 12),
            }
      }
    >
      {filtered
        .filter(
          (history) =>
            getHistoryTxDisplayStatus(history) === EDecodedTxStatus.Pending,
        )
        .map((history) => (
          <PendingActionsController
            key={history.id}
            history={history}
            onUpdate={updatePending}
          />
        ))}
      <NativeList
        ref={listRef}
        onActionAnchorInvalidated={closeAddressInfo}
        testID="home-history-list"
        style={
          webScrollHost === undefined
            ? { flex: 1 }
            : { flexGrow: 0, flexShrink: 0 }
        }
        snapshot={platformEnv.isNative ? preparedSnapshot : webSnapshot}
        webScrollHost={webScrollHost}
        listHeader={
          ListHeaderComponent ? (
            <Stack mx={-getHistoryListContentInset()}>
              {ListHeaderComponent}
            </Stack>
          ) : undefined
        }
        listEmpty={empty}
        listFooter={
          props.ListFooterComponent !== undefined ? (
            props.ListFooterComponent
          ) : (
            <ListFooterComponent
              showFooter={props.showFooter}
              hasItems={filtered.length > 0}
              accountId={props.accountId}
              networkId={props.networkId}
              walletId={props.walletId}
              indexedAccountId={props.indexedAccountId}
              isSingleAccount={props.isSingleAccount}
              isLoadingMore={isLoadingMore}
              hasMore={hasMore}
            />
          )
        }
        onRefresh={refreshEnabled ? onRefresh : undefined}
        onEndReached={webScrollHost === undefined ? onEndReached : undefined}
        onRowAction={handleRowAction}
        scrollPositionThresholds={
          platformEnv.isNative
            ? {
                start: FREEZE_RELEASE_OFFSET,
                end: FREEZE_ENGAGE_OFFSET,
                enabled: frozenTopEnabled && observeFrozenTop,
              }
            : undefined
        }
        onScrollPositionThresholdChange={
          platformEnv.isNative && observeFrozenTop
            ? ({ isBeyondThreshold }) => onAwayFromTopChange(isBeyondThreshold)
            : undefined
        }
      />
      {addressInfo ? (
        <Stack
          position="absolute"
          left={addressInfo.left}
          top={addressInfo.top}
          width={addressInfo.anchor.windowRect.width}
          height={addressInfo.anchor.windowRect.height}
          pointerEvents="box-none"
        >
          <TxHistoryAddressInfo
            address={addressInfo.address}
            badge={addressInfo.badge}
            popoverProps={{
              open: true,
              onOpenChange: (open) => {
                if (!open) closeAddressInfo();
              },
              renderTrigger: (
                <Stack
                  width={addressInfo.anchor.windowRect.width}
                  height={addressInfo.anchor.windowRect.height}
                  pointerEvents="none"
                />
              ),
            }}
          />
        </Stack>
      ) : null}
    </View>
  );
}
