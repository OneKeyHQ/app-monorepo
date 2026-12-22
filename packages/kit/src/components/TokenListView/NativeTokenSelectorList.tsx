import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactElement, ReactNode } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { useIntl } from 'react-intl';

import {
  LazyTooltip,
  SizableText,
  Stack,
  useMedia,
  useTheme,
} from '@onekeyhq/components';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { isAgg } from '@onekeyhq/kit-bg/src/states/jotai/contexts/tokenList/cellsPure/pure';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import {
  ETokenSelectorSyntheticRowType,
  isTokenSelectorSyntheticRow,
} from '@onekeyhq/shared/src/utils/tokenSelectorCrossNetworkUtils';
import type { ITokenSelectorListRow } from '@onekeyhq/shared/src/utils/tokenSelectorCrossNetworkUtils';
import { isTokenSelectorDappToken } from '@onekeyhq/shared/src/utils/tokenSelectorFilterUtils';
import { checkIsOnlyOneTokenHasBalance } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  UNAVAILABLE_DISPLAY,
  displayFiatValueOrUnavailable,
  displayOrUnavailable,
  isValidNumberValue,
} from '@onekeyhq/shared/src/utils/tokenValueUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { IAccountToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import { useNativeListSnapshot } from '../../hooks/useNativeListSnapshot';
import {
  useCreateAccountStateAtom,
  useProcessingTokenStateAtom,
  useTokenListContextData,
} from '../../states/jotai/contexts/tokenList';
import {
  aggCell,
  cell,
  meta,
  subcell,
} from '../../states/jotai/contexts/tokenList/cells/projection';
import { useAggregateSubTokenFiatMap } from '../../states/jotai/contexts/tokenList/cells/useAggregateSubTokenFiatMap';
import { useTokenFiat } from '../../states/jotai/contexts/tokenList/cells/useTokenFiat';
import { convertFiat } from '../../utils/fiatConvert';
import { useHomeNativeListTheme } from '../../views/Home/hooks/useHomeNativeListTheme';
import { ListLoading } from '../Loading';
import { getNativeListTokenFallback } from '../Token/nativeListTokenFallback';

import {
  formatNativeSelectorAmount,
  formatNativeSelectorPriceChange,
} from './nativeSelectorFormat';
import { resolveMapTokenFiat } from './resolveMapTokenFiat';
import TokenActionsView from './TokenActionsView';
import { TOKEN_ROW_CONTAINER_STYLE } from './tokenListRowLayout';
import {
  TOKEN_LIST_CONTENT_PADDING_HORIZONTAL,
  TOKEN_ROW_ICON_SIZE_COMPACT,
  TOKEN_ROW_TEXT_INSET,
  getTokenRowIconSize,
  getTokenTableColumnWeights,
} from './tokenListRowLayoutShared';

import type { ITokenSwapActionState } from './TokenActionsView';
import type { IJotaiContextStore } from '../../states/jotai/utils/createJotaiContext';
import type {
  DataColumn,
  DataRow,
  IdentityRow,
  NativeListActionAnchor,
  NativeListProps,
  NativeListRef,
  NativeListSnapshot,
  RowActionEvent,
  RowModel,
  TrailingAccessory,
  VisualOverlay,
} from '@onekeyfe/react-native-native-list';

type IHomeCellValue = {
  fiat: ITokenFiat | undefined;
  memberFiatMap: Record<string, ITokenFiat>;
};
// Native retains its existing passive verification icon.
type IWebLeadingBadge = NonNullable<
  DataRow['columns'][number]['webLeadingBadge']
>;
const EMPTY_HOME_CELL_VALUES: Record<string, IHomeCellValue> = {};

// Synchronous, non-reactive read of a row's cells (same resolution as
// `useTokenFiat` / `useAggregateSubTokenFiatMap`). The mirrors below report
// cell values through a layout effect, so the snapshot built in the same
// render as a row's first mount would otherwise carry no fiat for it: the
// native list then shows `--` until the follow-up render, which an
// all-networks load can hold off for seconds (OK-66042).
function readHomeCellValue(
  store: IJotaiContextStore,
  key: string,
  members: IAccountToken[] | undefined,
): IHomeCellValue {
  const aggregate = isAgg(key, store.get(meta(store, key)));
  const fiat = store.get(aggregate ? aggCell(store, key) : cell(store, key));
  const memberFiatMap: Record<string, ITokenFiat> = {};
  if (aggregate && members?.length) {
    for (const member of members) {
      const memberFiat = store.get(subcell(store, key, member.networkId ?? ''));
      if (memberFiat) {
        memberFiatMap[member.$key] = memberFiat;
      }
    }
  }
  return { fiat, memberFiatMap };
}
const EMPTY_SWAP_DISABLED: Record<string, boolean> = {};

export type INativeTokenStatus = {
  networkId: string;
  label: string;
  loading: boolean;
};

export type INativeTokenVerification = {
  networkId: string;
  label: string;
};

function HomeTokenCellMirror({
  token,
  members,
  onChange,
}: {
  token: IAccountToken;
  members: IAccountToken[];
  onChange: (key: string, value: IHomeCellValue) => void;
}) {
  const fiat = useTokenFiat(token.$key);
  const memberFiatMap = useAggregateSubTokenFiatMap({
    aggKey: token.$key,
    aggregateTokenList: members,
    useCellSeam: true,
    contextTokenListMap: undefined,
  });
  useLayoutEffect(() => {
    onChange(token.$key, { fiat, memberFiatMap });
  }, [fiat, memberFiatMap, onChange, token.$key]);
  return null;
}

// A disabled Swap button's hover asks for the reason Swap gave.
const SWAP_DISABLED_REASON_ACTION_KEY = 'swap-disabled-reason';

function TokenSwapMirror({
  token,
  onSwapActionChange,
}: {
  token: IAccountToken;
  onSwapActionChange: (
    key: string,
    state: ITokenSwapActionState | null,
  ) => void;
}) {
  const publishSwapAction = useCallback(
    (state: ITokenSwapActionState) => {
      onSwapActionChange(token.$key, state);
    },
    [onSwapActionChange, token.$key],
  );
  useEffect(
    () => () => onSwapActionChange(token.$key, null),
    [onSwapActionChange, token.$key],
  );
  return (
    <TokenActionsView token={token} nativeActionState={publishSwapAction} />
  );
}

function imageUri(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() && value.length <= 4096
    ? value
    : undefined;
}

