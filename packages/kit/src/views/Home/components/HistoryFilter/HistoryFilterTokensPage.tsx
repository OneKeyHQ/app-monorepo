import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Haptics,
  Icon,
  Page,
  ScrollView,
  SearchBar,
  SizableText,
  Stack,
  XStack,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EModalAssetDetailRoutes,
  IModalAssetDetailsParamList,
} from '@onekeyhq/shared/src/routes/assetDetails';

import {
  HistoryFilterHandOverProvider,
  useHistoryFilterDerived,
} from './HistoryFilterContext';
import {
  HISTORY_FILTER_MAX_TOKEN_ROWS,
  HISTORY_FILTER_ROW_FOCUS_RING,
  pressableButtonProps,
} from './HistoryFilterControls';

import type { IHistoryFilterToken } from './types';

// Inset rounded rows like ListItem (8 + 12 puts the content on the search
// field's edges), the check at the trailing edge as in iOS lists, and the Spot
// token row's geometry: a 40pt icon, 12pt gap, name over network, 60pt tall.
function PickRow({
  picked,
  onPress,
  testID,
  children,
}: {
  picked: boolean;
  onPress: () => void;
  testID: string;
  children: ReactNode;
}) {
  return (
    <XStack
      minHeight={60}
      mx="$2"
      px="$3"
      py="$2"
      borderRadius="$3"
      gap="$3"
      alignItems="center"
      cursor="default"
      userSelect="none"
      hoverStyle={{ bg: '$bgHover' }}
      pressStyle={{ bg: '$bgActive' }}
      focusVisibleStyle={HISTORY_FILTER_ROW_FOCUS_RING}
      onPress={onPress}
      {...pressableButtonProps(onPress)}
      role="radio"
      aria-checked={picked}
      testID={testID}
    >
      {children}
      {picked ? (
        <Icon name="CheckLargeOutline" size="$5" color="$iconActive" />
      ) : null}
    </XStack>
  );
}

type IPickToken = Pick<IHistoryFilterToken, 'key' | 'symbol'> &
  Partial<Pick<IHistoryFilterToken, 'icon' | 'networkName' | 'networkLogoURI'>>;

function HistoryFilterTokensContent({
  selectedToken,
  onPick,
}: {
  selectedToken?: { key: string; symbol: string };
  onPick: (token?: { key: string; symbol: string }) => void;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const selectedTokenKey = selectedToken?.key;
  const { tokens } = useHistoryFilterDerived();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const key = query.trim().toLowerCase();
    const matches = (t: IPickToken) =>
      !key ||
      t.symbol.toLowerCase().includes(key) ||
      !!t.networkName?.toLowerCase().includes(key);
    const visible: IPickToken[] = tokens
      .filter(matches)
      .slice(0, HISTORY_FILTER_MAX_TOKEN_ROWS);
    if (!selectedToken || visible.some((t) => t.key === selectedToken.key)) {
      return visible;
    }
    // The picked token leads when the cap hides it, or when it has left the
    // list (for example once risky tokens are hidden), so the check shows.
    const picked: IPickToken =
      tokens.find((t) => t.key === selectedToken.key) ?? selectedToken;
    if (!matches(picked)) return visible;
    return [picked, ...visible.slice(0, HISTORY_FILTER_MAX_TOKEN_ROWS - 1)];
  }, [tokens, query, selectedToken]);
  const searchLabel = intl.formatMessage({ id: ETranslations.global_search });
  const pick = (token?: IPickToken) => {
    Haptics.selection();
    onPick(token ? { key: token.key, symbol: token.symbol } : undefined);
    navigation.pop();
  };
  return (
    // No bottom safe-area block: the list scrolls under the home indicator and
    // pads its own end instead.
    <Page safeAreaEnabled={false}>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.tokens__title })}
      />
      <Page.Body>
        <Stack px="$5" pb="$2">
          <SearchBar
            placeholder={searchLabel}
            aria-label={searchLabel}
            onChangeText={setQuery}
            // Symbols and network names: no corrections or capitals.
            spellCheck={false}
            autoCorrect={false}
            autoCapitalize="none"
            testID="history-filter-tokens-search"
          />
        </Stack>
        <ScrollView
          flex={1}
          contentContainerStyle={{ paddingBottom: insets.bottom }}
          keyboardShouldPersistTaps="handled"
          // The keyboard leaves the last rows reachable, and a drag puts it
          // away.
          {...(platformEnv.isNative
            ? {
                keyboardDismissMode: 'on-drag' as const,
                automaticallyAdjustKeyboardInsets: true,
              }
            : null)}
        >
          <PickRow
            picked={!selectedTokenKey}
            onPress={() => pick(undefined)}
            testID="history-filter-tokens-all"
          >
            {/* The icon slot stays empty so "All" starts where the names do. */}
            <Stack w="$10" />
            <SizableText size="$bodyLg" flex={1} numberOfLines={1}>
              {intl.formatMessage({ id: ETranslations.global_all })}
            </SizableText>
          </PickRow>
          {shown.map((token) => (
            <PickRow
              key={token.key}
              picked={selectedTokenKey === token.key}
              onPress={() => pick(token)}
              testID={`history-filter-tokens-${token.key}`}
            >
              <Token
                size="lg"
                symbol={token.symbol}
                tokenImageUri={token.icon}
                networkImageUri={token.networkLogoURI}
              />
              <YStack flex={1}>
                <SizableText size="$bodyLgMedium" numberOfLines={1}>
                  {token.symbol}
                </SizableText>
                {token.networkName ? (
                  <SizableText
                    size="$bodyMd"
                    color="$textSubdued"
                    numberOfLines={1}
                  >
                    {token.networkName}
                  </SizableText>
                ) : null}
              </YStack>
            </PickRow>
          ))}
          {/* Stays mounted so screen readers read out an empty search. */}
          <YStack role="status" aria-live="polite">
            {query.trim() && shown.length === 0 ? (
              <SizableText
                size="$bodyLg"
                color="$textSubdued"
                textAlign="center"
                py="$10"
              >
                {intl.formatMessage({ id: ETranslations.global_no_results })}
              </SizableText>
            ) : null}
          </YStack>
        </ScrollView>
      </Page.Body>
    </Page>
  );
}

export default function HistoryFilterTokensPage() {
  const route = useAppRoute<
    IModalAssetDetailsParamList,
    EModalAssetDetailRoutes.HistoryFilterTokens
  >();
  const { owner, selectedToken, onPick } = route.params;
  return (
    <HistoryFilterHandOverProvider owner={owner}>
      <HistoryFilterTokensContent
        selectedToken={selectedToken}
        onPick={onPick}
      />
    </HistoryFilterHandOverProvider>
  );
}
