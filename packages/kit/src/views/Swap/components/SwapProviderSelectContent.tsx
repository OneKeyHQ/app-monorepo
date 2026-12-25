import { useCallback, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import type { IKeyOfIcons, ISectionListRef } from '@onekeyhq/components';
import {
  Icon,
  IconButton,
  LottieView,
  Page,
  Popover,
  SectionList,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { sortSwapQuotes } from '@onekeyhq/shared/src/utils/swapQuoteSortUtils';
import { ESwapProviderSort } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IFetchQuoteInfo,
  IFetchQuoteResult,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { SwapTestIDs } from '../testIDs';
import { getSwapRawInputAmount } from '../utils/swapAmountUtils';

import {
  SWAP_PROVIDER_LIST_DATA_SET,
  SwapProviderSortSelect,
  SwapUnavailableProvidersHeader,
  useSwapProviderGroups,
} from './SwapProviderGroups';
import SwapProviderListItem from './SwapProviderListItem';

enum ESwapProviderStatus {
  AVAILABLE = 'Available',
  UNAVAILABLE = 'Unavailable',
}

const InformationItem = ({
  icon,
  content,
}: {
  icon: IKeyOfIcons;
  content: string;
}) => (
  <XStack alignItems="flex-start" gap="$2">
    <Icon flexShrink={0} color="$iconSubdued" size="$5" name={icon} />
    <SizableText size="$bodyMd" color="$textSubdued" flex={1}>
      {content}
    </SizableText>
  </XStack>
);

export interface ISwapProviderSelectContentProps {
  quoteListForDisplay: IFetchQuoteResult[];
  activeFromTokenAmount?: string;
  activeFromToken?: ISwapToken;
  activeToToken?: ISwapToken;
  selectedProviderInfo?: IFetchQuoteInfo;
  selectedProviderKey?: string;
  manualSelectProviderInfo?: IFetchQuoteInfo;
  manualSelectProviderTrigger?: unknown;
  isQuoteFetching?: boolean;
  currencySymbol: string;
  providerSort?: ESwapProviderSort;
  onProviderSortChange?: (value: ESwapProviderSort) => void;
  onSelectQuote: (item: IFetchQuoteResult) => void;
}

export const SwapProviderSelectContent = ({
  quoteListForDisplay,
  activeFromTokenAmount,
  activeFromToken,
  activeToToken,
  selectedProviderInfo,
  selectedProviderKey,
  manualSelectProviderInfo,
  manualSelectProviderTrigger,
  isQuoteFetching,
  currencySymbol,
  providerSort,
  onProviderSortChange,
  onSelectQuote,
}: ISwapProviderSelectContentProps) => {
  const intl = useIntl();
  const [localProviderSort, setLocalProviderSort] = useState(
    ESwapProviderSort.RECOMMENDED,
  );
  const listRef = useRef<ISectionListRef<IFetchQuoteResult>>(null);
  const activeProviderSort = providerSort ?? localProviderSort;
  const rawActiveFromTokenAmount =
    activeFromToken && activeFromTokenAmount
      ? getSwapRawInputAmount(activeFromTokenAmount, activeFromToken, 'down')
      : activeFromTokenAmount;
  const handleProviderSortChange = onProviderSortChange ?? setLocalProviderSort;
  const sortedQuoteList = useMemo(
    () =>
      sortSwapQuotes(quoteListForDisplay, {
        sort: activeProviderSort,
        fromTokenAmount: rawActiveFromTokenAmount,
      }),
    [rawActiveFromTokenAmount, activeProviderSort, quoteListForDisplay],
  );

  const quoteContextKey = `${activeFromToken?.networkId ?? ''}-${
    activeFromToken?.contractAddress ?? ''
  }-${activeToToken?.networkId ?? ''}-${
    activeToToken?.contractAddress ?? ''
  }-${rawActiveFromTokenAmount ?? ''}`;
  const { availableList, unavailableList, unavailable } = useSwapProviderGroups(
    sortedQuoteList,
    rawActiveFromTokenAmount,
    quoteContextKey,
    Boolean(isQuoteFetching),
  );
  const sectionData = useMemo(() => {
    const sections: { type: ESwapProviderStatus; data: IFetchQuoteResult[] }[] =
      [];
    if (availableList.length) {
      sections.push({
        type: ESwapProviderStatus.AVAILABLE,
        data: availableList,
      });
    }
    if (unavailableList.length) {
      sections.push({
        type: ESwapProviderStatus.UNAVAILABLE,
        data: unavailable.expanded ? unavailableList : [],
      });
    }
    return sections;
  }, [availableList, unavailableList, unavailable.expanded]);

  const renderItem = useCallback(
    ({
      item,
      section,
      index,
    }: {
      item: IFetchQuoteResult;
      section: { type: ESwapProviderStatus };
      index: number;
    }) => {
      const isUnavailable = section.type === ESwapProviderStatus.UNAVAILABLE;
      const selected = Boolean(
        item.info.provider === selectedProviderInfo?.provider &&
        item.info.providerName === selectedProviderInfo?.providerName,
      );
      const selectedByManual = Boolean(
        item.info.provider === manualSelectProviderInfo?.provider &&
        item.info.providerName === manualSelectProviderInfo?.providerName,
      );
      const autoOpenRoute = Boolean(selected && item.openRouterInfo);
      const autoOpenRouteTrigger = selectedByManual
        ? manualSelectProviderTrigger
        : selectedProviderKey;
      return (
        <SwapProviderListItem
          testID={SwapTestIDs.providerItem(item.info.providerName)}
          ref={
            isUnavailable && index === 0 ? unavailable.firstItemRef : undefined
          }
          onPress={!isUnavailable ? () => onSelectQuote(item) : undefined}
          selected={selected}
          autoOpenRoute={autoOpenRoute}
          autoOpenRouteTrigger={autoOpenRouteTrigger}
          routeCollapseTrigger={selectedProviderKey}
          fromTokenAmount={activeFromTokenAmount}
          fromToken={activeFromToken}
          toToken={activeToToken}
          providerResult={item}
          currencySymbol={currencySymbol}
          isUnavailable={isUnavailable}
        />
      );
    },
    [
      unavailable.firstItemRef,
      activeFromToken,
      activeFromTokenAmount,
      activeToToken,
      currencySymbol,
      manualSelectProviderInfo?.provider,
      manualSelectProviderInfo?.providerName,
      manualSelectProviderTrigger,
      onSelectQuote,
      selectedProviderInfo?.provider,
      selectedProviderInfo?.providerName,
      selectedProviderKey,
    ],
  );

  const rightInfoComponent = useCallback(
    () => (
      <Popover
        title={intl.formatMessage({
          id: ETranslations.provider_ios_popover_title,
        })}
        renderTrigger={
          <IconButton
            testID="swap-right-info-component-icon-btn"
            variant="tertiary"
            size="medium"
            icon="InfoCircleOutline"
          />
        }
        renderContent={
          <Stack p="$5" gap="$6">
            <Stack gap="$3">
              <Stack gap="$1">
                <SizableText size="$headingMd" color="$text">
                  {intl.formatMessage({
                    id: ETranslations.provider_ios_popover_order_info_title,
                  })}
                </SizableText>
                <SizableText size="$bodySm" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.provider_popover_order_info_content,
                  })}
                </SizableText>
              </Stack>
              <InformationItem
                icon="LockOutline"
                content={intl.formatMessage({
                  id: ETranslations.provider_ios_popover_approval_require_msg,
                })}
              />
              <InformationItem
                icon="GasOutline"
                content={intl.formatMessage({
                  id: ETranslations.provider_network_fee,
                })}
              />
              <InformationItem
                icon="ClockTimeHistoryOutline"
                content={intl.formatMessage({
                  id: ETranslations.provider_swap_duration,
                })}
              />
            </Stack>
          </Stack>
        }
      />
    ),
    [intl],
  );

  return (
    <Page>
      <Page.Header headerRight={rightInfoComponent} />
      <SectionList
        ref={listRef}
        dataSet={SWAP_PROVIDER_LIST_DATA_SET}
        onContentSizeChange={() => {
          if (
            unavailableList.length > 0 &&
            unavailable.consumeNativeReveal?.()
          ) {
            listRef.current?.scrollToLocation({
              sectionIndex: sectionData.length - 1,
              animated: true,
            });
          }
        }}
        px="$5"
        pt="$2"
        pb="$4"
        // Provider cards have different heights. Use measured offsets on web.
        getItemLayout={undefined}
        renderItem={renderItem}
        sections={sectionData}
        ListHeaderComponent={
          sectionData.length === 0 && isQuoteFetching ? (
            <YStack
              testID="swap-provider-list-loading"
              alignItems="center"
              justifyContent="center"
              py="$16"
            >
              <LottieView
                source={require('@onekeyhq/kit/assets/animations/swap_loading.json')}
                autoPlay
                loop
                style={{ width: 48, height: 20 }}
              />
            </YStack>
          ) : null
        }
        renderSectionHeader={({ section: { type } }) => {
          if (type === ESwapProviderStatus.AVAILABLE) {
            return (
              <SwapProviderSortSelect
                size="medium"
                sort={activeProviderSort}
                onChange={handleProviderSortChange}
              />
            );
          }
          return (
            <SwapUnavailableProvidersHeader
              size="medium"
              expanded={unavailable.expanded}
              onPress={unavailable.toggle}
            />
          );
        }}
      />
    </Page>
  );
};
