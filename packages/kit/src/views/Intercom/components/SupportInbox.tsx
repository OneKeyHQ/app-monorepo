import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { Animated, FlatList, View } from 'react-native';
import { useAnimatedRef, useScrollOffset } from 'react-native-reanimated';

import {
  Button,
  Empty,
  Icon,
  IconButton,
  Image,
  LinearGradient,
  Page,
  SizableText,
  Skeleton,
  Spinner,
  XStack,
  YStack,
  useSafeAreaInsets,
  useTheme,
} from '@onekeyhq/components';
import type { IModalNavigationProp } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useIntercomUnreadCount } from '@onekeyhq/kit/src/hooks/useIntercomUnreadCount';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { getIntercomResponseCache } from '@onekeyhq/kit/src/views/Intercom/client';
import { ONEKEY_SIFU_URL } from '@onekeyhq/shared/src/config/appConfig';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IIntercomConversation,
  IIntercomHome,
  IIntercomInbox,
  IIntercomMessengerSession,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EIntercomRoutes } from '@onekeyhq/shared/src/routes/intercom';
import type {
  IIntercomParamList,
  IIntercomSupportRoute,
} from '@onekeyhq/shared/src/routes/intercom';
import { listItemPressStyle } from '@onekeyhq/shared/src/style';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { appendUtmSourceToUrl } from '@onekeyhq/shared/src/utils/uriUtils';

import {
  ConversationRow,
  ConversationRowSkeleton,
} from '../components/ConversationRow';
import {
  NativeHomeBarBackground,
  SupportCloseButton,
  SupportHomeBar,
  SupportHomeHeader,
  getSupportCloseInset,
  getSupportHomeBarHeight,
  useNativeHomeBarScroll,
} from '../components/SupportHomeHeader';
import { SupportNavigation } from '../components/SupportNavigation';
import { SupportPrimeNote } from '../components/SupportPrimeNote';
import { useSupportResource } from '../hooks/useSupportResource';

import { SupportError } from './SupportError';

import type { ViewStyle } from 'react-native';

