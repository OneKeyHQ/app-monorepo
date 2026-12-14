import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';
import { FlatList, Keyboard } from 'react-native';

import {
  Empty,
  Icon,
  Page,
  SearchBar,
  SizableText,
  Skeleton,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IModalNavigationProp } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { getIntercomResponseCache } from '@onekeyhq/kit/src/views/Intercom/client';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IIntercomArticleLink,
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

import { SupportPageHeader } from '../components/SupportPageHeader';
import { SupportSessionBoundary } from '../components/SupportSessionBoundary';
import { useSupportResource } from '../hooks/useSupportResource';

// Stable empty list: FlatList treats a new array as changed data.
const NO_ARTICLES: IIntercomArticleLink[] = [];
const ARTICLE_PLACEHOLDER_WIDTHS = ['80%', '60%', '70%', '50%'] as const;

function SupportHelpContent({
  session,
  active,
  route,
  sessionError,
}: {
  session?: IIntercomMessengerSession;
  active: boolean;
  route: IIntercomSupportRoute;
  sessionError?: () => void;
}) {
  const intl = useIntl();
  const navigation =
    useAppNavigation<IModalNavigationProp<IIntercomParamList>>();
  // What the field shows, and the text to search: on web the second skips
  // keystrokes that only compose an IME candidate.
  const [input, setInput] = useState('');
  const [searchText, setSearchText] = useState('');
  const [phrase, setPhrase] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setPhrase(searchText.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchText]);
  const loadHome = useCallback(async () => {
    if (!session) throw new OneKeyLocalError('Support session is unavailable');
    return session.getHome();
  }, [session]);
  const homeCache = useMemo(
    () => getIntercomResponseCache(session, 'home'),
    [session],
  );
  const home = useSupportResource(loadHome, active, false, homeCache);
  const loadOpen = useCallback(async () => {
    if (!session) throw new OneKeyLocalError('Support session is unavailable');
    return session.getOpen();
  }, [session]);
  const openCache = useMemo(
    () => getIntercomResponseCache(session, 'open'),
    [session],
  );
  const open = useSupportResource(loadOpen, active, false, openCache);
  const loadSearch = useCallback(async () => {
    if (!session) throw new OneKeyLocalError('Support session is unavailable');
    return session.searchArticles(phrase);
  }, [session, phrase]);
  const search = useSupportResource(loadSearch, active && !!phrase);
  // Follows the committed text: a web IME candidate still being composed is
  // not a search yet.
  const isSearching = !!searchText.trim();
  const waiting = isSearching && searchText.trim() !== phrase;
  // Placeholders cover only the first answer; later retries keep the screen.
  const homeLoading = !sessionError && !home.settled;
  const showSkeleton = homeLoading && !isSearching;
  // Suggestions on screen refresh silently instead of under a spinner.
  const loading = isSearching
    ? waiting || search.loading
    : home.loading && !home.data;
  const failed = !!sessionError || (isSearching ? search.failed : home.failed);
  const pending = isSearching && (waiting || search.loading);
  let fresh: IIntercomArticleLink[] | undefined;
  if (!pending) {
    // Suggestions on screen stay usable while their refresh is retried; a
    // failed search shows only its retry.
    if (!isSearching) fresh = home.data?.articles;
    else if (!failed) fresh = search.data;
  }
  // While a search is on its way the last list stays, dimmed, instead of
  // blanking on every keystroke and flashing back.
  const [lastShown, setLastShown] = useState(NO_ARTICLES);
  useEffect(() => {
    if (fresh) setLastShown(fresh);
  }, [fresh]);
  let articles = fresh ?? NO_ARTICLES;
  if (!fresh && pending) articles = lastShown;
  const dimmed = !fresh && pending && articles.length > 0;
  // Whether to offer a conversation is loaded beside the articles; a request
  // for them retries it too.
  const retryOpen = () => {
    if (open.failed) void open.refresh();
  };
  const submitSearch = () => {
    setPhrase(searchText.trim());
    retryOpen();
    Keyboard.dismiss();
  };
  const retryPrompt = (
    <Empty
      title={intl.formatMessage({
        id: ETranslations.global_connet_error_try_again,
      })}
      buttonProps={{
        testID: 'support-help-retry',
        children: intl.formatMessage({ id: ETranslations.global_retry }),
        onPress:
          sessionError ||
          (() => {
            void (isSearching ? search.refresh() : home.refresh());
            retryOpen();
          }),
      }}
    />
  );
  let emptyState: ReactElement | undefined;
  if (showSkeleton) {
    emptyState = (
      <YStack testID="support-help-skeleton">
        {/* Same box as a result row. */}
        {ARTICLE_PLACEHOLDER_WIDTHS.map((width) => (
          <YStack
            key={width}
            minHeight="$11"
            justifyContent="center"
            mx="$2"
            px="$3"
            py="$2"
          >
            <Skeleton.BodyLg w={width} />
          </YStack>
        ))}
      </YStack>
    );
  } else if (failed) {
    emptyState = retryPrompt;
  } else if (!loading) {
    // No article answers it: offer a conversation instead of ending here,
    // while the workspace takes new ones.
    emptyState = (
      <Empty
        icon="SearchOutline"
        // Same scale as the empty message list.
        pt="$10"
        iconProps={{ size: '$10', mb: '$3' }}
        titleProps={{ size: '$headingMd', mb: '$1' }}
        title={intl.formatMessage({
          id: ETranslations.global_search_no_results_title,
        })}
        buttonProps={
          open.data?.canCreateConversation
            ? {
                testID: 'support-help-contact',
                children:
                  home.data?.newConversationLabel ||
                  intl.formatMessage({ id: ETranslations.global_contact_us }),
                onPress: () =>
                  navigation.push(EIntercomRoutes.Conversation, {
                    ...route,
                    conversationId: undefined,
                  }),
              }
            : undefined
        }
      />
    );
  }
  let listHeader: ReactElement | undefined;
  if (loading && !showSkeleton && !articles.length) {
    listHeader = <Spinner />;
  } else if (!isSearching && articles.length) {
    // Without a query the list is suggestions, not results.
    listHeader = (
      <SizableText
        testID="support-help-suggested"
        size="$headingSm"
        color="$textSubdued"
        px="$5"
        pt="$2"
        pb="$1"
      >
        {intl.formatMessage({ id: ETranslations.global_popular })}
      </SizableText>
    );
  }
  return (
    <Page>
      <SupportPageHeader
        title={intl.formatMessage({ id: ETranslations.settings_help_center })}
      />
      <Page.Body>
        <YStack px="$5" pt="$1" pb="$3">
          <SearchBar
            testID="support-help-search-input"
            value={input}
            onChangeText={setInput}
            onSearchTextChange={setSearchText}
            onSubmitEditing={submitSearch}
            accessibilityLabel={intl.formatMessage({
              id: ETranslations.global_search,
            })}
            autoCapitalize="none"
            autoCorrect={false}
            // Help opens from the search row on the support home.
            autoFocus
          />
        </YStack>
        <FlatList
          testID="support-help-results"
          data={articles}
          keyExtractor={(article) => article.id}
          keyboardShouldPersistTaps="handled"
          // On web a scroll would blur the search field.
          keyboardDismissMode={platformEnv.isNative ? 'on-drag' : 'none'}
          contentContainerStyle={{ paddingBottom: 20 }}
          style={{ opacity: dimmed ? 0.5 : 1 }}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={emptyState}
          ListFooterComponent={
            failed && articles.length ? retryPrompt : undefined
          }
          renderItem={({ item }) => (
            // Standard list-row spacing, so the highlight pads the text. The
            // row keeps its own button role, which ListItem does not declare.
            <XStack
              testID={`support-help-result-${item.id}`}
              role="button"
              minHeight="$11"
              mx="$2"
              px="$3"
              py="$2"
              gap="$3"
              alignItems="center"
              borderRadius="$3"
              borderCurve="continuous"
              {...listItemPressStyle}
              onPress={() => openUrlExternal(item.url)}
            >
              <YStack flex={1} gap="$1">
                <SizableText size="$bodyLgMedium" numberOfLines={2}>
                  {item.title}
                </SizableText>
                {item.summary ? (
                  <SizableText
                    size="$bodyMd"
                    color="$textSubdued"
                    numberOfLines={2}
                  >
                    {item.summary}
                  </SizableText>
                ) : null}
              </YStack>
              <Icon
                name="ChevronRightSmallOutline"
                color="$iconSubdued"
                flexShrink={0}
              />
            </XStack>
          )}
        />
      </Page.Body>
    </Page>
  );
}

export default function SupportHelp() {
  return (
    <SupportSessionBoundary>
      {(props) => <SupportHelpContent {...props} />}
    </SupportSessionBoundary>
  );
}
