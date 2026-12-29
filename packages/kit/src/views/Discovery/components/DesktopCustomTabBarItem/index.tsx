import { memo, useCallback, useEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, YStack, useClipboard } from '@onekeyhq/components';
import type {
  IActionListItemProps,
  IPropsWithTestId,
} from '@onekeyhq/components';
import { Tooltip } from '@onekeyhq/components/src/actions';
import { DesktopTabItem } from '@onekeyhq/components/src/layouts/Navigation/Tab/TabBar/DesktopTabItem';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';

import useBrowserOptionsAction from '../../hooks/useBrowserOptionsAction';
import { useActiveTabId, useWebTabDataById } from '../../hooks/useWebTabs';
import { DiscoveryTestIDs } from '../../testIDs';

function DesktopCustomTabBarItem({
  id,
  shortcutKey,
  isCollapse,
  stayCollapsed,
  onPress,
  onBookmarkPress,
  onPinnedPress,
  onClose,
  onDisconnect,
  testID,
}: IPropsWithTestId<{
  id: string;
  shortcutKey?: EShortcutEvents;
  isCollapse: boolean;
  // The column stays collapsed (no expand on hover): rows show a hover card
  // and close from a badge on the icon.
  stayCollapsed?: boolean;
  onPress: (id: string) => void;
  onBookmarkPress: (bookmark: boolean, url: string, title: string) => void;
  onPinnedPress: (id: string, pinned: boolean) => void;
  onClose: (id: string) => void;
  onDisconnect: (url: string | undefined) => Promise<void>;
}>) {
  const intl = useIntl();
  const { tab } = useWebTabDataById(id);
  const isHomeTab = tab?.type === 'home';

  const {
    result: displayDisconnectOption,
    run: refreshDisplayDisconnectOptionStatus,
  } = usePromiseResult(async () => {
    const origin = tab?.url ? new URL(tab.url).origin : null;
    if (origin) {
      const connectedAccounts =
        await backgroundApiProxy.serviceDApp.findInjectedAccountByOrigin(
          origin,
        );
      return (connectedAccounts ?? []).length > 0;
    }
    return false;
  }, [tab?.url]);

  useEffect(() => {
    const handler = () => {
      void refreshDisplayDisconnectOptionStatus({ alwaysSetState: true });
    };
    appEventBus.on(EAppEventBusNames.DAppConnectUpdate, handler);
    return () => {
      appEventBus.off(EAppEventBusNames.DAppConnectUpdate, handler);
    };
  }, [refreshDisplayDisconnectOptionStatus, tab]);

  const { copyText } = useClipboard();
  const { handleRenameTab } = useBrowserOptionsAction();
  const { activeTabId } = useActiveTabId();
  const isActive = activeTabId === id;
  const closeOrUnpinTab = useCallback(() => {
    if (tab?.isPinned) {
      onPinnedPress(tab.id, false);
    } else if (tab?.id) {
      onClose?.(tab.id);
    }
  }, [tab?.isPinned, tab?.id, onPinnedPress, onClose]);
  const actionListItems = useMemo(
    () =>
      [
        !isHomeTab && {
          items: [
            {
              shortcutKeys: EShortcutEvents.AddOrRemoveBookmark,
              label: intl.formatMessage({
                id: tab?.isBookmark
                  ? ETranslations.explore_remove_bookmark
                  : ETranslations.explore_add_bookmark,
              }),
              icon: tab?.isBookmark ? 'StarSolid' : 'StarOutline',
              onPress: () => {
                if (tab) {
                  onBookmarkPress(!tab?.isBookmark, tab?.url, tab?.title ?? '');
                }
              },
              testID: `action-list-item-${
                !tab?.isBookmark ? 'bookmark' : 'remove-bookmark'
              }`,
            },
            {
              shortcutKeys: EShortcutEvents.PinOrUnpinTab,
              label: intl.formatMessage({
                id: tab?.isPinned
                  ? ETranslations.explore_unpin
                  : ETranslations.explore_pin,
              }),
              icon: tab?.isPinned ? 'ThumbtackSolid' : 'ThumbtackOutline',
              onPress: () => {
                if (tab) {
                  onPinnedPress(tab?.id, !tab?.isPinned);
                }
              },
              testID: DiscoveryTestIDs.tabActionPin(!!tab?.isPinned),
            },
            {
              label: intl.formatMessage({
                id: ETranslations.explore_rename,
              }),
              icon: 'PencilOutline',
              onPress: () => {
                if (tab) {
                  void handleRenameTab(tab);
                }
              },
              testID: `action-list-item-rename`,
            },
          ].filter(Boolean) as IActionListItemProps[],
        },
        !isHomeTab && {
          items: [
            {
              shortcutKeys: EShortcutEvents.CopyAddressOrUrl,
              label: intl.formatMessage({
                id: ETranslations.global_copy_url,
              }),
              icon: 'LinkOutline',
              onPress: () => {
                if (tab?.url) {
                  copyText(tab.url);
                }
              },
              testID: `action-list-item-copy`,
            },
            // {
            //   label: intl.formatMessage({
            //     id: ETranslations.explore_share,
            //   }),
            //   icon: 'ShareOutline',
            //   onPress: () => {
            //     handleShareUrl(tab?.url);
            //   },
            //   testID: `action-list-item-share`,
            // },
          ].filter(Boolean) as IActionListItemProps[],
        },
        {
          items: [
            displayDisconnectOption && {
              label: intl.formatMessage({
                id: ETranslations.explore_disconnect,
              }),
              icon: 'BrokenLinkOutline',
              onPress: () => {
                void onDisconnect(tab?.url);
              },
              testID: `action-list-item-disconnect`,
            },
            !tab?.isPinned && {
              shortcutKeys: EShortcutEvents.CloseTab,
              label: intl.formatMessage({
                id: ETranslations.explore_close_tab,
              }),
              icon: 'CrossedLargeOutline',
              onPress: closeOrUnpinTab,
              testID: `action-list-item-close`,
            },
          ].filter(Boolean) as IActionListItemProps[],
        },
      ].filter(Boolean),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      displayDisconnectOption,
      intl,
      onBookmarkPress,
      onPinnedPress,
      tab?.id,
      tab?.isBookmark,
      tab?.isPinned,
      tab?.title,
      tab?.url,
      onDisconnect,
      onClose,
      copyText,
      handleRenameTab,
      closeOrUnpinTab,
      isHomeTab,
    ],
  );
  const label = useMemo(() => {
    return (tab?.customTitle?.length ?? 0) > 0 ? tab?.customTitle : tab?.title;
  }, [tab?.customTitle, tab?.title]);

  const closeButtonTitle = useMemo(
    () =>
      tab?.isPinned ? (
        <Tooltip.Text shortcutKey={EShortcutEvents.PinOrUnpinTab}>
          {intl.formatMessage({ id: ETranslations.explore_unpin })}
        </Tooltip.Text>
      ) : undefined,
    [tab?.isPinned, intl],
  );

  const isCompact = isCollapse && !!stayCollapsed;
  // Corner close mode; DesktopTabItem shows the badge on the active tab only.
  // Tied to the mode rather than to the active tab, so switching tabs does
  // not remount rows. Pinned tabs unpin from the context menu instead.
  const showCornerClose = isCompact && !tab?.isPinned;
  const tabUrl = tab?.displayUrl || tab?.url;
  const hostname = tabUrl ? uriUtils.getHostNameFromUrl({ url: tabUrl }) : '';
  const hoverCard = useMemo(
    () =>
      isCompact && (label || hostname) ? (
        <YStack gap="$0.5" maxWidth="$60">
          {label ? (
            <SizableText size="$bodySmMedium" numberOfLines={2}>
              {label}
            </SizableText>
          ) : null}
          {hostname ? (
            <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
              {hostname}
            </SizableText>
          ) : null}
        </YStack>
      ) : undefined,
    [isCompact, label, hostname],
  );

  const tabItem = useMemo(() => {
    return (
      <DesktopTabItem
        hideCloseButton={isCollapse && !showCornerClose}
        cornerCloseButton={showCornerClose}
        tooltipContent={hoverCard}
        size="small"
        showAvatar={!isHomeTab}
        icon={isHomeTab ? 'EarthOutline' : undefined}
        shortcutKey={shortcutKey}
        key={id}
        selected={isActive}
        onPress={() => onPress(id)}
        label={isCollapse ? '' : label}
        avatarSrc={tab?.favicon}
        testID={testID}
        id={id}
        actionList={actionListItems}
        onClose={closeOrUnpinTab}
        closeButtonIcon={tab?.isPinned ? 'ThumbtackOutline' : undefined}
        closeButtonTitle={closeButtonTitle}
        alwaysShowCloseButton={!!tab?.isPinned}
        tabBarStyle={
          isCollapse ? { justifyContent: 'center' as const } : undefined
        }
      />
    );
  }, [
    isCollapse,
    showCornerClose,
    hoverCard,
    isHomeTab,
    shortcutKey,
    id,
    isActive,
    label,
    tab?.favicon,
    tab?.isPinned,
    testID,
    actionListItems,
    closeOrUnpinTab,
    closeButtonTitle,
    onPress,
  ]);

  if (!tab) {
    return null;
  }

  return tabItem;
}

export default memo(
  DesktopCustomTabBarItem,
  (prevProps, nextProps) =>
    prevProps.id === nextProps.id &&
    prevProps.isCollapse === nextProps.isCollapse &&
    prevProps.stayCollapsed === nextProps.stayCollapsed,
);