const ARTICLE_PLACEHOLDER_WIDTHS = ['80%', '60%', '70%', '50%'] as const;
// One surface for every home card: a hairline edge that carries dark mode and
// a soft, wide shadow that lifts the card in light mode. The same box shadow
// on every platform: Android's elevation draws a hard grey band under the card
// instead. The raised surface ($bg) is the page's white in the light theme and
// a step lighter than the page in the dark one, where shadows do not show.
const CARD_STYLE = {
  bg: '$bg',
  borderWidth: 1,
  borderColor: '$borderSubdued',
  borderRadius: '$4',
  borderCurve: 'continuous',
  boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04), 0 6px 20px rgba(0, 0, 0, 0.04)',
} as const;
// A pressable card highlights as a whole and shows a keyboard focus ring.
const CARD_PRESS_STYLE = {
  ...listItemPressStyle,
  focusVisibleStyle: {
    ...listItemPressStyle.focusVisibleStyle,
    outlineOffset: 2,
  },
} as const;
const CONVERSATION_PLACEHOLDER_ROWS = 5;
// Intercom serves the label of an external link in one language only. A link
// to one of these help articles is labelled from the app's translations.
const HELP_ARTICLE_LABELS: Partial<Record<string, ETranslations>> = {
  '13405885': ETranslations.support_collaboration__action,
};
const HELP_ARTICLE_URL =
  /^https:\/\/help\.onekey\.so\/(?:[^/?#]+\/)?articles\/(\d+)/;

function helpArticleLabel(url: string) {
  const articleId = HELP_ARTICLE_URL.exec(url)?.[1];
  return articleId ? HELP_ARTICLE_LABELS[articleId] : undefined;
}

// Tagged with the wallet's support hub, where the banner was first shown.
const SIFU_URL = appendUtmSourceToUrl({
  url: ONEKEY_SIFU_URL,
  utmSource: 'app_support_hub',
});

// sifu_bg.jpg is 1600 x 686.
const SIFU_PHOTO_RATIO = 1600 / 686;
// How much of the card's surface covers the photo, across the card's width:
// all of it under most of the text, then less in ease-in-out steps up to the
// coach. In the light theme the white card meets a wall that is nearly white.
const SIFU_FADE_AT = [0, 0.5, 0.55, 0.6, 0.64, 0.68, 0.72, 0.76] as const;
const SIFU_FADE_ALPHA = [1, 1, 0.94, 0.8, 0.62, 0.4, 0.18, 0] as const;
// The dark card meets the bright wall, and a fade that is even in opacity
// brightens almost linearly with sharp turns at both ends, which read as the
// edges of a grey band. This one follows a smoothstep in perceived lightness
// (CIE L*) between the card and the wall, so both ends ease in. It starts
// after the text, which keeps at least 4.5:1 against what is behind it.
const SIFU_DARK_FADE_AT = [
  0, 0.55, 0.581, 0.613, 0.644, 0.675, 0.706, 0.738, 0.769, 0.8,
] as const;
const SIFU_DARK_FADE_ALPHA = [
  1, 1, 0.965, 0.867, 0.719, 0.539, 0.348, 0.175, 0.049, 0,
] as const;

const openSifu = () => openUrlExternal(SIFU_URL);
// On web a Stack with a press is left out of the tab order, and Enter and
// Space don't press it.
const openSifuByKey = (event: {
  key: string;
  repeat?: boolean;
  preventDefault: () => void;
}) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  // A held key repeats; one press opens one page.
  if (!event.repeat) openSifu();
};

// A 6-digit hex color, such as the card's surface, at an opacity.
function withAlpha(color: string, alpha: number) {
  const rgb = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!rgb) return color;
  const [r, g, b] = rgb.slice(1).map((part) => parseInt(part, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// The Sifu banner from the wallet's support hub, as a home card: the photo is
// as tall as the card and sits on its right, so the coach and the desk stay
// whole, and the card's own surface fades over it under the text, so the
// text keeps the theme's colors. The photo hides the card's hover and press
// backgrounds, so a layer over it draws them. It opens like the other links
// on this screen and leaves support open.
function SupportSifuBanner() {
  const intl = useIntl();
  const theme = useTheme();
  const dark = useThemeVariant() === 'dark';
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  let tint: '$bgActive' | '$bgHover' | undefined;
  if (pressed) tint = '$bgActive';
  else if (hovered) tint = '$bgHover';
  return (
    <YStack
      testID="support-sifu"
      role="button"
      onPress={openSifu}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      overflow="hidden"
      // A press, not a selection: a double click or a drag across the card
      // must not highlight its text.
      userSelect="none"
      {...CARD_STYLE}
      focusable
      focusVisibleStyle={CARD_PRESS_STYLE.focusVisibleStyle}
      {...(platformEnv.isNative
        ? null
        : { tabIndex: 0, onKeyDown: openSifuByKey })}
    >
      <Image
        pointerEvents="none"
        position="absolute"
        top={0}
        bottom={0}
        // Past the card's edge: the photo's right margin is empty wall.
        right={-7}
        aspectRatio={SIFU_PHOTO_RATIO}
        source={require('@onekeyhq/kit/assets/sifu_bg.jpg')}
        resizeMode="cover"
        opacity={dark ? 0.85 : 1}
        aria-hidden
      />
      <LinearGradient
        pointerEvents="none"
        position="absolute"
        top={0}
        left={0}
        right={0}
        bottom={0}
        start={[0, 0]}
        end={[1, 0]}
        colors={(dark ? SIFU_DARK_FADE_ALPHA : SIFU_FADE_ALPHA).map((alpha) =>
          withAlpha(theme.bg.val, alpha),
        )}
        locations={dark ? SIFU_DARK_FADE_AT : SIFU_FADE_AT}
      />
      <YStack
        pointerEvents="none"
        position="absolute"
        top={0}
        left={0}
        right={0}
        bottom={0}
        bg={tint}
      />
      {/* The text sets the card's height, with the 16 px above and below
          that "Send us a message" has; the photo follows that height. */}
      <YStack width="62%" pl="$5" py="$4" gap="$1">
        {/* The weight of the other cards' labels, so starting a conversation
            stays the strongest line; the arrow marks a page that opens in
            the browser, as on the other link card. */}
        <XStack alignItems="center" gap="$1.5">
          <SizableText size="$bodyLgMedium">
            {intl.formatMessage({ id: ETranslations.wallet_onekey_sifu })}
          </SizableText>
          <Icon name="OpenOutline" size="$4" color="$iconSubdued" />
        </XStack>
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.wallet_get_one_on_one_hardware_wallet_setup_help,
          })}
        </SizableText>
      </YStack>
    </YStack>
  );
}

