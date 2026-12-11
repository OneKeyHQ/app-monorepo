import type { RefObject } from 'react';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { formatWalletLocalSecretEnvelopeStatus } from '@onekeyhq/kit/src/components/AccountSelector/WalletLocalSecretEnvelopeStatus';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import type {
  IDBAccount,
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import type {
  IAccountSelectorAccountsListSectionData,
  IAccountSelectorSelectedAccount,
} from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import {
  useAccountSelectorValuesMapAtom,
  useActiveAccountValueAtom,
  useCurrencyPersistAtom,
  useExternalWalletDisconnectedAccountIdsAtom,
  useIndexedAccountAddressCreationStateAtom,
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useWalletLocalSecretEnvelopeStatusAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/walletLocalSecretEnvelopeStatus';
import type { INetworkDeriveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { getLocalSecretEnvelopeCredentialKey } from '@onekeyhq/shared/src/errors/utils/localSecretEnvelopeErrorData';
import type { ILocalSecretEnvelopeCredentialIssue } from '@onekeyhq/shared/src/errors/utils/localSecretEnvelopeErrorData';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { swrCacheUtils } from '@onekeyhq/shared/src/utils/swrCacheUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';

import { AccountManagerTestIDs } from '../../../testIDs';
import { accountSelectorAccountVisualV2 } from '../accountSelectorNativeListV2';

import {
  mergeAccountSelectorValueDisplayRowsV2,
  readAccountSelectorValueDisplayRowsV2,
  writeAccountSelectorValueDisplayCacheV2,
} from './accountSelectorValueDisplayCacheV2';
import { createAccountSelectorValueRowsV2 } from './accountSelectorValueRowsV2';

import type {
  IdentityRow,
  NativeListRef,
  NativeListSnapshot,
  NativeListTheme,
  RowPatch,
  SelectorTextSegment,
} from '@onekeyfe/react-native-native-list';

export type IAccountSelectorRowRecordV2 = {
  key: string;
  item: IDBAccount | IDBIndexedAccount;
  account?: IDBAccount;
  indexedAccount?: IDBIndexedAccount;
  section: IAccountSelectorAccountsListSectionData;
  index: number;
  avatarNetworkId?: string;
  // Network the values query uses for this account, as
  // ServiceAccountSelector.buildAccountSelectorAccountsListData builds it.
  valuesNetworkId: string;
  shouldShowCreateAddressButton: boolean;
  isCreatingAddress: boolean;
  lseIssue?: ILocalSecretEnvelopeCredentialIssue;
};

export function useAccountSelectorAccountRowsV2({
  num,
  sections,
  selectedAccount,
  wallet,
  linkedNetworkId,
  linkNetwork,
  isOthersUniversal,
  hideAddress,
  allowSelectEmptyAccount,
  editable,
  mergeDeriveAssetsEnabled,
  enabledNetworksCompatibleWithWalletId,
  networkInfoMap,
  theme,
  walletNetworksReady,
  valueDisplayCacheKey,
  valueDisplayScopeKey,
  persistDisplayedValues,
  valuesLoaded,
}: {
  num: number;
  sections: IAccountSelectorAccountsListSectionData[];
  selectedAccount: IAccountSelectorSelectedAccount;
  wallet?: IDBWallet;
  linkedNetworkId?: string;
  linkNetwork?: boolean;
  isOthersUniversal: boolean;
  hideAddress?: boolean;
  allowSelectEmptyAccount?: boolean;
  editable: boolean;
  mergeDeriveAssetsEnabled?: boolean;
  enabledNetworksCompatibleWithWalletId: IServerNetwork[];
  networkInfoMap: Record<string, INetworkDeriveInfo>;
  // The two values above are resolved for the focused wallet.
  walletNetworksReady: boolean;
  theme: NativeListTheme;
  // SWR key of the focused wallet's displayed balances and the
  // network/derive scope inside it.
  valueDisplayCacheKey?: string;
  valueDisplayScopeKey: string;
  // False while the rows are a filtered subset (search).
  persistDisplayedValues: boolean;
  // Every value batch of the current account set has been published.
  valuesLoaded: boolean;
}) {
  const intl = useIntl();
  const {
    activeAccount: { network },
  } = useActiveAccount({ num });
  const [valuesMap] = useAccountSelectorValuesMapAtom();
  const [activeAccountValue] = useActiveAccountValueAtom();
  const [addressCreationState] = useIndexedAccountAddressCreationStateAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const [settingsValue] = useSettingsValuePersistAtom();
  const [{ issues, sessionId }] = useWalletLocalSecretEnvelopeStatusAtom();
  const [disconnectedExternalAccountIds] =
    useExternalWalletDisconnectedAccountIdsAtom();
  const records = useMemo(
    () =>
      sections.flatMap((section) =>
        section.data.map((item, index): IAccountSelectorRowRecordV2 => {
          const account = isOthersUniversal ? (item as IDBAccount) : undefined;
          const indexedAccount = isOthersUniversal
            ? undefined
            : (item as IDBIndexedAccount);
          const matchedNetwork =
            isOthersUniversal && account
              ? accountUtils.getAccountCompatibleNetwork({
                  account,
                  networkId: linkNetwork
                    ? linkedNetworkId || selectedAccount.networkId
                    : account.createAtNetwork,
                })
              : undefined;
          const avatarNetworkId =
            matchedNetwork ||
            (indexedAccount && linkNetwork
              ? linkedNetworkId || selectedAccount.networkId
              : undefined);
          const associate = indexedAccount?.associateAccount;
          const isEmptyAddress =
            !isOthersUniversal &&
            !!linkedNetworkId &&
            !associate?.address &&
            !(
              associate?.addressDetail?.isValid &&
              associate.addressDetail.normalizedAddress
            );
          return {
            key: item.id,
            item,
            lseIssue:
              sessionId && isOthersUniversal
                ? issues[
                    getLocalSecretEnvelopeCredentialKey(sessionId, item.id)
                  ]
                : undefined,
            account,
            indexedAccount,
            section,
            index,
            avatarNetworkId,
            valuesNetworkId:
              account?.createAtNetwork || selectedAccount.networkId || '',
            shouldShowCreateAddressButton: !!(linkNetwork && isEmptyAddress),
            isCreatingAddress: !!(
              addressCreationState?.indexedAccountId === indexedAccount?.id &&
              addressCreationState?.walletId === wallet?.id
            ),
          };
        }),
      ),
    [
      sections,
      isOthersUniversal,
      linkNetwork,
      linkedNetworkId,
      selectedAccount.networkId,
      addressCreationState,
      issues,
      sessionId,
      wallet?.id,
    ],
  );
  const networkIdsKey = [
    ...new Set(
      records
        .map((record) => record.avatarNetworkId)
        .filter((id): id is string => !!id),
    ),
  ]
    .toSorted()
    .join(',');
  const { result: avatarNetworks } = usePromiseResult(
    async () => {
      const ids = networkIdsKey ? networkIdsKey.split(',') : [];
      const networks = await Promise.all(
        ids.map(async (id) =>
          backgroundApiProxy.serviceNetwork.getNetworkSafe({ networkId: id }),
        ),
      );
      return Object.fromEntries(
        networks
          .filter((item): item is IServerNetwork => !!item)
          .map((item) => [item.id, item]),
      );
    },
    [networkIdsKey],
    { checkIsFocused: false },
  );
  const staticRows = useMemo(
    () =>
      records.map((record): IdentityRow => {
        const {
          account,
          indexedAccount,
          avatarNetworkId,
          item,
          shouldShowCreateAddressButton,
          isCreatingAddress,
        } = record;
        const associate = indexedAccount?.associateAccount;
        const isEmptyAddress =
          !isOthersUniversal &&
          !!linkedNetworkId &&
          !associate?.address &&
          !(
            associate?.addressDetail?.isValid &&
            associate.addressDetail.normalizedAddress
          );
        const rawAddress = account?.address || associate?.address || '';
        const address = accountUtils.shortenAddress({
          address: accountUtils.shortenAddress({ address: rawAddress }),
          leadingLength: 6,
          trailingLength: 4,
        });
        const subtitleSegments: NonNullable<
          IdentityRow['subtitleSegments']
        >[number][] = [];
        if (
          (isEmptyAddress || isOthersUniversal || !hideAddress) &&
          (address || isEmptyAddress)
        ) {
          subtitleSegments.push({
            text: isEmptyAddress
              ? intl.formatMessage({ id: ETranslations.wallet_no_address })
              : address,
            tone: isEmptyAddress ? 'caution' : 'secondary',
            separatorBefore: !(platformEnv.isWebDappMode || platformEnv.isE2E),
          });
        }
        let trailing: IdentityRow['trailing'] = [];
        if (isCreatingAddress) trailing = [{ kind: 'spinner' }];
        else if (shouldShowCreateAddressButton)
          trailing = [
            {
              kind: 'icon',
              name: 'PlusSmallOutline',
              tintColor: theme.iconSubdued,
              testID: 'account-manager-plus-button-icon-btn',
              actionKey: 'create-address',
            },
          ];
        else if (editable)
          trailing = [
            {
              kind: 'icon',
              name: 'DotHorOutline',
              tintColor: theme.iconSubdued,
              testID: AccountManagerTestIDs.accountEditButton(item.name),
              actionKey: 'account-more',
            },
          ];
        if (
          !platformEnv.isWebDappMode &&
          isOthersUniversal &&
          account?.id &&
          accountUtils.isExternalAccount({ accountId: account.id }) &&
          disconnectedExternalAccountIds[account.id]
        ) {
          subtitleSegments.push({
            text: intl.formatMessage({
              id: ETranslations.browser_dapp_not_connected__title,
            }),
            tone: 'caution',
            separatorBefore: true,
          });
        }
        if (record.lseIssue) {
          const label = formatWalletLocalSecretEnvelopeStatus(intl);
          subtitleSegments.push({
            text: label,
            tone: 'caution',
            separatorBefore: true,
          });
          trailing = [
            {
              kind: 'icon',
              name: 'ErrorOutline',
              actionKey: 'account.lse.details',
              accessibilityLabel: label,
            },
            ...trailing,
          ];
        }
        return {
          type: 'identity',
          presentation: 'accountSelector',
          key: item.id,
          testID: AccountManagerTestIDs.accountItem(record.index),
          height: 60,
          title: item.name,
          leading: accountSelectorAccountVisualV2({
            account,
            indexedAccount,
            network: avatarNetworkId
              ? (avatarNetworks?.[avatarNetworkId] ??
                networkUtils.getLocalNetworkInfo(avatarNetworkId))
              : undefined,
            theme,
          }),
          selected: isOthersUniversal
            ? selectedAccount.othersWalletAccountId === item.id
            : selectedAccount.indexedAccountId === item.id,
          subtitleSegments,
          pressDisabled:
            isCreatingAddress ||
            (!allowSelectEmptyAccount && shouldShowCreateAddressButton),
          trailing,
          // The native renderers pin the create-address icon to the legacy
          // `top: 18` offset unless the row states its own alignment; on iOS
          // that offset is computed from stale frames and lands the icon on
          // the subtitle line (OK-63880). Center it like the "more" button.
          ...(shouldShowCreateAddressButton
            ? {
                style: {
                  container: { contentVerticalAlignment: 'center' as const },
                },
              }
            : {}),
          accessibilityLabel: [
            item.name,
            ...subtitleSegments.map((segment) => segment.text),
          ].join(', '),
        };
      }),
    [
      records,
      isOthersUniversal,
      linkedNetworkId,
      hideAddress,
      intl,
      avatarNetworks,
      theme,
      selectedAccount.othersWalletAccountId,
      selectedAccount.indexedAccountId,
      allowSelectEmptyAccount,
      editable,
      disconnectedExternalAccountIds,
    ],
  );
  // The cache owns only the current account set, not previous wallets.
  const getValueRows = useMemo(() => createAccountSelectorValueRowsV2(), []);
  const accountValues = valuesMap[num];
  const skipValues = !!(platformEnv.isWebDappMode || platformEnv.isE2E);
  const hideValue = !!settingsValue.hideValue;
  // Value texts are formatted in the app locale; changing it restarts the app.
  const valueLocale = appLocale.intl.locale;
  // Read when the wallet or scope changes, not on every write: these texts
  // only fill rows until their live values land, and this view may have
  // written the scope since it last read the entry.
  const displayedValues = useMemo(
    () =>
      valueDisplayCacheKey && !skipValues
        ? readAccountSelectorValueDisplayRowsV2({
            cache: swrCacheUtils.get<unknown>(valueDisplayCacheKey),
            scopeKey: valueDisplayScopeKey,
            currency: currencyInfo.id,
            locale: valueLocale,
            hideValue,
          })
        : undefined,
    [
      valueDisplayCacheKey,
      valueDisplayScopeKey,
      skipValues,
      currencyInfo.id,
      valueLocale,
      hideValue,
    ],
  );
  const { rows, sources } = useMemo(
    () =>
      getValueRows({
        staticRows,
        records,
        accountValues,
        activeAccountValue,
        displayedValues,
        context: {
          walletId: wallet?.id ?? '',
          // The selected network, like the list and its values query. The
          // active account follows it only after a rebuild.
          networkId: selectedAccount.networkId || network?.id,
          mergeDeriveAssetsEnabled,
          enabledNetworksCompatibleWithWalletId,
          networkInfoMap,
          walletNetworksReady,
          currencyMap,
          targetCurrency: currencyInfo.id,
          hideValue,
          locale: valueLocale,
        },
        skipValues,
      }),
    [
      getValueRows,
      staticRows,
      records,
      accountValues,
      activeAccountValue,
      displayedValues,
      wallet?.id,
      selectedAccount.networkId,
      network?.id,
      mergeDeriveAssetsEnabled,
      enabledNetworksCompatibleWithWalletId,
      networkInfoMap,
      walletNetworksReady,
      currencyMap,
      currencyInfo.id,
      hideValue,
      valueLocale,
      skipValues,
    ],
  );
  // Remember what the rows display once the account set finished loading,
  // so the next visit or cold start can paint it before values load.
  useEffect(() => {
    if (
      !valueDisplayCacheKey ||
      !persistDisplayedValues ||
      !valuesLoaded ||
      skipValues ||
      hideValue
    ) {
      return;
    }
    const liveRows: Record<string, SelectorTextSegment> = {};
    rows.forEach((row) => {
      const segment = row.subtitleSegments?.[0];
      if (segment && sources[row.key] === 'live') liveRows[row.key] = segment;
    });
    const next = mergeAccountSelectorValueDisplayRowsV2({
      cache: swrCacheUtils.get<unknown>(valueDisplayCacheKey),
      scopeKey: valueDisplayScopeKey,
      currency: currencyInfo.id,
      locale: valueLocale,
      accountIds: rows.map((row) => row.key),
      liveRows,
      now: Date.now(),
    });
    if (next)
      writeAccountSelectorValueDisplayCacheV2(valueDisplayCacheKey, next);
  }, [
    currencyInfo.id,
    hideValue,
    persistDisplayedValues,
    rows,
    skipValues,
    sources,
    valueDisplayCacheKey,
    valueDisplayScopeKey,
    valueLocale,
    valuesLoaded,
  ]);
  // Every row in [start, start + count) shows a balance (live or last
  // displayed), or loading finished and the rest will not get one.
  const areRowValuesReady = useCallback(
    (start: number, count: number) =>
      skipValues ||
      (valuesLoaded && walletNetworksReady) ||
      rows
        .slice(start, start + count)
        .every((row) => sources[row.key] !== 'pending'),
    [rows, skipValues, sources, valuesLoaded, walletNetworksReady],
  );
  return { records, rows, areRowValuesReady };
}

const accountRowPatchFieldsV2 = new Set<keyof IdentityRow>([
  'title',
  'leading',
  'selected',
  'subtitleSegments',
  'pressDisabled',
  'trailing',
  'accessibilityLabel',
]);

export function buildAccountSelectorRowPatchesV2(
  previous: NativeListSnapshot,
  next: NativeListSnapshot,
): RowPatch[] | undefined {
  if (previous === next) return [];
  const { rows: previousRows, ...previousMetadata } = previous;
  const { rows: nextRows, ...nextMetadata } = next;
  if (
    previousRows.length !== nextRows.length ||
    !isEqual(previousMetadata, nextMetadata)
  ) {
    return undefined;
  }
  if (previousRows === nextRows) return [];
  const patches: RowPatch[] = [];
  for (let index = 0; index < nextRows.length; index += 1) {
    const row = nextRows[index];
    const previousRow = previousRows[index];
    if (row !== previousRow) {
      if (row.key !== previousRow.key || row.type !== previousRow.type) {
        return undefined;
      }
      if (row.type !== 'identity' || previousRow.type !== 'identity') {
        if (!isEqual(row, previousRow)) return undefined;
      } else {
        const fields = new Set([
          ...Object.keys(previousRow),
          ...Object.keys(row),
        ] as (keyof IdentityRow)[]);
        const changedFields: (keyof IdentityRow)[] = [];
        for (const field of fields) {
          if (!isEqual(row[field], previousRow[field])) {
            // Undefined fields are omitted by JSON; a snapshot is needed to clear them.
            if (
              !accountRowPatchFieldsV2.has(field) ||
              row[field] === undefined
            ) {
              return undefined;
            }
            changedFields.push(field);
          }
        }
        if (changedFields.length) {
          patches.push({
            type: 'identity',
            key: row.key,
            changes: Object.fromEntries(
              changedFields.map((field) => [field, row[field]]),
            ) as Extract<RowPatch, { type: 'identity' }>['changes'],
          });
        }
      }
    }
  }
  return patches;
}

// A structural change replaces the prop; field patches keep the mounted base stable.
export function useAccountSelectorNativeSnapshotV2({
  identity,
  snapshot,
  listRef,
  listHeight,
}: {
  identity: string;
  snapshot: NativeListSnapshot;
  listRef: RefObject<NativeListRef | null>;
  listHeight: number;
}) {
  const nativeStateRef = useRef({ identity, snapshot });
  const appliedSnapshotRef = useRef<
    { base: NativeListSnapshot; latest: NativeListSnapshot } | undefined
  >(undefined);
  const identityChanged = nativeStateRef.current.identity !== identity;
  if (identityChanged) {
    nativeStateRef.current = { identity, snapshot };
    appliedSnapshotRef.current = undefined;
  }
  let nativeSnapshot = nativeStateRef.current.snapshot;
  const previousSnapshot =
    appliedSnapshotRef.current?.base === nativeSnapshot
      ? appliedSnapshotRef.current.latest
      : nativeSnapshot;
  const rowPatches = useMemo(
    () =>
      identityChanged
        ? []
        : buildAccountSelectorRowPatchesV2(previousSnapshot, snapshot),
    [identityChanged, previousSnapshot, snapshot],
  );
  if (!identityChanged && rowPatches === undefined) {
    nativeStateRef.current = { identity, snapshot };
    nativeSnapshot = snapshot;
  }
  useEffect(() => {
    const list = listRef.current;
    if (!list) {
      appliedSnapshotRef.current = undefined;
      return;
    }
    if (rowPatches?.length) list.applyPatches(rowPatches);
    appliedSnapshotRef.current = { base: nativeSnapshot, latest: snapshot };
  }, [nativeSnapshot, snapshot, rowPatches, listHeight, listRef]);
  return nativeSnapshot;
}