export function NativeTokenSelectorList({
  rows,
  networkId,
  networksMap,
  tokenListMap,
  aggregateTokenFiatMap,
  aggregateTokenListMap,
  allAggregateTokenMap,
  isAllNetworks,
  withNetwork,
  crossNetworkGroupingActive,
  showNetworkIcon,
  hideValue,
  hideBalanceAndValue,
  zeroFillMissingFiat,
  zeroFillNetworkIds,
  showProcessingState,
  isTokenSelector = false,
  isSearching,
  currentNetworkName,
  onPressToken,
  onSearchTokensRetry,
  empty,
  footerTipText,
  testID,
  tokenItemTestIDPrefix = 'token-selector-item',
  homeCellSeam,
  tableLayout,
  withPrice,
  withSwapAction,
  withAggregateBadge,
  rowKeys,
  header,
  footer,
  expandedContent,
  structureToggle,
  disclosure,
  sidecar,
  sidecarLayout,
  structuralTransition,
  onRefresh,
  refreshing,
  webScrollHost,
  useExternalWebScrollHost,
  ownerKey,
  nativeTokenStatus,
  nativeTokenVerification,
}: {
  rows: ITokenSelectorListRow[];
  networkId: string;
  networksMap?: Record<string, IServerNetwork>;
  tokenListMap?: Record<string, ITokenFiat>;
  aggregateTokenFiatMap?: Record<string, ITokenFiat>;
  aggregateTokenListMap?: Record<string, { tokens: IAccountToken[] }>;
  allAggregateTokenMap?: Record<string, { tokens: IAccountToken[] }>;
  isAllNetworks?: boolean;
  withNetwork?: boolean;
  crossNetworkGroupingActive: boolean;
  showNetworkIcon?: boolean;
  hideValue?: boolean;
  hideBalanceAndValue?: boolean;
  zeroFillMissingFiat: boolean;
  zeroFillNetworkIds?: ReadonlySet<string>;
  showProcessingState: boolean;
  isTokenSelector?: boolean;
  isSearching: boolean;
  currentNetworkName: string;
  onPressToken?: (token: IAccountToken) => void;
  onSearchTokensRetry?: () => void;
  empty: ReactElement;
  footerTipText?: string;
  testID?: string;
  tokenItemTestIDPrefix?: string;
  homeCellSeam?: boolean;
  tableLayout?: boolean;
  withPrice?: boolean;
  withSwapAction?: boolean;
  withAggregateBadge?: boolean;
  rowKeys?: ReadonlyMap<string, string>;
  header?: ReactNode;
  footer?: ReactNode;
  expandedContent?: ReactNode;
  structureToggle?: ReactNode;
  disclosure?: NativeListSnapshot['disclosure'];
  sidecar?: ReactNode;
  sidecarLayout?: NativeListProps['sidecarLayout'];
  structuralTransition?: NativeListSnapshot['structuralTransition'];
  onRefresh?: () => void;
  refreshing?: boolean;
  webScrollHost?: HTMLElement | null;
  useExternalWebScrollHost?: boolean;
  ownerKey?: string;
  nativeTokenStatus?: INativeTokenStatus;
  nativeTokenVerification?: INativeTokenVerification;
}) {
  const intl = useIntl();
  const theme = useHomeNativeListTheme();
  const uiTheme = useTheme();
  const strongHoverColor = uiTheme.bgStrongHover.val;
  const strongActiveColor = uiTheme.bgStrongActive.val;
  // The web Swap shows on a hovered row, so it takes the Send / Receive fill
  // (a translucent step above the row) rather than the opaque subdued one,
  // which sits darker than the hover and reads as plain text.
  const swapButtonColors = useMemo(
    () =>
      platformEnv.isNative
        ? { backgroundColor: theme.subduedBackground }
        : {
            backgroundColor: theme.strongBackground,
            hoverBackgroundColor: strongHoverColor,
            pressedBackgroundColor: strongActiveColor,
          },
    [
      strongActiveColor,
      strongHoverColor,
      theme.strongBackground,
      theme.subduedBackground,
    ],
  );
  const verificationIconColor = uiTheme.iconCaution.val;
  const verificationBadgeTextColor = uiTheme.textCaution.val;
  const verificationBadgeBackgroundColor = uiTheme.bgCautionSubdued.val;
  // The iOS table renderer keeps title icons next to the symbol. Privacy
  // networks also need it in compact rows, regardless of sync state.
  const useIOSTableLayout =
    platformEnv.isNativeIOS &&
    !isAllNetworks &&
    !isTokenSelector &&
    !crossNetworkGroupingActive &&
    !!networkId &&
    ((platformEnv.isNativeIOSPad && tableLayout) ||
      networkUtils.isLocalWalletNetwork({ networkId }));
  const { gtMd } = useMedia();
  const [settings] = useSettingsPersistAtom();
  const [settingsValue] = useSettingsValuePersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [createAccountState] = useCreateAccountStateAtom();
  const [processingTokenState] = useProcessingTokenStateAtom();
  const { store: homeCellStore } = useTokenListContextData();
  const hostAnchorRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<NativeListRef>(null);
  const activeTooltipToken = useRef<string | undefined>(undefined);
  const [iconTooltip, setIconTooltip] = useState<{
    anchor: NativeListActionAnchor;
    left: number;
    top: number;
    content: string;
  }>();
  const [externalWebScrollHost, setExternalWebScrollHost] =
    useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!useExternalWebScrollHost || platformEnv.isNative) return;
    let node = hostAnchorRef.current?.parentElement ?? null;
    while (node) {
      if (node.getAttribute('data-collapsible-pager-scroll') === 'true') {
        setExternalWebScrollHost(node);
        return;
      }
      node = node.parentElement;
    }
  }, [useExternalWebScrollHost]);
  const [homeCellState, setHomeCellState] = useState<{
    ownerKey?: string;
    values: Record<string, IHomeCellValue>;
  }>({ values: {} });
  const homeCellValues =
    homeCellState.ownerKey === ownerKey
      ? homeCellState.values
      : EMPTY_HOME_CELL_VALUES;
  const swapActions = useRef(
    new Map<string, ITokenSwapActionState & { ownerKey?: string }>(),
  );
  const [swapDisabledState, setSwapDisabled] = useState<{
    ownerKey?: string;
    values: Record<string, boolean>;
  }>({ values: {} });
  const swapDisabled =
    swapDisabledState.ownerKey === ownerKey
      ? swapDisabledState.values
      : EMPTY_SWAP_DISABLED;
  const onHomeCellChange = useCallback(
    (key: string, value: IHomeCellValue) => {
      setHomeCellState((prev) => {
        const values = prev.ownerKey === ownerKey ? prev.values : {};
        const current = values[key];
        if (
          current?.fiat === value.fiat &&
          current?.memberFiatMap === value.memberFiatMap
        ) {
          return prev;
        }
        return { ownerKey, values: { ...values, [key]: value } };
      });
    },
    [ownerKey],
  );
  const onSwapActionChange = useCallback(
    (key: string, state: ITokenSwapActionState | null) => {
      if (state) {
        swapActions.current.set(key, { ...state, ownerKey });
      } else if (swapActions.current.get(key)?.ownerKey === ownerKey) {
        swapActions.current.delete(key);
      }
      setSwapDisabled((prev) => {
        const values = prev.ownerKey === ownerKey ? prev.values : {};
        const disabled = state?.disabled ?? true;
        return values[key] === disabled
          ? prev
          : { ownerKey, values: { ...values, [key]: disabled } };
      });
    },
    [ownerKey],
  );

  const rowCacheRef = useRef<{
    context: readonly unknown[];
    rows: Map<
      string,
      {
        token: IAccountToken;
        cellValue?: IHomeCellValue;
        swapDisabled?: boolean;
        fiat?: ITokenFiat;
        members?: IAccountToken[];
        allMembers?: IAccountToken[];
        memberFiatValues?: (ITokenFiat | undefined)[];
        row: RowModel;
      }
    >;
  } | null>(null);

  const { snapshot, tokenByKey, rowCache } = useMemo(() => {
    const nativeRows: RowModel[] = [];
    const byKey = new Map<string, IAccountToken>();
    const rowContext = [
      homeCellSeam,
      ownerKey,
      networkId,
      networksMap,
      homeCellSeam ? tokenListMap : undefined,
      homeCellSeam ? aggregateTokenFiatMap : undefined,
      homeCellSeam ? aggregateTokenListMap : undefined,
      homeCellSeam ? allAggregateTokenMap : undefined,
      isAllNetworks,
      withNetwork,
      crossNetworkGroupingActive,
      showNetworkIcon,
      hideValue,
      hideBalanceAndValue,
      zeroFillMissingFiat,
      zeroFillNetworkIds,
      showProcessingState,
      isTokenSelector,
      processingTokenState,
      createAccountState,
      currentNetworkName,
      tokenItemTestIDPrefix,
      rowKeys,
      tableLayout,
      withPrice,
      withSwapAction,
      withAggregateBadge,
      nativeTokenStatus,
      nativeTokenVerification,
      verificationIconColor,
      verificationBadgeTextColor,
      verificationBadgeBackgroundColor,
      intl,
      settings.currencyInfo?.id,
      settingsValue.hideValue,
      gtMd,
      currencyMap,
      theme,
      swapButtonColors,
      useIOSTableLayout,
    ];
    const previousCache = rowCacheRef.current;
    const canReuseRows =
      previousCache?.context.length === rowContext.length &&
      previousCache.context.every((value, index) =>
        Object.is(value, rowContext[index]),
      );
    const nextRows = new Map<
      string,
      {
        token: IAccountToken;
        cellValue?: IHomeCellValue;
        swapDisabled?: boolean;
        fiat?: ITokenFiat;
        members?: IAccountToken[];
        allMembers?: IAccountToken[];
        memberFiatValues?: (ITokenFiat | undefined)[];
        row: RowModel;
      }
    >();
    const targetCurrency = settings.currencyInfo?.id ?? '';
    // Desktop and web home tables draw the 40 px icon of small screens at
    // every width, and a line between token rows, from the text to the row's
    // content edge (web index.css), like history rows.
    const isWebHomeTable =
      tableLayout && !isTokenSelector && !platformEnv.isNative;
    const iconSize = isWebHomeTable
      ? TOKEN_ROW_ICON_SIZE_COMPACT
      : getTokenRowIconSize(gtMd);
    const columnWeights = getTokenTableColumnWeights(withSwapAction);
    const dataRowContainerStyle = useIOSTableLayout
      ? {
          ...TOKEN_ROW_CONTAINER_STYLE,
          backgroundColor: theme.rowBackground ?? theme.background,
        }
      : TOKEN_ROW_CONTAINER_STYLE;
    for (const item of rows) {
      if (isTokenSelectorSyntheticRow(item)) {
        switch (item.syntheticRowType) {
          case ETokenSelectorSyntheticRowType.CurrentNetworkHeader:
          case ETokenSelectorSyntheticRowType.OtherNetworksHeader:
            nativeRows.push({
              type: 'sectionHeader',
              key: item.$key,
              sectionKey: item.$key,
              title:
                item.syntheticRowType ===
                ETokenSelectorSyntheticRowType.CurrentNetworkHeader
                  ? currentNetworkName
                  : intl.formatMessage({
                      id: ETranslations.token_selector_other_networks__title,
                    }),
            });
            break;
          case ETokenSelectorSyntheticRowType.CurrentNetworkNoMatch:
            nativeRows.push({
              type: 'system',
              variant: 'noMatch',
              key: item.$key,
              message: intl.formatMessage(
                { id: ETranslations.token_selector_no_match_on_network__desc },
                { network: currentNetworkName },
              ),
            });
            break;
          case ETokenSelectorSyntheticRowType.OtherNetworksSearchError:
            nativeRows.push({
              type: 'system',
              variant: 'retry',
              key: item.$key,
              testID: 'TokenSelector-CrossNetworkSearch-InlineRetry',
              message: intl.formatMessage({
                id: ETranslations.token_selector_other_networks_search_failed__msg,
              }),
              actionText: intl.formatMessage({
                id: ETranslations.global_retry,
              }),
              actionKey: 'retry',
            });
            break;
        }
      } else {
        const token = item;
        const key = token.$key;
        const rowKey = rowKeys?.get(key) ?? key;
        if (key && !byKey.has(rowKey)) {
          byKey.set(rowKey, token);
          const members = aggregateTokenListMap?.[key]?.tokens;
          const allMembers = allAggregateTokenMap?.[key]?.tokens;
          const memberFiatValues =
            !homeCellSeam && members?.length
              ? members.map((member) => tokenListMap?.[member.$key])
              : undefined;
          // A row whose mirror has not reported yet (first mount) reads its
          // cells directly so the first snapshot already carries its fiat.
          const homeCellValue = homeCellSeam
            ? (homeCellValues[key] ??
              (homeCellStore
                ? readHomeCellValue(homeCellStore, key, members)
                : undefined))
            : undefined;
          const fiat = homeCellSeam
            ? homeCellValue?.fiat
            : resolveMapTokenFiat({
                $key: key,
                networkId: token.networkId,
                tokenListMap,
                aggregateTokenFiatMap,
                zeroFillMissingFiat,
                zeroFillNetworkIds,
              });
          const cached = canReuseRows
            ? previousCache?.rows.get(rowKey)
            : undefined;
          if (
            cached?.token === token &&
            cached.cellValue === homeCellValues[key] &&
            cached.swapDisabled === swapDisabled[key] &&
            cached.fiat === fiat &&
            cached.members === members &&
            cached.allMembers === allMembers &&
            cached.memberFiatValues?.length === memberFiatValues?.length &&
            (memberFiatValues?.every(
              (value, index) => cached.memberFiatValues?.[index] === value,
            ) ??
              true)
          ) {
            nativeRows.push(cached.row);
            nextRows.set(rowKey, cached);
          } else {
            const resolvedMembers = members ?? [];
            const resolvedAllMembers = allMembers ?? [];
            const memberFiatMap = homeCellSeam
              ? (homeCellValue?.memberFiatMap ?? {})
              : Object.fromEntries(
                  resolvedMembers.flatMap((member) => {
                    const memberFiat = tokenListMap?.[member.$key];
                    return memberFiat ? [[member.$key, memberFiat]] : [];
                  }),
                );
            const { tokenHasBalance, tokenHasBalanceCount } =
              token.isAggregateToken
                ? checkIsOnlyOneTokenHasBalance({
                    tokenMap: memberFiatMap,
                    aggregateTokenList: resolvedMembers,
                    allAggregateTokenList: resolvedAllMembers,
                  })
                : { tokenHasBalance: undefined, tokenHasBalanceCount: 0 };
            const firstMember = resolvedMembers[0];
            const selectedNetworkId =
              (firstMember?.networkId &&
                resolvedMembers.length === 1 &&
                resolvedAllMembers.length === 0) ||
              (tokenHasBalance && tokenHasBalanceCount === 1)
                ? (tokenHasBalance?.networkId ?? firstMember?.networkId ?? '')
                : (token.networkId ?? '');
            const network =
              networksMap?.[selectedNetworkId] ??
              networkUtils.getLocalNetworkInfo(selectedNetworkId);
            const tokenLogo = imageUri(token.logoURI);
            const networkLogo = imageUri(network?.logoURI);
            const overlays: VisualOverlay[] = [];
            if (isAllNetworks && showNetworkIcon && selectedNetworkId) {
              if (network?.isCustomNetwork && network.name) {
                overlays.push({
                  position: 'bottomRight',
                  size: 20,
                  offset: 4,
                  backgroundColor: theme.background,
                });
                overlays.push({
                  position: 'bottomRight',
                  size: 16,
                  offset: 2,
                  text: network.name[0]?.toUpperCase(),
                  tintColor: theme.inverseText,
                  backgroundColor: theme.inverseBackground,
                  fontWeight: 'semibold',
                });
              } else if (
                !networkLogo &&
                (networkUtils.isAllNetwork({ networkId: selectedNetworkId }) ||
                  networkUtils.isAggregateNetwork({
                    networkId: selectedNetworkId,
                  }))
              ) {
                overlays.push({
                  position: 'bottomRight',
                  name: 'AllNetworksSolid',
                  size: 20,
                  padding: 2,
                  offset: 4,
                  backgroundColor: theme.background,
                  tintColor: theme.accent,
                });
              } else {
                overlays.push({
                  position: 'bottomRight',
                  size: 20,
                  offset: 4,
                  padding: 2,
                  backgroundColor: theme.background,
                  image: networkLogo
                    ? { uri: networkLogo, width: 16, height: 16 }
                    : undefined,
                  ...(networkLogo
                    ? {
                        fallbackIcon: {
                          name: 'GlobusOutline',
                          tintColor: theme.iconSubdued,
                        },
                      }
                    : { name: 'GlobusOutline', tintColor: theme.iconSubdued }),
                });
              }
            }
            const balance = tokenRebaseUtils.applyBalanceMultiplier({
              amount: fiat?.balanceParsed,
              balanceMultiplier: fiat?.balanceMultiplier,
            });
            let balanceText: ReturnType<typeof formatNativeSelectorAmount> = {
              text: '',
            };
            if (fiat) {
              balanceText =
                settingsValue.hideValue && hideValue
                  ? { text: '****' }
                  : formatNativeSelectorAmount(
                      String(displayOrUnavailable(balance)),
                      'balance',
                    );
            }
            const unit =
              currencyMap[targetCurrency]?.unit ??
              currencyMap[fiat?.currency ?? '']?.unit;
            const rawPrice = displayOrUnavailable(fiat?.price);
            const convertedPrice =
              rawPrice === UNAVAILABLE_DISPLAY
                ? rawPrice
                : convertFiat({
                    value: rawPrice,
                    sourceCurrency: fiat?.currency ?? targetCurrency,
                    targetCurrency,
                    currencyMap,
                  });
            const priceText = formatNativeSelectorAmount(
              String(convertedPrice),
              'price',
              unit,
            );
            const priceChangeValid = isValidNumberValue(fiat?.price24h);
            const priceChangeValue = priceChangeValid
              ? Number(fiat?.price24h)
              : undefined;
            const priceChange =
              priceChangeValue === undefined
                ? undefined
                : formatNativeSelectorPriceChange(priceChangeValue);
            const priceChangeText = priceChange ?? {
              text: UNAVAILABLE_DISPLAY,
              segments: undefined,
            };
            const priceChangeTone = priceChange?.tone ?? 'secondary';
            const amount = fiat
              ? displayFiatValueOrUnavailable(fiat.fiatValue, balance)
              : '';
            const converted =
              amount && amount !== UNAVAILABLE_DISPLAY
                ? convertFiat({
                    value: amount,
                    sourceCurrency: fiat?.currency ?? targetCurrency,
                    targetCurrency,
                    currencyMap,
                  })
                : amount;
            let valueText: ReturnType<typeof formatNativeSelectorAmount> = {
              text: '',
            };
            if (fiat) {
              valueText =
                settingsValue.hideValue && hideValue
                  ? { text: '****' }
                  : formatNativeSelectorAmount(
                      String(converted),
                      'value',
                      unit,
                    );
            }
            // Lightning Self-Custody: sats paid to the account that its wallet
            // has not claimed yet. The balance leaves them out; the token
            // details page claims them.
            const claimableSats =
              !isTokenSelector && Number(fiat?.pendingReceiveSats) > 0
                ? fiat?.pendingReceiveSats
                : undefined;
            const claimableBadge = claimableSats
              ? {
                  key: 'claimable',
                  text: `${intl.formatMessage({
                    id: ETranslations.earn_claimable,
                  })} ${
                    settingsValue.hideValue && hideValue
                      ? '****'
                      : formatNativeSelectorAmount(claimableSats, 'balance')
                          .text
                  }`,
                  tone: 'success' as const,
                }
              : undefined;
            const currentProcessing =
              showProcessingState &&
              processingTokenState.isProcessing &&
              processingTokenState.token?.$key === key;
            const otherProcessing =
              showProcessingState &&
              processingTokenState.isProcessing &&
              processingTokenState.token?.$key !== key;
            const creatingAddress =
              createAccountState.isCreating &&
              createAccountState.token?.$key === key &&
              createAccountState.token?.networkId === token.networkId;
            const rowWithNetwork =
              withNetwork ||
              (crossNetworkGroupingActive && token.networkId !== networkId);
            const badgeNetwork =
              rowWithNetwork &&
              ((network &&
                !network.isAggregateNetwork &&
                !token.isAggregateToken) ||
                (firstMember &&
                  resolvedMembers.length === 1 &&
                  resolvedAllMembers.length === 0) ||
                (tokenHasBalance && tokenHasBalanceCount === 1))
                ? network?.name
                : undefined;
            const gasIcon: IdentityRow['titleIcon'] =
              token.isNative && !isAllNetworks
                ? {
                    name: 'GasSolid',
                    tintColor: theme.iconSubdued,
                    accessibilityLabel: intl.formatMessage({
                      id: ETranslations.native_token_tooltip,
                    }),
                    hoverActionKey: platformEnv.isNative
                      ? undefined
                      : 'gas-info',
                  }
                : undefined;
            const receiptIcon: IdentityRow['titleIcon'] =
              !platformEnv.isNative && isTokenSelectorDappToken(token)
                ? {
                    name: 'TicketOutline',
                    tintColor: theme.iconSubdued,
                    accessibilityLabel: intl.formatMessage({
                      id: ETranslations.wallet_defi_receipt_token__desc,
                    }),
                    hoverActionKey: 'receipt-info',
                  }
                : undefined;
            const titleIcon = receiptIcon ?? gasIcon;
            const secondaryTitleIcon = receiptIcon ? gasIcon : undefined;
            const tokenStatus =
              !isTokenSelector &&
              !isAllNetworks &&
              token.isNative &&
              token.networkId === networkId &&
              nativeTokenStatus?.networkId === networkId
                ? nativeTokenStatus
                : undefined;
            const needsVerification =
              !isTokenSelector &&
              !isAllNetworks &&
              !hideBalanceAndValue &&
              token.isNative &&
              token.networkId === networkId &&
              nativeTokenVerification?.networkId === networkId;
            const isCompactVerification =
              needsVerification && !platformEnv.isNative && !gtMd;
            const verificationIcon: IdentityRow['titleIcon'] =
              needsVerification && (platformEnv.isNative || !gtMd)
                ? {
                    name: 'InfoCircleOutline',
                    tintColor: verificationIconColor,
                    accessibilityLabel: nativeTokenVerification?.label,
                  }
                : undefined;
            const verificationBadge: IWebLeadingBadge | undefined =
              needsVerification && !platformEnv.isNative && gtMd
                ? {
                    text: intl.formatMessage({
                      id: ETranslations.global_unverified,
                    }),
                    textColor: verificationBadgeTextColor,
                    backgroundColor: verificationBadgeBackgroundColor,
                  }
                : undefined;
            const trailing: TrailingAccessory[] = [];
            if (
              tokenStatus?.loading &&
              !creatingAddress &&
              !currentProcessing
            ) {
              trailing.push({ kind: 'spinner' });
            }
            if (!creatingAddress && !hideBalanceAndValue && fiat) {
              trailing.push({
                kind: 'valuePair',
                primary: balanceText.text,
                secondary: valueText.text,
                primaryTextSegments: balanceText.segments,
                secondaryTextSegments: valueText.segments,
              });
            }
            if (creatingAddress) {
              trailing.push({
                kind: 'value',
                text: intl.formatMessage({
                  id: ETranslations.global_creating_address,
                }),
                secondary: true,
              });
            }
            if (creatingAddress || currentProcessing) {
              trailing.push({ kind: 'spinner' });
            }
            const leading: IdentityRow['leading'] = {
              kind: 'token',
              image: tokenLogo
                ? {
                    uri: tokenLogo,
                    width: iconSize,
                    height: iconSize,
                    loadingStrategy: 'skeleton',
                  }
                : undefined,
              overlays,
              ...getNativeListTokenFallback({
                symbol: token.isAggregateToken
                  ? (token.commonSymbol ?? token.symbol)
                  : token.symbol,
                size: iconSize,
                theme,
                fallbackIcon: {
                  name: 'CryptoCoinOutline',
                  tintColor: theme.iconSubdued,
                  size: iconSize < TOKEN_ROW_ICON_SIZE_COMPACT ? 24 : 28,
                },
              }),
            };
            const nativeRow: IdentityRow = {
              type: 'identity',
              key: rowKey,
              height: 60,
              // The $bodyLg/$bodyMd line boxes (24 + 20) and 8dp paddings are
              // unscaled, so the row height must not take Android's legacy
              // sub-400dp 0.9 factor or the subtitle gets clipped (OK-66072).
              heightRounding: 'nearest',
              testID: `${tokenItemTestIDPrefix}-${token.networkId ?? 'any'}-${token.symbol ?? key}`,
              title: token.isAggregateToken
                ? (token.commonSymbol ?? token.symbol ?? '')
                : (token.symbol ?? ''),
              subtitle:
                !isTokenSelector && withPrice
                  ? `${priceText.text} ${priceChangeText.text}`
                  : token.name,
              ...(!isTokenSelector && withPrice
                ? {
                    subtitleSegments: [
                      {
                        text: priceText.text,
                        textSegments: priceText.segments,
                        tone: 'secondary' as const,
                      },
                      {
                        text: priceChangeText.text,
                        textSegments: priceChangeText.segments,
                        tone: priceChangeTone,
                        separatorBefore: true,
                      },
                    ],
                  }
                : undefined),
              titleIcon,
              secondaryTitleIcon,
              badges: [
                ...(tokenStatus
                  ? [{ key: 'sync-status', text: tokenStatus.label }]
                  : []),
                ...(claimableBadge ? [claimableBadge] : []),
                ...(isAllNetworks &&
                (withAggregateBadge || isTokenSelector) &&
                token.isAggregateToken &&
                (resolvedMembers.length > 1 || resolvedAllMembers.length > 1) &&
                !tokenHasBalance
                  ? [
                      {
                        key: 'multichain',
                        text: intl.formatMessage({
                          id: ETranslations.global__multichain,
                        }),
                      },
                    ]
                  : []),
                ...(badgeNetwork
                  ? [{ key: 'network', text: badgeNetwork }]
                  : []),
              ],
              leading,
              trailing,
              disabled: !!otherProcessing,
              opacity: otherProcessing ? 0.5 : 1,
              style: {
                container: TOKEN_ROW_CONTAINER_STYLE,
                horizontalPadding: 12,
                verticalPadding: 8,
                leadingGap: 12,
                // Native stacks these accessories by default, and the
                // two-line balance already fills the row height, so the
                // processing spinner landed on the fiat line (OK-68429).
                ...(currentProcessing
                  ? { trailingDirection: 'horizontal' as const }
                  : undefined),
                image: { width: iconSize, height: iconSize, shape: 'circle' },
                title: { token: '$bodyLg', fontWeight: 'medium', lines: 1 },
                subtitle: {
                  token: '$bodyMd',
                  lines: 1,
                },
              },
            };
            if (
              !tableLayout &&
              ((platformEnv.isNative && tokenStatus) || needsVerification) &&
              !creatingAddress &&
              !currentProcessing
            ) {
              const balanceAccessory = trailing.find(
                (accessory) => accessory.kind === 'valuePair',
              );
              const nativeSyncStatus = platformEnv.isNative
                ? tokenStatus
                : undefined;
              // Native identity accessories stack vertically. Keep the balance
              // in a column so the spinner remains beside the two-line row.
              const statusRow: DataRow = {
                type: 'dataRow',
                key: rowKey,
                height: nativeRow.height,
                heightRounding: nativeRow.heightRounding,
                testID: nativeRow.testID,
                accessibilityLabel: [
                  nativeRow.title,
                  tokenStatus?.label,
                  verificationBadge?.text ??
                    verificationIcon?.accessibilityLabel,
                  nativeSyncStatus ? undefined : nativeRow.subtitle,
                  balanceAccessory?.primary,
                  balanceAccessory?.secondary,
                ]
                  .filter(Boolean)
                  .join(', '),
                leading,
                badges: nativeSyncStatus
                  ? nativeRow.badges?.filter(
                      (badge) => badge.key !== 'sync-status',
                    )
                  : nativeRow.badges,
                columns: [
                  {
                    key: 'asset',
                    text: nativeRow.title,
                    secondaryText:
                      nativeSyncStatus?.label ?? nativeRow.subtitle,
                    secondaryTextSegments:
                      !nativeSyncStatus && withPrice
                        ? [
                            ...(priceText.segments ?? [
                              { text: priceText.text },
                            ]),
                            { text: ' ' },
                            ...(priceChangeText.segments ?? [
                              { text: priceChangeText.text },
                            ]),
                          ]
                        : undefined,
                    titleIcon,
                    weight: isCompactVerification ? 1 : 2,
                  },
                  ...(balanceAccessory || needsVerification
                    ? [
                        {
                          key: 'balance',
                          text: balanceText.text,
                          titleIcon: verificationIcon,
                          ...(verificationBadge
                            ? { webLeadingBadge: verificationBadge }
                            : {}),
                          textSegments: balanceText.segments,
                          secondaryText: valueText.text,
                          secondaryTextSegments: valueText.segments,
                          alignment: 'end' as const,
                          weight: isCompactVerification
                            ? (2 as const)
                            : (1 as const),
                        },
                      ]
                    : []),
                ],
                trailing: tokenStatus?.loading ? [{ kind: 'spinner' }] : [],
                disabled: nativeRow.disabled,
                opacity: nativeRow.opacity,
                style: {
                  container: dataRowContainerStyle,
                  horizontalPadding: 12,
                  verticalPadding: 8,
                  leadingGap: 12,
                  lineGap: 0,
                  columns: {
                    token: '$bodyLg',
                    fontWeight: 'medium',
                    lines: 1,
                  },
                  columnSecondary: {
                    token: '$bodyMd',
                    lines: 1,
                  },
                  image: { width: iconSize, height: iconSize, shape: 'circle' },
                },
              };
              nativeRows.push(statusRow);
              nextRows.set(rowKey, {
                token,
                cellValue: homeCellValues[key],
                swapDisabled: swapDisabled[key],
                fiat,
                members,
                allMembers,
                memberFiatValues,
                row: statusRow,
              });
            } else if (tableLayout && !isTokenSelector) {
              const isSwapDisabled = swapDisabled[key] ?? true;
              const swapAction: TrailingAccessory[] = withSwapAction
                ? [
                    {
                      kind: 'button',
                      label: intl.formatMessage({
                        id: ETranslations.global_swap,
                      }),
                      actionKey: 'swap',
                      disabled: isSwapDisabled,
                      // Hover has no meaning on touch; the reason itself is
                      // read on hover, so a row needs no rebuild for it.
                      ...(!platformEnv.isNative && isSwapDisabled
                        ? { hoverActionKey: SWAP_DISABLED_REASON_ACTION_KEY }
                        : undefined),
                      testID: 'token-actions-swap-btn',
                      // Says which token it swaps; every row has one. The
                      // string orders verb and symbol per language.
                      accessibilityLabel: intl.formatMessage(
                        { id: ETranslations.defi_emode_swap_symbol__action },
                        { symbol: nativeRow.title },
                      ),
                      textColor: theme.primaryText,
                      ...swapButtonColors,
                    },
                  ]
                : [];
              const assetColumn: DataColumn = {
                key: 'asset',
                text: nativeRow.title,
                secondaryText: tokenStatus?.label ?? token.name,
                titleIcon,
                secondaryTitleIcon,
                weight: columnWeights.asset,
              };
              // No price column: the row reads asset | holdings, then Swap.
              // Desktop and web put the value over the amount (the amount
              // alone while there is no value), lined up on the left so each
              // reads straight across from its token, and web index.css
              // splits the row into thirds: asset, holdings and the Swap
              // column. Native tablets put the amount first, on the right,
              // and draw the Swap column as an empty weighted column before
              // the button. An unpriced balance
              // formats its value as '--', which is no value; a zero balance
              // without a price still formats a fiat zero, which is not one
              // either. A grouped row sums its networks' values but takes its
              // price from one of them, so a value above zero counts even
              // without that price.
              const hasValue =
                !!valueText.text &&
                amount !== UNAVAILABLE_DISPLAY &&
                (rawPrice !== UNAVAILABLE_DISPLAY || Number(amount) > 0);
              let holdingsPrimary = balanceText;
              let holdingsSecondary = valueText;
              if (!platformEnv.isNative) {
                holdingsPrimary = hasValue ? valueText : balanceText;
                holdingsSecondary = hasValue ? balanceText : { text: '' };
              }
              const holdingsColumn: DataColumn = {
                key: 'balance',
                text: holdingsPrimary.text,
                titleIcon: verificationIcon,
                ...(verificationBadge
                  ? { webLeadingBadge: verificationBadge }
                  : {}),
                textSegments: holdingsPrimary.segments,
                secondaryText: holdingsSecondary.text,
                secondaryTextSegments: holdingsSecondary.segments,
                alignment: platformEnv.isNative ? 'end' : 'start',
                weight: columnWeights.balance,
              };
              const tableColumns: DataColumn[] = [
                assetColumn,
                holdingsColumn,
                ...(platformEnv.isNative && columnWeights.swapSpacer
                  ? [
                      {
                        key: 'swapSpacer',
                        text: '',
                        weight: columnWeights.swapSpacer,
                      },
                    ]
                  : []),
              ];
              const tableRow: DataRow = {
                type: 'dataRow',
                key: rowKey,
                height: 60,
                heightRounding: 'nearest',
                testID: nativeRow.testID,
                // Web: names the token, where the row would read "dataRow". It
                // leaves the numbers out: a price or value update may only
                // patch cells, and a changed label would rebuild the list.
                // Native rows read their cells, which a label would replace.
                accessibilityLabel: platformEnv.isNative
                  ? undefined
                  : [nativeRow.title, token.name].filter(Boolean).join(', '),
                leading,
                badges: nativeRow.badges?.filter(
                  (badge) => badge.key !== 'sync-status',
                ),
                columns: tableColumns,
                trailing: tokenStatus?.loading
                  ? [{ kind: 'spinner' }, ...swapAction]
                  : swapAction,
                separator: isWebHomeTable,
                style: {
                  container: dataRowContainerStyle,
                  horizontalPadding: 12,
                  verticalPadding: 8,
                  leadingGap: 12,
                  columns: {
                    token: '$bodyLg',
                    fontWeight: 'medium',
                    lines: 1,
                  },
                  columnSecondary: {
                    token: '$bodyMd',
                    lines: 1,
                  },
                  image: { width: iconSize, height: iconSize, shape: 'circle' },
                },
              };
              nativeRows.push(tableRow);
              nextRows.set(rowKey, {
                token,
                cellValue: homeCellValues[key],
                swapDisabled: swapDisabled[key],
                fiat,
                members,
                allMembers,
                memberFiatValues,
                row: tableRow,
              });
            } else {
              nativeRows.push(nativeRow);
              nextRows.set(rowKey, {
                token,
                cellValue: homeCellValues[key],
                swapDisabled: swapDisabled[key],
                fiat,
                members,
                allMembers,
                memberFiatValues,
                row: nativeRow,
              });
            }
          }
        }
      }
    }
    // Lines run between rows only. The last token row goes without; the
    // footer rows under it draw their own (TokenListFooterRows). The row
    // cache keeps the line, for when another row follows.
    const lastRow = nativeRows[nativeRows.length - 1];
    if (lastRow?.type === 'dataRow' && lastRow.separator) {
      nativeRows[nativeRows.length - 1] = { ...lastRow, separator: false };
    }
    const nextSnapshot: NativeListSnapshot = {
      schemaVersion: 1,
      generation: 1,
      layout: {
        kind: useIOSTableLayout ? 'table' : 'linear',
        contentPaddingHorizontal: TOKEN_LIST_CONTENT_PADDING_HORIZONTAL,
      },
      rows: nativeRows,
      theme,
      ...(isWebHomeTable
        ? { listStyle: { separator: { inset: TOKEN_ROW_TEXT_INSET } } }
        : undefined),
      ...(structuralTransition ? { structuralTransition } : undefined),
      ...(disclosure ? { disclosure } : undefined),
      ...(onRefresh
        ? {
            capabilities: {
              pullToRefresh: true,
              refreshing: !!refreshing,
              refreshTriggerDistance: 65,
            },
          }
        : undefined),
    };
    return {
      snapshot: nextSnapshot,
      tokenByKey: byKey,
      rowCache: { context: rowContext, rows: nextRows },
    };
  }, [
    rows,
    ownerKey,
    networkId,
    networksMap,
    tokenListMap,
    aggregateTokenFiatMap,
    aggregateTokenListMap,
    allAggregateTokenMap,
    isAllNetworks,
    withNetwork,
    crossNetworkGroupingActive,
    showNetworkIcon,
    hideValue,
    hideBalanceAndValue,
    zeroFillMissingFiat,
    zeroFillNetworkIds,
    showProcessingState,
    isTokenSelector,
    processingTokenState,
    createAccountState,
    currentNetworkName,
    tokenItemTestIDPrefix,
    homeCellSeam,
    homeCellValues,
    homeCellStore,
    rowKeys,
    tableLayout,
    withPrice,
    withSwapAction,
    withAggregateBadge,
    nativeTokenStatus,
    nativeTokenVerification,
    verificationIconColor,
    verificationBadgeTextColor,
    verificationBadgeBackgroundColor,
    swapDisabled,
    structuralTransition,
    disclosure,
    onRefresh,
    refreshing,
    intl,
    settings.currencyInfo?.id,
    settingsValue.hideValue,
    gtMd,
    currencyMap,
    theme,
    swapButtonColors,
    useIOSTableLayout,
  ]);

  useLayoutEffect(() => {
    rowCacheRef.current = rowCache;
  }, [rowCache]);

  const snapshotForList = useNativeListSnapshot({
    snapshot,
    listRef,
    ownerKey,
  });

  const closeIconTooltip = useCallback(() => {
    const token = activeTooltipToken.current;
    activeTooltipToken.current = undefined;
    if (token) {
      listRef.current?.setActionAnchorState({ token, open: false });
    }
    setIconTooltip(undefined);
  }, []);
  useEffect(
    () => () => {
      const token = activeTooltipToken.current;
      if (token) {
        listRef.current?.setActionAnchorState({ token, open: false });
      }
    },
    [],
  );

  const openIconTooltip = useCallback(
    (anchor: NativeListActionAnchor, content: string) => {
      const rootRect = hostAnchorRef.current?.getBoundingClientRect();
      if (!rootRect) return;
      closeIconTooltip();
      activeTooltipToken.current = anchor.token;
      listRef.current?.setActionAnchorState({
        token: anchor.token,
        open: true,
      });
      setIconTooltip({
        anchor,
        left: anchor.windowRect.x - rootRect.x,
        top: anchor.windowRect.y - rootRect.y,
        content,
      });
    },
    [closeIconTooltip],
  );

  const onRowAction = useCallback(
    (event: RowActionEvent) => {
      if (event.actionKey === 'retry') {
        onSearchTokensRetry?.();
      } else if (event.actionKey === 'swap') {
        const token = tokenByKey.get(event.rowKey ?? '');
        if (token) {
          const action = swapActions.current.get(token.$key);
          if (action && action.ownerKey === ownerKey && !action.disabled) {
            action.onPress();
          }
        }
      } else if (event.actionKey === 'press') {
        const token = tokenByKey.get(event.rowKey ?? '');
        if (token) onPressToken?.(token);
      } else if (
        !platformEnv.isNative &&
        (event.actionKey === 'gas-info' ||
          event.actionKey === 'receipt-info') &&
        event.anchor?.source === 'leadingAction'
      ) {
        const token = tokenByKey.get(event.rowKey ?? '');
        if (
          !token ||
          (event.actionKey === 'gas-info'
            ? !token.isNative || !!isAllNetworks
            : !isTokenSelectorDappToken(token))
        ) {
          return;
        }
        openIconTooltip(
          event.anchor,
          intl.formatMessage({
            id:
              event.actionKey === 'receipt-info'
                ? ETranslations.wallet_defi_receipt_token__desc
                : ETranslations.native_token_tooltip,
          }),
        );
      } else if (
        event.actionKey === SWAP_DISABLED_REASON_ACTION_KEY &&
        event.anchor?.source === 'trailingAccessory'
      ) {
        const token = tokenByKey.get(event.rowKey ?? '');
        const action = token ? swapActions.current.get(token.$key) : undefined;
        if (action && action.ownerKey === ownerKey && action.disabledReason) {
          openIconTooltip(event.anchor, action.disabledReason);
        }
      }
    },
    [
      openIconTooltip,
      intl,
      isAllNetworks,
      onPressToken,
      onSearchTokensRetry,
      ownerKey,
      tokenByKey,
    ],
  );

  return (
    <Stack
      ref={hostAnchorRef as never}
      position="relative"
      {...(useExternalWebScrollHost && !platformEnv.isNative
        ? undefined
        : { flex: 1 })}
    >
      {homeCellSeam
        ? rows.map((item) =>
            isTokenSelectorSyntheticRow(item) ? null : (
              <HomeTokenCellMirror
                key={item.$key}
                token={item}
                members={aggregateTokenListMap?.[item.$key]?.tokens ?? []}
                onChange={onHomeCellChange}
              />
            ),
          )
        : null}
      {withSwapAction && tableLayout
        ? rows.map((item) =>
            isTokenSelectorSyntheticRow(item) ? null : (
              <TokenSwapMirror
                key={`swap-${item.$key}`}
                token={item}
                onSwapActionChange={onSwapActionChange}
              />
            ),
          )
        : null}
      <NativeList
        ref={listRef}
        testID={testID}
        style={
          useExternalWebScrollHost && !platformEnv.isNative
            ? undefined
            : { flex: 1 }
        }
        snapshot={snapshotForList}
        listHeader={header}
        listEmpty={empty}
        listFooter={
          <>
            <Stack>
              {isSearching && rows.length ? (
                <ListLoading isTokenSelectorView={!tableLayout} />
              ) : null}
              {footerTipText ? (
                <Stack jc="center" ai="center" pt="$3">
                  <SizableText size="$bodySm" color="$textSubdued">
                    {footerTipText}
                  </SizableText>
                </Stack>
              ) : null}
            </Stack>
            {footer}
          </>
        }
        listExpandedContent={expandedContent}
        listStructureToggle={structureToggle}
        listSidecar={platformEnv.isNative ? (sidecar ?? undefined) : undefined}
        sidecarLayout={platformEnv.isNative ? sidecarLayout : undefined}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        onRowAction={onRowAction}
        onActionAnchorInvalidated={(event) => {
          if (activeTooltipToken.current === event.token) closeIconTooltip();
        }}
        onRefresh={onRefresh}
        {...(platformEnv.isNative
          ? undefined
          : {
              webScrollHost: useExternalWebScrollHost
                ? externalWebScrollHost
                : webScrollHost,
            })}
      />
      {iconTooltip && !platformEnv.isNative ? (
        <Stack
          position="absolute"
          left={iconTooltip.left}
          top={iconTooltip.top}
          width={iconTooltip.anchor.windowRect.width}
          height={iconTooltip.anchor.windowRect.height}
          pointerEvents="box-none"
        >
          <LazyTooltip
            open
            triggerAsChild
            placement="bottom"
            offset={6}
            onOpenChange={(open) => {
              if (!open) closeIconTooltip();
            }}
            renderTrigger={
              <Stack
                width={iconTooltip.anchor.windowRect.width}
                height={iconTooltip.anchor.windowRect.height}
                pointerEvents="none"
              />
            }
            renderContent={iconTooltip.content}
          />
        </Stack>
      ) : null}
    </Stack>
  );
}
