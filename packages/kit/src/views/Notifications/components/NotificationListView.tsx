import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { noop } from 'lodash';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import type {
  ISectionListRef,
  IXStackProps,
  IYStackProps,
} from '@onekeyhq/components';
import {
  Divider,
  Empty,
  HeaderButtonGroup,
  HeaderIconButton,
  Icon,
  Image,
  Notice,
  Page,
  SectionList,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  glassBarItem,
  usePopoverContext,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import type { ITabBarItemProps } from '@onekeyhq/components/src/composite/TabBar';
import { TabBar, TabBarItem } from '@onekeyhq/components/src/composite/TabBar';
import {
  useNotificationsAtom,
  useNotificationsReadedAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalSettingRoutes } from '@onekeyhq/shared/src/routes';
import { EModalNotificationsRoutes } from '@onekeyhq/shared/src/routes/notifications';
import { formatRelativeTimeAbbr } from '@onekeyhq/shared/src/utils/dateUtils';
import notificationsUtils, {
  NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT,
} from '@onekeyhq/shared/src/utils/notificationsUtils';
import {
  ENotificationPushTopicTypes,
  type INotificationPushMessageListItem,
} from '@onekeyhq/shared/types/notification';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { ListItem } from '../../../components/ListItem';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useVersionCompatible } from '../../../hooks/useVersionCompatible';
import { NotificationsTestIDs } from '../testIDs';

import type { IListItemProps } from '../../../components/ListItem';

const canShowNotificationSettings = (() => {
  if (platformEnv.isWebDappMode) {
    // return true;
    return false;
  }
  return true;
})();

function HeaderRight({
  style,
  markAllReadTitle,
  onMarkAllReadPress,
  onSettingsButtonPress,
}: {
  style?: IXStackProps;
  markAllReadTitle: string;
  onMarkAllReadPress: () => Promise<void>;
  onSettingsButtonPress: () => Promise<void>;
}) {
  return (
    <HeaderButtonGroup {...style}>
      <HeaderIconButton
        testID={NotificationsTestIDs.markAllReadBtn}
        icon="BroomOutline"
        title={markAllReadTitle}
        onPress={onMarkAllReadPress}
      />
      {canShowNotificationSettings ? (
        <HeaderIconButton
          testID={NotificationsTestIDs.settingsBtn}
          icon="SettingsOutline"
          onPress={onSettingsButtonPress}
        />
      ) : null}
    </HeaderButtonGroup>
  );
}

