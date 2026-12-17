import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject, ReactElement } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { useIntl } from 'react-intl';

import type { IActionListItemProps } from '@onekeyhq/components';
import {
  ActionList,
  Toast,
  runAfterActionListClose,
  useClipboard,
  useMedia,
  useTheme,
} from '@onekeyhq/components';
import { openTokenDetailsUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IFuseResult } from '@onekeyhq/shared/src/modules3rdParty/fuse';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapTokenNativeListSnapshot,
  getSwapTokenListGroupKey,
} from '../../pages/modal/SwapTokenSelectModal.nativeList';

import type { useSwapTokenSelectorFavorites } from '../../hooks/useSwapTokenSelectorFavorites';
import type {
  ActionAnchorInvalidatedEvent,
  NativeListRef,
  NativeListTheme,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

export function createOpenContractAction({
  networkId,
  contractAddress,
}: Pick<ISwapToken, 'networkId' | 'contractAddress'>): NonNullable<
  IActionListItemProps['onPress']
> {
  const openContract = () =>
    openTokenDetailsUrl({
      networkId,
      tokenAddress: contractAddress,
      openInExternal: true,
    });

  if (platformEnv.isNative) {
    return (close) =>
      runAfterActionListClose(close, openContract, { waitForAnimation: false });
  }
  return openContract;
}

export type ISwapTokenRowsProps = {
  nativeListRef: MutableRefObject<NativeListRef | null>;
  rowSearchKeyword: string;
  tokens: (ISwapToken | IFuseResult<ISwapToken>)[];
  disableNetworks: string[];
  onDisableNetworksClick: () => void;
  onSelectToken: (token: ISwapToken, isCurrent?: () => boolean) => void;
  currencySymbol: string;
  oppositeToken?: ISwapToken;
  otherNetworkStartIndex: number;
  warningIndex: number;
  searchSectionTitles?: { selectedNetwork: string; otherNetworks: string };
  tokenListEmptyComponent?: ReactElement | null;
};

export function SwapTokenSelectorNativeList({
  nativeListRef,
  tokens: displayTokens,
  disableNetworks,
  onDisableNetworksClick: disableNetworksOnClick,
  onSelectToken,
  currencySymbol,
  oppositeToken,
  otherNetworkStartIndex,
  warningIndex: alertIndex,
  searchSectionTitles,
  tokenListEmptyComponent,
  rowSearchKeyword,
  favoriteView,
  showFavoritesView = false,
  desktop: useDesktopTokenSelector = false,
  listHeader,
  listFooter,
}: ISwapTokenRowsProps & {
  favoriteView?: ReturnType<typeof useSwapTokenSelectorFavorites>;
  showFavoritesView?: boolean;
  desktop?: boolean;
  listHeader?: ReactElement | null;
  listFooter?: ReactElement | null;
}) {
  const intl = useIntl();
  const { md } = useMedia();
  const colors = useTheme();
  const { copyText } = useClipboard();
  const favoritesEnabled = Boolean(favoriteView);
  const getFavoriteMenuItem = favoriteView?.getMenuItem;
  const nativeMenuRef = useRef<
    { token: string; close: () => void } | undefined
  >(undefined);
  // The Favorites selection being looked up, if any. Leaving Favorites,
  // closing the picker or choosing another token drops it, so its lookup
  // cannot apply a token the user has moved on from.
  const pendingFavoriteSelectionRef = useRef<object | undefined>(undefined);
  useEffect(
    () => () => {
      pendingFavoriteSelectionRef.current = undefined;
    },
    [showFavoritesView, rowSearchKeyword],
  );

  const nativeListTheme = useMemo<NativeListTheme>(
    () => ({
      background: colors.bgApp.val,
      rowBackground: colors.bgApp.val,
      rowSelectedBackground: colors.bgActive.val,
      rowPressedBackground: colors.bgActive.val,
      rowHoverBackground: platformEnv.isNative ? undefined : colors.bgHover.val,
      subduedBackground: colors.bgSubdued.val,
      strongBackground: colors.bgStrong.val,
      primaryText: colors.text.val,
      secondaryText: colors.textSubdued.val,
      disabledText: colors.textDisabled.val,
      icon: colors.icon.val,
      iconSubdued: colors.iconSubdued.val,
      separator: colors.borderSubdued.val,
      accent: colors.iconActive.val,
      positive: colors.textSuccess.val,
      negative: colors.textCritical.val,
    }),
    [colors],
  );
  const tokenFallbackTheme = useMemo(
    () => ({
      inverseBackground: colors.bgInverse.val,
      inverseText: colors.textInverse.val,
    }),
    [colors],
  );
  const nativeListItems =
    showFavoritesView && favoriteView ? favoriteView.items : displayTokens;
  const toggleFavoriteGroup = favoriteView?.toggleGroup;
  const favoriteGroupTransitionId = favoriteView?.groupTransitionId;
  const {
    snapshot: nativeListSnapshot,
    tokensByKey: nativeTokensByKey,
    groupKeysByRowKey: nativeGroupKeysByRowKey,
  } = useMemo(
    () =>
      buildSwapTokenNativeListSnapshot({
        tokens: nativeListItems,
        theme: nativeListTheme,
        tokenFallbackTheme,
        disabledNetworkIds: disableNetworks,
        searchKeyword: rowSearchKeyword,
        isMediumScreen: md,
        isDesktopSelector: Boolean(useDesktopTokenSelector),
        isNativeIOS: platformEnv.isNativeIOS,
        currencySymbol,
        oppositeToken,
        otherNetworkStartIndex,
        warningIndex: alertIndex,
        warningText: intl.formatMessage({
          id: ETranslations.token_selector_unverified_token_warning,
        }),
        warningIconColor: colors.iconCaution.val,
        searchSectionTitles,
        // In Favorites the star of a row is that action.
        nativeTokenMenuEnabled: favoritesEnabled && !showFavoritesView,
        favoriteStarColor: showFavoritesView
          ? colors.iconActive.val
          : undefined,
        formatGroupTokenCount: (count) =>
          intl.formatMessage(
            { id: ETranslations.market_number_tokens },
            { number: count },
          ),
        structuralTransitionId: showFavoritesView
          ? favoriteGroupTransitionId
          : undefined,
      }),
    [
      nativeListItems,
      nativeListTheme,
      tokenFallbackTheme,
      disableNetworks,
      rowSearchKeyword,
      md,
      useDesktopTokenSelector,
      currencySymbol,
      oppositeToken,
      otherNetworkStartIndex,
      alertIndex,
      intl,
      colors.iconCaution.val,
      searchSectionTitles,
      favoritesEnabled,
      showFavoritesView,
      colors.iconActive.val,
      favoriteGroupTransitionId,
    ],
  );
  useEffect(
    () => () => {
      nativeMenuRef.current?.close();
      nativeMenuRef.current = undefined;
    },
    [],
  );
  const removeFavoriteGroup = favoriteView?.removeGroup;
  const toggleTokenFavorite = favoriteView?.toggleTokenFavorite;
  const resolveFavoriteSelection = favoriteView?.resolveSelection;
  const handleNativeRowAction = useCallback(
    (event: RowActionEvent) => {
      const rowKey = event.rowKey ?? '';
      const groupKey = getSwapTokenListGroupKey(rowKey);
      if (groupKey) {
        if (event.actionKey === 'press') {
          toggleFavoriteGroup?.(groupKey);
        } else if (event.actionKey === 'unfavorite') {
          removeFavoriteGroup?.(groupKey);
        }
        return;
      }
      const token = nativeTokensByKey.get(rowKey);
      if (!token) return;
      if (event.actionKey === 'press') {
        if (disableNetworks.includes(token.networkId)) {
          disableNetworksOnClick();
        } else if (showFavoritesView) {
          // One Favorites selection is checked at a time.
          if (pendingFavoriteSelectionRef.current || !resolveFavoriteSelection)
            return;
          const selection = {};
          pendingFavoriteSelectionRef.current = selection;
          const isCurrent = () =>
            pendingFavoriteSelectionRef.current === selection;
          // The picker stays open when the token cannot be confirmed.
          void resolveFavoriteSelection(
            token,
            nativeGroupKeysByRowKey.get(rowKey),
          )
            .then(
              (resolved) =>
                isCurrent() ? onSelectToken(resolved, isCurrent) : undefined,
              () => {
                if (!isCurrent()) return;
                Toast.error({
                  title: intl.formatMessage({
                    id: ETranslations.global_an_error_occurred,
                  }),
                });
              },
            )
            .finally(() => {
              if (isCurrent()) {
                pendingFavoriteSelectionRef.current = undefined;
              }
            });
        } else {
          pendingFavoriteSelectionRef.current = undefined;
          void onSelectToken(token);
        }
      } else if (event.actionKey === 'unfavorite') {
        void toggleTokenFavorite?.(token);
      } else if (
        event.actionKey === 'menu' &&
        (!token.isNative || favoritesEnabled) &&
        event.anchor
      ) {
        // In Favorites the star of a row removes it: its menu does not
        // repeat that.
        const favoriteMenuItem = showFavoritesView
          ? undefined
          : getFavoriteMenuItem?.(token);
        // A network coin has no contract actions: without a favorite action
        // its menu would be empty.
        if (token.isNative && !favoriteMenuItem) return;
        const anchor = event.anchor;
        nativeMenuRef.current?.close();
        nativeListRef.current?.setActionAnchorState({
          token: anchor.token,
          open: true,
        });
        const activeMenu: NonNullable<typeof nativeMenuRef.current> = {
          token: anchor.token,
          close: () => undefined,
        };
        nativeMenuRef.current = activeMenu;
        const menu = ActionList.show({
          title: token.symbol,
          triggerRect: anchor.windowRect,
          onClose: () => {
            if (nativeMenuRef.current === activeMenu) {
              nativeListRef.current?.setActionAnchorState({
                token: anchor.token,
                open: false,
                restoreFocus: true,
              });
              nativeMenuRef.current = undefined;
            }
          },
          items: [
            {
              icon: 'Copy3Outline',
              label: intl.formatMessage({
                id: ETranslations.global_copy_token_contract,
              }),
              onPress: () => copyText(token.contractAddress),
              disabled: token.isNative,
            },
            {
              icon: 'OpenOutline',
              label: intl.formatMessage({
                id: ETranslations.swap_token_selector_contract_info,
              }),
              onPress: createOpenContractAction(token),
              disabled: token.isNative,
            },
            ...(favoriteMenuItem ? [favoriteMenuItem] : []),
          ],
        });
        activeMenu.close = menu.close;
      }
    },
    [
      getFavoriteMenuItem,
      nativeListRef,
      copyText,
      disableNetworks,
      disableNetworksOnClick,
      favoritesEnabled,
      intl,
      nativeGroupKeysByRowKey,
      nativeTokensByKey,
      onSelectToken,
      removeFavoriteGroup,
      resolveFavoriteSelection,
      showFavoritesView,
      toggleFavoriteGroup,
      toggleTokenFavorite,
    ],
  );
  const handleNativeAnchorInvalidated = useCallback(
    (event: ActionAnchorInvalidatedEvent) => {
      if (nativeMenuRef.current?.token === event.token) {
        nativeMenuRef.current.close();
        nativeMenuRef.current = undefined;
      }
    },
    [],
  );

  return (
    <NativeList
      ref={nativeListRef}
      style={{ flex: 1 }}
      snapshot={nativeListSnapshot}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      onRowAction={handleNativeRowAction}
      onActionAnchorInvalidated={handleNativeAnchorInvalidated}
      listHeader={listHeader}
      listFooter={listFooter}
      listEmpty={tokenListEmptyComponent}
    />
  );
}