export function SupportInbox({
  session,
  active,
  initialTab,
  route,
  sessionError,
}: {
  session?: IIntercomMessengerSession;
  active: boolean;
  // Home and the message list are tabs of one screen: switching keeps the
  // navigation bar and footer in place instead of pushing a page.
  initialTab: 'home' | 'messages';
  route: IIntercomSupportRoute;
  sessionError?: () => void;
}) {
  const intl = useIntl();
  const insets = useSafeAreaInsets();
  const top = platformEnv.isNativeAndroid ? insets.top : 0;
  const theme = useTheme();
  const dark = useThemeVariant() === 'dark';
  const navigation =
    useAppNavigation<IModalNavigationProp<IIntercomParamList>>();
  const unread = useIntercomUnreadCount();
  const [tab, setTab] = useState(initialTab);
  // Support reopened on this screen with new params (say, for an unread
  // reply) starts again on the tab its route names.
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, route]);
  const home = tab === 'home';
  const list = useAnimatedRef<FlatList<IIntercomConversation>>();
  const nativeScroll = useNativeHomeBarScroll();
  const scrollOffset = useScrollOffset(nativeScroll ? null : list);
  const List = (nativeScroll ? Animated.FlatList : FlatList) as typeof FlatList;
  const switchTab = (next: 'home' | 'messages') => {
    if (next === tab) return;
    setTab(next);
    // Each tab opens at its top, like a tab bar's own pages.
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };
  // Each section starts from the live session's last answer, so a support
  // screen that opens again renders at once and refreshes in place.
  const load = useCallback(async () => {
    if (!session) throw new OneKeyLocalError('Support session is unavailable');
    return session.listConversations();
  }, [session]);
  const inboxCache = useMemo(
    () => getIntercomResponseCache(session, 'inbox'),
    [session],
  );
  const inbox = useSupportResource(load, active, true, inboxCache);
  const loadOpen = useCallback(async () => {
    if (!session) throw new OneKeyLocalError('Support session is unavailable');
    return session.getOpen();
  }, [session]);
  const openCache = useMemo(
    () => getIntercomResponseCache(session, 'open'),
    [session],
  );
  const open = useSupportResource(loadOpen, active, false, openCache);
  const loadHome = useCallback(async () => {
    if (!session) throw new OneKeyLocalError('Support session is unavailable');
    return session.getHome();
  }, [session]);
  const homeCache = useMemo(
    () => getIntercomResponseCache(session, 'home'),
    [session],
  );
  const homeContent = useSupportResource(loadHome, active, false, homeCache);
  const refreshHome = homeContent.refresh;
  const refreshInbox = inbox.refresh;
  const refreshOpen = open.refresh;
  const [older, setOlder] = useState<IIntercomInbox>();
  const [refreshing, setRefreshing] = useState(false);
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const moreRevision = useRef(0);
  const morePending = useRef(false);
  useEffect(() => {
    setOlder(undefined);
    setMoreFailed(false);
  }, [session]);
  useEffect(() => {
    if (!inbox.data) return;
    const firstPage = inbox.data;
    setOlder((previous) => {
      if (!previous) return previous;
      const values = new Map<string, IIntercomConversation>();
      for (const item of [
        ...firstPage.conversations,
        ...previous.conversations,
      ]) {
        if (!values.has(item.id)) values.set(item.id, item);
      }
      // Retain the loaded range when polling moves a row past page one.
      // The pagination cursor still belongs to the last explicitly loaded page.
      return { ...previous, conversations: Array.from(values.values()) };
    });
  }, [inbox.data]);
  useEffect(() => {
    setMoreLoading(false);
    return () => {
      moreRevision.current += 1;
      morePending.current = false;
    };
  }, [active, session]);
  const inboxFresh = inbox.fresh;
  const loadMore = useCallback(async () => {
    const page = older ?? inbox.data;
    // A cached first page may be stale. Paging continues from this screen's
    // own first page, so a row the refresh drops cannot stay in `older`.
    if (
      !session ||
      !active ||
      !inboxFresh ||
      !page?.hasMore ||
      morePending.current
    )
      return;
    morePending.current = true;
    moreRevision.current += 1;
    const revision = moreRevision.current;
    setMoreLoading(true);
    setMoreFailed(false);
    try {
      const next = await session.listConversations(page);
      if (revision === moreRevision.current)
        setOlder((previous) => ({
          ...next,
          conversations: [
            ...(previous?.conversations ?? inbox.data?.conversations ?? []),
            ...next.conversations,
          ],
        }));
    } catch {
      if (revision === moreRevision.current) setMoreFailed(true);
    } finally {
      if (revision === moreRevision.current) {
        morePending.current = false;
        setMoreLoading(false);
      }
    }
  }, [active, older, inbox.data, inboxFresh, session]);
  const conversations = useMemo(() => {
    const values = new Map<string, IIntercomConversation>();
    for (const item of [
      ...(inbox.data?.conversations ?? []),
      ...(older?.conversations ?? []),
    ]) {
      if (!values.has(item.id)) values.set(item.id, item);
    }
    return Array.from(values.values()).toSorted(
      (a, b) => b.updatedAt - a.updatedAt,
    );
  }, [inbox.data, older]);
  const refresh = useCallback(async () => {
    moreRevision.current += 1;
    morePending.current = false;
    setMoreLoading(false);
    setMoreFailed(false);
    setOlder(undefined);
    setRefreshing(true);
    try {
      await Promise.all([refreshInbox(), refreshOpen(), refreshHome()]);
    } finally {
      setRefreshing(false);
    }
  }, [refreshInbox, refreshOpen, refreshHome]);
  // A section shows placeholders until its first answer. Without a session it
  // has only the retry prompt to show.
  const awaiting = (resource: { settled: boolean }) =>
    !sessionError && !resource.settled;
  const inboxLoading = awaiting(inbox);
  // Only this screen's own answer can call the list empty: a remembered empty
  // list may predate the first conversation.
  const inboxEmpty =
    inbox.fresh && !inbox.failed && !inbox.data?.conversations.length;
  // Rendered only while no row is, so it covers the first load, a retry after
  // a failure, and a remembered empty list waiting for its check.
  const showRowPlaceholders = !sessionError && !inbox.failed && !inboxEmpty;
  const openLoading = awaiting(open);
  const labelsLoading = awaiting(homeContent);
  // Home stacks cards from all three responses. Holding every placeholder until
  // the last one answers swaps the page in whole instead of card by card.
  const homeLoading = home && (inboxLoading || openLoading || labelsLoading);
  const appearance = open.data?.appearance;
  const newConversationLabel =
    homeContent.data?.newConversationLabel ||
    open.data?.newConversationLabel ||
    intl.formatMessage({ id: ETranslations.global_contact_us });
  const startConversation = () =>
    navigation.push(EIntercomRoutes.Conversation, {
      ...route,
      conversationId: undefined,
    });
  const showMessages = () => switchTab('messages');
  const showHelp = () => navigation.push(EIntercomRoutes.Help, route);
  const linkLabel = (link: IIntercomHome['links'][number]) => {
    const id = helpArticleLabel(link.url);
    return id ? intl.formatMessage({ id }) : link.label;
  };
  const refreshLabel = intl.formatMessage({ id: ETranslations.global_refresh });
  // The native apps refresh the list with a pull instead.
  const refreshButton = platformEnv.isNative ? (
    <YStack />
  ) : (
    <IconButton
      testID="support-refresh"
      icon="RefreshCcwOutline"
      variant="tertiary"
      // No tooltip `title`: the tooltip mounts on the first focus and swaps
      // the button for a new node, which drops keyboard focus.
      // The apps read `accessibilityLabel`; on web only `aria-label` reaches
      // the element.
      accessibilityLabel={refreshLabel}
      aria-label={refreshLabel}
      onPress={() => {
        void refresh();
      }}
    />
  );
  const messagesLabel = homeContent.data?.messagesLabel;
  const historyLabel = intl.formatMessage({ id: ETranslations.global_history });
  // Drawn by the screen instead of the navigation bar, so its close button
  // sits where the home header puts it.
  const closeInset = getSupportCloseInset();
  const messagesHeader = (
    <XStack
      testID="support-messages-header"
      // The close button sits where the home header puts it; the row takes
      // its height, so the title centers on it with or without glass.
      pt={closeInset.top}
      px={closeInset.side}
      pb="$4"
      alignItems="center"
      justifyContent="space-between"
    >
      <XStack
        position="absolute"
        left={0}
        right={0}
        top={closeInset.top}
        bottom="$4"
        px="$16"
        alignItems="center"
        justifyContent="center"
        pointerEvents="box-none"
      >
        {labelsLoading ? (
          <YStack testID="support-messages-title-skeleton">
            <Skeleton.HeadingLg />
          </YStack>
        ) : (
          <SizableText
            testID="support-messages-title"
            role="heading"
            aria-level={1}
            size="$headingLg"
            numberOfLines={1}
          >
            {messagesLabel}
          </SizableText>
        )}
      </XStack>
      {refreshButton}
      <SupportCloseButton onPress={navigation.popStack} />
    </XStack>
  );
  // Cards that already answered stay behind the placeholders until then.
  const homeCards = homeLoading ? undefined : homeContent.data;
  const recentLimit = homeCards?.recentConversationLimit ?? 0;
  const homeBar = home ? (
    <SupportHomeBar
      appearance={appearance}
      avatars={open.data?.header.avatars}
      loading={homeLoading}
      onClose={navigation.popStack}
      scrollOffset={scrollOffset}
      top={top}
    />
  ) : null;
  const header = (
    <YStack>
      {nativeScroll ? null : homeBar}
      {home ? (
        <SupportHomeHeader appearance={appearance} loading={homeLoading} />
      ) : null}
      <YStack px="$5" gap="$3" pb={home ? '$4' : '$2'}>
        {home && recentLimit && conversations.length ? (
          <YStack {...CARD_STYLE} overflow="hidden" py="$2">
            <XStack
              // Lines up with the text of the rows below.
              pl="$5"
              // With the button's own inset its chevron lines up with the
              // help card's.
              pr="$5"
              pt="$2"
              pb="$1"
              alignItems="center"
              justifyContent="space-between"
            >
              <SizableText size="$headingMd">
                {intl.formatMessage({ id: ETranslations.global_recents })}
              </SizableText>
              <IconButton
                testID="support-view-history"
                variant="tertiary"
                size="small"
                // The same chevron as the help card's rows.
                icon="ChevronRightSmallOutline"
                iconProps={{ color: '$iconSubdued' }}
                onPress={showMessages}
                accessibilityLabel={historyLabel}
                aria-label={historyLabel}
              />
            </XStack>
            {conversations.slice(0, recentLimit).map((item) => (
              <ConversationRow
                key={item.id}
                conversation={item}
                onPress={() =>
                  navigation.push(EIntercomRoutes.Conversation, {
                    ...route,
                    conversationId: item.id,
                  })
                }
              />
            ))}
          </YStack>
        ) : null}
        {open.failed ? (
          <SupportError
            retry={() => {
              void refreshOpen();
            }}
          />
        ) : null}
        {home && !open.failed ? (
          <XStack
            testID="support-new-conversation"
            role="button"
            // Names the card while its text is still a placeholder. The apps
            // read `accessibilityLabel`; web needs `aria-label`.
            accessibilityLabel={newConversationLabel}
            aria-label={newConversationLabel}
            accessibilityState={{ disabled: !open.data?.canCreateConversation }}
            onPress={
              open.data?.canCreateConversation ? startConversation : undefined
            }
            alignItems="center"
            // Same 20 dp inset as the text of the other cards.
            px="$5"
            py="$4"
            gap="$4"
            {...CARD_STYLE}
            {...(open.data?.canCreateConversation ? CARD_PRESS_STYLE : null)}
            opacity={homeLoading || open.data?.canCreateConversation ? 1 : 0.5}
          >
            <YStack flex={1} gap="$1">
              {homeLoading ? (
                <Skeleton.BodyLg w={140} />
              ) : (
                <SizableText size="$bodyLgMedium">
                  {newConversationLabel}
                </SizableText>
              )}
              {/* Prime state is local, so it renders with the placeholders
                  and the card keeps its height when the label loads. */}
              <SupportPrimeNote testID="support-home-prime-note" />
            </YStack>
            {!homeLoading && open.loading && !open.data ? (
              <Spinner />
            ) : (
              <Icon name="SendSolid" size="$5" color="$icon" flexShrink={0} />
            )}
          </XStack>
        ) : null}
        {/* Local content, so it renders with the placeholders and the cards
            below keep their place when the rest loads. */}
        {home ? <SupportSifuBanner /> : null}
        {home ? (
          <YStack testID="support-help-card" {...CARD_STYLE} p="$2">
            <XStack
              testID="support-help-search"
              role="button"
              onPress={showHelp}
              alignItems="center"
              // The glyph sits inside its 20 dp box; this puts its edge on the
              // card's text column.
              px="$2.5"
              h="$10"
              gap="$2"
              // Drawn like the app's SearchBar, which the help page opens with.
              bg="$bgStrong"
              borderRadius="$full"
              {...listItemPressStyle}
              hoverStyle={{ bg: '$bgStrongHover' }}
              pressStyle={{ bg: '$bgStrongActive' }}
            >
              <Icon name="SearchOutline" size="$5" color="$iconSubdued" />
              <SizableText size="$bodyLg" color="$textPlaceholder" flex={1}>
                {intl.formatMessage({ id: ETranslations.global_search })}
              </SizableText>
            </XStack>
            <YStack pt="$2">
              {homeLoading
                ? ARTICLE_PLACEHOLDER_WIDTHS.map((width) => (
                    <YStack key={width} px="$3" py="$2.5">
                      <Skeleton.BodyLg w={width} />
                    </YStack>
                  ))
                : null}
              {homeCards?.articles.map((article) => (
                <XStack
                  key={article.id}
                  testID={`support-article-${article.id}`}
                  role="button"
                  onPress={() => openUrlExternal(article.url)}
                  alignItems="center"
                  px="$3"
                  py="$2.5"
                  gap="$3"
                  borderRadius="$3"
                  borderCurve="continuous"
                  {...listItemPressStyle}
                >
                  <SizableText size="$bodyLg" flex={1}>
                    {article.title}
                  </SizableText>
                  <Icon
                    name="ChevronRightSmallOutline"
                    size="$5"
                    color="$iconSubdued"
                    flexShrink={0}
                  />
                </XStack>
              ))}
            </YStack>
          </YStack>
        ) : null}
        {homeContent.failed ? <SupportError retry={refreshHome} /> : null}
        {home
          ? homeCards?.links.map((link) => (
              <XStack
                key={link.url}
                testID="support-home-external-link"
                role="button"
                onPress={() => openUrlExternal(link.url)}
                alignItems="center"
                px="$5"
                py="$4"
                gap="$3"
                {...CARD_STYLE}
                {...CARD_PRESS_STYLE}
              >
                <SizableText size="$bodyLgMedium" flex={1}>
                  {linkLabel(link)}
                </SizableText>
                <Icon
                  name="OpenOutline"
                  size="$5"
                  color="$iconSubdued"
                  flexShrink={0}
                />
              </XStack>
            ))
          : null}
        {inbox.failed ? <SupportError retry={refresh} /> : null}
        {sessionError ? <SupportError retry={sessionError} /> : null}
      </YStack>
    </YStack>
  );
  return (
    <Page>
      <Page.Body>
        <YStack flex={1} bg="$bgApp" pt={top}>
          {/* Both tabs draw their own header. */}
          <Page.Header headerShown={false} />
          {/* The dark theme's subdued background is lighter than its page,
              so there the page stays flat and the cards stay above it. */}
          {home && !dark ? (
            <LinearGradient
              pointerEvents="none"
              position="absolute"
              top={0}
              left={0}
              right={0}
              bottom={0}
              colors={[theme.bgApp.val, theme.bgApp.val, theme.bgSubdued.val]}
              // Solid behind the header, so the header meets no seam.
              locations={[0, 0.35, 1]}
            />
          ) : null}
          {home ? null : messagesHeader}
          {nativeScroll ? (
            <>
              <NativeHomeBarBackground
                filled={nativeScroll.filled}
                hidden={!home}
                top={top}
              />
              {homeBar}
            </>
          ) : null}
          <List
            ref={list}
            testID="support-conversation-list"
            onScroll={nativeScroll?.onScroll}
            // On web a card that takes the keyboard focus scrolls clear of the
            // home bar, with room for its focus ring.
            style={
              home && !platformEnv.isNative
                ? ({
                    scrollPaddingTop: getSupportHomeBarHeight() + 12,
                  } as ViewStyle)
                : undefined
            }
            data={home ? [] : conversations}
            contentContainerStyle={{ paddingBottom: 20, flexGrow: 1 }}
            keyExtractor={(item) => item.id}
            ListHeaderComponent={header}
            refreshing={refreshing}
            onRefresh={refresh}
            ListEmptyComponent={
              home ? undefined : (
                <View style={{ flex: 1 }}>
                  {showRowPlaceholders ? (
                    <YStack testID="support-conversation-list-skeleton">
                      {Array.from(
                        { length: CONVERSATION_PLACEHOLDER_ROWS },
                        (_, index) => (
                          <ConversationRowSkeleton key={index} />
                        ),
                      )}
                    </YStack>
                  ) : null}
                  {inboxEmpty ? (
                    <YStack
                      testID="support-messages-empty"
                      flex={1}
                      justifyContent="center"
                      // Sits a little above the middle, where the eye expects it.
                      pb="$16"
                    >
                      <Empty
                        icon="BubbleOutline"
                        iconProps={{ size: '$10', mb: '$3' }}
                        titleProps={{ size: '$headingMd', mb: '$1' }}
                        descriptionProps={{ size: '$bodyMd' }}
                        title={intl.formatMessage({
                          id: ETranslations.support_messages_empty__title,
                        })}
                        description={intl.formatMessage({
                          id: ETranslations.support_messages_empty__desc,
                        })}
                      />
                    </YStack>
                  ) : null}
                </View>
              )
            }
            renderItem={({ item }) => (
              <ConversationRow
                conversation={item}
                onPress={() =>
                  navigation.push(EIntercomRoutes.Conversation, {
                    ...route,
                    conversationId: item.id,
                  })
                }
              />
            )}
            ListFooterComponent={
              !home && (older ?? inbox.data)?.hasMore ? (
                <Button
                  testID="support-load-more"
                  loading={moreLoading}
                  disabled={!inboxFresh}
                  onPress={() => {
                    void loadMore();
                  }}
                >
                  {intl.formatMessage({
                    id: moreFailed
                      ? ETranslations.global_retry
                      : ETranslations.global_view_more,
                  })}
                </Button>
              ) : undefined
            }
          />
          <Page.Footer>
            <YStack bg="$bgApp">
              {!home && !open.failed ? (
                <YStack px="$5" py="$3">
                  {openLoading ? (
                    // Starting a conversation needs only this response, so a
                    // slow home request must not keep the button back.
                    <Skeleton h={50} radius="round" />
                  ) : (
                    <Button
                      testID="support-new-conversation"
                      icon="SendOutline"
                      variant="primary"
                      size="large"
                      loading={open.loading && !open.data}
                      disabled={!open.data?.canCreateConversation}
                      onPress={startConversation}
                    >
                      {newConversationLabel}
                    </Button>
                  )}
                </YStack>
              ) : null}
              <SupportNavigation
                home={home}
                unread={unread}
                onHome={() => switchTab('home')}
                onMessages={showMessages}
                homeLabel={homeContent.data?.homeLabel}
                messagesLabel={homeContent.data?.messagesLabel}
                loading={homeLoading || labelsLoading}
              />
            </YStack>
          </Page.Footer>
        </YStack>
      </Page.Body>
    </Page>
  );
}