function useNotificationHeaderActions({
  onMarkAllReadSuccess,
  closePopover,
}: {
  onMarkAllReadSuccess: () => void;
  closePopover?: () => Promise<void>;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();

  const markAllReadTitle = intl.formatMessage({
    id: ETranslations.global_mark_all_as_confirmation_title_tooltip,
  });

  const handleSettingsButtonPress = useCallback(async () => {
    await closePopover?.();
    navigation.pushModal(EModalRoutes.SettingModal, {
      screen: EModalSettingRoutes.SettingNotifications,
    });
  }, [closePopover, navigation]);

  const handleMarkAllReadPress = useCallback(async () => {
    await backgroundApiProxy.serviceNotification.markNotificationReadAll();
    onMarkAllReadSuccess();
  }, [onMarkAllReadSuccess]);

  return {
    markAllReadTitle,
    handleMarkAllReadPress,
    handleSettingsButtonPress,
  };
}

// Row padding: ListItem adds py $2 (8); native lists read better a bit looser.
const NOTIFICATION_ROW_INNER_PY = platformEnv.isNative ? '$2' : '$1';
const NOTIFICATION_LEADING_SIZE = 32;
const NOTIFICATION_THUMBNAIL_SIZE = 40;
// Text column starts after ListItem inset (20) + leading (32) + gap (12).
const NOTIFICATION_DIVIDER_INSET = 64;

function HairlineOverlay({ borderRadius }: { borderRadius: '$full' | '$2' }) {
  return (
    <Stack
      position="absolute"
      top={0}
      left={0}
      right={0}
      bottom={0}
      borderRadius={borderRadius}
      borderWidth={StyleSheet.hairlineWidth}
      borderColor="$neutral3"
      pointerEvents="none"
    />
  );
}

function NotificationItem({
  item,
  ...rest
}: {
  item: INotificationPushMessageListItem;
} & IListItemProps) {
  const { title, content, extras } = item.body;
  const { createdAt, readed, msgId } = item;
  const [{ badge }] = useNotificationsAtom();
  const [readedMap] = useNotificationsReadedAtom();
  const isSystem = item.topicType === ENotificationPushTopicTypes.system;
  const thumbnailUri = isSystem ? extras?.image : undefined;
  // Depends on the current clock, so compute it on every render.
  const timeText = formatRelativeTimeAbbr(new Date(createdAt));
  const imageElement = useMemo(() => {
    if (item.icon) {
      return (
        <Stack
          w={NOTIFICATION_LEADING_SIZE}
          h={NOTIFICATION_LEADING_SIZE}
          borderRadius="$full"
          bg="$bgStrong"
          ai="center"
          jc="center"
        >
          <Icon name={item.icon} color="$icon" size="$5" />
        </Stack>
      );
    }
    // Only render the left image for non-system topics to avoid duplicates
    if (extras?.image && !isSystem) {
      return (
        <Stack
          w={NOTIFICATION_LEADING_SIZE}
          h={NOTIFICATION_LEADING_SIZE}
          borderRadius="$full"
          overflow="hidden"
        >
          <Image
            size={NOTIFICATION_LEADING_SIZE}
            source={{ uri: extras.image }}
          />
          <HairlineOverlay borderRadius="$full" />
        </Stack>
      );
    }
    return null;
  }, [extras?.image, isSystem, item.icon]);
  const bodyElement = (
    <SizableText
      flex={1}
      size="$bodyMd"
      color="$textSubdued"
      numberOfLines={
        item.topicType === ENotificationPushTopicTypes.accountActivity ? 4 : 3
      }
    >
      {content}
    </SizableText>
  );
  return (
    <ListItem
      flexDirection="column"
      alignItems="stretch"
      userSelect="none"
      {...rest}
    >
      <XStack alignItems="flex-start" gap="$3" py={NOTIFICATION_ROW_INNER_PY}>
        <YStack w={NOTIFICATION_LEADING_SIZE} h={NOTIFICATION_LEADING_SIZE}>
          {imageElement}
          {!readed && !!badge && !readedMap?.[msgId] ? (
            <Stack
              position="absolute"
              top={-2}
              right={-2}
              w={12}
              h={12}
              borderRadius="$full"
              bg="$bgCriticalStrong"
              borderWidth={2}
              borderColor="$bg"
            />
          ) : null}
        </YStack>
        <YStack flex={1} gap="$1" minWidth={0}>
          <XStack gap="$3" alignItems="flex-start">
            <SizableText flex={1} size="$headingSm" numberOfLines={2}>
              {title}
            </SizableText>
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              flexShrink={0}
              // Vertically centre the 16px line with the title's 20px line.
              pt="$0.5"
            >
              {timeText}
            </SizableText>
          </XStack>
          {thumbnailUri ? (
            <XStack gap="$3" alignItems="flex-start">
              {bodyElement}
              <Stack
                w={NOTIFICATION_THUMBNAIL_SIZE}
                h={NOTIFICATION_THUMBNAIL_SIZE}
                borderRadius="$2"
                overflow="hidden"
                flexShrink={0}
              >
                <Image
                  size={NOTIFICATION_THUMBNAIL_SIZE}
                  source={{ uri: thumbnailUri }}
                />
                <HairlineOverlay borderRadius="$2" />
              </Stack>
            </XStack>
          ) : (
            bodyElement
          )}
        </YStack>
      </XStack>
    </ListItem>
  );
}

const NotificationItemMemo = memo(NotificationItem);

function markNotificationItemsRead(
  notifications: INotificationPushMessageListItem[],
) {
  return notifications.map((item) =>
    item.readed ? item : { ...item, readed: true },
  );
}

function buildReadedMessageMap(
  notifications: INotificationPushMessageListItem[],
) {
  return notifications.reduce<Record<string, boolean>>((acc, item) => {
    if (item.msgId) {
      acc[item.msgId] = true;
    }
    return acc;
  }, {});
}

function buildUnreadMap(notifications: INotificationPushMessageListItem[]) {
  return notifications.reduce(
    (acc, item) => {
      if (!item.readed) {
        if (item.topicType === ENotificationPushTopicTypes.accountActivity) {
          acc[ENotificationPushTopicTypes.accountActivity] += 1;
        } else if (item.topicType === ENotificationPushTopicTypes.system) {
          acc[ENotificationPushTopicTypes.system] += 1;
        }
      }
      return acc;
    },
    {
      [ENotificationPushTopicTypes.accountActivity]: 0,
      [ENotificationPushTopicTypes.system]: 0,
    },
  );
}

function groupNotificationsByDate(
  notifications: INotificationPushMessageListItem[],
): {
  title: string;
  data: INotificationPushMessageListItem[];
}[] {
  if (!notifications?.length) {
    return [];
  }
  return [
    {
      title: 'default',
      data: notifications,
    },
  ];
}

function MaxAccountLimitWarning() {
  const navigation = useAppNavigation();
  const intl = useIntl();

  const [
    {
      lastSettingsUpdateTime,
      maxAccountCount = NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT,
      accountLimitAlertDismissedFor,
    },
  ] = useNotificationsAtom();

  const { result } = usePromiseResult(async () => {
    noop(lastSettingsUpdateTime);
    const serverSettings =
      await backgroundApiProxy.serviceNotification.fetchServerNotificationSettings();
    const enabledAccountCount =
      await backgroundApiProxy.simpleDb.notificationSettings.getEnabledAccountCount();
    return {
      serverSettings,
      enabledAccountCount,
    };
  }, [lastSettingsUpdateTime]);

  const shouldShowMaxAccountLimitWarning = useMemo(
    () =>
      // Closed for this limit; a new limit is worth telling again.
      accountLimitAlertDismissedFor !== maxAccountCount &&
      result?.serverSettings?.pushEnabled &&
      result?.serverSettings?.accountActivityPushEnabled &&
      result?.enabledAccountCount &&
      result?.enabledAccountCount >= maxAccountCount,
    [
      accountLimitAlertDismissedFor,
      result?.enabledAccountCount,
      maxAccountCount,
      result?.serverSettings?.accountActivityPushEnabled,
      result?.serverSettings?.pushEnabled,
    ],
  );

  if (!shouldShowMaxAccountLimitWarning) {
    return null;
  }

  return (
    <Notice
      mx="$5"
      mb="$2"
      type="warning"
      title={intl.formatMessage(
        {
          id: ETranslations.notifications_account_reached_limit_alert_title,
        },
        {
          count: maxAccountCount,
        },
      )}
      description={intl.formatMessage({
        id: ETranslations.notifications_account_reached_limit_alert_desc,
      })}
      onClose={() => {
        void backgroundApiProxy.serviceNotification.dismissAccountLimitAlert({
          maxAccountCount,
        });
      }}
      action={{
        primary: intl.formatMessage({ id: ETranslations.global_manage }),
        onPrimaryPress: () => {
          navigation.pushModal(EModalRoutes.SettingModal, {
            screen: EModalSettingRoutes.SettingManageAccountActivity,
          });
        },
      }}
    />
  );
}

export function NotificationListView({
  showPageHeader = true,
  containerStyle,
}: {
  showPageHeader?: boolean;
  containerStyle?: IYStackProps;
}) {
  const { closePopover } = usePopoverContext();
  const intl = useIntl();
  const { bottom } = useSafeAreaInsets();
  const navigation = useAppNavigation();
  const [
    { lastReceivedTime, firstTimeGuideOpened, badge },
    setNotificationsData,
  ] = useNotificationsAtom();
  const [, setReadedMap] = useNotificationsReadedAtom();

  const isFirstTimeGuideOpened = useRef(false);
  const listRef = useRef<ISectionListRef<unknown>>(null);

  useEffect(() => {
    if (
      canShowNotificationSettings &&
      !firstTimeGuideOpened &&
      !isFirstTimeGuideOpened.current
    ) {
      // showNotificationPermissionsDialog();
      void closePopover?.();
      setTimeout(() => {
        navigation.pushModal(EModalRoutes.NotificationsModal, {
          screen: EModalNotificationsRoutes.NotificationIntroduction,
        });
      }, 600);
      isFirstTimeGuideOpened.current = true;
      setNotificationsData((v) => ({
        ...v,
        firstTimeGuideOpened: true,
      }));
    }
  }, [closePopover, firstTimeGuideOpened, navigation, setNotificationsData]);

  const tabs = useMemo(
    () => [
      {
        id: ENotificationPushTopicTypes.all,
        name: intl.formatMessage({ id: ETranslations.global_all }),
      },
      {
        id: ENotificationPushTopicTypes.accountActivity,
        name: intl.formatMessage({
          id: ETranslations.notifications_notifications_account_activity_label,
        }),
      },
      {
        id: ENotificationPushTopicTypes.system,
        name: intl.formatMessage({
          id: ETranslations.global_system,
        }),
      },
    ],

    [intl],
  );

  const tabTitles = useMemo(() => {
    return tabs.map((tab) => tab.name);
  }, [tabs]);
  const focusedTab = useSharedValue<string>(tabs[0].name);
  const [
    shouldShowMaxAccountLimitWarning,
    setShouldShowMaxAccountLimitWarning,
  ] = useState(false);
  const [unreadMap, setUnreadMap] = useState<{
    [key: string]: number;
  }>({
    [ENotificationPushTopicTypes.accountActivity]: 0,
    [ENotificationPushTopicTypes.system]: 0,
  });

  // Clear tab unread badges when global badge becomes 0
  useEffect(() => {
    if (badge === 0) {
      setUnreadMap({
        [ENotificationPushTopicTypes.accountActivity]: 0,
        [ENotificationPushTopicTypes.system]: 0,
      });
    }
  }, [badge]);

  const [result, setResult] = useState<INotificationPushMessageListItem[]>([]);
  const cacheListRef = useRef<
    Record<ENotificationPushTopicTypes, INotificationPushMessageListItem[]>
  >({
    [ENotificationPushTopicTypes.all]: [],
    [ENotificationPushTopicTypes.accountActivity]: [],
    [ENotificationPushTopicTypes.coinPriceAlert]: [],
    [ENotificationPushTopicTypes.system]: [],
  });
  const messageListMutationVersionRef = useRef(0);
  const { isLoading, run: reFetchList } = usePromiseResult(
    async () => {
      noop(lastReceivedTime);
      const topicType = tabs.find((tab) => tab.name === focusedTab.value)?.id;
      if (!topicType) return;
      const requestMutationVersion = messageListMutationVersionRef.current;
      const cacheList = cacheListRef.current[topicType];
      setShouldShowMaxAccountLimitWarning(
        topicType !== ENotificationPushTopicTypes.system,
      );
      setResult(cacheList);
      void backgroundApiProxy.serviceNotification.refreshBadgeFromServer();
      const r = await backgroundApiProxy.serviceNotification.fetchMessageList(
        !topicType || topicType === ENotificationPushTopicTypes.all
          ? undefined
          : [topicType],
      );
      // Ignore responses from list requests started before mark-all-read completed.
      if (requestMutationVersion !== messageListMutationVersionRef.current) {
        return cacheListRef.current[topicType];
      }
      if (topicType === ENotificationPushTopicTypes.all) {
        setUnreadMap(buildUnreadMap(r));
      }
      if (
        (cacheListRef.current[topicType]?.length || 0) === 0 &&
        r?.length > 0
      ) {
        setResult(r);
      }
      cacheListRef.current[topicType] = r;
      return r;
    },
    [focusedTab.value, lastReceivedTime, tabs],
    {
      watchLoading: true,
      checkIsFocused: false,
    },
  );

  const sectionsData = useMemo(
    () => groupNotificationsByDate(result),
    [result],
  );

  const { isVersionCompatible } = useVersionCompatible();

  const handleMarkAllReadSuccess = useCallback(() => {
    messageListMutationVersionRef.current += 1;
    const allCachedItems = Object.values(cacheListRef.current).flat();
    const readedMessageMap = buildReadedMessageMap(allCachedItems);
    cacheListRef.current = {
      [ENotificationPushTopicTypes.all]: markNotificationItemsRead(
        cacheListRef.current[ENotificationPushTopicTypes.all],
      ),
      [ENotificationPushTopicTypes.accountActivity]: markNotificationItemsRead(
        cacheListRef.current[ENotificationPushTopicTypes.accountActivity],
      ),
      [ENotificationPushTopicTypes.coinPriceAlert]: markNotificationItemsRead(
        cacheListRef.current[ENotificationPushTopicTypes.coinPriceAlert],
      ),
      [ENotificationPushTopicTypes.system]: markNotificationItemsRead(
        cacheListRef.current[ENotificationPushTopicTypes.system],
      ),
    };
    setResult((prev) => markNotificationItemsRead(prev));
    setReadedMap((prev) => ({
      ...prev,
      ...readedMessageMap,
    }));
    setNotificationsData((v) => ({
      ...v,
      badge: undefined,
    }));
    setUnreadMap({
      [ENotificationPushTopicTypes.accountActivity]: 0,
      [ENotificationPushTopicTypes.system]: 0,
    });
    void reFetchList();
  }, [reFetchList, setNotificationsData, setReadedMap, setUnreadMap]);

  const {
    markAllReadTitle,
    handleMarkAllReadPress,
    handleSettingsButtonPress,
  } = useNotificationHeaderActions({
    onMarkAllReadSuccess: handleMarkAllReadSuccess,
    closePopover,
  });

  const renderHeaderRight = useCallback(
    () => (
      <HeaderRight
        markAllReadTitle={markAllReadTitle}
        onMarkAllReadPress={handleMarkAllReadPress}
        onSettingsButtonPress={handleSettingsButtonPress}
      />
    ),
    [handleMarkAllReadPress, handleSettingsButtonPress, markAllReadTitle],
  );

  const buildNativeHeaderRightItems = useCallback(
    () => [
      glassBarItem(
        <HeaderIconButton
          testID={NotificationsTestIDs.markAllReadBtn}
          icon="BroomOutline"
          title={markAllReadTitle}
          onPress={handleMarkAllReadPress}
        />,
      ),
      ...(canShowNotificationSettings
        ? [
            glassBarItem(
              <HeaderIconButton
                testID={NotificationsTestIDs.settingsBtn}
                icon="SettingsOutline"
                onPress={handleSettingsButtonPress}
              />,
            ),
          ]
        : []),
    ],
    [handleMarkAllReadPress, handleSettingsButtonPress, markAllReadTitle],
  );

  useEffect(() => {
    const fn = async () => {
      const r = await reFetchList();
      setResult(r ?? []);
    };
    appEventBus.on(EAppEventBusNames.UpdateNotificationBadge, fn);
    return () => {
      appEventBus.off(EAppEventBusNames.UpdateNotificationBadge, fn);
    };
  }, [reFetchList]);

  const contentView = useMemo(() => {
    return (
      <SectionList
        useFlashList
        ref={listRef}
        // First and last rows sit $2 from the list edges, plus row padding;
        // the footer only adds the bottom safe area.
        contentContainerStyle={{
          pb: '$2',
        }}
        sections={sectionsData}
        renderSectionHeader={
          (_) => null // <SectionList.SectionHeader title={title} />
        }
        renderItem={({
          item,
          index,
        }: {
          item: INotificationPushMessageListItem;
          index: number;
        }) => {
          const itemView = (
            <YStack>
              {index > 0 ? (
                <XStack pl={NOTIFICATION_DIVIDER_INSET} pr="$5">
                  {platformEnv.isNativeIOS ? (
                    <Stack
                      flex={1}
                      height={StyleSheet.hairlineWidth}
                      bg="$neutral3"
                    />
                  ) : (
                    <Divider borderColor="$neutral3" />
                  )}
                </XStack>
              ) : null}
              <NotificationItemMemo
                testID={`${NotificationsTestIDs.notificationItem}-${index}`}
                key={item.msgId || index}
                item={item}
                onPress={async () => {
                  if (
                    isVersionCompatible(item.body.extras?.miniBundlerVersion)
                  ) {
                    await closePopover?.();
                    void notificationsUtils.navigateToNotificationDetail({
                      topicType: item.topicType,
                      navigation,
                      message: item.body,
                      notificationAccountId:
                        item?.body?.extras?.params?.accountId,
                      mode: item.body.extras?.mode,
                      payload: item.body.extras?.payload,
                      notificationId:
                        item?.msgId ||
                        item?.body?.extras?.params?.msgId ||
                        item?.body?.extras?.msgId ||
                        '',
                      isRead: !!item.readed,
                    });
                    setTimeout(() => {
                      if (!item.readed) {
                        setUnreadMap((prev) => ({
                          ...prev,
                          [item.topicType]: Math.max(
                            0,
                            (prev[item.topicType] ?? 0) - 1,
                          ),
                        }));
                      }
                    }, 100);
                  }
                }}
              />
            </YStack>
          );
          return itemView;
        }}
        ListEmptyComponent={
          isLoading || isLoading === undefined ? (
            <Stack gap="$1.5" px="$5">
              {Array.from({ length: 3 }).map((_, index) => (
                <Stack key={index} gap="$1" py="$2">
                  <Stack py="$1">
                    <Skeleton h="$3" w="$16" />
                  </Stack>
                  <Stack py="$1">
                    <Skeleton h="$3" w="$48" />
                  </Stack>
                </Stack>
              ))}
            </Stack>
          ) : (
            <Empty
              pt={112}
              illustration="Notification"
              title={intl.formatMessage({
                id: ETranslations.notifications_empty_title,
              })}
              description={intl.formatMessage({
                id: ETranslations.notifications_empty_desc,
              })}
            />
          )
        }
        ListFooterComponent={<Stack h={bottom} />}
      />
    );
  }, [
    bottom,
    closePopover,
    intl,
    isLoading,
    isVersionCompatible,
    navigation,
    sectionsData,
  ]);

  const handleTabPress = useCallback(
    (tabName: string) => {
      const tab = tabs.find((i) => i.name === tabName);
      if (tab) {
        focusedTab.value = tab.name;
        void reFetchList();
        setTimeout(() => {
          listRef.current?.scrollToIndex({
            index: 0,
            animated: false,
          });
        }, 10);
      }
    },
    [focusedTab, reFetchList, tabs],
  );

  const handleRenderItem = useCallback(
    (props: ITabBarItemProps) => {
      const tabId = tabs.find((i) => i.name === props.name)?.id;
      let unreadCount = 0;
      if (tabId === ENotificationPushTopicTypes.all) {
        unreadCount = tabs.reduce((acc, tab) => {
          return acc + (unreadMap[tab.id as keyof typeof unreadMap] || 0);
        }, 0);
      } else {
        unreadCount = unreadMap[tabId as keyof typeof unreadMap];
      }
      return (
        <XStack position="relative">
          <TabBarItem {...props} />
          {unreadCount > 0 ? (
            <Stack
              position="absolute"
              right={-6}
              top={12}
              w="$1.5"
              h="$1.5"
              bg="$iconCritical"
              borderRadius="$full"
            />
          ) : null}
        </XStack>
      );
    },
    [unreadMap, tabs],
  );

  return (
    <YStack flex={1} {...containerStyle}>
      {showPageHeader ? (
        <Page.Header
          title={intl.formatMessage({ id: ETranslations.global_notifications })}
          {...(platformEnv.isNativeIOS26Plus
            ? { unstable_headerRightItems: buildNativeHeaderRightItems }
            : { headerRight: renderHeaderRight })}
        />
      ) : (
        <YStack
          zIndex={10}
          bg="$bg"
          $platform-web={{
            // Tamagui's web type still exposes the unsupported legacy value.
            position: 'sticky' as '-webkit-sticky',
            top: 0,
          }}
        >
          <XStack alignItems="center" px="$5" gap="$2" pt="$4" pb="$2">
            <SizableText size="$headingXl" color="$text" userSelect="none">
              {intl.formatMessage({ id: ETranslations.global_notifications })}
            </SizableText>
            <HeaderRight
              style={{ flex: 1, justifyContent: 'flex-end' }}
              markAllReadTitle={markAllReadTitle}
              onMarkAllReadPress={handleMarkAllReadPress}
              onSettingsButtonPress={handleSettingsButtonPress}
            />
          </XStack>
          <TabBar
            tabNames={tabTitles}
            onTabPress={handleTabPress}
            focusedTab={focusedTab}
            renderItem={handleRenderItem}
            containerStyle={{ bg: 'transparent' }}
          />
        </YStack>
      )}
      {showPageHeader ? (
        <TabBar
          tabNames={tabTitles}
          onTabPress={handleTabPress}
          focusedTab={focusedTab}
          renderItem={handleRenderItem}
          tabItemStyle={{
            h: 44,
          }}
        />
      ) : null}
      <YStack pt="$2" flex={1}>
        {shouldShowMaxAccountLimitWarning ? <MaxAccountLimitWarning /> : null}
        {contentView}
      </YStack>
    </YStack>
  );
}

export function NotificationListViewPopover({
  showPageHeader = true,
  containerStyle,
}: {
  showPageHeader?: boolean;
  containerStyle?: IYStackProps;
}) {
  const { open } = usePopoverContext();
  const [hasOpened, setHasOpened] = useState(false);

  useEffect(() => {
    if (open && !hasOpened) {
      setHasOpened(true);
    }
  }, [open, hasOpened]);

  if (!hasOpened) {
    return null;
  }
  return (
    <NotificationListView
      showPageHeader={showPageHeader}
      containerStyle={containerStyle}
    />
  );
}
